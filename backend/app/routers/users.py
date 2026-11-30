from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import audit, require
from ..models import ActivityLog, User
from ..schemas import UserCreate, UserOut
from ..security import hash_password

router = APIRouter(prefix="/api/users", tags=["users"])


@router.get("", response_model=list[UserOut])
def list_users(db: Session = Depends(get_db), _=Depends(require("admin"))):
    return db.query(User).all()


@router.post("", response_model=UserOut, status_code=201)
def create_user(body: UserCreate, request: Request, db: Session = Depends(get_db), admin=Depends(require("admin"))):
    if db.query(User).filter(User.username == body.username).first():
        raise HTTPException(409, "Username exists")
    u = User(username=body.username, full_name=body.full_name, email=body.email, role=body.role, assigned_locations=body.assigned_locations, password_hash=hash_password(body.password))
    db.add(u); db.commit(); audit(db, admin.username, "user-create", body.username, request)
    return u


@router.delete("/{user_id}", status_code=204)
def delete_user(user_id: int, request: Request, db: Session = Depends(get_db), admin=Depends(require("admin"))):
    u = db.get(User, user_id)
    if not u:
        raise HTTPException(404)
    if u.username == admin.username:
        raise HTTPException(400, "Cannot delete yourself")
    db.delete(u); db.commit(); audit(db, admin.username, "user-delete", u.username, request)


@router.get("/activity-logs")
def logs(limit: int = 200, db: Session = Depends(get_db), _=Depends(require("admin"))):
    return [{"ts": l.ts, "user": l.username, "action": l.action, "detail": l.detail, "ip": l.ip} for l in db.query(ActivityLog).order_by(ActivityLog.ts.desc()).limit(limit)]
