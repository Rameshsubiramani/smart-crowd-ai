from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import audit, current_user
from ..models import User
from ..schemas import UserOut
from ..security import create_token, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/token")
def token(request: Request, form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    u = db.query(User).filter(User.username == form.username, User.active.is_(True)).first()
    if not u or not verify_password(form.password, u.password_hash):
        audit(db, form.username, "login-failed", request=request)
        raise HTTPException(401, "Invalid username or password")
    audit(db, u.username, "login", f"role={u.role}", request)
    return {"access_token": create_token(u.username, u.role), "token_type": "bearer", "role": u.role}


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user
