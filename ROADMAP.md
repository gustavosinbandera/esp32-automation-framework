# Roadmap

| Fase | Entrega | Criterio de salida |
| --- | --- | --- |
| P0 | Proyecto privado, builds separados, CI y documentación de operación. | Compilación host/ESP32 reproducible y evidencia asociada al commit. |
| P1 | HAL, perfiles GPS y virtual, GPIO, PWM, ADC y gestión de seguridad de E/S. | Pruebas virtuales y builds correctos. Homologación física en banco con autorización. |
| P2 | Motor determinista C++17 y validación de programas. | Mismos vectores de prueba en host y WASM. Medición del ciclo en ESP32. |
| P3 | Persistencia y despliegue local de programas. | Restauración segura, validación de recursos y recuperación documentada. |
| Posterior | Studio web, simulación en navegador, comunicaciones y servicios de placa. | Validación por etapas en firmware, navegador y hardware. |
