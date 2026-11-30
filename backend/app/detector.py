"""YOLOv8 person detection + ByteTrack tracking (Ultralytics), region counting and heatmap rendering.
No facial recognition: only COCO class 0 ('person') is used."""
from __future__ import annotations

import threading
import time

import numpy as np

from .config import settings

try:
    import cv2
except ImportError:  # pragma: no cover
    cv2 = None

_model = None
_lock = threading.Lock()


def get_model():
    """Lazy-load the YOLO model (downloads yolov8n.pt on first use if not present)."""
    global _model
    with _lock:
        if _model is None:
            from ultralytics import YOLO  # heavy import (PyTorch)
            _model = YOLO(settings.YOLO_MODEL)
        return _model


def model_info() -> dict:
    try:
        import ultralytics  # noqa: F401
        available = True
    except Exception:
        available = False
    return {"model": settings.YOLO_MODEL, "tracker": settings.TRACKER, "conf": settings.YOLO_CONF, "imgsz": settings.YOLO_IMGSZ,
            "device": settings.YOLO_DEVICE, "ultralytics_installed": available, "loaded": _model is not None, "classes": ["person"]}


def region_counts(boxes: np.ndarray, w: int, h: int, rows: int, cols: int) -> list[int]:
    """Count people per grid cell by foot point (bottom-centre of each box). boxes: N×4 xyxy."""
    out = [0] * (rows * cols)
    for x1, y1, x2, y2 in boxes:
        cx = min(cols - 1, max(0, int(((x1 + x2) / 2) / w * cols)))
        cy = min(rows - 1, max(0, int(y2 / h * rows)))
        out[cy * cols + cx] += 1
    return out


class Heatmap:
    def __init__(self, w: int = 64, h: int = 48, decay: float = 0.92):
        self.buf = np.zeros((h, w), np.float32)
        self.decay = decay

    def add(self, boxes: np.ndarray, W: int, H: int):
        self.buf *= self.decay
        hh, ww = self.buf.shape
        yy, xx = np.mgrid[0:hh, 0:ww]
        for x1, y1, x2, y2 in boxes:
            cx, cy = (x1 + x2) / 2 / W * ww, (y1 + (y2 - y1) * 0.8) / H * hh
            r = max(2.0, (x2 - x1) / W * ww * 0.9)
            self.buf += np.exp(-((xx - cx) ** 2 + (yy - cy) ** 2) / (2 * r * r)) * 0.35

    def overlay(self, frame):
        if cv2 is None:
            return frame
        hm = np.clip(self.buf, 0, 1)
        hm = cv2.resize((hm * 255).astype(np.uint8), (frame.shape[1], frame.shape[0]))
        color = cv2.applyColorMap(hm, cv2.COLORMAP_JET)
        mask = (hm > 8)[..., None]
        return np.where(mask, cv2.addWeighted(frame, 0.55, color, 0.45, 0), frame)


class PersonTracker:
    """Per-stream wrapper: YOLO + ByteTrack via Ultralytics `track(persist=True)`."""

    def __init__(self):
        self.model = get_model()
        self.heat = Heatmap()
        self.unique_ids: set[int] = set()
        self.last_t = time.perf_counter()
        self.fps = 0.0

    def process(self, frame, rows: int, cols: int, draw: bool = True):
        res = self.model.track(frame, persist=True, classes=[0], conf=settings.YOLO_CONF, imgsz=settings.YOLO_IMGSZ,
                               device=settings.YOLO_DEVICE, tracker=settings.TRACKER, verbose=False)[0]
        boxes = res.boxes.xyxy.cpu().numpy() if res.boxes is not None and len(res.boxes) else np.zeros((0, 4))
        confs = res.boxes.conf.cpu().numpy() if len(boxes) else np.zeros(0)
        ids = res.boxes.id.cpu().numpy().astype(int) if len(boxes) and res.boxes.id is not None else np.full(len(boxes), -1)
        self.unique_ids.update(int(i) for i in ids if i >= 0)
        h, w = frame.shape[:2]
        regions = region_counts(boxes, w, h, rows, cols)
        self.heat.add(boxes, w, h)
        t = time.perf_counter(); dt = t - self.last_t; self.last_t = t
        self.fps = (0.8 * self.fps + 0.2 / dt) if self.fps else 1 / max(dt, 1e-6)
        annotated = frame
        if draw and cv2 is not None:
            annotated = self.heat.overlay(frame.copy())
            for r in range(1, rows):
                cv2.line(annotated, (0, int(r * h / rows)), (w, int(r * h / rows)), (248, 189, 56), 1)
            for c in range(1, cols):
                cv2.line(annotated, (int(c * w / cols), 0), (int(c * w / cols), h), (248, 189, 56), 1)
            for (x1, y1, x2, y2), cf, tid in zip(boxes.astype(int), confs, ids):
                cv2.rectangle(annotated, (x1, y1), (x2, y2), (0, 255, 128), 2)
                cv2.putText(annotated, f"ID {tid} {cf * 100:.0f}%", (x1, max(12, y1 - 4)), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 255, 128), 1)
            cv2.putText(annotated, f"PEOPLE {len(boxes)}  FPS {self.fps:.1f}", (8, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
        return {"count": int(len(boxes)), "boxes": boxes.tolist(), "conf": confs.tolist(), "ids": ids.tolist(), "regions": regions, "fps": self.fps, "unique_ids": len(self.unique_ids)}, annotated
