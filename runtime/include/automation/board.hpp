#pragma once

#include <array>
#include <cstddef>
#include <cstdint>

namespace automation {

inline constexpr std::size_t channels = 8;
enum class Target { esp32, simulated };
enum class Mode { digital, pwm };
struct Input { int pin; bool active_low; };
struct Output { int pin; bool active_low; };
struct Analog { int pin; int unit; int channel; };
struct Profile {
    const char* id;
    unsigned version;
    Target target;
    std::array<Input, channels> inputs;
    std::array<Output, channels> outputs;
    Analog analog;
    std::array<int, 6> reserved;
    unsigned pwm_hz;
};
using Modes = std::array<Mode, channels>;

constexpr bool esp32_pin(int pin) {
    return (pin >= 0 && pin <= 5) || (pin >= 12 && pin <= 19) ||
           (pin >= 21 && pin <= 23) || (pin >= 25 && pin <= 27) ||
           (pin >= 32 && pin <= 39);
}

// GPIOs 6–11 belong to flash. GPIOs 1/3 are kept for the console.
constexpr bool assignable(Target target, int pin) {
    return target == Target::simulated ? pin >= 0 && pin < 64 :
           esp32_pin(pin) && pin != 1 && pin != 3 && pin != 37 && pin != 38;
}

constexpr bool valid(const Profile& profile, const Modes& modes) {
    if (!profile.id || !*profile.id || profile.version != 1 ||
        (profile.target != Target::esp32 && profile.target != Target::simulated) ||
        profile.pwm_hz < 1 || profile.pwm_hz > 500) return false;
    const auto& adc = profile.analog;
    if (adc.unit != 1 || adc.channel < 0 || adc.channel > 7) return false;
    constexpr int adc1_pins[]{36, 37, 38, 39, 32, 33, 34, 35};
    if (profile.target == Target::esp32 && adc.pin != adc1_pins[adc.channel]) return false;

    std::array<bool, 64> used{};
    const auto claim = [&](int pin) constexpr {
        if (!assignable(profile.target, pin) || used[pin]) return false;
        used[pin] = true;
        return true;
    };
    for (int pin : profile.reserved) {
        if (!claim(pin)) return false;
    }
    for (auto input : profile.inputs) {
        if (!claim(input.pin)) return false;
    }
    for (std::size_t i = 0; i < channels; ++i) {
        const auto output = profile.outputs[i];
        if (!claim(output.pin) || (profile.target == Target::esp32 && output.pin >= 34)) return false;
        if (modes[i] != Mode::digital && modes[i] != Mode::pwm) return false;
        if (modes[i] == Mode::pwm && output.active_low) return false;
    }
    return claim(adc.pin);
}

// Pin assignments adapted from esp32-gps-core, board_pins.hpp (see ARCHITECTURE.md).
inline constexpr Profile gps_io_v1{
    "gps_io_v1", 1, Target::esp32,
    {{{25, true}, {33, true}, {32, true}, {35, true},
      {21, true}, {36, true}, {39, true}, {22, true}}},
    {{{13, false}, {12, false}, {14, false}, {27, false},
      {26, false}, {15, false}, {2, false}, {5, false}}},
    {34, 1, 6}, {17, 16, 18, 19, 4, 23}, 500
};

inline constexpr Profile virtual_v1{
    "virtual_v1", 1, Target::simulated,
    {{{0, true}, {1, false}, {2, false}, {3, false},
      {4, false}, {5, false}, {6, false}, {7, false}}},
    {{{8, false}, {9, true}, {10, false}, {11, false},
      {12, false}, {13, false}, {14, false}, {15, false}}},
    {16, 1, 0}, {17, 18, 19, 20, 21, 22}, 500
};

inline constexpr Modes digital_modes{};
static_assert(valid(gps_io_v1, digital_modes));
static_assert(valid(virtual_v1, digital_modes));

}  // namespace automation
