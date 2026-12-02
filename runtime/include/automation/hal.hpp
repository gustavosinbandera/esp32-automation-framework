#pragma once

#include "automation/board.hpp"

namespace automation {

class Gpio {
public:
    virtual ~Gpio() = default;
    virtual bool read_input(std::size_t index, bool& level) = 0;
    virtual bool write_output(std::size_t index, bool level) = 0;
};

class Adc {
public:
    virtual ~Adc() = default;
    virtual bool read_raw(std::uint16_t& sample) = 0;
};

class Pwm {
public:
    virtual ~Pwm() = default;
    virtual bool write_duty(std::size_t index, unsigned percent) = 0;
};

class Hal : public Gpio, public Adc, public Pwm {
public:
    virtual bool configure(const Profile& profile, const Modes& modes) = 0;
    // Must attempt every touched output, including after partial configuration.
    virtual bool force_safe() = 0;
};

enum class Status { ok, invalid_resource, inactive, io_error, safe_error };
enum class State { uninitialized, disarmed, armed, fault };

// One caller owns the instance and adapter. Public channel numbers are 1–8.
class IoManager final {
public:
    explicit IoManager(Hal& hal) : hal_(hal) {}
    IoManager(const IoManager&) = delete;
    IoManager& operator=(const IoManager&) = delete;

    State state() const { return state_; }

    Status start(const Profile& profile, const Modes& modes) {
        if (state_ != State::uninitialized) return Status::inactive;
        if (!valid(profile, modes)) return Status::invalid_resource;
        profile_ = profile;
        modes_ = modes;
        if (!hal_.configure(profile_, modes_)) return fault();
        if (!hal_.force_safe()) {
            state_ = State::fault;
            return Status::safe_error;
        }
        state_ = State::disarmed;
        return Status::ok;
    }

    Status arm() {
        if (state_ != State::disarmed) return Status::inactive;
        state_ = State::armed;
        return Status::ok;
    }

    Status stop() {
        if (state_ == State::uninitialized) return Status::inactive;
        if (!hal_.force_safe()) {
            state_ = State::fault;
            return Status::safe_error;
        }
        if (state_ != State::fault) state_ = State::disarmed;
        return Status::ok;
    }

    Status input(std::size_t channel, bool& active) {
        if (!valid_channel(channel)) return Status::invalid_resource;
        if (!ready()) return Status::inactive;
        bool level = false;
        if (!hal_.read_input(channel - 1, level)) return fault();
        active = level != profile_.inputs[channel - 1].active_low;
        return Status::ok;
    }

    Status analog(std::uint16_t& sample) {
        if (!ready()) return Status::inactive;
        std::uint16_t raw = 0;
        if (!hal_.read_raw(raw)) return fault();
        sample = raw;
        return Status::ok;
    }

    Status digital(std::size_t channel, bool active) {
        if (!valid_channel(channel) || modes_[channel - 1] != Mode::digital)
            return Status::invalid_resource;
        if (state_ != State::armed) return Status::inactive;
        const auto index = channel - 1;
        return hal_.write_output(index, active != profile_.outputs[index].active_low)
            ? Status::ok : fault();
    }

    Status pwm(std::size_t channel, unsigned percent) {
        if (!valid_channel(channel) || percent > 100 || modes_[channel - 1] != Mode::pwm)
            return Status::invalid_resource;
        if (state_ != State::armed) return Status::inactive;
        return hal_.write_duty(channel - 1, percent) ? Status::ok : fault();
    }

private:
    static constexpr bool valid_channel(std::size_t channel) {
        return channel >= 1 && channel <= channels;
    }

    bool ready() const { return state_ == State::armed || state_ == State::disarmed; }

    Status fault() {
        state_ = State::fault;
        return hal_.force_safe() ? Status::io_error : Status::safe_error;
    }

    Hal& hal_;
    Profile profile_{};
    Modes modes_{};
    State state_ = State::uninitialized;
};

}  // namespace automation
