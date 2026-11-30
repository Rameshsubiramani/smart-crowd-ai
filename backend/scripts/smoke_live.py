"""Live smoke test against a running backend: login, register a 'stream' (a video file path or RTSP URL),
start the YOLOv8+ByteTrack worker, receive WebSocket measurements and read one MJPEG frame.
  python scripts/smoke_live.py --base http://localhost:8000 --stream ../public/samples/pedestrians-opencv-vtest.webm
"""
import argparse
import asyncio
import json
import os

import httpx
import websockets


async def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--base", default="http://localhost:8000"); ap.add_argument("--stream", required=True)
    ap.add_argument("--user", default="admin"); ap.add_argument("--password", default="Admin@123")
    a = ap.parse_args()
    stream = os.path.abspath(a.stream) if os.path.exists(a.stream) else a.stream
    async with httpx.AsyncClient(base_url=a.base, timeout=30) as c:
        tok = (await c.post("/api/auth/token", data={"username": a.user, "password": a.password})).json()["access_token"]
        h = {"Authorization": f"Bearer {tok}"}
        cam = (await c.post("/api/cameras", headers=h, json={"name": "Smoke test stream", "location_code": "LOC-001", "kind": "rtsp", "stream_url": stream, "coverage_m2": 120})).json()
        print("camera", cam)
        async with websockets.connect(a.base.replace("http", "ws") + f"/ws/live?token={tok}") as ws:
            print("ws", await ws.recv())
            print("start", (await c.post(f"/api/streams/{cam['id']}/start", headers=h)).json())
            got = 0
            while got < 3:
                m = json.loads(await asyncio.wait_for(ws.recv(), 120))
                if m["type"] == "measurement":
                    got += 1; print("measurement", {k: m[k] for k in ("camera_id", "count", "risk", "fps", "regions")})
        async with c.stream("GET", f"/api/streams/{cam['id']}/mjpeg", params={"token": tok}) as r:
            buf = b""
            async for chunk in r.aiter_bytes():
                buf += chunk
                if buf.count(b"\xff\xd9") >= 1:
                    break
            print("mjpeg bytes", len(buf), "content-type", r.headers.get("content-type"))
        print("stop", (await c.post(f"/api/streams/{cam['id']}/stop", headers=h)).json())
        print("summary", (await c.get("/api/locations/status/summary", headers=h)).json()[0])


asyncio.run(main())
