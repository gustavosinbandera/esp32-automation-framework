# Tareas

- [x] P0 — Proyecto ESP-IDF v5.5.6 y compilación C++17 de host.
- [x] P0 — GitHub Actions para host con sanitizadores, WebAssembly y dos variantes de firmware.
- [x] P0 — Arquitectura, instrucciones de agente y reproducción con OpenCode.
- [x] P1 — Auditoría en lectura del mapa de placa GPS y cotejo con esquema.
- [x] P1 — Perfiles con validación de recursos, HAL ESP32 y HAL virtual.
- [x] P1 — Arranque desarmado, parada segura, enclavamiento y pruebas de fallos.
- [ ] P1 — Validar niveles de arranque/reset, entradas, ADC, PWM y parada en banco.
- [x] P2 — Representación en memoria, validación de programas y ciclo portable con temporizador.
- [x] P2 — Vectores de prueba de programa y aplicación de consignas sobre la HAL virtual.
- [ ] P2 — Medir el ciclo y validar la integración física cuando se retome el banco.

Consulta [resultados](TEST_REPORT.md) para el estado de las ejecuciones.

- [x] P3 — Formato JSON v1 y carga validada con orden topológico, diagnóstico y pruebas host/WASM.
- [x] P3 — Recepción opcional por UART0, persistencia NVS y recuperación desarmada.
- [ ] P3 — Verificar provisión y recuperación en banco, incluida interrupción de alimentación.
- [x] P3 — Activación explícita y aplicación de consignas con ventana de ejecución supervisada.
- [ ] P3 — Validar en banco el vencimiento de la ventana, STOP, pérdida de USB y fallos de E/S.

- [x] Studio — Editor de bloques por formularios, importación/exportación JSON y simulación WASM.
- [ ] Studio — Lienzo con conexiones visuales entre bloques y despliegue web.
- [x] Studio — Consola serie local y lectura de entradas físicas mediante la Raspberry.
- [ ] Studio — Verificar las consignas GPIO/PWM del nuevo comando STATUS en banco.
- [x] Motor y Studio — Ciclo disparado por flanco, apagado y rearmado por un pulso nuevo.
- [ ] Banco — Flashear y validar LOOP con dos pulsos físicos consecutivos.
- [x] Studio local — Selector de puertos serie de Mac y Raspberry Pi y guardado en ESP32 vía PUT. Se verificaron confirmación, rechazo y bloqueo durante ejecución con serie simulada. El firmware vigente requiere reinicio para cargar el programa guardado.
- [x] Studio — Ejecución en el lienzo con flujo animado de señales tomado del motor WASM, entrada interactiva y grabación de la versión ejecutada. Pruebas de host 9/9 y trazas WASM comprobadas.
- [x] Studio — Área de trabajo única, menús de escritorio y visualización por fuente. Señales reportadas por el ESP32 en el lienzo a partir de GPIO y consignas de STATUS.
- [ ] Studio — Telemetría del motor en placa para visualizar nodos internos (temporizadores, bucles y lógica).
- [x] Studio y firmware — Guardar y arrancar en modo autónomo con una opción en el programa persistido. ESP-IDF 5.5.6 compilado, 9/9 pruebas host y regresión WASM aprobada. Aplicación digital 0x00 instalada y `PROGRAM OK stored` confirmado para el ejemplo cíclico.
- [x] Banco — Verificar arranque autónomo del ejemplo cíclico. Con Studio desconectado antes del reinicio, Gustavo dio un pulso en IN 1 y confirmó la secuencia de los ocho LEDs y el apagado final sin pulsar Ejecutar en la app.

- [x] Studio y motor — N editable, índice i visible y duración editable en el lienzo. Verificada la repetición con 3 vueltas en WASM, la edición en navegador y la compilación del firmware.
- [x] Studio y motor — Comparador de ciclo con puertos numéricos i y t (ms), salida booleana, pruebas WASM/host y compilación ESP-IDF.
- [x] Studio y motor — Tiempo transcurrido no bloqueante, salida numérica al comparador, salida booleana Cumplido, reset y auto-reinicio. Verificado en navegador y WASM y compilado con ESP-IDF.
