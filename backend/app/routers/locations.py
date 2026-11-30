from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import audit, current_user, require
from ..models import CrowdMeasurement, Location, User
from ..risk import classify
from ..schemas import LocationIn, LocationOut

router = APIRouter(prefix="/api/locations", tags=["locations"])


def visible(db: Session, user: User):
    q = db.query(Location)
    if user.role == "officer" and user.assigned_locations:
        q = q.filter(Location.id.in_(user.assigned_locations))
    return q


@router.get("", response_model=list[LocationOut])
def list_locations(db: Session = Depends(get_db), user=Depends(current_user)):
    return visible(db, user).all()


@router.post("", response_model=LocationOut, status_code=201)
def create(body: LocationIn, request: Request, db: Session = Depends(get_db), admin=Depends(require("admin"))):
    loc = Location(**body.model_dump()); db.add(loc); db.commit(); audit(db, admin.username, "location-create", body.code, request); return loc


@router.put("/{loc_id}", response_model=LocationOut)
def update(loc_id: int, body: LocationIn, request: Request, db: Session = Depends(get_db), admin=Depends(require("admin"))):
    loc = db.get(Location, loc_id)
    if not loc:
        raise HTTPException(404)
    for k, v in body.model_dump().items():
        setattr(loc, k, v)
    db.commit(); audit(db, admin.username, "location-update", body.code, request); return loc


@router.delete("/{loc_id}", status_code=204)
def delete(loc_id: int, request: Request, db: Session = Depends(get_db), admin=Depends(require("admin"))):
    loc = db.get(Location, loc_id)
    if not loc:
        raise HTTPException(404)
    db.delete(loc); db.commit(); audit(db, admin.username, "location-delete", loc.code, request)


@router.get("/status/summary")
def summary(db: Session = Depends(get_db), user=Depends(current_user)):
    """Latest real measurement per camera aggregated per location (command-center view)."""
    out = []
    for loc in visible(db, user).all():
        count = cover = reporting = 0
        for cam in loc.cameras:
            m = db.query(CrowdMeasurement).filter(CrowdMeasurement.camera_id == cam.id, CrowdMeasurement.source != "simulated").order_by(CrowdMeasurement.ts.desc()).first()
            if m:
                count += m.count; cover += cam.coverage_m2; reporting += 1
        density = count / cover if cover else 0
        occ = count / max(1, loc.capacity * min(1, cover / max(1, loc.area_m2))) * 100 if cover else 0
        out.append({"location_id": loc.id, "code": loc.code, "name": loc.name, "count": count, "density": density, "occupancy_pct": occ, "risk": classify(occ, density) if reporting else None, "cameras": len(loc.cameras), "reporting": reporting})
    return out
