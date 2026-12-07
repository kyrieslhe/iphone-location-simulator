"""Own one playback session and its location channel until restoration."""

import asyncio
import logging
import threading
import time
from contextlib import AsyncExitStack

from . import device
from .route import Route, coordinate

LOGGER = logging.getLogger(__name__)
ACTIVE = {"connecting", "playing", "paused", "finished", "stopping", "restoring"}
HEARTBEAT_TIMEOUT = 45


class BusyError(ValueError):
    pass


class Session:
    def __init__(self, connect=device.location_channel, preview=device.preview_channel):
        self.connect = connect
        self.preview = preview
        self.lock = threading.Lock()
        self.stop = threading.Event()
        self.pause = threading.Event()
        self.worker = None
        self.heartbeat = time.monotonic()
        self.state = {"phase": "idle"}
        self.recovery_device = None

    def snapshot(self, heartbeat=False):
        with self.lock:
            if heartbeat:
                self.heartbeat = time.monotonic()
            return {**self.state, "recoveryDevice": self.recovery_device}

    def update(self, **changes):
        with self.lock:
            if self.state["phase"] == "stopping" and changes.get("phase") in {"playing", "paused", "finished"}:
                changes.pop("phase")
            self.state.update(changes)

    def start(self, request):
        target = request.get("target")
        if target not in ("preview", "device"):
            raise ValueError("请选择预览或 USB 设备。")
        serial = request.get("device")
        if target == "device" and (not isinstance(serial, str) or not serial or len(serial) > 100):
            raise ValueError("请先选择 USB 设备。")
        mode = request.get("mode")
        if mode == "point":
            route = None
            position = coordinate(request.get("point"))
        elif mode == "route":
            route = Route(request.get("points"), request.get("speed"), request.get("loop"))
            position = route.points[0]
        else:
            raise ValueError("请选择定点或路线。")
        with self.lock:
            self.ensure_idle()
            if self.recovery_device and target == "device":
                raise BusyError("请先恢复上一台设备的真实定位。")
            self.stop.clear()
            self.pause.clear()
            self.heartbeat = time.monotonic()
            self.state = {
                "phase": "connecting", "target": target, "mode": mode, "position": position,
                "distance": 0, "length": route.length if route else 0, "laps": 0, "elapsed": 0,
            }
            channel = self.connect if target == "device" else self.preview
            self.launch(self.run, channel, serial, target, position, route)

    def ensure_idle(self):
        if self.state["phase"] in ACTIVE:
            raise BusyError("请先停止当前模拟。")

    def launch(self, operation, *args):
        self.worker = threading.Thread(target=self.run_async, args=(operation, *args), daemon=True)
        self.worker.start()

    def run_async(self, operation, *args):
        try:
            asyncio.run(operation(*args))
        except Exception as exc:
            LOGGER.exception("Location session failed")
            message = str(exc) if isinstance(exc, device.DeviceError) else "与设备通信失败。请检查连接和开发者模式，再重试。"
            if isinstance(exc, asyncio.TimeoutError):
                message = "连接或定位操作超时。请检查 USB 连接和设备上的信任提示。"
            self.update(phase="error", error=message)

    def action(self, action):
        with self.lock:
            phase = self.state["phase"]
            if action == "stop" and phase in ACTIVE - {"stopping", "restoring"}:
                self.state["phase"] = "stopping"
                self.stop.set()
            elif action == "pause" and phase == "playing" and self.state["mode"] == "route":
                self.pause.set()
            elif action == "resume" and phase == "paused":
                self.pause.clear()
            elif action != "stop":
                raise BusyError("当前无法执行此操作。")

    async def run(self, channel, serial, target, position, route):
        async with AsyncExitStack() as stack:
            location = await asyncio.wait_for(stack.enter_async_context(channel(serial)), 35)
            if self.stop.is_set():
                self.update(phase="idle")
                return
            if target == "device":
                with self.lock:
                    self.recovery_device = serial
            try:
                await self.play(location, position, route)
            finally:
                await asyncio.wait_for(location.clear(), 6)
                if target == "device":
                    with self.lock:
                        self.recovery_device = None
        self.update(phase="idle", distance=0, elapsed=0, laps=0)

    async def play(self, location, position, route):
        await asyncio.wait_for(location.set(*position), 6)
        self.update(phase="playing")
        clock = time.monotonic()
        elapsed = 0.0
        done = False
        last_sent = clock
        while not self.stop.is_set():
            await asyncio.sleep(0.2)
            now = time.monotonic()
            with self.lock:
                heartbeat_overdue = now - self.heartbeat > HEARTBEAT_TIMEOUT
            if heartbeat_overdue or self.stop.is_set():
                break
            if route and not done:
                if self.pause.is_set():
                    self.update(phase="paused")
                else:
                    elapsed += now - clock
                    position, distance, laps, done = route.sample(elapsed)
                    if done or now - last_sent >= 0.5:
                        await asyncio.wait_for(location.set(*position), 6)
                        last_sent = now
                    self.update(phase="finished" if done else "playing", position=position,
                                distance=distance, elapsed=elapsed, laps=laps)
            # Fixed, paused and completed runs still update the live coordinate and detect USB loss.
            if now - last_sent >= 3:
                await asyncio.wait_for(location.set(*position), 6)
                last_sent = now
            clock = now

    def restore(self, serial):
        with self.lock:
            self.ensure_idle()
            serial = self.recovery_device or serial
            if not isinstance(serial, str) or not 1 <= len(serial) <= 100:
                raise ValueError("请选择要恢复的 USB 设备。")
            self.state = {"phase": "restoring", "target": "device"}
            self.launch(self.clear, serial)

    async def clear(self, serial):
        async with AsyncExitStack() as stack:
            location = await asyncio.wait_for(stack.enter_async_context(self.connect(serial)), 35)
            await asyncio.wait_for(location.clear(), 6)
        with self.lock:
            self.recovery_device = None
            self.state = {"phase": "idle"}

    def shutdown(self):
        self.stop.set()
        with self.lock:
            worker = self.worker
        if worker is not None:
            worker.join(timeout=48)
        if self.snapshot()["recoveryDevice"]:
            LOGGER.warning("定位未确认恢复。请重新连接设备后使用「恢复真实定位」。")
