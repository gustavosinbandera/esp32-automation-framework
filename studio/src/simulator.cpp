#include "automation/program_json.hpp"

#include <array>
#include <cstdio>

namespace {
using namespace automation;

Engine engine;
Outputs outputs;
std::array<bool, max_nodes> signals;
std::array<char, 128> diagnostic{};

void describe(const JsonResult& result) {
    const auto field = result.field.empty() ? "-" : result.field.data();
    const auto length = result.field.empty() ? 1 : static_cast<int>(result.field.size());
    const auto code = static_cast<unsigned>(result.code);
    const auto offset = static_cast<unsigned>(result.offset);
    if (result.section == JsonSection::nodes || result.section == JsonSection::outputs) {
        std::snprintf(diagnostic.data(), diagnostic.size(), "%u|%s[%u]|%.*s|%u", code,
                      result.section == JsonSection::nodes ? "nodes" : "outputs",
                      static_cast<unsigned>(result.index), length, field, offset);
    } else {
        std::snprintf(diagnostic.data(), diagnostic.size(), "%u|%s|%.*s|%u", code,
                      result.section == JsonSection::board ? "board" : "root",
                      length, field, offset);
    }
}
}  // namespace

extern "C" {
int studio_load(const char* data, unsigned size, unsigned virtual_board, unsigned pwm_mask, int activate) {
    if (!data || pwm_mask > 255 || virtual_board > 1) return 0;
    const auto& profile = virtual_board ? automation::virtual_v1 : automation::gps_io_v1;
    auto modes = automation::digital_modes;
    for (std::size_t i = 0; i < modes.size(); ++i) {
        if ((pwm_mask & (1U << i)) != 0) modes[i] = automation::Mode::pwm;
    }
    automation::Program candidate;
    const auto result = automation::decode_program_json({data, size}, profile, modes, candidate);
    if (!result) {
        describe(result);
        return 0;
    }
    diagnostic[0] = '\0';
    if (!activate) return 1;
    outputs = {};
    signals.fill(false);
    return engine.load(candidate, profile, modes) == automation::EngineStatus::ok;
}

const char* studio_error() { return diagnostic.data(); }

int studio_step(unsigned time_ms, unsigned input_mask, unsigned adc) {
    outputs = {};
    if (input_mask > 255 || adc > 4095) return 0;
    automation::Sample sample{time_ms, {}, static_cast<std::uint16_t>(adc)};
    for (std::size_t i = 0; i < sample.inputs.size(); ++i) {
        sample.inputs[i] = (input_mask & (1U << i)) != 0;
    }
    return engine.step(sample, outputs, &signals) == automation::EngineStatus::ok;
}

int studio_signal(unsigned index) {
    return index < signals.size() && signals[index];
}

unsigned studio_delay_remaining(unsigned index) {
    return engine.delay_remaining_ms(index);
}

int studio_loop_iteration(unsigned index) { return engine.loop_iteration(index); }

unsigned studio_duty(unsigned index) {
    return index < outputs.duty.size() ? outputs.duty[index] : 0;
}
}
