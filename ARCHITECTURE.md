# Arquitectura

## Dependencias

```text
app_main (tarea principal FreeRTOS)
  -> IoManager (C++17)
       -> interfaces Gpio, Adc y Pwm
          -> EspHal (ESP-IDF, GPIO / ADC1 oneshot / LEDC)
          -> VirtualHal (C++17, estado en memoria)
```

`runtime/include/automation/` contiene el descriptor de placa, la validación y el gestor. El perfil es un valor versionado. El propietario de `IoManager` conserva la vida del adaptador y serializa todas las operaciones. La API portable usa canales 1–8 y reporta estados explícitos. El HAL usa índices 0–7 internamente.

## Perfil físico

| Recurso | Asignación |
| --- | --- |
| Entradas 1–8 | 25, 33, 32, 35, 21, 36, 39, 22. Activas en bajo, pull-ups externos. |
| Salidas 1–8 | 13, 12, 14, 27, 26, 15, 2, 5. Activas en alto, nivel bajo seguro. |
| ADC | GPIO34, ADC1 canal 6, ancho de 12 bits y atenuación de 12 dB. Entrega cuentas crudas 0–4095. |
| Reservados | GPIO17/16/18/19 para A9G, GPIO4 buzzer, GPIO23 expansión. |
| PWM | LEDC de baja velocidad, temporizador 0, canales 0–7 según la salida, 10 bits y 500 Hz en este perfil. |

Se rechazan colisiones de GPIO, pines de flash o consola, salidas en pines de solo entrada, pares ADC–GPIO incompatibles, modos inválidos y PWM activo en bajo. El recurso de PWM es compartido. El modo se elige en la compilación, con un bit por salida. El perfil virtual tiene recursos disjuntos e incluye una salida digital activa en bajo para probar polaridad. Las muestras digitales son instantáneas. El filtrado y la calibración de ADC pertenecen a iteraciones posteriores.

## Estados y arranque

`uninitialized → disarmed → armed`. El arranque escribe el nivel inactivo al latch antes de habilitar el GPIO y prepara el PWM con duty cero. `stop()` devuelve todas las salidas a reposo. Un fallo del driver enclava `fault` y obliga a intentar llevar todas las salidas a reposo, aunque falle un canal. `safe_error` indica que el driver no pudo confirmar esa transición. Una nueva llamada a `stop()` puede reintentar el apagado con el fallo todavía enclavado.

La aplicación inicial solo toma muestras cada 100 ms en la tarea principal de FreeRTOS. La API de armado se usa en las pruebas virtuales y queda disponible para un futuro propietario. GPIO2, GPIO5, GPIO12 y GPIO15 son pines de strapping. Durante reset y antes de la inicialización del firmware, sus niveles dependen del circuito de la tarjeta. La validación eléctrica corresponde al banco. En un fallo físico del driver o del circuito, los niveles requieren confirmación independiente.

## Contrato para el futuro motor

El motor recibirá muestras y tiempo monotónico como argumentos, y devolverá intenciones de salida a un propietario único. Compartirá el código entre ESP32, host y WASM. Las tareas, colas, relojes, red y almacenamiento se integrarán por adaptadores. La compilación WASM actual abarca la HAL portable y sus pruebas.

## Procedencia auditada

Origen privado `gustavosinbandera/esp32-gps-core` en commit `ed4abc072827c63ae1607a18f34ca7e372c90421`. Se adaptaron las constantes de `components/core_io/include/board_pins.hpp` y las convenciones de `components/core_io/core_io.cpp` para latch previo, polaridad, ADC e idle LEDC. Se cotejaron las redes de entradas, salidas y ADC con `hardware/esp32wroomgps.sch` mediante el test de pinout del origen. El gestor, las interfaces y el adaptador virtual son implementaciones nuevas. La migración está limitada a la lógica de E/S y al mapa de recursos descritos arriba.
