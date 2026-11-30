# SMART CROWD AI – Python backend

FastAPI + OpenCV + Ultralytics **YOLOv8** + **ByteTrack** + SQLAlchemy (SQLite / PostgreSQL) + WebSocket + JWT/RBAC + Fernet-encrypted camera credentials.

## What it does
- **Multi-camera RTSP / IP CCTV workers** (`app/streams.py`): one thread per camera, OpenCV capture → YOLOv8 person detection (class 0 only, *no facial recognition*) → ByteTrack IDs → region-grid counts → density / occupancy / risk → DB + WebSocket broadcast. Auto-reconnect, camera online/offline status and *camera disconnected* alerts.
- **Annotated MJPEG** per stream (`/api/streams/{id}/mjpeg`) with boxes, confidences, track IDs, grid and heatmap.
- **Alerts** (`app/risk.py`): density limit, approaching capacity, rapid increase, critical congestion, camera disconnected, abnormal accumulation – each with a recommended action.
- **Server-side video processing** (`POST /api/video/process`) – file is deleted afterwards unless `VIDEO_RETENTION=keep`.
- **Prediction** (`ml/train_forecast.py`): LSTM and GRU (PyTorch) + Random-Forest and persistence baselines, evaluated on a chronological holdout (MAE/RMSE per 5/10/15-min horizon). No accuracy is claimed in advance.
- **CSRNet / MCNN** architectures (`ml/density_models.py`) for very dense crowds – *no pretrained weights are bundled*; train them on ShanghaiTech / UCF-QNRF or load your own weights. `scripts/eval_counting.py` exports predictions in the CSV format accepted by the web app's Research page.

## Database tables
`users, locations, cameras, camera_streams, crowd_measurements, regional_density, prediction_history, alerts, camera_status, activity_logs` (see `app/models.py`). Created automatically on start-up; admin user + 10 example locations are seeded.

## Install & run (local)
```bash
cd backend
python -m venv .venv && source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu   # or the CUDA build
pip install -r requirements.txt                          # API-only: pip install -r requirements-light.txt
cp .env.example .env                                     # set JWT_SECRET, FERNET_KEY, CORS_ORIGINS
uvicorn app.main:app --host 0.0.0.0 --port 8000
```
Open http://localhost:8000/docs for the interactive API. `yolov8n.pt` downloads automatically on first use (or set `YOLO_MODEL` to `yolov8s.pt`, a custom-trained model, etc.).

### PostgreSQL
`docker compose up -d` (Postgres + API) or set `DATABASE_URL=postgresql+psycopg2://user:pass@host:5432/smartcrowd`.

## Connect the web app
In the web app → **Settings → Python backend**: enter the backend URL, username/password → *Test & log in* → *Connect WebSocket*. Register IP/RTSP cameras from **Camera Management → Register on backend** (credentials go straight to the backend and are stored Fernet-encrypted). Then add an **IP/RTSP** tile on **Live Monitoring** and press Start.
> A frontend served over HTTPS (Vercel) can only call an HTTPS/WSS backend (or `localhost`). Put the API behind HTTPS (Caddy/Nginx/Cloudflare Tunnel) and add the site to `CORS_ORIGINS`.

## Key endpoints
| Method | Path | Role |
|---|---|---|
| POST | `/api/auth/token` (form: username, password) | – |
| GET | `/api/health`, `/api/model/info` | – |
| GET/POST/PUT/DELETE | `/api/locations` | read: all · write: admin |
| GET | `/api/locations/status/summary` | all (officers: assigned only) |
| GET/POST/DELETE | `/api/cameras` | read: all · write: admin |
| POST | `/api/streams/{id}/start` · `/stop` | admin, officer |
| GET | `/api/streams/{id}/mjpeg?token=` | admin, officer |
| GET | `/api/measurements`, `/api/predictions` | all |
| GET/PATCH | `/api/alerts` | admin, officer |
| POST | `/api/video/process` (multipart) | admin, officer |
| GET | `/api/reports/measurements.csv` | all |
| GET/POST/DELETE | `/api/users`, `/api/users/activity-logs` | admin |
| WS | `/ws/live?token=` – `measurement`, `alert`, `camera_status` messages | any valid JWT |

## Tests
```bash
pytest -q                                                   # API, RBAC, credential encryption, alerts, WebSocket
python scripts/run_video.py --video ../public/samples/pedestrians-opencv-vtest.webm --out annotated.mp4   # real YOLOv8+ByteTrack
uvicorn app.main:app --port 8000 &  python scripts/smoke_live.py --stream ../public/samples/pedestrians-opencv-vtest.webm   # worker + WS + MJPEG
python -m ml.train_forecast --location LOC-001 --epochs 40  # needs ≥ ~70 minutes of real measurements
```

## Deploy
- **Docker**: `docker build -t smart-crowd-api . && docker run -p 8000:8000 --env-file .env smart-crowd-api`
- GPU server: install the CUDA PyTorch build and set `YOLO_DEVICE=0`.
- Serverless platforms (e.g. Vercel functions) are not suitable for long-running RTSP workers – use a VM, on-prem edge box (e.g. Jetson) or a container service.

## Security notes
JWT (HS256) auth with role checks on every route · bcrypt password hashes · camera usernames/passwords encrypted with Fernet and **never returned by the API** (URLs are stored without credentials) · audit log of logins and actions · configurable video and measurement retention · no face recognition or biometric processing.
