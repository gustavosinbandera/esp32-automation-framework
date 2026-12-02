# Instrucciones del repositorio

- Mantén el runtime en C++17 estándar. Toda dependencia de ESP-IDF y FreeRTOS vive en `firmware/`.
- La tarea propietaria es el único punto de acceso a los drivers físicos. Expón canales declarados en el perfil, conserva las validaciones previas a tocar hardware e inicia con las salidas desarmadas.
- Conserva la parada segura y el enclavamiento de fallos. Si una operación sobre hardware falla, registra si fue posible volver a estado seguro.
- Verifica con CTest y ESP-IDF v5.5.6. Para cambios portables ejecuta también la variante WASM si está disponible. Registra los comandos, versiones y resultados observados.
- Usa el GPS core únicamente como fuente de referencia en lectura. Documenta el commit y los archivos de origen al reutilizar datos o código.
- Solicita autorización para flashear, accionar hardware o publicar reportes fuera del repositorio. Mantén credenciales, claves, perfiles de dispositivos y binarios fuera de Git.
- Revisa `TASKS.md` antes de sumar alcance y actualízalo cuando exista evidencia verificable.
