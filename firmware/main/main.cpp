#include "esp_hal.hpp"

#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "sdkconfig.h"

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
    const auto startup = io.start(gps_io_v1, boot_modes());
    if (startup != Status::ok) {
        ESP_LOGE(tag, "Board initialization failed (%d)", static_cast<int>(startup));
        return;
    }

    ESP_LOGI(tag, "%s ready, outputs disarmed", gps_io_v1.id);
    TickType_t tick = xTaskGetTickCount();
    for (;;) {
        for (std::size_t channel = 1; channel <= channels; ++channel) {
            bool active = false;
            const auto status = io.input(channel, active);
            if (status != Status::ok) {
                ESP_LOGE(tag, "Input %u fault (%d)", static_cast<unsigned>(channel),
                         static_cast<int>(status));
                return;
            }
        }
        std::uint16_t raw = 0;
        const auto status = io.analog(raw);
        if (status != Status::ok) {
            ESP_LOGE(tag, "ADC fault (%d)", static_cast<int>(status));
            return;
        }
        xTaskDelayUntil(&tick, pdMS_TO_TICKS(100));
    }
}
