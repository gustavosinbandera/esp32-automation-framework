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

## Motor P2

`runtime/src/engine.cpp` evalúa programas en C++17 estándar sin asignaciones dinámicas durante el ciclo. Cada paso recibe una instantánea de entradas lógicas, una cuenta ADC cruda válida y un tiempo monotónico en milisegundos. Devuelve ocho consignas lógicas de duty. El propietario de E/S toma la muestra, invoca el motor y aplica las consignas mediante `IoManager` en la simulación. Ante un error debe detener las salidas. El firmware arranca desarmado. La variante de banco permite aplicar consignas durante una ventana supervisada después de recibir un comando explícito.

El programa en memoria se valida y copia al cargarlo. La versión 1 admite hasta 128 nodos, ordenados de modo que cada referencia apunte a un índice anterior, y una asignación por salida. Así, cada nodo se evalúa una vez y se excluyen ciclos. Una salida sin asignación recibe duty 0. Las salidas digitales aceptan una asignación de 100 % y las PWM, un duty constante de 0 a 100 % cuando el nodo asociado está activo.

| Operación | Entradas y parámetro |
| --- | --- |
| `literal` | Parámetro booleano 0 o 1. |
| `input` | Canal digital lógico 1–8 en el primer operando. |
| `adc_at_least` | Umbral inclusivo de 0 a 4095 en el parámetro. |
| `invert` | Índice del nodo a negar. |
| `all`, `any` | Dos índices de nodos. |
| `on_delay` | Índice de un nodo y duración en milisegundos. Empieza al observar verdadero y se reinicia al observar falso. |

Cada ciclo evalúa el valor observado en su muestra. Un reloj que retrocede o una cuenta ADC fuera de rango deja todas las consignas en cero y requiere una nueva carga. Un intento de carga inválido también invalida el programa anterior. El [formato JSON v1](PROGRAM_FORMAT.md) se valida y convierte en esa representación antes de cargarla. El motor sigue separado del transporte y la persistencia.

## Persistencia y provisión

`ProgramStore` valida el JSON contra el perfil y los modos antes de escribir un blob en NVS. Usa una partición dedicada de 64 KiB y deja a NVS la consistencia de la escritura. El arranque vuelve a validar el blob antes de preparar el programa en memoria. El almacenamiento puede fallar sin impedir que la aplicación arranque desarmada.

La recepción serial es opcional. El bucle principal es el único propietario de `IoManager` y llama a `ProgramRunner` con un período nominal de 10 ms. Durante la ventana supervisada toma una muestra, evalúa el motor y reduce consignas antes de aplicar aumentos. Fuera de esa ventana conserva el muestreo pasivo. El guardado en flash se rechaza mientras el programa está en ejecución. La aplicación no ejecuta programas por el mero hecho de encontrarlos guardados.

## Procedencia auditada

Origen privado `gustavosinbandera/esp32-gps-core` en commit `ed4abc072827c63ae1607a18f34ca7e372c90421`. Se adaptaron las constantes de `components/core_io/include/board_pins.hpp` y las convenciones de `components/core_io/core_io.cpp` para latch previo, polaridad, ADC e idle LEDC. Se cotejaron las redes de entradas, salidas y ADC con `hardware/esp32wroomgps.sch` mediante el test de pinout del origen. El gestor, las interfaces y el adaptador virtual son implementaciones nuevas. La migración está limitada a la lógica de E/S y al mapa de recursos descritos arriba.
