"""Loopback server for the offline reliability workbench."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import mimetypes
from pathlib import Path
from threading import Lock, Timer
import time
from urllib.parse import urlsplit
from uuid import uuid4
import webbrowser

import numpy as np

from engine import course, design, fault_tree, files, life, markov, report, systems


ROOT = Path(__file__).resolve().parent / "web"
VENDOR_TAGS = (
    ("vendor/katex/katex.min.css", '<link rel="stylesheet" href="/vendor/katex/katex.min.css">'),
    ("vendor/katex/katex.min.js", '<script src="/vendor/katex/katex.min.js"></script>'),
    ("vendor/echarts/echarts.min.js", '<script src="/vendor/echarts/echarts.min.js"></script>'),
)
ROUTES = {"metrics": life.indicators, "rbd": systems.rbd, "fta": fault_tree.fault_tree,
          "markov": markov.analyze, "fmea": design.fmea, "allocation": design.allocate,
          "prediction": design.predict, "preview": files.workbook, "import": files.data_import,
          "dataset": files.data_export, "report": report.export, "course": course.run}
ASYNC = {"fit": life.fit, "simulation": systems.simulate}


def plain(value):
    """Normalize SciPy results to strict JSON and tag unbounded results."""
    if isinstance(value, np.ndarray):
        return plain(value.tolist())
    if isinstance(value, np.generic):
        return plain(value.item())
    if isinstance(value, dict):
        return {str(k): plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [plain(v) for v in value]
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


class Cancelled(RuntimeError):
    pass


class Jobs:
    def __init__(self):
        self.entries = {}
        self.lock = Lock()
        self.pool = ThreadPoolExecutor(max_workers=2)

    def start(self, action, data):
        with self.lock:
            self.entries = {k: job for k, job in self.entries.items() if
                            job["state"] in ("queued", "running") or time.monotonic() - job["started"] < 1800}
            if sum(job["state"] in ("queued", "running") for job in self.entries.values()) >= 4:
                raise ValueError("当前计算队列已满，请取消或等待已有任务")
            if len(self.entries) >= 40:
                self.entries.pop(next(k for k, j in self.entries.items() if j["state"] not in ("queued", "running")))
            key = uuid4().hex
            self.entries[key] = {"id": key, "state": "queued", "progress": 0, "message": "等待计算",
                                 "started": time.monotonic(), "cancel": False}
        self.pool.submit(self.run, key, action, data)
        return self.get(key)

    def get(self, key):
        with self.lock:
            job = self.entries.get(key)
            if job is None:
                raise KeyError("计算任务已过期")
            return {k: v for k, v in job.items() if k not in ("started", "cancel")}

    def cancel(self, key):
        with self.lock:
            job = self.entries.get(key)
            if job is None:
                raise KeyError("计算任务已过期")
            job["cancel"] = True
        return self.get(key)

    def run(self, key, action, data):
        def progress(fraction, message):
            with self.lock:
                job = self.entries[key]
                if job["cancel"]:
                    raise Cancelled()
                job.update(state="running", progress=min(1, max(0, fraction)), message=message)
        try:
            progress(0, "开始计算")
            result = plain(ASYNC[action](data, progress))
            with self.lock:
                job = self.entries[key]
                if job["cancel"]:
                    raise Cancelled()
                job.update(state="done", progress=1, result=result)
        except Cancelled:
            with self.lock:
                self.entries[key].update(state="cancelled", message="计算已取消")
        except (ValueError, KeyError, TypeError, ArithmeticError) as error:
            with self.lock:
                self.entries[key].update(state="error", message=f"计算输入有误。{error}")
        except Exception as error:
            import traceback
            traceback.print_exc()
            with self.lock:
                self.entries[key].update(state="error", message=f"计算未完成：{error}")


JOBS = Jobs()


class Handler(BaseHTTPRequestHandler):
    def allowed(self):
        port = self.server.server_port
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        host = self.headers.get("Host")
        origin = self.headers.get("Origin")
        if host not in hosts or (origin and origin not in {f"http://{x}" for x in hosts}):
            self.respond({"error": "应用仅供本机页面访问"}, 403)
            return False
        return True

    def respond(self, body, code=200):
        if isinstance(body, tuple):
            payload, mime, filename = body
        else:
            payload = json.dumps(plain(body), ensure_ascii=False, allow_nan=False).encode("utf-8")
            mime, filename = "application/json; charset=utf-8", None
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        try:
            self.wfile.write(payload)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def do_GET(self):
        if not self.allowed():
            return
        path = urlsplit(self.path).path
        if path.startswith("/api/jobs/"):
            try:
                self.respond(JOBS.get(path.split("/")[-1]))
            except KeyError as error:
                self.respond({"error": error.args[0]}, 404)
            return
        if path == "/api/health":
            self.respond({"name": "Reliability Lab", "version": "1.0.0"})
            return
        relative = path.lstrip("/") or "index.html"
        asset = (ROOT / relative).resolve()
        if asset.is_file() and ROOT in asset.parents:
            mime = mimetypes.guess_type(asset)[0] or "application/octet-stream"
            if asset.suffix in (".js", ".mjs"):
                mime = "text/javascript; charset=utf-8"
            if asset == ROOT / "index.html":
                tags = "\n".join(tag for name, tag in VENDOR_TAGS if (ROOT / name).is_file())
                contents = asset.read_text("utf-8").replace("</head>", tags + "\n</head>").encode("utf-8")
            else:
                contents = asset.read_bytes()
            self.respond((contents, mime, None))
        else:
            self.respond({"error": "页面或资源不存在"}, 404)

    def do_POST(self):
        if not self.allowed():
            return
        path = urlsplit(self.path).path
        try:
            if not path.startswith("/api/"):
                self.respond({"error": "接口不存在"}, 404)
                return
            if path.startswith("/api/jobs/") and path.endswith("/cancel"):
                self.respond(JOBS.cancel(path.split("/")[-2]))
                return
            length = int(self.headers.get("Content-Length", 0))
            if not 1 <= length <= 18_000_000:
                raise ValueError("请求内容为空或超出 18 MB")
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict):
                raise ValueError("请求须为 JSON 对象")
            action = path.removeprefix("/api/")
            if action in ASYNC:
                self.respond(JOBS.start(action, data), 202)
            elif action in ROUTES:
                self.respond(ROUTES[action](data))
            else:
                self.respond({"error": "接口不存在"}, 404)
        except (ValueError, KeyError, TypeError, ArithmeticError) as error:
            self.respond({"error": str(error)}, 422)
        except Exception as error:
            import traceback
            traceback.print_exc()
            self.respond({"error": f"处理失败：{error}"}, 500)

    def log_message(self, format_string, *args):
        if len(args) > 1 and str(args[1]).startswith(("4", "5")):
            super().log_message(format_string, *args)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", default=8765, type=int)
    parser.add_argument("--open", action="store_true", help="Open the local browser")
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        url = f"http://127.0.0.1:{server.server_port}"
        print(f"Reliability Lab: {url}", flush=True)
        if args.open:
            Timer(.35, lambda: webbrowser.open(url)).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
