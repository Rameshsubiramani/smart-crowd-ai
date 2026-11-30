"""SMART CROWD AI – FastAPI backend: YOLOv8 + ByteTrack, multi-camera RTSP workers, WebSocket broadcast, JWT/RBAC, encrypted camera credentials."""
import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

from fastapi import FastAPI, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .database import Base, SessionLocal, engine
from .detector import model_info
from .models import CrowdMeasurement, Location, User
from .routers import auth, cameras, data, locations, users
from .security import decode_token, hash_password
from .streams import manager
from .ws import hub

SEED_LOCATIONS = [
    ("LOC-001", "Temple Entrance", 9.9195, 78.1193, 1500, 1200), ("LOC-002", "Temple Exit", 9.9187, 78.1189, 1200, 900),
    ("LOC-003", "Temple Queue Complex", 10.4389, 77.5207, 3000, 2500), ("LOC-004", "Railway Station", 10.9965, 76.9670, 5000, 6000),
    ("LOC-005", "Bus Stand", 11.1085, 77.3411, 2500, 3500), ("LOC-006", "Shopping Mall", 11.0089, 76.9604, 4000, 8000),
    ("LOC-007", "Stadium", 13.0628, 80.2793, 38000, 30000), ("LOC-008", "Festival Ground", 13.0732, 80.2789, 20000, 25000),
    ("LOC-009", "Political Gathering", 13.0285, 80.2412, 15000, 18000), ("LOC-010", "Public Event Area", 11.0060, 77.5615, 6000, 7000),
]


def init_db():
    Base.metadata.create_all(engine)
    db = SessionLocal()
    try:
        if not db.query(User).first():
            db.add(User(username=settings.ADMIN_USERNAME, full_name="Administrator", role="admin", password_hash=hash_password(settings.ADMIN_PASSWORD)))
        if not db.query(Location).first():
            for code, name, lat, lng, cap, area in SEED_LOCATIONS:
                db.add(Location(code=code, name=name, lat=lat, lng=lng, capacity=cap, area_m2=area))
        cutoff = datetime.now(timezone.utc) - timedelta(days=settings.MEASUREMENT_RETENTION_DAYS)
        db.query(CrowdMeasurement).filter(CrowdMeasurement.ts < cutoff).delete()
        db.commit()
    finally:
        db.close()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    hub.loop = asyncio.get_running_loop()
    yield
    manager.stop_all()


app = FastAPI(title=settings.APP_NAME, version="1.0.0", lifespan=lifespan, description="Intelligent Vision. Safer Crowds.")
app.add_middleware(CORSMiddleware, allow_origins=settings.CORS_ORIGINS, allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
for r in (auth.router, users.router, locations.router, cameras.router, data.router):
    app.include_router(r)


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "smart-crowd-ai", "db": settings.DATABASE_URL.split(":")[0], "streams": len(manager.workers), "time": datetime.now(timezone.utc).isoformat()}


@app.get("/api/model/info")
def info():
    return model_info()


@app.websocket("/ws/live")
async def ws_live(ws: WebSocket, token: str = Query("")):
    """Real-time feed of measurements, alerts and camera status. Requires a valid JWT (?token=...)."""
    try:
        decode_token(token)
    except Exception:
        await ws.close(code=4401); return
    await hub.connect(ws)
    try:
        await ws.send_json({"type": "hello", "streams": len(manager.workers)})
        while True:
            await ws.receive_text()  # keep-alive / ignore client messages
    except WebSocketDisconnect:
        hub.disconnect(ws)
