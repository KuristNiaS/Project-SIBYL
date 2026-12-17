"""Browser benchmark for V1 through V3 using the demo and a temporary local DB."""
import json
import os
from pathlib import Path
from queue import Queue
import shutil
import subprocess
import sys
import tempfile
import threading

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import server


class ProbeHandler(server.Handler):
    def log_request(self, code="-", size="-"):
        pass

    def do_GET(self):
        if self.path not in ("/", "/probe.js"):
            return super().do_GET()
        if self.path == "/":
            body = (server.ROOT / "index.html").read_bytes().replace(
                b"</body>", b'<script src="probe.js"></script></body>')
            mime = "text/html"
        else:
            body = Path(__file__).with_name("probe.js").read_bytes()
            mime = "text/javascript"
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path != "/benchmark":
            return super().do_POST()
        size = int(self.headers.get("Content-Length", "0"))
        if self.headers.get("Origin") != self.server.origin or not 0 < size < 10000:
            return self.send_error(403)
        result = json.loads(self.rfile.read(size))
        self.respond(200, {})
        self.server.results.put(result)


def main():
    chrome = os.getenv("CHROME") or shutil.which("google-chrome") or r"C:\Program Files\Google\Chrome\Application\chrome.exe"
    with tempfile.TemporaryDirectory(dir=ROOT, prefix=".benchmark-", ignore_cleanup_errors=True) as tmp:
        with server.SibylServer(0, Path(tmp)/"test.sqlite3") as http:
            http.RequestHandlerClass = ProbeHandler
            http.origin = f"http://127.0.0.1:{http.server_port}"
            http.results = Queue()
            threading.Thread(target=http.serve_forever, daemon=True).start()
            cmd = [chrome, "--headless=new", "--disable-background-networking", "--disable-sync",
                   "--no-first-run", "--no-default-browser-check", "--window-size=1366,768",
                   "--user-data-dir="+str(Path(tmp)/"profile"), http.origin]
            process = subprocess.Popen(cmd, env=dict(os.environ, TEMP=tmp, TMP=tmp),
                                       stderr=subprocess.DEVNULL)
            try:
                result = http.results.get(timeout=45)
                print(json.dumps(result, indent=2))
                if "error" in result:
                    raise SystemExit(1)
            finally:
                http.shutdown()
                process.terminate()
                process.wait(timeout=10)


if __name__ == "__main__":
    main()
