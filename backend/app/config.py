"""Configuration from environment variables (.env supported)."""
import os
from dotenv import load_dotenv

load_dotenv()


def _list(name: str, default: str) -> list[str]:
    return [x.strip() for x in os.getenv(name, default).split(",") if x.strip()]


class Settings:
    APP_NAME = "SMART CROWD AI Backend"
    DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./smart_crowd.db")  # PostgreSQL: postgresql+psycopg2://user:pass@host:5432/smartcrowd
    JWT_SECRET = os.getenv("JWT_SECRET", "change-me-in-production")
    JWT_ALG = "HS256"
    JWT_EXPIRE_MIN = int(os.getenv("JWT_EXPIRE_MIN", "480"))
    # Fernet key used to encrypt camera credentials at rest. Generate: python -c "from cryptography.fernet import Fernet;print(Fernet.generate_key().decode())"
    FERNET_KEY = os.getenv("FERNET_KEY", "")
    CORS_ORIGINS = _list("CORS_ORIGINS", "http://localhost:5173,http://localhost:4173,https://smart-crowd-ai.vercel.app")
    YOLO_MODEL = os.getenv("YOLO_MODEL", "yolov8n.pt")
    YOLO_CONF = float(os.getenv("YOLO_CONF", "0.35"))
    YOLO_IMGSZ = int(os.getenv("YOLO_IMGSZ", "640"))
    YOLO_DEVICE = os.getenv("YOLO_DEVICE", "cpu")  # "0" for first CUDA GPU
    TRACKER = os.getenv("TRACKER", "bytetrack.yaml")
    GRID_ROWS = int(os.getenv("GRID_ROWS", "3"))
    GRID_COLS = int(os.getenv("GRID_COLS", "4"))
    SAMPLE_EVERY_SEC = float(os.getenv("SAMPLE_EVERY_SEC", "2"))
    MAX_FPS = float(os.getenv("MAX_FPS", "10"))
    VIDEO_RETENTION = os.getenv("VIDEO_RETENTION", "delete")  # delete | keep
    UPLOAD_DIR = os.getenv("UPLOAD_DIR", "./data/uploads")
    MEASUREMENT_RETENTION_DAYS = int(os.getenv("MEASUREMENT_RETENTION_DAYS", "30"))
    ADMIN_USERNAME = os.getenv("ADMIN_USERNAME", "admin")
    ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "Admin@123")
    # Risk thresholds (occupancy %, density people/m²)
    OCC = (float(os.getenv("OCC_YELLOW", "50")), float(os.getenv("OCC_ORANGE", "75")), float(os.getenv("OCC_RED", "90")))
    DEN = (float(os.getenv("DEN_YELLOW", "2")), float(os.getenv("DEN_ORANGE", "3.5")), float(os.getenv("DEN_RED", "5")))
    DISABLE_STREAM_WORKERS = os.getenv("DISABLE_STREAM_WORKERS", "0") == "1"


settings = Settings()
