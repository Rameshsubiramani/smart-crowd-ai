import asyncio
from urllib.parse import urlsplit, urlunsplit

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import audit, current_user, require
from ..models import Camera, CameraStream, Location
from ..schemas import CameraIn, CameraOut
from ..security import decode_token, encrypt
from ..streams import manager

router = APIRouter(prefix="/api", tags=["cameras"])


def strip_credentials(url: str | None):
    """Return (url_without_credentials, username, password) so secrets never persist in the URL column."""
    if not url:
        return None, None, None
    p = urlsplit(url)
    if not (p.username or p.password):
        return url, None, None
    netloc = (p.hostname or "") + (f":{p.port}" if p.port else "")
    return urlunsplit((p.scheme, netloc, p.path, p.query, p.fragment)), p.username, p.password


def to_out(c: Camera) -> CameraOut:
    return CameraOut(id=c.id, location_id=c.location_id, name=c.name, kind=c.kind, coverage_m2=c.coverage_m2, enabled=c.enabled,
                     stream_url=c.stream.url if c.stream else None, has_credentials=bool(c.stream and (c.stream.username_enc or c.stream.password_enc)), status=manager.status(c.id))


@router.get("/cameras", response_model=list[CameraOut])
def list_cameras(db: Session = Depends(get_db), user=Depends(current_user)):
    q = db.query(Camera)
    if user.role == "officer" and user.assigned_locations:
        q = q.filter(Camera.location_id.in_(user.assigned_locations))
    return [to_out(c) for c in q.all()]


@router.post("/cameras", response_model=CameraOut, status_code=201)
def create_camera(body: CameraIn, request: Request, db: Session = Depends(get_db), admin=Depends(require("admin"))):
    loc = db.get(Location, body.location_id) if body.location_id else db.query(Location).filter(Location.code == body.location_code).first()
    if not loc:
        raise HTTPException(404, "Location not found (send location_id or a registered location_code)")
    url, u_in_url, p_in_url = strip_credentials(body.stream_url)
    cam = Camera(location_id=loc.id, name=body.name, kind=body.kind, coverage_m2=body.coverage_m2)
    db.add(cam); db.flush()
    if url:
        db.add(CameraStream(camera_id=cam.id, url=url, username_enc=encrypt(body.username or u_in_url), password_enc=encrypt(body.password or p_in_url)))
    db.commit(); db.refresh(cam)
    audit(db, admin.username, "camera-register", f"{cam.id} {body.kind} @ {loc.code}", request)
    return to_out(cam)


@router.delete("/cameras/{cam_id}", status_code=204)
def delete_camera(cam_id: int, request: Request, db: Session = Depends(get_db), admin=Depends(require("admin"))):
    cam = db.get(Camera, cam_id)
    if not cam:
        raise HTTPException(404)
    manager.stop(cam_id); db.delete(cam); db.commit(); audit(db, admin.username, "camera-remove", str(cam_id), request)


@router.post("/streams/{cam_id}/start")
def start_stream(cam_id: int, request: Request, db: Session = Depends(get_db), user=Depends(require("admin", "officer"))):
    cam = db.get(Camera, cam_id)
    if not cam or not cam.stream:
        raise HTTPException(404, "Camera or stream not found")
    manager.start(cam_id); audit(db, user.username, "stream-start", str(cam_id), request)
    return {"camera_id": cam_id, "status": manager.status(cam_id)}


@router.post("/streams/{cam_id}/stop")
def stop_stream(cam_id: int, request: Request, db: Session = Depends(get_db), user=Depends(require("admin", "officer"))):
    manager.stop(cam_id); audit(db, user.username, "stream-stop", str(cam_id), request)
    return {"camera_id": cam_id, "status": "stopped"}


@router.get("/streams/{cam_id}/mjpeg")
async def mjpeg(cam_id: int, token: str = Query(...)):
    """Annotated MJPEG stream (boxes, IDs, grid, heatmap). Token in query because <img> cannot send headers."""
    try:
        payload = decode_token(token)
    except Exception:
        raise HTTPException(401, "Invalid token")
    if payload.get("role") not in ("admin", "officer"):
        raise HTTPException(403)

    async def gen():
        while True:
            w = manager.workers.get(cam_id)
            if not w or not w.is_alive():
                break
            if w.latest_jpeg:
                yield b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + w.latest_jpeg + b"\r\n"
            await asyncio.sleep(0.1)
    return StreamingResponse(gen(), media_type="multipart/x-mixed-replace; boundary=frame")
