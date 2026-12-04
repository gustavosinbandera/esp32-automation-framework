#pragma once

#include "automation/board.hpp"

namespace automation {

inline constexpr std::size_t max_nodes = 128;
inline constexpr std::uint32_t max_pulse_window_ms = 16000;
inline constexpr std::uint16_t max_loop_iterations = 1000;
enum class Op : std::uint8_t { literal, input, adc_at_least, invert, all, any, on_delay, pulse_window, cycle_compare, elapsed_timer };
inline constexpr std::uint8_t no_reset_input = 255;
enum class CycleMetric : std::uint8_t { iteration, elapsed_ms };
enum class Compare : std::uint8_t { equal, at_least, less_than };

struct Node {
    Op op = Op::literal;
    std::uint8_t first = 0;
    std::uint8_t second = 0;
    std::uint32_t parameter = 0;
    std::uint16_t iterations = 1;
    CycleMetric metric = CycleMetric::iteration;
    Compare comparison = Compare::equal;
    bool auto_reset = false;
};

struct OutputBinding {
    std::uint8_t channel = 0; // 1–8
    std::uint8_t node = 0;    // Index into the ordered program
    std::uint8_t duty = 0;    // Digital uses 100; PWM uses 0–100
};

struct Program {
    std::uint16_t version = 1;
    std::size_t node_count = 0;
    std::size_t output_count = 0;
    std::array<Node, max_nodes> nodes{};
    std::array<OutputBinding, channels> outputs{};
};

enum class EngineStatus {
    ok, invalid_profile, invalid_size, invalid_version, invalid_node,
    invalid_output, inactive, invalid_sample, clock_reversed
};

struct Sample {
    std::uint64_t now_ms;
    std::array<bool, channels> inputs;
    std::uint16_t adc_raw;
};

// Logical intent only. A zero duty is inactive regardless of pin polarity.
struct Outputs {
    std::array<unsigned, channels> duty{};
};

EngineStatus validate(const Program& program, const Profile& profile, const Modes& modes);

class Engine final {
public:
    EngineStatus load(const Program& program, const Profile& profile, const Modes& modes);
    EngineStatus step(const Sample& sample, Outputs& outputs,
                      std::array<bool, max_nodes>* trace = nullptr);

    std::uint32_t delay_remaining_ms(std::size_t index) const;

    int loop_iteration(std::size_t index) const;

    // Clears timer state and requires an explicit load before any new steps.
    void reset();

private:
    struct Timer {
        bool running = false;
        bool previous = false;
        std::uint64_t since_ms = 0;
        std::uint16_t iteration = 0;
        bool repeat_pending = false;
        std::uint64_t completed_ms = 0;
    };

    Program program_{};
    std::array<Timer, max_nodes> timers_{};
    std::uint64_t last_ms_ = 0;
    bool loaded_ = false;
    bool stepped_ = false;
};

}  // namespace automation
