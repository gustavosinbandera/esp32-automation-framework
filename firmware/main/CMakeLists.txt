idf_component_register(SRCS "main.cpp" "esp_hal.cpp" "program_store.cpp" "program_receiver.cpp" "../../runtime/src/engine.cpp" "../../runtime/src/program_json.cpp" "../../runtime/src/program_runner.cpp"
    INCLUDE_DIRS "../../runtime/include"
    PRIV_REQUIRES esp_driver_gpio esp_driver_ledc esp_driver_uart esp_adc freertos log nvs_flash esp_timer)
set_target_properties(${COMPONENT_LIB} PROPERTIES CXX_STANDARD 17 CXX_STANDARD_REQUIRED YES CXX_EXTENSIONS NO)
target_compile_options(${COMPONENT_LIB} PRIVATE -Wall -Wextra -Werror)
