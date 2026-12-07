import json
import math
import threading
import time
import unittest
from contextlib import asynccontextmanager
from http.client import HTTPConnection

from simulocation.__main__ import AppServer
from simulocation.route import Route, coordinate
from simulocation.session import HEARTBEAT_TIMEOUT, BusyError, Session


class RouteTests(unittest.TestCase):
    def test_distance_variable_segments_and_finish(self):
        route = Route([[0, 0], [0, .0001], [0, .001]], 36, False)
        point, distance, laps, done = route.sample(5)
        self.assertAlmostEqual(point[0], 0)
        self.assertAlmostEqual(point[1], .00044966, places=7)
        self.assertEqual((distance, laps, done), (50, 0, False))
        self.assertEqual(route.sample(30), ((0, .001), route.length, 0, True))

    def test_antimeridian_and_loop_return(self):
        route = Route([[0, 179.999], [0, -179.999]], 36, True)
        half_segment = route.length / 4
        point, _, _, _ = route.sample(half_segment / 10)
        self.assertAlmostEqual(abs(point[1]), 180)
        point, distance, laps, done = route.sample((route.length + half_segment) / 10)
        self.assertAlmostEqual(abs(point[1]), 180)
        self.assertAlmostEqual(distance, half_segment)
        self.assertEqual((laps, done), (1, False))

    def test_rejects_invalid_routes(self):
        for points, speed in (([[0, 0], [0, 0]], 10), ([[0, 0], [0, 180]], 10),
                              ([[0, 0], [91, 0]], 10), ([[0, 0], [1, 0]], math.nan)):
            with self.subTest(points=points, speed=speed), self.assertRaises(ValueError):
                Route(points, speed, True)
        with self.assertRaises(ValueError):
            coordinate([True, 3])


class MemoryDevice:
    def __init__(self):
        self.writes = []
        self.clears = 0
        self.fail_restore = False

    @asynccontextmanager
    async def channel(self, _serial):
        yield self

    async def set(self, latitude, longitude):
        self.writes.append((latitude, longitude))

    async def clear(self):
        if self.fail_restore:
            raise OSError("Disconnected")
        self.clears += 1


class SessionTests(unittest.TestCase):
    def setUp(self):
        self.device = MemoryDevice()
        self.session = Session(connect=self.device.channel, preview=self.device.channel)
        self.addCleanup(self.session.shutdown)

    def wait_phase(self, phase):
        end = time.monotonic() + 3
        while time.monotonic() < end:
            if self.session.snapshot()["phase"] == phase:
                return
            time.sleep(.02)
        self.fail(f"Expected {phase}, got {self.session.snapshot()}")

    def test_pause_resume_and_stop_share_one_session(self):
        request = {"target": "preview", "mode": "route", "points": [[0, 0], [0, .001]],
                   "speed": 36, "loop": False}
        self.session.start(request)
        self.wait_phase("playing")
        with self.assertRaises(BusyError):
            self.session.start(request)
        self.session.action("pause")
        self.wait_phase("paused")
        self.session.action("resume")
        self.wait_phase("playing")
        self.session.action("stop")
        self.wait_phase("idle")
        self.assertEqual(self.device.writes[0], (0, 0))
        self.assertEqual(self.device.clears, 1)

    def test_lost_browser_restores_device(self):
        self.session.start({"target": "device", "device": "test-id", "mode": "point", "point": [5, 9]})
        self.wait_phase("playing")
        with self.session.lock:
            self.session.heartbeat -= HEARTBEAT_TIMEOUT + 1
        self.wait_phase("idle")
        self.assertIsNone(self.session.snapshot()["recoveryDevice"])
        self.assertEqual(self.device.clears, 1)

    def test_failed_clear_retains_recovery_device(self):
        self.device.fail_restore = True
        self.session.start({"target": "device", "device": "original-id", "mode": "point", "point": [5, 9]})
        self.wait_phase("playing")
        with self.assertLogs("simulocation.session", level="ERROR"):
            self.session.action("stop")
            self.wait_phase("error")
        self.assertEqual(self.session.snapshot()["recoveryDevice"], "original-id")
        self.device.fail_restore = False
        self.session.restore(None)
        self.wait_phase("idle")
        self.assertIsNone(self.session.snapshot()["recoveryDevice"])


class LocalServerTests(unittest.TestCase):
    def test_api_requires_local_host_token_and_origin(self):
        with AppServer(0) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            self.addCleanup(thread.join)
            self.addCleanup(server.shutdown)

            def request(method, path, **headers):
                connection = HTTPConnection(server.host, timeout=4)
                try:
                    body = json.dumps({"target": "preview", "mode": "point", "point": [22, 114]})
                    connection.request(method, path, body if method == "POST" else None, headers)
                    response = connection.getresponse()
                    return response.status, response.read()
                finally:
                    connection.close()

            token_header = {"X-Simulocation-Token": server.token}
            self.assertEqual(request("GET", "/api/session")[0], 403)
            self.assertEqual(request("GET", "/api/session", Host="wrong.local", **token_header)[0], 403)
            self.assertEqual(request("GET", "/api/session", **token_header)[0], 200)
            self.assertIn(server.token.encode(), request("GET", "/")[1])
            self.assertEqual(request("GET", "/earth/blue-marble.webp")[0], 200)
            self.assertEqual(request("GET", "/%2e%2e/route.py")[0], 404)
            header = {**token_header, "Content-Type": "application/json"}
            self.assertEqual(request("POST", "/api/start", Origin="https://example.org", **header)[0], 403)
            self.assertEqual(request("POST", "/api/start", Origin=server.origin, **header)[0], 200)
            server.session.shutdown()
            server.shutdown()


if __name__ == "__main__":
    unittest.main()
