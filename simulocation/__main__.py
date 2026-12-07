"""Serve the Simulocation GUI only on the local computer."""

import argparse
import asyncio
import hmac
import json
import logging
import mimetypes
import secrets
import signal
import sys
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

from . import device
from .session import BusyError, Session

WEB_ROOT = Path(__file__).resolve().parent / "web"
MAX_BODY = 256 * 1024
CSP = (
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob: https://tiles.openfreemap.org; worker-src 'self'; "
    "connect-src 'self' https://tiles.openfreemap.org; font-src 'self'; "
    "base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
)


class AppServer(ThreadingHTTPServer):
    def __init__(self, port):
        super().__init__(("127.0.0.1", port), Handler)
        self.host = f"127.0.0.1:{self.server_port}"
        self.origin = f"http://{self.host}"
        self.token = secrets.token_urlsafe(32)
        self.session = Session()


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(8)

    def log_message(self, _format, *args):
        pass

    def respond(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def json(self, status, payload):
        self.respond(status, json.dumps(payload, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    @property
    def path_only(self):
        return urlsplit(self.path).path

    def permitted(self, api=False):
        allowed = self.headers.get("Host") == self.server.host
        if api:
            token = self.headers.get("X-Simulocation-Token", "").encode()
            allowed = allowed and hmac.compare_digest(token, self.server.token.encode())
        if self.command == "POST":
            allowed = allowed and self.headers.get("Origin") == self.server.origin
        if not allowed:
            self.json(HTTPStatus.FORBIDDEN, {"error": "请从 Simulocation 的本地窗口访问。"})
        return allowed

    def do_GET(self):
        route = self.path_only
        if not self.permitted(api=route.startswith("/api/")):
            return
        if route == "/api/session":
            self.json(200, self.server.session.snapshot(heartbeat=True))
        elif route == "/api/devices":
            try:
                devices = asyncio.run(device.scan())
                self.json(200, {"devices": devices})
            except device.DeviceError as exc:
                self.json(503, {"error": str(exc)})
        elif route.startswith("/api/"):
            self.json(404, {"error": "找不到该操作。"})
        else:
            self.asset(route)

    def asset(self, route):
        relative = "index.html" if route == "/" else unquote(route).lstrip("/")
        try:
            path = (WEB_ROOT / relative).resolve()
        except (OSError, ValueError):
            self.json(404, {"error": "找不到该文件。"})
            return
        if WEB_ROOT not in path.parents or not path.is_file():
            self.json(404, {"error": "找不到该文件。"})
            return
        body = path.read_bytes()
        if relative == "index.html":
            body = body.replace(b"__SESSION_TOKEN__", self.server.token.encode())
        content_type = mimetypes.guess_type(path)[0] or "application/octet-stream"
        if path.suffix == ".js":
            content_type = "text/javascript"
        if path.suffix in {".css", ".html", ".js"}:
            content_type += "; charset=utf-8"
        self.respond(200, body, content_type)

    def json_body(self):
        if self.headers.get_content_type() != "application/json":
            raise ValueError("请求需要 JSON。")
        size = int(self.headers.get("Content-Length", "0"))
        if not 0 < size <= MAX_BODY:
            raise ValueError("请求为空或过大。")
        payload = json.loads(self.rfile.read(size))
        if not isinstance(payload, dict):
            raise ValueError("请求内容无效。")
        return payload

    def do_POST(self):
        if not self.permitted(api=True):
            return
        session = self.server.session
        route = self.path_only
        try:
            data = self.json_body()
            if route == "/api/start":
                session.start(data)
            elif route == "/api/restore":
                session.restore(data.get("device"))
            elif route in {"/api/pause", "/api/resume", "/api/stop"}:
                session.action(route.split("/")[-1])
            elif route == "/api/reveal":
                asyncio.run(asyncio.wait_for(device.reveal(data.get("device")), 25))
            else:
                self.json(404, {"error": "找不到该操作。"})
                return
            self.json(200, session.snapshot())
        except BusyError as exc:
            self.json(409, {"error": str(exc)})
        except (UnicodeError, json.JSONDecodeError, OverflowError, RecursionError):
            self.json(400, {"error": "请求内容无效。"})
        except (ValueError, device.DeviceError) as exc:
            self.json(400, {"error": str(exc)})
        except (OSError, asyncio.TimeoutError, device.PyMobileDevice3Exception):
            self.json(503, {"error": "设备暂不可用。请解锁设备并检查 USB 连接。"})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--no-browser", action="store_true", help="Print the local URL without opening it.")
    parser.add_argument("--port", type=int, default=0, help="Local port (default: a free port).")
    options = parser.parse_args()
    if not 0 <= options.port <= 65535:
        parser.error("--port must be between 0 and 65535")
    logging.basicConfig(level=logging.WARNING, format="%(message)s")

    def terminate(_signum, _frame):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, terminate)
    if hasattr(signal, "SIGHUP"):
        signal.signal(signal.SIGHUP, terminate)
    try:
        with AppServer(options.port) as server:
            print(f"Simulocation · {server.origin}", flush=True)
            print("按 Ctrl+C 退出。", flush=True)
            try:
                if not options.no_browser:
                    webbrowser.open(server.origin)
                server.serve_forever()
            except KeyboardInterrupt:
                pass
            finally:
                server.session.shutdown()
    except OSError as exc:
        print(f"无法启动 Simulocation：{exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
