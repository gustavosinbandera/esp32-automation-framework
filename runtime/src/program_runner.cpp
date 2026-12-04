#include "automation/program_runner.hpp"

namespace automation {

bool supports_loop(const Program& program) {
    if (program.output_count == 0) return false;
    std::size_t trigger = max_nodes;
    for (std::size_t i = 0; i < program.output_count; ++i) {
        std::size_t node = program.outputs[i].node;
        while (program.nodes[node].op == Op::on_delay || program.nodes[node].op == Op::cycle_compare ||
               program.nodes[node].op == Op::elapsed_timer)
            node = program.nodes[node].first;
        const auto& window = program.nodes[node];
        if (window.op != Op::pulse_window) return false;
        auto trigger_input = window.first;
        while (program.nodes[trigger_input].op == Op::invert ||
               program.nodes[trigger_input].op == Op::pulse_window) {
            trigger_input = program.nodes[trigger_input].first;
        }
        if (program.nodes[trigger_input].op != Op::input) return false;
        if (trigger != max_nodes && trigger != node) return false;
        trigger = node;
    }
    return true;
}

bool ProgramRunner::stage(const Program& program, std::uint32_t fingerprint) {
    if (running_ || faulted_ || validate(program, profile_, modes_) != EngineStatus::ok)
        return false;
    program_ = program;
    fingerprint_ = fingerprint;
    staged_ = true;
    return true;
}

RunStatus ProgramRunner::start(std::uint64_t now_ms, bool loop) {
    return start_impl(now_ms, loop, false);
}

RunStatus ProgramRunner::start_standalone(std::uint64_t now_ms) {
    return start_impl(now_ms, true, true);
}

RunStatus ProgramRunner::start_impl(std::uint64_t now_ms, bool loop, bool standalone) {
    if (running_) return RunStatus::busy;
    if (faulted_ || io_.state() != State::disarmed) return RunStatus::fault;
    if (!staged_) return RunStatus::no_program;
    if (loop && !supports_loop(program_)) return RunStatus::unsuitable_loop;
    if (engine_.load(program_, profile_, modes_) != EngineStatus::ok || io_.arm() != Status::ok)
        return finish(RunStatus::fault);

    duration_ms_ = loop ? loop_lease_ms : lease_ms;
    started_ms_ = now_ms;
    last_ms_ = now_ms;
    applied_ = {};
    signals_.fill(false);
    last_inputs_ = 0;
    standalone_ = standalone;
    running_ = true;
    return RunStatus::running;
}

RunStatus ProgramRunner::tick(std::uint64_t now_ms) {
    if (!running_) return RunStatus::idle;
    if (now_ms < last_ms_) return finish(RunStatus::fault);
    if (!standalone_ && now_ms - started_ms_ >= duration_ms_) return finish(RunStatus::expired);
    last_ms_ = now_ms;

    Sample sample{now_ms, {}, 0};
    last_inputs_ = 0;
    for (std::size_t i = 0; i < channels; ++i) {
        if (io_.input(i + 1, sample.inputs[i]) != Status::ok) return finish(RunStatus::fault);
        if (sample.inputs[i]) last_inputs_ |= static_cast<std::uint8_t>(1U << i);
    }
    if (io_.analog(sample.adc_raw) != Status::ok) return finish(RunStatus::fault);

    Outputs requested;
    if (engine_.step(sample, requested, &signals_) != EngineStatus::ok) return finish(RunStatus::fault);
    // Apply reductions before increases so a handover turns the old channel down first.
    for (const bool reduce : {true, false}) {
        for (std::size_t i = 0; i < channels; ++i) {
            const auto duty = requested.duty[i];
            const auto previous = applied_.duty[i];
            if (duty == previous || (duty < previous) != reduce) continue;
            const auto status = modes_[i] == Mode::pwm
                ? io_.pwm(i + 1, duty) : io_.digital(i + 1, duty != 0);
            if (status != Status::ok) return finish(RunStatus::fault);
        }
    }
    applied_ = requested;
    return RunStatus::running;
}

bool ProgramRunner::inspect_inputs(std::uint8_t& mask) {
    if (running_) {
        mask = last_inputs_;
        return true;
    }
    if (io_.state() != State::disarmed) return false;
    std::uint8_t result = 0;
    for (std::size_t i = 0; i < channels; ++i) {
        bool active = false;
        if (io_.input(i + 1, active) != Status::ok) return false;
        if (active) result |= static_cast<std::uint8_t>(1U << i);
    }
    mask = result;
    return true;
}

RunStatus ProgramRunner::stop() {
    return finish(RunStatus::stopped);
}

RunStatus ProgramRunner::finish(RunStatus reason) {
    running_ = false;
    engine_.reset();
    const auto result = io_.stop();
    faulted_ = faulted_ || reason == RunStatus::fault || io_.state() == State::fault ||
               result != Status::ok;
    if (result != Status::ok) return RunStatus::safe_error;
    applied_ = {};
    return faulted_ ? RunStatus::fault : reason;
}

}  // namespace automation
