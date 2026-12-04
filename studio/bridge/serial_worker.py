"""Runs on the Raspberry Pi, on the standard input/output of the SSH bridge."""
import json
import queue
import re
import sys
import threading
import time

import serial
from serial.tools import list_ports

commands = queue.Queue(maxsize=4)


def event(**values):
    print(json.dumps(values, ensure_ascii=False), flush=True)


def receive_commands():
    for line in sys.stdin:
        commands.put(line.strip())
    commands.put(None)


def transact(port, command, timeout=2):
    port.write(command.encode("utf-8") + b"\n")
    port.flush()
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        line = port.readline().decode("utf-8", errors="replace").strip()
        if line and not (command == "STATUS TRACE" and line.startswith("PROGRAM OK status ")):
            event(log=line)
        if line.startswith("PROGRAM "):
            return line
    raise RuntimeError(f"El ESP32 no respondió a {command.split()[0]}.")


def parse_status(line):
    match = re.fullmatch(r"PROGRAM OK status (running|standalone|disarmed|mirror) 0x([0-9a-fA-F]{2}) ([0-9,]+)(?: trace ([0-9a-f]{8}) (-|[01]{1,128})((?: [0-9]{1,3}:[0-9]{1,10})*)((?: i[0-9]{1,3}:[0-9]{1,3})*))?", line)
    if not match:
        return None
    duty = [int(number) for number in match[3].split(",")]
    if len(duty) != 8 or any(value > 100 for value in duty):
        return None
    trace = None
    if match[4] and match[5] != "-":
        delays = dict(tuple(map(int, pair.split(":"))) for pair in match[6].split())
        if any(index >= len(match[5]) or not 1 <= remaining <= 0xffffffff
               for index, remaining in delays.items()):
            return None
        iterations = dict(tuple(map(int, pair[1:].split(":"))) for pair in match[7].split())
        if any(index >= len(match[5]) for index in iterations):
            return None
        trace = {"fingerprint": match[4], "signals": match[5], "delays": delays, "iterations": iterations}
    return {"inputs": int(match[2], 16), "outputs": duty, "device_running": match[1] in {"running", "standalone"},
            "standalone": match[1] == "standalone",
            "mirror": match[1] == "mirror", "trace": trace}


