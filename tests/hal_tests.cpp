#include "automation/virtual_hal.hpp"

#include <cstdlib>
#include <iostream>
#include <string_view>

using namespace automation;

#define CHECK(expression) do { \
    if (!(expression)) { \
        std::cerr << __LINE__ << ": " << #expression << '\n'; \
        std::exit(EXIT_FAILURE); \
    } \
} while (false)

namespace {

class ProbeHal final : public Hal {
public:
    VirtualHal model;
    bool fail_configure = false;
    bool fail_io = false;
    bool fail_safe = false;
    unsigned starts = 0;
    unsigned safe_attempts = 0;

    bool configure(const Profile& profile, const Modes& modes) override {
        ++starts;
        return model.configure(profile, modes) && !fail_configure;
    }

    bool force_safe() override {
        ++safe_attempts;
        return !fail_safe && model.force_safe();
    }

    bool read_input(std::size_t i, bool& level) override {
        return model.read_input(i, level) && !fail_io;
    }

    bool write_output(std::size_t i, bool level) override {
        return model.write_output(i, level) && !fail_io;
    }

    bool read_raw(std::uint16_t& sample) override {
        return model.read_raw(sample) && !fail_io;
    }

    bool write_duty(std::size_t i, unsigned percent) override {
        return model.write_duty(i, percent) && !fail_io;
    }
};

void profiles() {
    constexpr std::array<int, channels> inputs{25, 33, 32, 35, 21, 36, 39, 22};
    constexpr std::array<int, channels> outputs{13, 12, 14, 27, 26, 15, 2, 5};
    CHECK(valid(gps_io_v1, digital_modes));
    CHECK(valid(virtual_v1, digital_modes));
    CHECK((gps_io_v1.reserved == std::array<int, 6>{17, 16, 18, 19, 4, 23}));
    for (std::size_t i = 0; i < channels; ++i) {
        CHECK(gps_io_v1.inputs[i].pin == inputs[i] && gps_io_v1.inputs[i].active_low);
        CHECK(gps_io_v1.outputs[i].pin == outputs[i] && !gps_io_v1.outputs[i].active_low);
    }
    CHECK(gps_io_v1.analog.pin == 34 && gps_io_v1.analog.channel == 6);
    Modes all_pwm;
    all_pwm.fill(Mode::pwm);
    CHECK(valid(gps_io_v1, all_pwm));

    auto altered = gps_io_v1;
    altered.outputs[0].pin = 7;
    CHECK(!valid(altered, digital_modes));
    altered.outputs[0].pin = 35;
    altered.inputs[3].pin = 0;
    CHECK(!valid(altered, digital_modes));
    altered.outputs[0].pin = 16;
    CHECK(!valid(altered, digital_modes));
    altered = gps_io_v1;
    altered.analog.channel = 5;
    CHECK(!valid(altered, digital_modes));
    altered = gps_io_v1;
    altered.pwm_hz = 0;
    CHECK(!valid(altered, digital_modes));
    altered.pwm_hz = 501;
    CHECK(!valid(altered, digital_modes));
    altered = gps_io_v1;
    altered.inputs[0].pin = altered.outputs[0].pin;
    CHECK(!valid(altered, digital_modes));
    CHECK(!valid(virtual_v1, all_pwm));  // Output 2 is active-low.
}

void virtual_io() {
    VirtualHal hal;
    IoManager io(hal);
    auto modes = digital_modes;
    modes[7] = Mode::pwm;
    CHECK(io.start(virtual_v1, modes) == Status::ok);
    CHECK(io.state() == State::disarmed);
    CHECK(!hal.levels()[0] && hal.levels()[1] && hal.duties()[7] == 0);

    bool active = true;
    CHECK(io.input(1, active) == Status::ok && !active);
    CHECK(hal.inject_input(0, false));
    CHECK(io.input(1, active) == Status::ok && active);
    CHECK(hal.inject_input(1, true));
    CHECK(io.input(2, active) == Status::ok && active);
    std::uint16_t raw = 0;
    CHECK(hal.inject_adc(4095) && !hal.inject_adc(4096));
    CHECK(io.analog(raw) == Status::ok && raw == 4095);

    CHECK(io.arm() == Status::ok);
    CHECK(io.digital(1, true) == Status::ok && hal.levels()[0]);
    CHECK(io.digital(2, true) == Status::ok && !hal.levels()[1]);
    CHECK(io.pwm(8, 100) == Status::ok && hal.duties()[7] == 100);
    CHECK(io.pwm(8, 0) == Status::ok && hal.duties()[7] == 0);
    CHECK(io.pwm(8, 35) == Status::ok && hal.duties()[7] == 35);
    CHECK(io.stop() == Status::ok && io.state() == State::disarmed);
    CHECK(!hal.levels()[0] && hal.levels()[1] && hal.duties()[7] == 0);
    CHECK(io.arm() == Status::ok && hal.duties()[7] == 0);
}

void rejections() {
    ProbeHal hal;
    IoManager io(hal);
    auto altered = virtual_v1;
    altered.inputs[0].pin = -1;
    CHECK(io.start(altered, digital_modes) == Status::invalid_resource);
    CHECK(io.state() == State::uninitialized && hal.starts == 0 && hal.safe_attempts == 0);
    CHECK(io.arm() == Status::inactive);
    CHECK(io.stop() == Status::inactive);

    auto modes = digital_modes;
    modes[0] = Mode::pwm;
    CHECK(io.start(virtual_v1, modes) == Status::ok);
    CHECK(io.start(virtual_v1, modes) == Status::inactive && hal.starts == 1);
    CHECK(io.digital(2, true) == Status::inactive);
    CHECK(io.pwm(1, 50) == Status::inactive);
    CHECK(io.arm() == Status::ok);
    bool active = true;
    CHECK(io.input(0, active) == Status::invalid_resource && active);
    CHECK(io.input(9, active) == Status::invalid_resource && active);
    CHECK(io.digital(1, true) == Status::invalid_resource);
    CHECK(io.pwm(2, 50) == Status::invalid_resource);
    CHECK(io.pwm(1, 101) == Status::invalid_resource);
    CHECK(io.pwm(1, 50) == Status::ok);
    CHECK(io.pwm(1, 101) == Status::invalid_resource && hal.model.duties()[0] == 50);
}

void faults() {
    ProbeHal partial;
    partial.fail_configure = true;
    IoManager initial(partial);
    CHECK(initial.start(virtual_v1, digital_modes) == Status::io_error);
    CHECK(initial.state() == State::fault && partial.safe_attempts == 1);
    CHECK(initial.arm() == Status::inactive);

    ProbeHal hal;
    IoManager io(hal);
    CHECK(io.start(virtual_v1, digital_modes) == Status::ok && io.arm() == Status::ok);
    hal.fail_io = true;
    CHECK(io.digital(1, true) == Status::io_error && !hal.model.levels()[0]);
    CHECK(io.state() == State::fault && hal.safe_attempts == 2);
    CHECK(io.stop() == Status::ok && io.state() == State::fault);
    CHECK(io.arm() == Status::inactive);

    ProbeHal read_failure;
    IoManager reader(read_failure);
    CHECK(reader.start(virtual_v1, digital_modes) == Status::ok);
    CHECK(reader.arm() == Status::ok && reader.digital(1, true) == Status::ok);
    read_failure.fail_io = true;
    read_failure.fail_safe = true;
    std::uint16_t raw = 100;
    CHECK(reader.analog(raw) == Status::safe_error && raw == 100);
    CHECK(reader.state() == State::fault && read_failure.model.levels()[0]);
    read_failure.fail_safe = false;
    CHECK(reader.stop() == Status::ok && !read_failure.model.levels()[0]);
    CHECK(reader.state() == State::fault);

    ProbeHal failed_boot;
    failed_boot.fail_safe = true;
    IoManager unsafe(failed_boot);
    CHECK(unsafe.start(virtual_v1, digital_modes) == Status::safe_error);
    CHECK(unsafe.state() == State::fault && unsafe.arm() == Status::inactive);
}

}  // namespace

int main(int argc, char** argv) {
    CHECK(argc == 2);
    const std::string_view suite(argv[1]);
    if (suite == "profiles") profiles();
    else if (suite == "virtual") virtual_io();
    else if (suite == "rejections") rejections();
    else if (suite == "faults") faults();
    else CHECK(false);
}
