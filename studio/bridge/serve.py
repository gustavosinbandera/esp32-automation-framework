"""Trusted local bridge for Automation Studio. Listens on Mac loopback only."""
import base64
from collections import deque
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import re
import shlex
import sys
from pathlib import Path
import shutil
import subprocess
from threading import Lock, Thread

ROOT = Path(__file__).resolve().parent
PORT = 8766
ORIGIN = f"http://127.0.0.1:{PORT}"


def worker_command(machine, argument):
    if machine == "mac":
        return [sys.executable, str(ROOT / "serial_worker.py"), argument]
    if machine != "rpi":
        raise ValueError("Selecciona la Mac o la Raspberry.")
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
    remote_command += " " + shlex.quote(argument)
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

    def connect(self, machine, port):
        if not isinstance(port, str) or not re.fullmatch(r"/dev/[a-zA-Z0-9._-]{1,200}", port):
            raise ValueError("Selecciona un puerto serie disponible.")
        machine_name = {"mac": "Mac", "rpi": "Raspberry Pi"}.get(machine) if isinstance(machine, str) else None
        if not machine_name:
            raise ValueError("Selecciona la Mac o la Raspberry.")
        with self.lock:
            if self.process is not None:
                raise ValueError("Ya hay una conexión en curso.")
            self.log.clear()
            self.state = {"state": "connecting", "detail": f"Conectando a {machine_name} · {port}…",
                          "connection": {"machine": machine, "port": port},
                          "inputs": None, "outputs": None, "samples": 0}
            try:
                self.process = subprocess.Popen(worker_command(machine, port), stdin=subprocess.PIPE,
                                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                                text=True, bufsize=1)
            except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
                self.state.update(state="error", detail=str(error), connection=None)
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
            self.state.pop("connection", None)

    def action(self, action, body):
        if action == "connect":
            self.connect(body.get("machine"), body.get("port"))
            return
        with self.lock:
            if action not in {"wait", "loop", "stop", "disconnect", "store"}:
                raise ValueError("Acción desconocida.")
            if self.process is None:
                raise ValueError("Conecta la placa primero.")
            if action in {"wait", "loop", "store"} and self.state["state"] != "idle":
                raise ValueError("La placa debe estar conectada y en reposo.")
            command = action
            if action == "store":
                program = body.get("program")
                if not isinstance(program, dict) or program.get("board") != {"id": "gps_io_v1", "profile_version": 1}:
                    raise ValueError("Selecciona el perfil GPS IO v1 para grabar.")
                payload = json.dumps(program, ensure_ascii=False, separators=(",", ":"))
                if len(payload.encode("utf-8")) > 16 * 1024:
                    raise ValueError("El programa supera los 16 KiB.")
                standalone = body.get("standalone", False)
                if not isinstance(standalone, bool):
                    raise ValueError("Modo de arranque inválido.")
                command = ("PUT AUTO " if standalone else "PUT ") + payload
            self.process.stdin.write(command + "\n")
            self.process.stdin.flush()
            if action in {"wait", "loop"}:
                self.state.update(state="waiting", detail="Preparando la sesión de prueba…")
            if action == "store":
                self.state.update(state="storing", detail="Grabando programa en el ESP32…")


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
        elif self.path in {"/api/ports/mac", "/api/ports/rpi"}:
            try:
                output = subprocess.check_output(worker_command(self.path.rsplit("/", 1)[-1], "--list"),
                                                 stderr=subprocess.PIPE, timeout=12)
                self.result(200, {"ports": json.loads(output)})
            except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
                self.result(503, {"error": str(error)})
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
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 <= length <= 20 * 1024:
                raise ValueError("Solicitud demasiado grande.")
            body = json.loads(self.rfile.read(length)) if length else {}
            if not isinstance(body, dict):
                raise ValueError("Solicitud inválida.")
            bridge.action(self.path.removeprefix("/api/board/"), body)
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