def monitor(port):
    threading.Thread(target=receive_commands, daemon=True).start()
    status_command = "STATUS TRACE"
    lines = transact(port, status_command)
    if lines == "PROGRAM ERR unknown_command":
        status_command = "STATUS"
        lines = transact(port, status_command)
    status = parse_status(lines)
    modern = status is not None
    if status is None:
        if lines != "PROGRAM ERR unknown_command":
            raise RuntimeError(lines)
        lines = transact(port, "INPUTS")
        match = re.fullmatch(r"PROGRAM OK inputs 0x([0-9a-fA-F]{2})", lines)
        if not match:
            raise RuntimeError("Este firmware no admite lectura serie de las entradas.")
        status = {"inputs": int(match[1], 16), "outputs": None}
    standalone = bool(status.get("standalone"))
    if status.get("device_running") and not standalone:
        raise RuntimeError("La placa ya está ejecutando un programa. Espera a que se detenga y reconecta.")
    mirror = bool(status.get("mirror"))
    detail = "Diagnóstico activo: cada entrada se copia a su salida." if mirror else "Conectado."
    if not modern:
        detail = "El firmware instalado reporta entradas. Las consignas de salida requieren STATUS."
    if standalone:
        detail = "Modo autónomo activo. El ESP32 ejecuta el programa guardado."
    event(state="running" if standalone else "monitoring" if mirror else "idle", **status, detail=detail)

    deadline = 0
    waiting = False
    running = False
    last_status = status
    samples = 1
    event(samples=samples)
    try:
        while True:
            try:
                command = commands.get(timeout=0.10)
            except queue.Empty:
                command = ""
            if command is None or command == "disconnect":
                return
            if command == "stop":
                waiting = False
                response = transact(port, "STOP")
                running = False
                standalone = False
                mirror = False
                event(state="idle" if response == "PROGRAM OK stopped" else "error",
                      detail=response, trace=None, standalone=False, device_running=False, outputs=[0] * 8 if response == "PROGRAM OK stopped" and modern else None)
                continue
            if command.startswith("PUT "):
                if running or standalone or waiting or mirror:
                    event(state="running" if running or standalone else "waiting" if waiting else "monitoring",
                          detail="La placa debe estar en reposo para grabar.")
                    continue
                response = transact(port, command, timeout=6)
                if response == "PROGRAM OK stored":
                    detail = ("Guardado en modo autónomo. Reinicia el ESP32 para que espere el primer pulso."
                              if command.startswith("PUT AUTO ") else
                              "Guardado en modo manual. Reinicia el ESP32 y pulsa Ejecutar en ESP32.")
                elif response == "PROGRAM ERR unsuitable_loop":
                    detail = "El modo autónomo requiere que las salidas dependan de un bucle disparado por una entrada."
                elif command.startswith("PUT AUTO ") and response.startswith("PROGRAM ERR json "):
                    detail = f"El ESP32 rechazó el guardado autónomo. Comprueba que tenga el firmware compatible. {response}"
                else:
                    detail = f"El ESP32 rechazó el programa: {response}"
                event(state="idle", detail=detail)
                continue
            if command == "wait" and not (running or waiting or mirror):
                waiting = True
                deadline = time.monotonic() + 300
                event(state="waiting", detail="Esperando IN 1, hasta 5 minutos.")
            if running or standalone:
                if modern:
                    # STATUS may first receive the asynchronous expiry log while draining UART.
                    observed = parse_status(transact(port, status_command))
                    if observed:
                        samples += 1
                        if observed != last_status:
                            event(**observed)
                            last_status = observed
                        event(samples=samples)
                        if standalone and not observed["standalone"]:
                            standalone = False
                            event(state="idle", detail="Modo autónomo detenido.")
                if running and time.monotonic() >= deadline:
                    response = transact(port, "STOP")
                    running = False
                    event(state="idle" if response == "PROGRAM OK stopped" else "error",
                          detail=response, trace=None, standalone=False, device_running=False, outputs=[0] * 8 if response == "PROGRAM OK stopped" and modern else None)
                continue
            if waiting and time.monotonic() >= deadline:
                waiting = False
                event(state="idle", detail="Terminó la espera sin ejecutar la placa.")
            response = transact(port, status_command if modern else "INPUTS")
            if modern:
                status = parse_status(response)
            else:
                match = re.fullmatch(r"PROGRAM OK inputs 0x([0-9a-fA-F]{2})", response)
                status = {"inputs": int(match[1], 16), "outputs": None} if match else None
            if status is None:
                raise RuntimeError(response)
            samples += 1
            if status["inputs"] != last_status["inputs"]:
                event(log=f"Cambio de entradas: 0x{last_status['inputs']:02x} → 0x{status['inputs']:02x}")
            if status != last_status:
                event(**status)
                last_status = status
            event(samples=samples)
            launch = "LOOP" if command == "loop" and not (waiting or mirror) else ""
            if waiting and status["inputs"] & 1:
                launch = "RUN"
            if launch:
                waiting = False
                # Stop on disconnect even when a command was sent but its reply was lost.
                running = True
                response = transact(port, launch)
                match = re.fullmatch(r"PROGRAM OK running ([0-9]+)", response)
                if not match:
                    if response.startswith("PROGRAM ERR "):
                        running = False
                        event(state="idle", detail=response)
                        continue
                    raise RuntimeError(response)
                deadline = time.monotonic() + int(match[1]) / 1000
                detail = ("Bucle habilitado: da un pulso a IN 1. STOP detiene la sesión."
                          if launch == "LOOP" else
                          f"Ejecución de banco: {match[1]} ms. Mantén IN 1 activa.")
                event(state="running", detail=detail)
    finally:
        if running or mirror:
            transact(port, "STOP")


def available_ports():
    return [{"path": port.device, "label": port.description} for port in sorted(list_ports.comports())
            if port.device.startswith(("/dev/cu.", "/dev/ttyUSB", "/dev/ttyACM", "/dev/ttyAMA", "/dev/ttyS"))]


if __name__ == "__main__":
    if sys.argv[1:] == ["--list"]:
        print(json.dumps(available_ports()))
        sys.exit()
    if len(sys.argv) != 2 or sys.argv[1] not in {port["path"] for port in available_ports()}:
        sys.exit("El puerto seleccionado ya no está disponible.")
    try:
        device = serial.Serial(port=None, baudrate=115200, timeout=0.15, write_timeout=2, exclusive=True)
        device.port = sys.argv[1]
        device.dtr = False
        device.rts = False
        with device:
            time.sleep(0.75)
            device.reset_input_buffer()
            monitor(device)
    except (OSError, RuntimeError, serial.SerialException) as error:
        event(state="error", detail=str(error), inputs=None, outputs=None)
