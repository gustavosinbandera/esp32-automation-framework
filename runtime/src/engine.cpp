#include "automation/engine.hpp"

namespace automation {
namespace {

bool valid_node(const Node& node, std::size_t index) {
    switch (node.op) {
        case Op::literal:
            return node.first == 0 && node.second == 0 && node.parameter <= 1;
        case Op::input:
            return node.first >= 1 && node.first <= channels &&
                   node.second == 0 && node.parameter == 0;
        case Op::adc_at_least:
            return node.first == 0 && node.second == 0 && node.parameter <= 4095;
        case Op::invert:
            return node.first < index && node.second == 0 && node.parameter == 0;
        case Op::all:
        case Op::any:
            return node.first < index && node.second < index && node.parameter == 0;
        case Op::on_delay:
            return node.first < index && node.second == 0;
        case Op::elapsed_timer:
            return node.first < index && (node.second == no_reset_input || node.second < index) &&
                   node.parameter > 0;
        case Op::cycle_compare:
            return node.first < index && node.second == 0 && node.comparison <= Compare::less_than &&
                   ((node.metric == CycleMetric::iteration && node.parameter < max_loop_iterations) ||
                    node.metric == CycleMetric::elapsed_ms);
        case Op::pulse_window:
            return node.first < index && node.second == 0 &&
                   node.parameter > 0 && node.parameter <= max_pulse_window_ms &&
                   node.iterations > 0 && node.iterations <= max_loop_iterations;
    }
    return false;
}

}  // namespace

EngineStatus validate(const Program& program, const Profile& profile, const Modes& modes) {
    if (!valid(profile, modes)) return EngineStatus::invalid_profile;
    if (program.version != 1) return EngineStatus::invalid_version;
    if (program.node_count > program.nodes.size() || program.output_count > program.outputs.size())
        return EngineStatus::invalid_size;

    for (std::size_t i = 0; i < program.node_count; ++i) {
        const auto& node = program.nodes[i];
        if (!valid_node(node, i) ||
            (node.op == Op::cycle_compare && program.nodes[node.first].op != Op::pulse_window &&
             (program.nodes[node.first].op != Op::elapsed_timer || node.metric != CycleMetric::elapsed_ms)))
            return EngineStatus::invalid_node;
    }
    std::array<bool, channels> used{};
    for (std::size_t i = 0; i < program.output_count; ++i) {
        const auto output = program.outputs[i];
        if (output.channel == 0 || output.channel > channels || output.node >= program.node_count ||
            output.duty > 100) return EngineStatus::invalid_output;
        const auto index = output.channel - 1;
        if (used[index] || (modes[index] == Mode::digital && output.duty != 100))
            return EngineStatus::invalid_output;
        used[index] = true;
    }
    return EngineStatus::ok;
}

EngineStatus Engine::load(const Program& program, const Profile& profile, const Modes& modes) {
    reset();
    const auto status = validate(program, profile, modes);
    if (status == EngineStatus::ok) {
        program_ = program;
        loaded_ = true;
    }
    return status;
}

std::uint32_t Engine::delay_remaining_ms(std::size_t index) const {
    if (!loaded_ || !stepped_ || index >= program_.node_count) return 0;
    const auto& node = program_.nodes[index];
    const auto& timer = timers_[index];
    if ((node.op != Op::on_delay && node.op != Op::elapsed_timer) || !timer.running) return 0;
    const auto elapsed = last_ms_ - timer.since_ms;
    return elapsed < node.parameter ? node.parameter - static_cast<std::uint32_t>(elapsed) : 0;
}

int Engine::loop_iteration(std::size_t index) const {
    if (!loaded_ || index >= program_.node_count || program_.nodes[index].op != Op::pulse_window ||
        !timers_[index].running) return -1;
    return timers_[index].iteration;
}

void Engine::reset() {
    timers_.fill({});
    loaded_ = false;
    stepped_ = false;
}

EngineStatus Engine::step(const Sample& sample, Outputs& outputs,
                          std::array<bool, max_nodes>* trace) {
    outputs = {};
    if (trace) trace->fill(false);
    if (!loaded_) return EngineStatus::inactive;
    if (sample.adc_raw > 4095 || (stepped_ && sample.now_ms < last_ms_)) {
        reset();
        return sample.adc_raw > 4095 ? EngineStatus::invalid_sample : EngineStatus::clock_reversed;
    }
    const bool first_step = !stepped_;
    stepped_ = true;
    last_ms_ = sample.now_ms;
    std::array<bool, max_nodes> values{};
    for (std::size_t i = 0; i < program_.node_count; ++i) {
        const auto node = program_.nodes[i];
        switch (node.op) {
            case Op::literal: values[i] = node.parameter != 0; break;
            case Op::input: values[i] = sample.inputs[node.first - 1]; break;
            case Op::adc_at_least: values[i] = sample.adc_raw >= node.parameter; break;
            case Op::invert: values[i] = !values[node.first]; break;
            case Op::all: values[i] = values[node.first] && values[node.second]; break;
            case Op::any: values[i] = values[node.first] || values[node.second]; break;
            case Op::on_delay: {
                auto& timer = timers_[i];
                if (!values[node.first]) {
                    timer.running = false;
                    break;
                }
                if (!timer.running) timer = {true, false, sample.now_ms};
                values[i] = sample.now_ms - timer.since_ms >= node.parameter;
                break;
            }
            case Op::elapsed_timer: {
                auto& timer = timers_[i];
                if (!values[node.first]) {
                    timer = {};
                    break;
                }
                if (!timer.running || (node.second != no_reset_input && values[node.second]) ||
                    (timer.repeat_pending && sample.now_ms > timer.completed_ms)) {
                    timer = {true, false, sample.now_ms};
                }
                values[i] = sample.now_ms - timer.since_ms >= node.parameter;
                if (values[i] && node.auto_reset && !timer.repeat_pending) {
                    timer.repeat_pending = true;
                    timer.completed_ms = sample.now_ms;
                }
                break;
            }
            case Op::cycle_compare: {
                const auto& cycle = timers_[node.first];
                if (!cycle.running) break;
                const auto value = node.metric == CycleMetric::iteration
                    ? cycle.iteration : sample.now_ms - cycle.since_ms;
                switch (node.comparison) {
                    case Compare::equal: values[i] = value == node.parameter; break;
                    case Compare::at_least: values[i] = value >= node.parameter; break;
                    case Compare::less_than: values[i] = value < node.parameter; break;
                }
                break;
            }
            case Op::pulse_window: {
                auto& timer = timers_[i];
                const bool high = values[node.first];
                const bool rising = !first_step && high && !timer.previous;
                timer.previous = high;
                if (timer.running) {
                    // The expiry sample is inactive, resetting any downstream delays.
                    if (sample.now_ms - timer.since_ms >= node.parameter) {
                        timer.running = false;
                        timer.repeat_pending = timer.iteration + 1 < node.iterations;
                        timer.since_ms = sample.now_ms;
                    }
                } else if (timer.repeat_pending ? sample.now_ms > timer.since_ms : rising) {
                    timer.iteration = timer.repeat_pending ? timer.iteration + 1 : 0;
                    timer.repeat_pending = false;
                    timer.running = true;
                    timer.since_ms = sample.now_ms;
                }
                values[i] = timer.running;
                break;
            }
        }
    }

    if (trace) *trace = values;
    for (std::size_t i = 0; i < program_.output_count; ++i) {
        const auto output = program_.outputs[i];
        if (values[output.node]) outputs.duty[output.channel - 1] = output.duty;
    }
    return EngineStatus::ok;
}

}  // namespace automation
