# Formato de programa JSON v1

El editor exporta un documento JSON. El simulador y el firmware pueden validar el mismo documento con `decode_program_json`, usando el perfil y los modos de E/S del destino. Los bloques se identifican mediante IDs, y el cargador los convierte a índices para el motor C++17.

```json
{
  "schema_version": 1,
  "board": { "id": "gps_io_v1", "profile_version": 1 },
  "nodes": [
    { "id": "sensor", "op": "input", "channel": 1 },
    { "id": "confirmacion", "op": "on_delay", "source": "sensor", "ms": 500 }
  ],
  "outputs": [
    { "channel": 2, "mode": "digital", "source": "confirmacion" }
  ]
}
```

| Operación | Campos además de `id` y `op` |
| --- | --- |
| `literal` | `value` booleano |
| `input` | `channel` lógico, 1–8 |
| `adc_at_least` | `threshold_raw`, 0–4095, umbral inclusivo |
| `invert` | `source`, ID de origen |
| `all`, `any` | `left` y `right`, IDs de origen |
| `on_delay` | `source` y `ms`, de 0 a 4294967295 milisegundos |
| `pulse_window` | `source` y `ms`, de 1 a 16000 milisegundos. Un flanco ascendente abre la ventana aunque se suelte la entrada. `iterations` es opcional, de 1 a 1000 (por defecto 1). Cada vuelta emite una ventana y una muestra inactiva para reiniciar los retardos que reciben esa señal. |
| `cycle_compare` | `source` debe referenciar un `pulse_window` o, para `elapsed_ms`, un `elapsed_timer`. `metric` es `iteration` (i desde 0) o `elapsed_ms` (t desde el inicio de la vuelta). `comparison` es `eq`, `gte` o `lt` y `target` es el valor entero. Devuelve falso fuera de una vuelta activa. Para disparar al alcanzar un tiempo, usa `gte` para que el muestreo pueda cruzar el umbral. |
| `elapsed_timer` | `source` habilita el conteo y `ms` fija la meta (entero positivo). `reset` es una referencia booleana opcional. Cuando está activa mantiene el conteo en cero. `auto_reset` vale falso por defecto. Con verdadero, Cumplido se activa al alcanzar la meta y el conteo reinicia en la siguiente muestra con tiempo nuevo. Sin auto-reinicio, Cumplido se mantiene mientras siga habilitado y no se reinicie. Deshabilitar reinicia el temporizador. |

Las asignaciones digitales tienen `channel`, `mode` y `source`. Las asignaciones PWM incluyen además `duty_pct` de 0 a 100. Cada canal puede asignarse una vez y su modo debe coincidir con el de la placa configurada. Las salidas sin asignación reciben duty cero.

El documento admite hasta 16 KiB, 128 nodos y ocho salidas. Los IDs distinguen mayúsculas y siguen el patrón `[A-Za-z_][A-Za-z0-9_-]{0,31}`. Los números se escriben como enteros decimales sin signo, parte decimal ni exponente. Las listas pueden estar vacías. Se rechazan campos duplicados o desconocidos, referencias inexistentes y ciclos. El cargador acepta nodos en cualquier orden y resuelve las dependencias antes de validar el programa con el motor.

## Uso desde C++

1. Llama a `decode_program_json(bytes, profile, modes, candidate)`. Si falla, la copia de destino se conserva y el resultado incluye código, sección, índice de elemento y campo conocido cuando corresponde. El desplazamiento indica la posición de lectura y, para errores del grafo, el fin del documento.
2. Si la validación termina correctamente, llama a `Engine::load(candidate, profile, modes)` con el mismo perfil y modos. La selección de programa y el armado de E/S son decisiones separadas del propietario.
3. Para simular un programa GPS, valida contra `gps_io_v1` y usa la HAL virtual para suministrar las entradas lógicas y aplicar las consignas en memoria.

