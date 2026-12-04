#include "esp_hal.hpp"
#include "program_receiver.hpp"

#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "sdkconfig.h"
#include "nvs.h"

namespace {
constexpr const char* tag = "automation";

automation::Modes boot_modes() {
    auto modes = automation::digital_modes;
    for (std::size_t i = 0; i < modes.size(); ++i) {
        if ((CONFIG_AUTOMATION_PWM_MASK & (1U << i)) != 0) modes[i] = automation::Mode::pwm;
    }
    return modes;
}
}  // namespace

extern "C" void app_main() {
    using namespace automation;
    static EspHal hal;
    static IoManager io(hal);
    const auto modes = boot_modes();
    const auto startup = io.start(gps_io_v1, modes);
    if (startup != Status::ok) {
        ESP_LOGE(tag, "Board initialization failed (%d)", static_cast<int>(startup));
        return;
    }

    ESP_LOGI(tag, "%s ready, outputs disarmed", gps_io_v1.id);
    static ProgramStore store;
    static ProgramRunner runner(io, gps_io_v1, modes);
    const auto storage = store.begin();
    bool standalone = false;
    if (storage == ESP_OK) {
        static Program program;
        const auto restored = store.load(gps_io_v1, modes, program);
        if (restored.storage == ESP_ERR_NVS_NOT_FOUND) {
            ESP_LOGI(tag, "No stored program");
        } else if (restored.storage == ESP_OK && restored.validation &&
                   runner.stage(program, restored.fingerprint)) {
            standalone = restored.standalone;
            ESP_LOGI(tag, "Stored program staged, outputs disarmed");
        } else {
            ESP_LOGW(tag, "Stored program rejected (%s, JSON %u)",
                     esp_err_to_name(restored.storage),
                     static_cast<unsigned>(restored.validation.code));
        }
    } else {
        ESP_LOGW(tag, "Program storage unavailable: %s", esp_err_to_name(storage));
    }
#if CONFIG_AUTOMATION_SERIAL_PROVISIONING
    static ProgramReceiver receiver;
    if (storage == ESP_OK) {
        const auto status = receiver.begin();
        if (status == ESP_OK) ESP_LOGI(tag, "Serial provisioning ready");
        else ESP_LOGW(tag, "Serial provisioning unavailable: %s", esp_err_to_name(status));
    }
#endif

    if (standalone) {
        const auto run = runner.start_standalone(static_cast<std::uint64_t>(esp_timer_get_time() / 1000));
        if (run == RunStatus::running) ESP_LOGI(tag, "Standalone mode, waiting for a new input pulse");
        else ESP_LOGW(tag, "Standalone program not started (%d)", static_cast<int>(run));
    }

    constexpr TickType_t period = pdMS_TO_TICKS(10) > 0 ? pdMS_TO_TICKS(10) : 1;
    TickType_t tick = xTaskGetTickCount();
    TickType_t last_sample = tick - pdMS_TO_TICKS(100);
    for (;;) {
        const auto run = runner.tick(static_cast<std::uint64_t>(esp_timer_get_time() / 1000));
        if (run == RunStatus::expired) {
            ESP_LOGI(tag, "Program window expired, outputs disarmed");
        } else if (run == RunStatus::fault || run == RunStatus::safe_error) {
            ESP_LOGE(tag, "Control stopped (%d)", static_cast<int>(run));
        }
#if CONFIG_AUTOMATION_SERIAL_PROVISIONING
        receiver.poll(store, gps_io_v1, modes, runner);
#endif
        const auto now = xTaskGetTickCount();
        if (!runner.running() && io.state() == State::disarmed &&
            now - last_sample >= pdMS_TO_TICKS(100)) {
            last_sample = now;
            for (std::size_t channel = 1; channel <= channels; ++channel) {
                bool active = false;
                const auto status = io.input(channel, active);
                if (status != Status::ok) {
                    ESP_LOGE(tag, "Input %u fault (%d)", static_cast<unsigned>(channel),
                             static_cast<int>(status));
                    break;
                }
            }
            if (io.state() == State::disarmed) {
                std::uint16_t raw = 0;
                const auto status = io.analog(raw);
                if (status != Status::ok) {
                    ESP_LOGE(tag, "ADC fault (%d)", static_cast<int>(status));
                }
            }
        }
        if (xTaskDelayUntil(&tick, period) == pdFALSE) tick = xTaskGetTickCount();
    }
}
