# Reporte de verificación P0 y P1

Fecha de verificación: 2 de diciembre de 2026. Firmware y HAL introducidos en [6366159](https://github.com/gustavosinbandera/esp32-automation-framework/commit/636615915c3ce9b3b3f93628dca142b99425058e).

## Ejecuciones locales

| Comprobación | Resultado |
| --- | --- |
| Mapa de placa contra el esquema EAGLE del origen | 1/1. Entradas, salidas y ADC coinciden con el esquema en `ed4abc072827c63ae1607a18f34ca7e372c90421`. |
| Host macOS arm64, AppleClang 21, CMake 4.4.5, ASan y UBSan | 4/4 suites. |
| Host macOS arm64, Release | 4/4 suites. |
| ESP-IDF v5.5.6, ESP32, salidas digitales (`0x00`) | Build correcto, 163184 bytes. |
| ESP-IDF v5.5.6, ESP32, ocho salidas PWM (`0xFF`) | Build correcto, 163200 bytes. |
| Banco físico | Pendiente. En esta entrega no se conectó ni flasheó la placa. |

Las suites cubren perfiles, colisiones de recursos, polaridad, entradas simuladas, ADC, límites de canal y duty, armado, parada y fallos parciales. La auditoría de procedencia está en [ARCHITECTURE.md](ARCHITECTURE.md). La copia de trabajo del origen terminó limpia.

## Reproducción

Usar los comandos de [README.md](README.md). Para repetir el cotejo del pinout, ejecutar el siguiente comando desde un clon separado del origen fijado al commit anterior.

```sh
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tools -p test_board_core.py -k pinout
```

SDK local `880a203ae603d08a94d06aa01e0d6761958e5e9e`. Huellas SHA-256 de los binarios de esta compilación local:

| Binario | SHA-256 |
| --- | --- |
| Digital | `c3b3265e7ae0df9ff0b9806bede7d932e12344c0a6fe94247229108492d31b4b` |
| PWM | `0392b2a37da2befc88a62620595553c0b64a6bc3bcb815c431e9ef63648e5270` |

## GitHub Actions

[Ejecución 46999700876](https://github.com/gustavosinbandera/esp32-automation-framework/actions/runs/46999700876), commit `eb1f7f1d5bba4705532787627402ab8bb1d8d4de`. Los tres trabajos terminaron correctamente.

| Trabajo | Evidencia |
| --- | --- |
| Host Linux con Clang, ASan y UBSan | 4/4 suites. |
| WASM con Emscripten 3.1.6 y Node | 4/4 suites. |
| ESP32 con ESP-IDF v5.5.6 | 2/2 compilaciones, GPIO digital y ocho canales PWM. |

Huellas de los binarios de CI en Linux:

| Binario | SHA-256 |
| --- | --- |
| Digital | `a1cf77550d6bc42fc2f3456f80c4ba0cbe630289418d9852da0e9625676f678f` |
| PWM | `2d0e5557d8efe557bfb5f574e2eeb417e5723f89e49ee415c708c5a8b43ec8fa` |

La primera corrida sobre la implementación falló en el trabajo WASM porque Node 24 rechazó `--no-experimental-fetch`. Se quitó esa opción del entorno y se ajustó la carga del módulo de pruebas para que Node lea el archivo local. La corrida correcta posterior incluye el ajuste.

## P2 — motor portable

Verificación local del motor en macOS arm64. CTest ejecutó seis suites con AppleClang y sanitizadores ASan/UBSan, y las mismas seis con Emscripten 7.0.1 y Node 24.19.0. Ambas ejecuciones pasaron. El código del motor compiló también con ESP-IDF v5.5.6 en las dos configuraciones ESP32.

Las nuevas suites cubren carga válida, límite de 128 nodos, rechazo de referencias cíclicas o adelantadas, asignaciones de salida duplicadas y modos de salida incompatibles. También ejercitan el umbral ADC, el retardo con entradas simuladas, las consignas digital/PWM en la HAL virtual, el reloj regresivo y el apagado tras un fallo.

En este avance se pospusieron las pruebas físicas. El ciclo del motor se verificó con tiempo simulado en host y WASM. El firmware ESP32 se compiló sin ejecutar el motor sobre las salidas físicas. Las observaciones previas de banco siguen en [verificacion-local.md](verificacion-local.md).

## P3 — carga JSON v1

En macOS arm64, CTest aprobó 8/8 suites con AppleClang y ASan/UBSan y 8/8 con Emscripten 7.0.1 y Node 24.19.0. La prueba del programa GPS sobre E/S virtual verificó la salida 2 inactiva a los 499 ms, activa a los 500 ms e inactiva al liberar la entrada. También se probó un grafo PWM con umbral ADC y se verificaron rechazos de placa incompatible, sintaxis o campos inválidos, IDs duplicados, referencias ausentes, ciclos y conflictos de salida. El destino se conservó al rechazar documentos.

El cargador compiló con ESP-IDF v5.5.6 en las configuraciones digital y PWM. La prueba se limitó a compilación y simulación. No se grabó hardware ni se activaron salidas físicas.

## P3 — provisión serial y persistencia

Compilación local con ESP-IDF v5.5.6 y configuraciones nuevas. Compilaron la variante digital con recepción serial deshabilitada y la variante PWM con recepción serial habilitada. Se inspeccionó la tabla de particiones generada. La aplicación sigue en `0x10000` y la partición NVS `programs` ocupa 64 KiB desde `0x110000`.

| Configuración | SHA-256 de la aplicación |
| --- | --- |
| Digital, provisión deshabilitada | `9e36f72588a4c732dd6208f1221551f993cc6fca63c4bb441c2c5618909eaf9b` |
| PWM, provisión habilitada | `54949ef1dc199f2b142104ec822ac20fb5ad3b218448ee85ff11129b3520f60d` |

Las pruebas de funcionamiento por UART, persistencia tras reinicio y recuperación tras un corte quedan pendientes. En este avance solo se compiló el firmware y se inspeccionaron sus archivos generados.

## P3 — ejecución supervisada

El controlador compiló para host, WASM y ambas configuraciones ESP32 con ESP-IDF v5.5.6: digital sin provisión y PWM con provisión. En esta iteración no se ejecutaron suites ni se conectó hardware. Quedan para el banco la secuencia de guardar, reiniciar y ejecutar, la latencia medida de STOP y del vencimiento, y el apagado tras desconexión o fallo.

## Studio — editor local y simulación WebAssembly

Se compiló el sitio estático con Emscripten 7.0.1. La comprobación con Node ejecutó el módulo WASM generado y verificó el retardo de 500 ms, la salida PWM del 35 %, la validación sin reemplazar el programa activo y el rechazo de un ciclo.

En el navegador de la Mac se verificó el ejemplo digital. OUT 2 se activó al avanzar 500 ms con IN 1 activa y se apagó al liberar la entrada. Al quitar un bloque requerido, el simulador mostró el error en `nodes[0].source` y conservó el programa cargado. También se exportó el ejemplo en JSON y se importó de vuelta en el editor. No se conectó hardware.

## Studio — consola de placa real

Se compiló Studio con Emscripten y pasó la comprobación de WebAssembly en Node. Se compiló el firmware de provisión con los comandos serie `INPUTS` y `STATUS`. El firmware con `STATUS` no se instaló en esta sesión.

Desde el navegador local se conectó el puente a la Raspberry por Tailscale. La placa ya instalada respondió `PROGRAM OK inputs 0x00`. La consola mostró las ocho entradas inactivas y dejó las consignas de salida sin dato, porque esa versión solo admite `INPUTS`. No se envió RUN ni se accionaron las salidas.

## Ciclo por pulso

Pasaron 9/9 suites en host con ASan y UBSan y 9/9 en WASM. La prueba del controlador esperó 31 segundos virtuales antes del primer disparo, comprobó el apagado al vencer la ventana y el rearme por un segundo pulso. El mismo ejemplo de ocho salidas que carga Studio ejecutó dos secuencias completas en WASM con pulsos simulados de 10 ms. Las compilaciones ESP-IDF v5.5.6 digital y PWM con provisión terminaron correctamente. El firmware de esta entrega no se grabó en la placa y la duración mínima del pulso físico queda por medir.

## Lienzo gráfico

Pasaron las nueve suites nativas con sanitizadores y la prueba del módulo WebAssembly del estudio. En el navegador se editó el nombre visible del temporizador a «timer 500ms», se cargó el programa y se comprobó OUT 2 activa después de 500 ms con IN 1 activa. También se corrigió una sesión anterior donde el texto con espacio se había guardado como ID, conservando sus conexiones.
