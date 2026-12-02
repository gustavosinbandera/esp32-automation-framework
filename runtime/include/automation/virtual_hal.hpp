#pragma once

#include "automation/hal.hpp"

namespace automation {

class VirtualHal final : public Hal {
public:
    bool configure(const Profile& profile, const Modes& modes) override {
        if (profile.target != Target::simulated || !valid(profile, modes) || configured_) return false;
        profile_ = profile;
        modes_ = modes;
        configured_ = true;
        for (std::size_t i = 0; i < channels; ++i) inputs_[i] = profile.inputs[i].active_low;
        return force_safe();
    }

    bool force_safe() override {
        if (!configured_) return true;
        for (std::size_t i = 0; i < channels; ++i) levels_[i] = profile_.outputs[i].active_low;
        duties_.fill(0);
        return true;
    }

    bool read_input(std::size_t i, bool& level) override {
        if (!configured_ || i >= channels) return false;
        level = inputs_[i];
        return true;
    }

    bool write_output(std::size_t i, bool level) override {
        if (!configured_ || i >= channels || modes_[i] != Mode::digital) return false;
        levels_[i] = level;
        return true;
    }

    bool read_raw(std::uint16_t& sample) override {
        if (!configured_) return false;
        sample = sample_;
        return true;
    }

    bool write_duty(std::size_t i, unsigned percent) override {
        if (!configured_ || i >= channels || modes_[i] != Mode::pwm || percent > 100) return false;
        duties_[i] = percent;
        return true;
    }

    bool inject_input(std::size_t i, bool level) {
        if (!configured_ || i >= channels) return false;
        inputs_[i] = level;
        return true;
    }

    bool inject_adc(std::uint16_t sample) {
        if (!configured_ || sample > 4095) return false;
        sample_ = sample;
        return true;
    }

    const auto& levels() const { return levels_; }
    const auto& duties() const { return duties_; }

private:
    Profile profile_{};
    Modes modes_{};
    bool configured_ = false;
    std::array<bool, channels> inputs_{};
    std::array<bool, channels> levels_{};
    std::array<unsigned, channels> duties_{};
    std::uint16_t sample_ = 0;
};

}  // namespace automation
