# Verificación local: provisión y ejecución supervisada

Fecha: 2 de diciembre de 2026. Commit verificado: `44c1963bfa06d3a25749e94e8a5493234f01948d`. `main` se actualizó por avance rápido desde `fe39b8306a9348b75cfcc6353ed052f67e6df92f`; árbol inicialmente limpio. Se leyeron `AGENTS.md`, `README.md`, `PROGRAM_FORMAT.md` y `TEST_REPORT.md`.

## Compilación en la Mac

ESP-IDF v5.5.6, Python 3.12 existente. Se compiló con directorio nuevo y `sdkconfig` separado:

```sh
export PATH="/Users/gustavo/esp/python-3.12/bin:$PATH"
source /Users/gustavo/esp/esp-idf-v5.5.6/export.sh
idf.py --version
IDF_COMPONENT_MANAGER=0 idf.py -C firmware -B "$PWD/firmware/build-supervised-44c1963" \
  -D SDKCONFIG="$PWD/firmware/build-supervised-44c1963/sdkconfig" \
  -D 'SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.provision.defaults' build
```

Resultado: compilación correcta. `sdkconfig` generado: `CONFIG_AUTOMATION_SERIAL_PROVISIONING=y`, `CONFIG_AUTOMATION_PWM_MASK=0x00`, `CONFIG_ESP_CONSOLE_UART=y`, `CONFIG_ESP_CONSOLE_UART_NUM=0`, velocidad 115200. Tabla personalizada en `0x8000`.

| Archivo relativo a `firmware/build-supervised-44c1963/` | Bytes | SHA-256 |
| --- | ---: | --- |
| `esp32_automation_framework.bin` | 216336 | `d19cc22f2f2e3f3c6914d3575493bd72a28b5d594c6a47c520de22b8d2a3c759` |
| `partition_table/partition-table.bin` | 3072 | `9a507a8499ca4663f03df4ff904eb9442a783056370004f9e88d2c32bbf0924b` |
| `bootloader/bootloader.bin` | 26000 | `aa55a9756a817e17542538910324708074b7fd30e05a780a1fddf26f671f99f2` |

`gen_esp32part.py` verificó y decodificó la tabla binaria: `nvs` en `0x9000` de 24 KiB, `phy_init` en `0xf000` de 4 KiB, `factory` en `0x10000` de 1 MiB y `programs` tipo NVS en `0x110000` de 64 KiB.

## Banco

El propietario confirmó que la placa conectada es de prueba y que las cargas son seguras, y autorizó comenzar. No confirmó que sean exclusivamente LEDs. Se eligió la salida 1. La Raspberry detectó un puente CP210x en `/dev/ttyUSB0`.

Se transfirieron los tres binarios por SSH/Tailscale y se cotejaron sus SHA-256 entre Mac y Raspberry. Una sola invocación de esptool 5.7.0 escribió y verificó bootloader en `0x1000`, tabla en `0x8000` y aplicación en `0x10000`, con `--flash-mode dio --flash-freq 40m --flash-size 2MB`; se reinició el ESP32. Se usó una sola invocación porque el script `esp-flash-rpi.sh` existente escribe un solo archivo por llamada. La partición `programs` no se borró deliberadamente. El firmware instalado es la variante de provisión digital identificada arriba.

El propietario confirmó visualmente las salidas apagadas tras el arranque. La sesión serie persistente registró `gps_io_v1 ready, outputs disarmed`, `No stored program` y `Serial provisioning ready`. Se envió byte `0x18` seguido del siguiente `PUT` compacto para la salida 1:

```text
PUT {"schema_version":1,"board":{"id":"gps_io_v1","profile_version":1},"nodes":[{"id":"on","op":"literal","value":true}],"outputs":[{"channel":1,"mode":"digital","source":"on"}]}
```

Respuesta observada: `PROGRAM OK stored`; el propietario confirmó visualmente que no se encendieron LEDs al guardar. `RUN` antes del reinicio respondió `PROGRAM ERR no_program`. Se reinició el ESP32 mediante RTS manteniendo abierta la sesión serie; el arranque registró `Stored program staged, outputs disarmed` y `Serial provisioning ready`.

Primera ejecución tras reiniciar: respuesta `PROGRAM OK running 2000`, seguida de `Program window expired, outputs disarmed`. El propietario observó que el LED 1 se encendió y después se apagó. No se midió la duración con un instrumento.

Segunda ejecución: se enviaron `RUN` y `STOP` con 0,7 s entre envíos desde la Raspberry. Respuestas `PROGRAM OK running 2000` y `PROGRAM OK stopped`; el propietario confirmó visualmente que funcionó. Ese intervalo es el temporizador de envío, no una medición instrumental de la salida ni de la latencia de parada.

Tercera ejecución, con alimentación mantenida: se envió `RUN`, se registró `PROGRAM OK running 2000` y se cerró la sesión serie aproximadamente 0,4 s después de enviar el comando. El propietario observó que el LED se apagó solo. Como el puerto estaba cerrado, no se capturó el mensaje de vencimiento; tampoco se verificó de forma independiente si cerrar el puerto produjo un reinicio. Por ello la observación no demuestra por sí sola que el temporizador, y no un eventual reinicio, causara el apagado.

El propietario confirmó visualmente que al finalizar todos los LEDs de salida estaban apagados y describió el funcionamiento como correcto; no se hizo un registro independiente por instrumento de LEDs inesperados. No se midieron tiempos o niveles con instrumentos. No se ha realizado push de este reporte.
