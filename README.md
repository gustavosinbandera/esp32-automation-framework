# ESP32 Automation Framework

P0 y P1 implementan la base del firmware y la HAL de la tarjeta GPS IO v1. P2 incorpora un motor determinista que se ejercita en host y WebAssembly con la placa virtual. El perfil físico usa ocho entradas digitales, ocho salidas digitales o PWM y un ADC. El perfil virtual ejecuta el mismo gestor de E/S en host y WebAssembly.

El [formato JSON v1](PROGRAM_FORMAT.md) documenta cómo cargar un programa en el motor y probarlo con la placa virtual.

## Verificar en host

Con CMake, Ninja y Clang o GCC instalados:

```sh
cmake -S . -B build-host -G Ninja -DAUTOMATION_SANITIZERS=ON
cmake --build build-host
ctest --test-dir build-host --output-on-failure
```

Con Emscripten activado y Node disponible:

```sh
emcmake cmake -S . -B build-wasm -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build-wasm
ctest --test-dir build-wasm --output-on-failure
```

## Compilar para ESP32

Activa ESP-IDF v5.5.6. Desde la raíz:

```sh
idf.py --version
IDF_COMPONENT_MANAGER=0 idf.py -C firmware build
IDF_COMPONENT_MANAGER=0 idf.py -C firmware -B "$PWD/firmware/build-pwm" \
  -D SDKCONFIG="$PWD/firmware/build-pwm/sdkconfig" \
  -D 'SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.pwm.defaults' build
```

La primera configuración usa GPIO digital y la segunda selecciona PWM en los ocho canales. Cada binario inicia con las salidas desarmadas. La configuración PWM comparte un temporizador de 500 Hz. El puerto serie registra el arranque y los fallos.

## Variante de provisión por USB serial

Desde la raíz y con ESP-IDF v5.5.6 activado:

```sh
IDF_COMPONENT_MANAGER=0 idf.py -C firmware -B "$PWD/firmware/build-provision" \
  -D SDKCONFIG="$PWD/firmware/build-provision/sdkconfig" \
  -D 'SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.provision.defaults' build
```

Se usa un directorio nuevo para que CMake genere la configuración con la tabla de particiones actual. Si un clon conserva un `firmware/sdkconfig` anterior, usa también un directorio nuevo y un `SDKCONFIG` separado para la variante digital. La tabla añade la partición `programs` y conserva la ubicación de la aplicación. Para comprobar la persistencia en banco habrá que instalar la tabla nueva junto con la aplicación, previa autorización. El comando anterior solo compila. Consulta el [protocolo de provisión](PROGRAM_FORMAT.md#provisión-y-persistencia).

## Handoff a OpenCode

1. Clonar `gustavosinbandera/esp32-automation-framework` con una cuenta autorizada y abrir OpenCode en el clon. Leer `AGENTS.md` y registrar `git rev-parse HEAD`.
2. Ejecutar las pruebas de host y ambas compilaciones. Registrar versiones de CMake, compilador y SDK, resultados de CTest y SHA-256 de los binarios.
3. Para la etapa física posterior, esperar la autorización del dueño, confirmar la revisión de la tarjeta y preparar un banco sin cargas. Medir los cuatro GPIO de strapping durante encendido y reset, y las ocho salidas al iniciar y al detenerlas. Confirmar las ocho entradas activas en bajo y el ADC con una referencia conocida dentro de los límites del circuito.
4. Para accionar salidas en banco se necesita un programa de prueba supervisado que llame explícitamente a `arm()`. Medir PWM de 0, 50 y 100 % y parada en cada canal, registrar frecuencia y niveles, y terminar con todas las salidas apagadas. Guardar la evidencia con el SHA, la revisión de placa y el resultado observado por canal.

[Arquitectura](ARCHITECTURE.md) · [Roadmap](ROADMAP.md) · [Tareas](TASKS.md) · [Resultados](TEST_REPORT.md)

## Editor web y simulador

[Automation Studio](studio/README.md) permite editar el programa JSON v1 y simularlo en el navegador con el motor C++ compilado a WebAssembly.
