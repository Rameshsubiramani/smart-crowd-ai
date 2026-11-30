"""Measurements, alerts, predictions, server-side video processing and CSV reports."""
import csv
import io
import os
import shutil
import tempfile
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..deps import audit, current_user, require
from ..models import Alert, Camera, CrowdMeasurement, Location, PredictionHistory
from ..schemas import AlertOut, AlertUpdate, MeasurementOut
from ..streams import save_measurement

router = APIRouter(prefix="/api", tags=["data"])


@router.get("/measurements", response_model=list[MeasurementOut])
def measurements(location_id: int | None = None, camera_id: int | None = None, minutes: int = 60, limit: int = 5000, db: Session = Depends(get_db), _=Depends(current_user)):
    q = db.query(CrowdMeasurement).filter(CrowdMeasurement.ts >= datetime.now(timezone.utc) - timedelta(minutes=minutes))
    if location_id:
        q = q.filter(CrowdMeasurement.location_id == location_id)
    if camera_id:
        q = q.filter(CrowdMeasurement.camera_id == camera_id)
    return q.order_by(CrowdMeasurement.ts).limit(limit).all()


@router.get("/alerts", response_model=list[AlertOut])
def alerts(status: str | None = None, limit: int = 200, db: Session = Depends(get_db), _=Depends(require("admin", "officer"))):
    q = db.query(Alert)
    if status:
        q = q.filter(Alert.status == status)
    return q.order_by(Alert.ts.desc()).limit(limit).all()


@router.patch("/alerts/{alert_id}", response_model=AlertOut)
def update_alert(alert_id: int, body: AlertUpdate, request: Request, db: Session = Depends(get_db), user=Depends(require("admin", "officer"))):
    a = db.get(Alert, alert_id)
    if not a:
        raise HTTPException(404)
    a.status, a.note, a.handled_by, a.handled_at = body.status, body.note or a.note, user.username, datetime.now(timezone.utc)
    db.commit(); audit(db, user.username, f"alert-{body.status}", str(alert_id), request); return a


@router.get("/predictions")
def predictions(location_id: int, db: Session = Depends(get_db), _=Depends(current_user)):
    rows = db.query(PredictionHistory).filter(PredictionHistory.location_id == location_id).order_by(PredictionHistory.ts.desc()).limit(100).all()
    return [{"ts": r.ts, "model": r.model, "horizon_min": r.horizon_min, "current": r.current_count, "predicted": r.predicted_count, "occupancy_pct": r.occupancy_pct, "probability": r.congestion_probability, "risk": r.risk, "label": "PREDICTION"} for r in rows]


@router.post("/video/process")
def process_video(request: Request, camera_id: int = Form(...), file: UploadFile = File(...), every_n: int = Form(5), db: Session = Depends(get_db), user=Depends(require("admin", "officer"))):
    """Run YOLOv8 + ByteTrack over an uploaded video. The file is written to a private temp dir and deleted afterwards (VIDEO_RETENTION=delete)."""
    import cv2
    from ..detector import PersonTracker
    cam = db.get(Camera, camera_id)
    if not cam:
        raise HTTPException(404, "Camera not found")
    loc = db.get(Location, cam.location_id)
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    path = os.path.join(settings.UPLOAD_DIR if settings.VIDEO_RETENTION == "keep" else tempfile.gettempdir(), f"{uuid.uuid4().hex}_{os.path.basename(file.filename or 'video')}")
    with open(path, "wb") as f:
        shutil.copyfileobj(file.file, f)
    try:
        cap = cv2.VideoCapture(path); tracker = PersonTracker(); fps_src = cap.get(cv2.CAP_PROP_FPS) or 25; frames = []; i = 0
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            if i % max(1, every_n) == 0:
                r, _ = tracker.process(frame, settings.GRID_ROWS, settings.GRID_COLS, draw=False)
                frames.append({"t": round(i / fps_src, 2), "count": r["count"], "fps": round(r["fps"], 2)})
                if len(frames) % 10 == 1:
                    save_measurement(db, cam, loc, r, source="video")
            i += 1
        cap.release()
    finally:
        if settings.VIDEO_RETENTION != "keep" and os.path.exists(path):
            os.remove(path)
    audit(db, user.username, "video-process", f"{file.filename} frames={len(frames)}", request)
    counts = [f["count"] for f in frames]
    return {"frames_analysed": len(frames), "peak": max(counts or [0]), "mean": sum(counts) / max(1, len(counts)), "unique_track_ids": len(tracker.unique_ids), "timeline": frames}


@router.get("/reports/measurements.csv")
def report_csv(hours: int = 24, db: Session = Depends(get_db), user=Depends(current_user)):
    since = datetime.now(timezone.utc) - timedelta(hours=hours)
    buf = io.StringIO(); w = csv.writer(buf)
    w.writerow(["timestamp", "location_code", "camera_id", "count", "density_p_m2", "occupancy_pct", "risk", "fps", "source"])
    locs = {l.id: l.code for l in db.query(Location).all()}
    for m in db.query(CrowdMeasurement).filter(CrowdMeasurement.ts >= since).order_by(CrowdMeasurement.ts):
        w.writerow([m.ts.isoformat(), locs.get(m.location_id), m.camera_id, m.count, round(m.density, 4), round(m.occupancy_pct, 2), m.risk, round(m.fps, 2), m.source])
    buf.seek(0)
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv", headers={"Content-Disposition": "attachment; filename=measurements.csv"})
