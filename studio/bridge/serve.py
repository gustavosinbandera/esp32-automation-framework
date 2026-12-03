"""Trusted local bridge for Automation Studio. Listens on Mac loopback only."""
import base64
from collections import deque
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import shutil
import subprocess
from threading import Lock, Thread

ROOT = Path(__file__).resolve().parent
PORT = 8766
ORIGIN = f"http://127.0.0.1:{PORT}"


def ssh_command():
    tailscale = shutil.which("tailscale") or "/Applications/Tailscale.app/Contents/MacOS/Tailscale"
    state = json.loads(subprocess.check_output([tailscale, "status", "--json"], timeout=5))
    peers = [peer for peer in state.get("Peer", {}).values()
             if peer.get("DNSName", "").rstrip(".").split(".")[0] == "gustavo-rpi" and peer.get("Online")]
    if len(peers) != 1:
        raise RuntimeError("No encuentro una Raspberry gustavo-rpi conectada a Tailscale.")
    # IPv6 Tailscale addresses contain colons. The existing SSH setup uses IPv4.
    local, remote = [
        next((ip for ip in item["TailscaleIPs"] if ":" not in ip), "")
        for item in (state["Self"], peers[0])
    ]
    if not local or not remote:
        raise RuntimeError("La Mac o la Raspberry no tienen una dirección IPv4 de Tailscale.")
    worker = base64.b64encode((ROOT / "serial_worker.py").read_bytes()).decode("ascii")
    remote_command = f"exec ~/.local/opt/esp-flash-venv/bin/python -u -c 'import base64; exec(base64.b64decode(\"{worker}\"))'"
    return ["ssh", "-b", local, "-i", str(Path.home() / ".ssh/id_ed25519_raspberry_mqtt"),
            "-o", "HostKeyAlias=gustavo-rpi.local", "-o", "StrictHostKeyChecking=yes",
            "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", f"gustavo@{remote}", remote_command]


class Bridge:
    def __init__(self):
        self.lock = Lock()
        self.process = None
        self.state = {"state": "disconnected", "detail": "Placa desconectada.", "inputs": None, "outputs": None, "samples": 0}
        self.log = deque(maxlen=100)

    def snapshot(self):
        with self.lock:
            return {**self.state, "log": list(self.log)}

    def connect(self):
        with self.lock:
            if self.process is not None:
                raise ValueError("Ya hay una conexión en curso.")
            self.log.clear()
            self.state = {"state": "connecting", "detail": "Conectando con el USB de la Raspberry…",
                          "inputs": None, "outputs": None, "samples": 0}
            try:
                self.process = subprocess.Popen(ssh_command(), stdin=subprocess.PIPE,
                                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                                text=True, bufsize=1)
            except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
                self.state.update(state="error", detail=str(error))
                raise
            Thread(target=self.receive, args=(self.process,), daemon=True).start()

    def receive(self, process):
        for line in process.stdout:
            line = line.strip()
            try:
                result = json.loads(line)
            except json.JSONDecodeError:
                result = {"log": line}
            with self.lock:
                if "log" in result:
                    text = result.pop("log")
                    if not self.log or self.log[-1] != text:
                        self.log.append(text)
                self.state.update(result)
        process.wait()
        with self.lock:
            if self.state["state"] != "error":
                self.state.update(state="disconnected", detail="Se cerró la conexión serie.",
                                  inputs=None, outputs=None, samples=0)
            self.process = None

    def action(self, action):
        if action == "connect":
            self.connect()
            return
        with self.lock:
            if action not in {"wait", "loop", "stop", "disconnect"}:
                raise ValueError("Acción desconocida.")
            if self.process is None:
                raise ValueError("Conecta la placa primero.")
            if action in {"wait", "loop"} and self.state["state"] != "idle":
                raise ValueError("La placa debe estar conectada y en reposo.")
            self.process.stdin.write(action + "\n")
            self.process.stdin.flush()
            if action in {"wait", "loop"}:
                self.state.update(state="waiting", detail="Preparando la sesión de prueba…")


bridge = Bridge()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT.parent / "dist"), **kwargs)

    def result(self, code, content):
        data = json.dumps(content, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.headers.get("Host") != f"127.0.0.1:{PORT}":
            self.result(403, {"error": "Usa la dirección local de Automation Studio."})
        elif self.path == "/api/board":
            self.result(200, bridge.snapshot())
        else:
            super().do_GET()

    def do_POST(self):
        if (self.headers.get("Host") != f"127.0.0.1:{PORT}" or
                self.headers.get("Origin") != ORIGIN or
                self.headers.get("X-Studio-Request") != "board"):
            self.result(403, {"error": "Esta operación solo está disponible desde la app local."})
            return
        if not self.path.startswith("/api/board/"):
            self.result(404, {"error": "Ruta desconocida."})
            return
        try:
            bridge.action(self.path.removeprefix("/api/board/"))
            self.result(200, bridge.snapshot())
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
            self.result(409, {"error": str(error)})

    def log_message(self, format, *args):
        if self.path != "/api/board":
            super().log_message(format, *args)


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", PORT), Handler) as http:
        print(f"Automation Studio: {ORIGIN}", flush=True)
        http.serve_forever()
