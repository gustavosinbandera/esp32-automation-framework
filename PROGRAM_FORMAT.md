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

Las asignaciones digitales tienen `channel`, `mode` y `source`. Las asignaciones PWM incluyen además `duty_pct` de 0 a 100. Cada canal puede asignarse una vez y su modo debe coincidir con el de la placa configurada. Las salidas sin asignación reciben duty cero.

El documento admite hasta 16 KiB, 128 nodos y ocho salidas. Los IDs distinguen mayúsculas y siguen el patrón `[A-Za-z_][A-Za-z0-9_-]{0,31}`. Los números se escriben como enteros decimales sin signo, parte decimal ni exponente. Las listas pueden estar vacías. Se rechazan campos duplicados o desconocidos, referencias inexistentes y ciclos. El cargador acepta nodos en cualquier orden y resuelve las dependencias antes de validar el programa con el motor.

## Uso desde C++

1. Llama a `decode_program_json(bytes, profile, modes, candidate)`. Si falla, la copia de destino se conserva y el resultado incluye código, sección, índice de elemento y campo conocido cuando corresponde. El desplazamiento indica la posición de lectura y, para errores del grafo, el fin del documento.
2. Si la validación termina correctamente, llama a `Engine::load(candidate, profile, modes)` con el mismo perfil y modos. La selección de programa y el armado de E/S son decisiones separadas del propietario.
3. Para simular un programa GPS, valida contra `gps_io_v1` y usa la HAL virtual para suministrar las entradas lógicas y aplicar las consignas en memoria.

El cargador reserva memoria temporal durante la validación. La liberación ocurre al devolver el resultado. Los pasos del motor no asignan memoria dinámica. El ESP32 puede recibir y guardar el documento si se habilita la provisión por UART0. Al arrancar revalida el programa guardado y lo prepara en memoria con las salidas desarmadas. La ejecución física y el editor quedan para las siguientes entregas.

## Provisión y persistencia

La imagen habitual deja deshabilitada la recepción de programas. La variante de provisión se habilita con `sdkconfig.provision.defaults` y está pensada para acceso físico de confianza. Usa UART0 a la velocidad de la consola (115200 baud por defecto). Envía un byte de cancelación `0x18` para descartar una trama parcial, luego `PUT `, el JSON compacto en una sola línea y un salto LF. También se admite CRLF. Espera una respuesta antes de enviar otro documento.

| Respuesta | Significado |
| --- | --- |
| `PROGRAM OK stored` | El JSON se validó y NVS aceptó el guardado. |
| `PROGRAM ERR json …` | El documento se rechazó. La respuesta incluye el código del cargador y la ubicación. |
| `PROGRAM ERR storage …` | NVS reportó un problema de acceso o escritura. |
| `PROGRAM ERR line_too_long`, `PROGRAM ERR unknown_command` | La trama excedió el límite o el comando era inválido. |

El almacenamiento usa un blob en la partición NVS dedicada `programs`. Una propuesta rechazada por el validador no escribe en flash. Si la partición no existe, no se puede abrir o devuelve datos inválidos, el arranque informa el problema y sigue desarmado. El firmware no borra la partición para recuperarse. Guardar un documento prepara su recuperación en el siguiente arranque y no arma las salidas.
