from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from .database import get_db
from .models import ActivityLog, User
from .security import decode_token

oauth2 = OAuth2PasswordBearer(tokenUrl="/api/auth/token")


def current_user(token: str = Depends(oauth2), db: Session = Depends(get_db)) -> User:
    try:
        payload = decode_token(token)
    except Exception:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token", headers={"WWW-Authenticate": "Bearer"})
    user = db.query(User).filter(User.username == payload.get("sub"), User.active.is_(True)).first()
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User not found or disabled")
    return user


def require(*roles: str):
    """Role-based access control dependency, e.g. Depends(require('admin'))."""
    def dep(user: User = Depends(current_user)) -> User:
        if user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Role '{user.role}' not permitted")
        return user
    return dep


def audit(db: Session, user: str, action: str, detail: str = "", request: Request | None = None):
    db.add(ActivityLog(username=user, action=action, detail=detail, ip=(request.client.host if request and request.client else "")))
    db.commit()
