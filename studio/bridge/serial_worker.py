"""Runs on the Raspberry Pi, on the standard input/output of the SSH bridge."""
import json
import queue
import re
import sys
import threading
import time

import serial

commands = queue.Queue(maxsize=4)


def event(**values):
    print(json.dumps(values, ensure_ascii=False), flush=True)


def receive_commands():
    for line in sys.stdin:
        commands.put(line.strip())
    commands.put(None)


def transact(port, command, timeout=2):
    port.write(command.encode("ascii") + b"\n")
    port.flush()
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        line = port.readline().decode("utf-8", errors="replace").strip()
        if line:
            event(log=line)
        if line.startswith("PROGRAM "):
            return line
    raise RuntimeError(f"El ESP32 no respondió a {command}.")


def parse_status(line):
    match = re.fullmatch(r"PROGRAM OK status (running|disarmed|mirror) 0x([0-9a-fA-F]{2}) ([0-9,]+)", line)
    if not match:
        return None
    duty = [int(number) for number in match[3].split(",")]
    if len(duty) != 8 or any(value > 100 for value in duty):
        return None
    return {"inputs": int(match[2], 16), "outputs": duty, "device_running": match[1] == "running",
            "mirror": match[1] == "mirror"}


def monitor(port):
    threading.Thread(target=receive_commands, daemon=True).start()
    lines = transact(port, "STATUS")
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
    if status.get("device_running"):
        raise RuntimeError("La placa ya está ejecutando un programa. Espera a que se detenga y reconecta.")
    mirror = bool(status.get("mirror"))
    detail = "Diagnóstico activo: cada entrada se copia a su salida." if mirror else "Conectado."
    if not modern:
        detail = "El firmware instalado reporta entradas. Las consignas de salida requieren STATUS."
    event(state="monitoring" if mirror else "idle", **status, detail=detail)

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
                mirror = False
                event(state="idle" if response == "PROGRAM OK stopped" else "error",
                      detail=response, outputs=[0] * 8 if response == "PROGRAM OK stopped" and modern else None)
                continue
            if command == "wait" and not (running or waiting or mirror):
                waiting = True
                deadline = time.monotonic() + 300
                event(state="waiting", detail="Esperando IN 1, hasta 5 minutos.")
            if running:
                if modern:
                    # STATUS may first receive the asynchronous expiry log while draining UART.
                    observed = parse_status(transact(port, "STATUS"))
                    if observed:
                        samples += 1
                        if observed != last_status:
                            event(**observed)
                            last_status = observed
                        event(samples=samples)
                if time.monotonic() >= deadline:
                    response = transact(port, "STOP")
                    running = False
                    event(state="idle" if response == "PROGRAM OK stopped" else "error",
                          detail=response, outputs=[0] * 8 if response == "PROGRAM OK stopped" and modern else None)
                continue
            if waiting and time.monotonic() >= deadline:
                waiting = False
                event(state="idle", detail="Terminó la espera sin ejecutar la placa.")
            response = transact(port, "STATUS" if modern else "INPUTS")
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


if __name__ == "__main__":
    try:
        device = serial.Serial(port=None, baudrate=115200, timeout=0.15, write_timeout=2, exclusive=True)
        device.port = "/dev/ttyUSB0"
        device.dtr = False
        device.rts = False
        with device:
            time.sleep(0.75)
            device.reset_input_buffer()
            monitor(device)
    except (OSError, RuntimeError, serial.SerialException) as error:
        event(state="error", detail=str(error), inputs=None, outputs=None)
