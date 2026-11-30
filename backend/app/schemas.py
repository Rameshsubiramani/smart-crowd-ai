from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=8)
    full_name: str = ""
    email: str = ""
    role: str = Field(default="viewer", pattern="^(admin|officer|viewer)$")
    assigned_locations: list[int] = []


class UserOut(ORM):
    id: int
    username: str
    full_name: str
    email: str
    role: str
    assigned_locations: list
    active: bool


class LocationIn(BaseModel):
    code: str
    name: str
    category: str = ""
    address: str = ""
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    capacity: int = Field(gt=0)
    area_m2: float = Field(gt=0)


class LocationOut(ORM, LocationIn):
    id: int


class CameraIn(BaseModel):
    name: str
    location_id: int | None = None
    location_code: str | None = None
    kind: str = "rtsp"
    stream_url: str | None = None
    username: str | None = None   # write-only – encrypted, never returned
    password: str | None = None   # write-only – encrypted, never returned
    coverage_m2: float = 100


class CameraOut(ORM):
    id: int
    location_id: int
    name: str
    kind: str
    coverage_m2: float
    enabled: bool
    stream_url: str | None = None
    has_credentials: bool = False
    status: str = "stopped"


class MeasurementOut(ORM):
    id: int
    ts: datetime
    location_id: int
    camera_id: int
    count: int
    density: float
    occupancy_pct: float
    risk: str
    fps: float
    source: str


class AlertOut(ORM):
    id: int
    ts: datetime
    location_id: int
    camera_id: int | None
    type: str
    count: int
    risk: str
    description: str
    recommended_action: str
    status: str
    handled_by: str | None
    note: str | None


class AlertUpdate(BaseModel):
    status: str = Field(pattern="^(acknowledged|resolved)$")
    note: str | None = None
