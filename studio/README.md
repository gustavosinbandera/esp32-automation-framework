# Automation Studio

Editor de bloques por formularios y simulador local para el formato [JSON v1](../PROGRAM_FORMAT.md). Importa y exporta archivos de programa. Las entradas digitales y ADC se simulan en el navegador, y se muestran las salidas GPIO y PWM calculadas por el mismo motor C++ del firmware.

Desde la raíz del repositorio, con Emscripten activado:

```sh
bash studio/build.sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory studio/dist
```

Abre `http://127.0.0.1:8765/`. El ejemplo inicial activa OUT 2 al mantener IN 1 durante 500 ms virtuales. Activa IN 1 y pulsa **+500 ms**. Libera la entrada para apagar la salida. Los cambios del editor se incorporan a la simulación mediante **Cargar en simulador**.

El navegador ejecuta los archivos estáticos de `studio/dist`. Emscripten se utiliza al compilar el sitio. El sitio no accede al hardware ni requiere un servicio de backend. El perfil seleccionado se valida en WebAssembly. Los modos PWM de la simulación se derivan del JSON y deben coincidir con la configuración del firmware cuando se aprovisione una placa.

Para verificar el puente WebAssembly con Node, ejecuta `node studio/smoke.mjs` después de compilar.

## Placa real y consola USB

En la Mac de banco, abre `http://127.0.0.1:8766/` mientras corre `python3 studio/bridge/serve.py`. Este puente local usa la Raspberry `gustavo-rpi` por Tailscale y su puerto `/dev/ttyUSB0`. Conserva la verificación de identidad SSH y la sesión serie es exclusiva mientras la app está conectada.

En **Placa real**, pulsa **Conectar**. La consola muestra respuestas serie e indica el nivel leído en cada GPIO de entrada. La columna de salida muestra las consignas cuando el firmware admite el comando `STATUS`. La versión de diagnóstico anterior admite `INPUTS` y deja esas salidas sin lectura. La consigna reportada por software no es una medición eléctrica.

Para la prueba supervisada, confirma las cargas seguras y pulsa **Esperar IN 1**. El puente espera hasta cinco minutos y envía `RUN` cuando detecta la entrada física activa. El firmware conserva su límite propio de ejecución. **STOP** cancela la espera o detiene la sesión de banco. Este panel controla el programa previamente guardado en el ESP32.

**Ejemplo cíclico** carga el programa de ocho salidas disparado por un pulso. Pulsa **Ejecutar**, acciona y suelta **IN 1**. El ciclo termina a los 16 s desde el pulso. Otro pulso después del apagado inicia otro ciclo. En la placa real, **Iniciar bucle por pulsos** requiere el firmware con `LOOP` y que ese programa ya esté guardado en el ESP32.

## Lienzo de bloques

Arrastra un GPIO, un temporizador o un bucle desde la paleta. Conecta el puerto de salida de un bloque con el puerto de entrada del siguiente. Haz doble clic en un bloque, o pulsa su engranaje, para configurarlo. El campo **Nombre visible** acepta espacios y no cambia el ID que utiliza el firmware.

El marco de bucle se puede mover con los bloques que contiene. Conecta su puerto de salida a las ramas que deben depender del ciclo. Los ajustes pull-up y pull-down del lienzo se simulan al liberar las entradas, y no se escriben en el firmware de GPS IO v1. El JSON exporta el programa ejecutable. Las posiciones y los nombres visibles quedan en la sesión del editor.
