"""Multi-stream RTSP/IP camera workers: one thread per camera, OpenCV capture → YOLOv8+ByteTrack → DB + WebSocket.
Credentials are decrypted only inside the worker and injected into the capture URL in memory."""
from __future__ import annotations

import threading
import time
from urllib.parse import quote, urlsplit, urlunsplit

from .config import settings
from .database import SessionLocal
from .models import Camera, CameraStatus, CrowdMeasurement, Location, RegionalDensity
from .risk import camera_capacity_share, classify, evaluate, utcnow
from .security import decrypt
from .ws import hub

try:
    import cv2
except ImportError:  # pragma: no cover
    cv2 = None


def build_capture_url(url: str, user: str | None, pw: str | None) -> str:
    if not user:
        return url
    p = urlsplit(url)
    netloc = f"{quote(user, safe='')}:{quote(pw or '', safe='')}@{p.hostname}{':' + str(p.port) if p.port else ''}"
    return urlunsplit((p.scheme, netloc, p.path, p.query, p.fragment))


class StreamWorker(threading.Thread):
    def __init__(self, camera_id: int):
        super().__init__(daemon=True)
        self.camera_id = camera_id
        self.stop_evt = threading.Event()
        self.latest_jpeg: bytes | None = None
        self.status = "starting"
        self.message = ""
        self.fps = 0.0

    def _set_status(self, db, status: str, msg: str = ""):
        if status != self.status:
            db.add(CameraStatus(camera_id=self.camera_id, status=status, fps=self.fps, message=msg)); db.commit()
            hub.publish({"type": "camera_status", "camera_id": self.camera_id, "status": status, "reason": msg})
        self.status, self.message = status, msg

    def run(self):
        from .detector import PersonTracker
        db = SessionLocal()
        try:
            cam = db.get(Camera, self.camera_id)
            loc = db.get(Location, cam.location_id)
            s = cam.stream
            url = build_capture_url(s.url, decrypt(s.username_enc), decrypt(s.password_enc)) if s else None
            if not url or cv2 is None:
                self._set_status(db, "error", "no stream URL or OpenCV missing"); return
            tracker = PersonTracker()
            last_sample = 0.0
            while not self.stop_evt.is_set():
                cap = cv2.VideoCapture(url, cv2.CAP_FFMPEG)
                if not cap.isOpened():
                    self._set_status(db, "offline", "cannot open stream – retrying in 5 s")
                    self.stop_evt.wait(5); continue
                self._set_status(db, "online")
                fails = 0
                while not self.stop_evt.is_set():
                    t0 = time.perf_counter()
                    ok, frame = cap.read()
                    if not ok:
                        fails += 1
                        if fails > 25:
                            self._set_status(db, "offline", "stream lost – reconnecting"); break
                        continue
                    fails = 0
                    result, annotated = tracker.process(frame, settings.GRID_ROWS, settings.GRID_COLS)
                    self.fps = result["fps"]
                    ok2, buf = cv2.imencode(".jpg", annotated, [cv2.IMWRITE_JPEG_QUALITY, 75])
                    if ok2:
                        self.latest_jpeg = buf.tobytes()
                    if time.time() - last_sample >= settings.SAMPLE_EVERY_SEC:
                        last_sample = time.time()
                        save_measurement(db, cam, loc, result, source="backend")
                    dt = time.perf_counter() - t0
                    if settings.MAX_FPS and dt < 1 / settings.MAX_FPS:
                        time.sleep(1 / settings.MAX_FPS - dt)
                cap.release()
        except Exception as e:  # keep worker failures visible
            self._set_status(db, "error", str(e)[:300])
        finally:
            if self.status not in ("error",):
                self._set_status(db, "stopped")
            db.close()

    def stop(self):
        self.stop_evt.set()


def save_measurement(db, cam: Camera, loc: Location, result: dict, source: str = "backend", ts=None) -> CrowdMeasurement:
    count = result["count"]
    density = count / max(1.0, cam.coverage_m2)
    occ = count / camera_capacity_share(cam, loc) * 100
    m = CrowdMeasurement(ts=ts or utcnow(), location_id=loc.id, camera_id=cam.id, count=count, density=density, occupancy_pct=occ,
                         risk=classify(occ, density), fps=result.get("fps", 0), source=source, model=settings.YOLO_MODEL)
    db.add(m); db.flush()
    rows, cols = settings.GRID_ROWS, settings.GRID_COLS
    cell_area = max(1.0, cam.coverage_m2 / (rows * cols))
    for i, c in enumerate(result.get("regions", [])):
        db.add(RegionalDensity(measurement_id=m.id, region_index=i, rows=rows, cols=cols, count=c, density=c / cell_area))
    alerts = evaluate(db, m, loc)
    db.commit()
    hub.publish({"type": "measurement", "camera_id": cam.id, "location_id": loc.id, "location_code": loc.code, "count": count, "density": density,
                 "occupancy_pct": occ, "risk": m.risk, "fps": m.fps, "regions": result.get("regions"), "grid": [rows, cols], "ts": m.ts.isoformat(), "source": source})
    for a in alerts:
        hub.publish({"type": "alert", "id": a.id, "camera_id": cam.id, "location_id": loc.id, "risk": a.risk, "alert_type": a.type, "description": a.description})
    return m


class StreamManager:
    def __init__(self):
        self.workers: dict[int, StreamWorker] = {}

    def start(self, camera_id: int):
        w = self.workers.get(camera_id)
        if w and w.is_alive():
            return w
        w = StreamWorker(camera_id); self.workers[camera_id] = w; w.start(); return w

    def stop(self, camera_id: int):
        w = self.workers.pop(camera_id, None)
        if w:
            w.stop()

    def status(self, camera_id: int) -> str:
        w = self.workers.get(camera_id)
        return w.status if w and w.is_alive() else "stopped"

    def stop_all(self):
        for cid in list(self.workers):
            self.stop(cid)


manager = StreamManager()
