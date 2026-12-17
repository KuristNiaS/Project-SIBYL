"""Loopback static server and same-origin local person library."""
import argparse
import json
import threading
import logging
import sqlite3
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import webbrowser

ROOT = Path(__file__).resolve().parent / "web"
DATABASE = ROOT.parent / "data" / "people.sqlite3"


class SibylServer(ThreadingHTTPServer):
    def __init__(self, port, database=DATABASE):
        self.database = database
        self._library = None
        self._init_lock = threading.Lock()
        super().__init__(("127.0.0.1", port), Handler)

    def library(self):
        with self._init_lock:
            if self._library is None:
                from people import People
                self._library = People(self.database)
            return self._library


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      ".wasm": "application/wasm", ".mjs": "text/javascript",
                      ".js": "text/javascript", ".mp4": "video/mp4"}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'")
        self.send_header("Cache-Control", "no-store" if self.path.startswith("/api/") else "no-cache")
        super().end_headers()

    def list_directory(self, path):
        self.send_error(403)

    def log_request(self, code='-', size='-'):
        if self.path != '/api/scan' or code != 200:
            super().log_request(code, size)

    def respond(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        host = self.headers.get('Host')
        if (host not in (f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}')
                or self.headers.get('Origin') != f'http://{host}'
                or self.headers.get('X-Sibyl') != 'local'
                or 'Transfer-Encoding' in self.headers):
            return self.respond(403, {'error':'Only local same-origin requests are allowed.'})
        try:
            length = int(self.headers.get('Content-Length', '-1'))
            if self.path == '/api/people':
                if not 0 < length <= 2048 or self.headers.get_content_type() != 'application/json':
                    raise ValueError('Invalid request.')
                payload = json.loads(self.rfile.read(length))
                if not isinstance(payload, dict):
                    raise ValueError('Invalid request.')
                result = self.server.library().manage(payload)
            elif self.path == '/api/scan':
                from people import FRAME_BYTES
                source = self.headers.get('X-Source', '')
                track = self.headers.get('X-Track', '')
                mode = self.headers.get('X-Mode', '')
                if (length != FRAME_BYTES or mode not in ('match','auto','enroll')
                        or not re.fullmatch('[a-f0-9-]{36}', source)
                        or not re.fullmatch('[a-f0-9-]{36}', track)
                        or self.headers.get_content_type() != 'application/octet-stream'):
                    raise ValueError('Invalid face sample.')
                pixels = self.rfile.read(length)
                if len(pixels) != length:
                    raise ValueError('Incomplete sample.')
                result = self.server.library().scan(pixels, source, track, mode)
            else:
                return self.respond(404, {'error':'Invalid path.'})
        except ImportError:
            return self.respond(503, {'error':'Install the packages in requirements.txt.'})
        except (json.JSONDecodeError, UnicodeError):
            return self.respond(400, {'error':'Invalid input.'})
        except ValueError as error:
            return self.respond(400, {'error':str(error)})
        except (sqlite3.Error, OSError):
            logging.exception('Profile database unavailable')
            return self.respond(503, {'error':'Cannot open the local database. Check storage and permissions.'})
        except Exception:
            logging.exception('Local matching failed')
            return self.respond(500, {'error':'Matching failed. Check OpenCV and the models.'})
        self.respond(200, result)

    def do_GET(self):
        if self.path not in ("/demo.mp4", "/av-demo.mp4"):
            return super().do_GET()
        # Allow the browser to seek without reloading the whole sample.
        with (ROOT / self.path[1:]).open("rb") as stream:
            size = stream.seek(0, 2)
            match = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
            start, end = 0, size - 1
            if match:
                start = int(match[1])
                end = min(int(match[2] or end), end)
                if start > end:
                    self.send_error(416)
                    return
            self.send_response(206 if match else 200)
            self.send_header("Content-Type", "video/mp4")
            self.send_header("Accept-Ranges", "bytes")
            if match:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            remaining = end - start + 1
            self.send_header("Content-Length", str(remaining))
            self.end_headers()
            stream.seek(start)
            try:
                while remaining:
                    chunk = stream.read(min(remaining, 65536))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
            except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
                pass


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    try:
        server = SibylServer(args.port)
    except OSError:
        server = SibylServer(0)
    with server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"SIBYL   {url}   (Ctrl+C to stop)", flush=True)
        if not args.no_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
