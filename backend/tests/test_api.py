import os
import tempfile

os.environ["DATABASE_URL"] = "sqlite:///" + os.path.join(tempfile.mkdtemp(), "test.db")
os.environ["JWT_SECRET"] = "test-secret"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.database import SessionLocal  # noqa: E402
from app.models import CameraStream  # noqa: E402


def login(c, u="admin", p="Admin@123"):
    r = c.post("/api/auth/token", data={"username": u, "password": p})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}, r.json()["access_token"]


def test_end_to_end():
    with TestClient(app) as c:
        assert c.get("/api/health").json()["status"] == "ok"
        assert c.post("/api/auth/token", data={"username": "admin", "password": "bad"}).status_code == 401
        h, tok = login(c)
        locs = c.get("/api/locations", headers=h).json(); assert len(locs) == 10
        # camera with credentials embedded in URL: must be stripped + encrypted, never returned
        r = c.post("/api/cameras", headers=h, json={"name": "Gate CCTV", "location_code": "LOC-001", "kind": "rtsp", "stream_url": "rtsp://cam:s3cret@10.0.0.5:554/live"})
        assert r.status_code == 201, r.text
        cam = r.json(); assert "s3cret" not in r.text and cam["stream_url"] == "rtsp://10.0.0.5:554/live" and cam["has_credentials"]
        db = SessionLocal(); s = db.query(CameraStream).first(); assert "s3cret" not in (s.password_enc or "") and s.password_enc; db.close()
        # RBAC: viewer cannot create cameras or list users
        assert c.post("/api/users", headers=h, json={"username": "viewer1", "password": "Viewer@123", "role": "viewer"}).status_code == 201
        vh, _ = login(c, "viewer1", "Viewer@123")
        assert c.post("/api/cameras", headers=vh, json={"name": "x", "location_code": "LOC-001"}).status_code == 403
        assert c.get("/api/users", headers=vh).status_code == 403
        assert c.get("/api/locations/status/summary", headers=vh).status_code == 200
        # measurement pipeline + alerts + websocket broadcast
        from app.models import Camera, Location
        from app.streams import save_measurement
        db = SessionLocal(); camo = db.get(Camera, cam["id"]); loc = db.get(Location, camo.location_id)
        with c.websocket_connect(f"/ws/live?token={tok}") as ws:
            assert ws.receive_json()["type"] == "hello"
            save_measurement(db, camo, loc, {"count": 140, "regions": [10] * 12, "fps": 9.5})
            msg = ws.receive_json(); assert msg["type"] == "measurement" and msg["count"] == 140 and msg["risk"] == "RED"
        db.close()
        alerts = c.get("/api/alerts", headers=h).json(); assert any(a["type"] == "critical" for a in alerts)
        a = alerts[0]; assert c.patch(f"/api/alerts/{a['id']}", headers=h, json={"status": "resolved", "note": "gate metered"}).json()["status"] == "resolved"
        assert "LOC-001" in c.get("/api/reports/measurements.csv", headers=h).text
        assert any(l["action"] == "camera-register" for l in c.get("/api/users/activity-logs", headers=h).json())
        assert c.get("/api/model/info").json()["classes"] == ["person"]
