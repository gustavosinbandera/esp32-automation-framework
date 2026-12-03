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
