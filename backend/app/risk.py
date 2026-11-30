"""Risk classification and automatic alert rules (mirrors the frontend logic)."""
from datetime import datetime, timedelta, timezone
import statistics

from sqlalchemy.orm import Session

from .config import settings
from .models import Alert, Camera, CrowdMeasurement, Location

RISKS = ["GREEN", "YELLOW", "ORANGE", "RED"]
ACTIONS = {
    "density": "Deploy marshals to the zone, slow inflow at upstream gates and open verified alternative routes.",
    "capacity": "Hold entry at the gate, start queue metering and announce wait times; prepare verified overflow zones.",
    "rapid-increase": "Verify on camera, pre-position officers and be ready to meter entry if growth continues.",
    "critical": "CRITICAL: stop inflow immediately, open all verified exits, dispatch response team and inform the control room.",
    "camera-disconnected": "Check camera power/network; assign an officer to watch the area until the feed is restored.",
    "abnormal": "Unusual accumulation versus recent history – inspect the area for blockage or incident.",
}


def classify(occupancy_pct: float, density: float) -> str:
    o = sum(occupancy_pct >= t for t in settings.OCC)
    d = sum(density >= t for t in settings.DEN)
    return RISKS[max(o, d)]


def camera_capacity_share(cam: Camera, loc: Location) -> float:
    return max(1.0, loc.capacity * min(1.0, cam.coverage_m2 / max(1.0, loc.area_m2)))


def _push(db: Session, m: CrowdMeasurement, type_: str, desc: str, risk: str | None = None, cooldown_s: int = 60):
    since = m.ts - timedelta(seconds=cooldown_s)
    if db.query(Alert).filter(Alert.camera_id == m.camera_id, Alert.type == type_, Alert.ts >= since).first():
        return None
    a = Alert(ts=m.ts, location_id=m.location_id, camera_id=m.camera_id, type=type_, count=m.count, risk=risk or m.risk, description=desc, recommended_action=ACTIONS[type_])
    db.add(a)
    return a


def evaluate(db: Session, m: CrowdMeasurement, loc: Location) -> list[Alert]:
    out = []
    if m.risk == "RED":
        out.append(_push(db, m, "critical", f"Critical congestion: {m.count} people ({m.occupancy_pct:.0f}% of zone capacity, {m.density:.2f} p/m²) at {loc.name}."))
    elif RISKS.index(m.risk) >= 2:
        out.append(_push(db, m, "density", f"Crowd density {m.density:.2f} p/m² exceeds configured limit at {loc.name}."))
    if m.occupancy_pct >= 85:
        out.append(_push(db, m, "capacity", f"Approaching capacity: {m.occupancy_pct:.0f}%."))
    window = m.ts - timedelta(seconds=60)
    recent = [x.count for x in db.query(CrowdMeasurement).filter(CrowdMeasurement.camera_id == m.camera_id, CrowdMeasurement.ts >= window, CrowdMeasurement.id != m.id).all()]
    if recent and min(recent) >= 3 and m.count >= min(recent) * 1.3 and m.count - min(recent) >= 3:
        out.append(_push(db, m, "rapid-increase", f"Rapid increase: {min(recent)} → {m.count} within 60 s."))
    hist = [x.count for x in db.query(CrowdMeasurement).filter(CrowdMeasurement.camera_id == m.camera_id).order_by(CrowdMeasurement.ts.desc()).limit(120).all()]
    if len(hist) >= 30:
        mu, sd = statistics.mean(hist), statistics.pstdev(hist)
        if sd > 0 and m.count > mu + 3 * sd and m.count - mu >= 3:
            out.append(_push(db, m, "abnormal", f"Abnormal accumulation: {m.count} vs recent mean {mu:.1f} (σ={sd:.1f})."))
    return [a for a in out if a]


def utcnow():
    return datetime.now(timezone.utc)
