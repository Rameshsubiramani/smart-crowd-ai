"""WebSocket broadcast hub. Worker threads call publish(); messages are fanned out to all connected clients."""
import asyncio
import json

from fastapi import WebSocket


class Hub:
    def __init__(self):
        self.clients: set[WebSocket] = set()
        self.loop: asyncio.AbstractEventLoop | None = None

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.clients.add(ws)

    def disconnect(self, ws: WebSocket):
        self.clients.discard(ws)

    async def broadcast(self, msg: dict):
        data = json.dumps(msg, default=str)
        for ws in list(self.clients):
            try:
                await ws.send_text(data)
            except Exception:
                self.disconnect(ws)

    def publish(self, msg: dict):
        """Thread-safe publish from worker threads."""
        if self.loop and self.clients:
            asyncio.run_coroutine_threadsafe(self.broadcast(msg), self.loop)


hub = Hub()
