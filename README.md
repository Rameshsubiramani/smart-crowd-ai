# SMART CROWD AI
**An Intelligent Multi-Area Crowd Management and Density Prediction System Using Deep Learning and Real-Time Video Analytics**
*Intelligent Vision. Safer Crowds.*

Live demo: https://smart-crowd-ai.vercel.app

Smart City Command Center for monitoring many locations and cameras at once: real deep-learning person detection, tracking, region density and heatmaps, Leaflet map, LSTM/GRU congestion prediction, intelligent alerts, verified crowd diversion, reports (CSV/PDF), research evaluation and role-based access.

## Demo accounts
| Role | Username | Password |
|---|---|---|
| Administrator | `admin` | `Admin@123` |
| Security Officer (Temple zone: LOC-001..003) | `officer` | `Officer@123` |
| Viewer | `viewer` | `Viewer@123` |

## What is real vs simulated
| Feature | Status |
|---|---|
| Webcam / mobile camera access (MediaDevices), start/stop/switch/add/remove, multiple tiles | **Real** |
| Person detection on live camera, uploaded video and images | **Real** – TensorFlow.js COCO-SSD (person class only) in the browser |
| Bounding boxes, confidence, track IDs, FPS, region counts, live heatmap | **Real** (browser tracker is a lightweight ByteTrack-style IoU tracker; full ByteTrack runs in the backend) |
| YOLOv8 + ByteTrack, RTSP/IP CCTV, MJPEG, PostgreSQL, JWT, Fernet | **Real** in the Python backend (`/backend`) – run it separately and connect from Settings |
| LSTM / GRU / Random-Forest prediction (5/10/15 min) | **Real** training in the browser on stored history; MAE/RMSE computed on a holdout |
| Research metrics (P/R/F1/mAP@50, MAE/MSE/RMSE) | **Computed only from data you upload** – nothing pre-filled |
| Demo mode feeds, counts, alerts, history | **SIMULATED** – tagged everywhere and never mixed with real measurements |
| Officer notifications | In-app only (no SMS/radio gateway connected) |

## Pages (16)
Login · Command Center dashboard · Multi-Location Management · Camera Management · Live Camera Monitoring · Video Upload & Processing · AI Human Detection · Crowd Density Heatmap · Multi-Area Monitoring Map · Congestion Prediction · Intelligent Alert Management · Crowd Diversion Recommendations · Analytics & Reports · Research Model Evaluation · User Management · Application Settings

## Cameras in the browser-only deployment
- **Laptop / USB webcam** – Live Monitoring → Start Camera (MediaDevices API, HTTPS).
- **Mobile camera on the phone itself** – open the site on the phone, Live Monitoring → device “Mobile rear camera” (`facingMode: environment`, `playsinline` + `muted` video for iPhone Safari).
- **Phone as a camera for the computer dashboard** – Live Monitoring → *Add Phone Camera (QR)*, scan the QR code on the phone, tap *Start camera*. Video goes peer-to-peer (WebRTC, PeerJS public signalling broker + Google STUN) and is analysed on the computer. Most reliable with both devices on the same Wi-Fi or the phone's hotspot; no TURN relay is configured, so some carrier/CGNAT networks can block it (the UI reports this instead of showing a black tile).
- **HTTPS IP cameras** (MJPEG, JPEG snapshot, MP4/WebM) – *Open directly in browser* on an IP tile. AI counting runs when the camera sends CORS headers; otherwise it is view-only.
- **RTSP and plain-HTTP LAN cameras** – browsers cannot open RTSP, and an HTTPS page cannot load `http://` LAN URLs (mixed content). These need the FastAPI backend (`backend/`), which also keeps camera credentials (Fernet-encrypted) – the browser never stores them.

## Tech stack
Frontend: React 19 + TypeScript + Vite + Tailwind CSS 4 + Recharts + Leaflet + HTML5 Video + Canvas + WebSocket + TensorFlow.js (COCO-SSD, LSTM/GRU) + jsPDF. Data is stored in the browser (localStorage + IndexedDB).
Backend: Python, FastAPI, OpenCV, PyTorch, Ultralytics YOLOv8, ByteTrack, SQLAlchemy (SQLite / PostgreSQL), WebSocket – see [backend/README.md](backend/README.md).

## Run the frontend locally
```bash
npm install
npm run dev          # http://localhost:5173
npm run build && npm run preview
```
Camera access needs `https://` or `localhost`.

## Tests
`node tests/e2e-fixes.mjs [url]` – regression tests for phone pairing, direct IP view, browser-only fallbacks, auto demo history, map focus (screenshots in `/workspace/smart-crowd-release/screens-fix`).

```bash
npm run build
npx vite preview --port 4300 &
node tests/e2e.mjs http://localhost:4300/            # 60+ checks: every page, live detection with a fake camera, video, map, prediction, alerts, diversion, CSV/PDF, research, RBAC
node tests/backend-integration.mjs http://localhost:4300/ $PWD/public/samples/pedestrians-opencv-vtest.webm   # needs backend on :8000
cd backend && pytest -q
```
The fake camera feed for the e2e test is generated from OpenCV's `vtest.avi` (see `tests/fixtures/README.md`).

## Deploy
Frontend: Vercel (static Vite build, `vercel.json` sets security headers and camera permission policy). Backend: Docker / VM / edge device (see backend README).

## Privacy & safety
No facial recognition · frames are processed on-device in the browser · uploaded videos never leave the device · only aggregate counts are stored · explicit camera consent + always-visible camera indicator · configurable retention · access logging · diversion uses only administrator-verified routes and never directs people automatically.

Sample video: OpenCV `samples/data/vtest.avi` (pedestrians), re-encoded to WebM.
