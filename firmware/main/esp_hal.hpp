#pragma once

#include "automation/hal.hpp"
#include "esp_adc/adc_oneshot.h"

namespace automation {

class EspHal final : public Hal {
public:
    bool configure(const Profile& profile, const Modes& modes) override;
    bool force_safe() override;
    bool read_input(std::size_t index, bool& level) override;
    bool write_output(std::size_t index, bool level) override;
    bool read_raw(std::uint16_t& sample) override;
    bool write_duty(std::size_t index, unsigned percent) override;

private:
    Profile profile_{};
    Modes modes_{};
    std::array<bool, channels> pwm_touched_{};
    adc_oneshot_unit_handle_t adc_ = nullptr;
    bool claimed_ = false;
    bool ready_ = false;
};

}  // namespace automation
