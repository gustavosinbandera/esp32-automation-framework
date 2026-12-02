#include "esp_hal.hpp"

#include <algorithm>

#include "driver/gpio.h"
#include "driver/ledc.h"

namespace automation {
namespace {

constexpr auto speed = LEDC_LOW_SPEED_MODE;
constexpr auto timer = LEDC_TIMER_0;
constexpr unsigned resolution = 10;

bool configure_gpio(int pin, gpio_mode_t mode) {
    gpio_config_t config{};
    config.pin_bit_mask = std::uint64_t{1} << pin;
    config.mode = mode;
    config.pull_up_en = GPIO_PULLUP_DISABLE;
    config.pull_down_en = GPIO_PULLDOWN_DISABLE;
    config.intr_type = GPIO_INTR_DISABLE;
    return gpio_config(&config) == ESP_OK;
}

}  // namespace

bool EspHal::configure(const Profile& profile, const Modes& modes) {
    if (claimed_ || profile.target != Target::esp32 || !valid(profile, modes)) return false;
    profile_ = profile;
    modes_ = modes;
    claimed_ = true;
    if (!force_safe()) return false;
    for (const auto input : profile_.inputs) {
        if (!configure_gpio(input.pin, GPIO_MODE_INPUT)) return false;
    }

    if (std::find(modes_.begin(), modes_.end(), Mode::pwm) != modes_.end()) {
        ledc_timer_config_t config{};
        config.speed_mode = speed;
        config.timer_num = timer;
        config.duty_resolution = LEDC_TIMER_10_BIT;
        config.freq_hz = profile_.pwm_hz;
        config.clk_cfg = LEDC_AUTO_CLK;
        if (ledc_timer_config(&config) != ESP_OK) return false;
    }

    for (std::size_t i = 0; i < channels; ++i) {
        if (modes_[i] != Mode::pwm) continue;
        ledc_channel_config_t config{};
        config.gpio_num = profile_.outputs[i].pin;
        config.speed_mode = speed;
        config.channel = static_cast<ledc_channel_t>(i);
        config.timer_sel = timer;
        config.duty = 0;
        pwm_touched_[i] = true;
        if (ledc_channel_config(&config) != ESP_OK) return false;
    }

    adc_oneshot_unit_init_cfg_t unit{};
    unit.unit_id = ADC_UNIT_1;
    if (adc_oneshot_new_unit(&unit, &adc_) != ESP_OK) return false;
    adc_oneshot_chan_cfg_t analog{};
    analog.bitwidth = ADC_BITWIDTH_12;
    analog.atten = ADC_ATTEN_DB_12;
    if (adc_oneshot_config_channel(adc_, static_cast<adc_channel_t>(profile_.analog.channel),
                                   &analog) != ESP_OK) {
        adc_oneshot_del_unit(adc_);
        adc_ = nullptr;
        return false;
    }
    ready_ = true;
    return true;
}

bool EspHal::force_safe() {
    if (!claimed_) return true;
    bool success = true;
    for (std::size_t i = 0; i < channels; ++i) {
        const auto output = profile_.outputs[i];
        const bool latch = gpio_set_level(static_cast<gpio_num_t>(output.pin),
                                          output.active_low) == ESP_OK;
        // PWM channels keep their routing. ledc_stop drives their idle level.
        const bool safe = pwm_touched_[i]
            ? ledc_stop(speed, static_cast<ledc_channel_t>(i), 0) == ESP_OK
            : latch && configure_gpio(output.pin, GPIO_MODE_OUTPUT);
        success = latch && safe && success;
    }
    return success;
}

bool EspHal::read_input(std::size_t i, bool& level) {
    if (!ready_ || i >= channels) return false;
    level = gpio_get_level(static_cast<gpio_num_t>(profile_.inputs[i].pin)) != 0;
    return true;
}

bool EspHal::write_output(std::size_t i, bool level) {
    return ready_ && i < channels && modes_[i] == Mode::digital &&
           gpio_set_level(static_cast<gpio_num_t>(profile_.outputs[i].pin), level) == ESP_OK;
}

bool EspHal::read_raw(std::uint16_t& sample) {
    if (!ready_) return false;
    int raw = 0;
    if (adc_oneshot_read(adc_, static_cast<adc_channel_t>(profile_.analog.channel),
                         &raw) != ESP_OK) return false;
    if (raw < 0 || raw > 4095) return false;
    sample = static_cast<std::uint16_t>(raw);
    return true;
}

bool EspHal::write_duty(std::size_t i, unsigned percent) {
    if (!ready_ || i >= channels || modes_[i] != Mode::pwm || percent > 100) return false;
    const unsigned ticks = ((1U << resolution) * percent + 50) / 100;
    const auto channel = static_cast<ledc_channel_t>(i);
    return ledc_set_duty(speed, channel, ticks) == ESP_OK &&
           ledc_update_duty(speed, channel) == ESP_OK;
}

}  // namespace automation