El cargador reserva memoria temporal durante la validación. La liberación ocurre al devolver el resultado. Los pasos del motor no asignan memoria dinámica. El ESP32 puede recibir y guardar el documento si se habilita la provisión por UART0. Al arrancar revalida el programa guardado y lo prepara en memoria con las salidas desarmadas. La variante de banco admite una ejecución supervisada y de duración limitada.

## Provisión y persistencia

La imagen habitual deja deshabilitada la recepción de programas. La variante de provisión se habilita con `sdkconfig.provision.defaults` y está pensada para acceso físico de confianza. Usa UART0 a la velocidad de la consola (115200 baud por defecto). Envía un byte de cancelación `0x18` para descartar una trama parcial, luego `PUT `, el JSON compacto en una sola línea y un salto LF. También se admite CRLF. Espera una respuesta antes de enviar otro documento.

| Respuesta | Significado |
| --- | --- |
| `PROGRAM OK stored` | El JSON se validó y NVS aceptó el guardado. |
| `PROGRAM ERR json …` | El documento se rechazó. La respuesta incluye el código del cargador y la ubicación. |
| `PROGRAM ERR storage …` | NVS reportó un problema de acceso o escritura. |
| `PROGRAM ERR line_too_long`, `PROGRAM ERR unknown_command` | La trama excedió el límite o el comando era inválido. |

El almacenamiento usa un blob en la partición NVS dedicada `programs`. Una propuesta rechazada por el validador no escribe en flash. Si la partición no existe, no se puede abrir o devuelve datos inválidos, el arranque informa el problema y sigue desarmado. El firmware no borra la partición para recuperarse. Un guardado exitoso invalida el programa que estaba preparado en memoria. Reinicia el ESP32 para preparar el documento recién guardado.

## Ejecución supervisada

Con la placa preparada para banco, envía un solo comando por vez a la variante de provisión:

| Comando | Comportamiento |
| --- | --- |
| `RUN` + LF | Intenta armar E/S y abre una ventana de 2000 ms para el programa preparado al arrancar. Responde `PROGRAM OK running 2000`, `PROGRAM ERR no_program`, `PROGRAM ERR busy` o `PROGRAM ERR arm_failed`. |
| `LOOP` + LF | Habilita una sesión de banco de hasta cinco minutos. El motor espera pulsos en la placa y permite repetir el ciclo con un nuevo flanco tras el apagado. Todas las salidas del programa deben depender del mismo `pulse_window` disparado por una entrada digital, directamente o mediante `on_delay`. |
| `STOP` + LF | Detiene el programa y lleva las salidas a reposo. Responde `PROGRAM OK stopped` o `PROGRAM ERR stop_failed`. |
| Byte `0x18` | Descarta la trama parcial y, si había una ejecución activa, solicita la misma parada. |

El plazo de la sesión no se renueva. El bucle comprueba el vencimiento usando el reloj monotónico del ESP32 y solicita la parada aunque se desconecte el puerto serie. Si falla una lectura, la ejecución o la escritura de una salida, se intenta apagar todo y el fallo queda enclavado hasta reiniciar. Los comandos `PUT` se rechazan durante una ejecución. El arranque y el guardado por sí solos mantienen las salidas desarmadas. La latencia de la parada queda por medir en banco.

El [ejemplo cíclico](ejemplos/secuencia-ciclica-8-salidas.json) inicia OUT 1 con un flanco de IN 1 y añade una salida cada 2 s. OUT 8 se activa a los 14 s y todas se apagan a los 16 s. El primer muestreo establece el nivel inicial. Si IN 1 ya estaba activa al habilitar el bucle, primero debe liberarse. Los flancos durante el ciclo, incluido su último muestreo, se descartan. Una señal que permanezca en alto no provoca otro ciclo. El muestreo físico es aproximadamente cada 10 ms y los pulsos que transcurran entre dos muestras pueden pasar inadvertidos.
