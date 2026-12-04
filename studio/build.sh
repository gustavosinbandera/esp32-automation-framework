#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
mkdir -p dist
em++ -std=c++17 -O2 -Wall -Wextra -Wpedantic -Werror -I../runtime/include \
  src/simulator.cpp ../runtime/src/engine.cpp ../runtime/src/program_json.cpp \
  --no-entry -sMODULARIZE=1 -sEXPORT_ES6=1 -sENVIRONMENT=web,node \
  -sEXPORTED_FUNCTIONS=_malloc,_free,_studio_load,_studio_error,_studio_step,_studio_signal,_studio_delay_remaining,_studio_loop_iteration,_studio_duty \
  -sEXPORTED_RUNTIME_METHODS=UTF8ToString,HEAPU8 -o dist/simulator.mjs
cp src/index.html src/studio.mjs src/board.mjs src/diagram.mjs src/studio.css dist/
cp ../ejemplos/secuencia-ciclica-8-salidas.json ../ejemplos/prueba-temporizadores.json dist/
