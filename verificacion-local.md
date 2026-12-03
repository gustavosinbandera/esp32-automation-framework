# Verificación P0 y P1

Fecha: 2 de diciembre de 2026. Commit verificado: `897ccb3ba3f174283b8084f33456912e46fdb83b`. El firmware original quedó sin cambios; `esp32-gps-core` se consultó solo en lectura.

## Pruebas en la Mac

- macOS arm64; AppleClang 21.0.0, CMake 4.4.5 y Ninja 1.13.2.
- Host C++17 con ASan y UBSan: **4/4 suites aprobadas**, ninguna fallida (`hal.profiles`, `hal.virtual`, `hal.rejections`, `hal.faults`).
- WASM: **4/4 suites aprobadas** con Emscripten 7.0.1 y Node 24.19.0 como emulador.
- ESP-IDF v5.5.6, commit `880a203ae603d08a94d06aa01e0d6761958e5e9e`: ambas variantes del firmware original compilaron correctamente.

| Variante | Máscara efectiva | Tamaño de aplicación | SHA-256 |
| --- | --- | ---: | --- |
| Digital | `0x00` | 163184 bytes | `deab21970f32a86d3c00fe9c444b275bc0b9e782e736113a3ce16cf186ac2a87` |
| PWM ocho canales | `0xFF` | 163200 bytes | `a0c1a61f33a25fc86dd15827ec5d79871fff4aee4653c330d55ce64ae40ca6ec` |

Los comandos reproducidos son los de `README.md`: `cmake -S . -B build-host -G Ninja -DAUTOMATION_SANITIZERS=ON`, `cmake --build build-host`, `ctest --test-dir build-host --output-on-failure`; la secuencia `emcmake cmake`, `cmake --build` y `ctest` para WASM; y los dos comandos `idf.py` de GPIO y PWM. El SDK se activó con Python 3.12 existente y `source /Users/gustavo/esp/esp-idf-v5.5.6/export.sh`.

Los resultados anteriores son observaciones de esta Mac. El `TEST_REPORT.md` del repositorio cita, por separado, la ejecución previa de GitHub Actions 46999700876; no es una ejecución nueva realizada aquí.

## Prueba de banco visual

Se usó una variante temporal de diagnóstico digital, no el firmware original, basada en el commit anterior; SHA-256 de la aplicación de diagnóstico `95302b0e756c787ea157e3c21bd287b163dd9805f1f389b1bab910a20934fee5`. El propietario supervisó los LEDs; estas observaciones no son mediciones eléctricas.

- En una placa, el propietario confirmó funcionamiento de las salidas **1, 3, 4, 5, 6 y 7**. La salida 2 no mostró respuesta; en una prueba posterior de esa placa el propietario informó un posible punto de soldadura intermitente y que ya funcionaba. La reparación queda pendiente de confirmación.
- En otra placa, el propietario confirmó visualmente las salidas **1 a 7**. La salida 2 se probó sostenida y se ordenó detenerla antes de continuar; las demás se probaron con pulsos. La salida **8 no se probó**.
- No se validaron entradas físicas, ADC, PWM, frecuencia ni niveles durante encendido/reset. La parada se confirmó por respuesta del firmware en varias pruebas; no se midieron eléctricamente los niveles.

El mapa del repositorio y el esquema de referencia asignan la salida 2 a **GPIO12**. No se diagnosticó mediante medición la causa de la intermitencia.

## Grabación por Raspberry Pi

La Raspberry `gustavo-rpi` dispone de `esptool` 5.7.0 en `~/.local/opt/esp-flash-venv`. Se usa desde la Mac a través de SSH por Tailscale; el ESP32 aparece en un puerto `/dev/ttyUSB*` de la Raspberry, que puede cambiar al reconectar. El asistente local `/Users/gustavo/esp32-projects/esp-flash-rpi.sh` transfiere el binario, compara SHA-256 y exige confirmación antes de escribir. Acepta archivo, offset, chip y puerto; graba **un archivo**, no automáticamente bootloader ni tabla de particiones. Confirmar puerto, dispositivo, offset y cargas antes de usarlo.

Ejemplo para una aplicación ESP32 cuyo offset realmente sea `0x10000`:

```sh
bash /Users/gustavo/esp32-projects/esp-flash-rpi.sh /ruta/firmware.bin 0x10000 esp32 /dev/ttyUSB0
```

Para grabar la aplicación digital original compilada en esta Mac, cuando el dispositivo y su puerto estén confirmados y exista un bootloader y una tabla de particiones compatibles:

```sh
bash /Users/gustavo/esp32-projects/esp-flash-rpi.sh \
  /Users/gustavo/esp32-projects/esp32-automation-framework/firmware/build/esp32_automation_framework.bin \
  0x10000 esp32 /dev/ttyUSB0
```

Sustituir `/dev/ttyUSB0` por el puerto detectado en la Raspberry. El script obtiene las IP actuales de Tailscale, valida la identidad SSH y pide escribir `FLASHEAR` antes de transferir y grabar.

La grabación por Raspberry permitió escribir y verificar la aplicación de diagnóstico. La última placa probada todavía puede tener ese diagnóstico instalado; restaurar los archivos fuente no cambia la flash. La última orden sostenida de salida 2 no pudo detenerse por serie porque la sesión se interrumpió; el propietario informó después que desconectó la placa. Confirmar que no haya ninguna otra alimentación antes de reparar.
