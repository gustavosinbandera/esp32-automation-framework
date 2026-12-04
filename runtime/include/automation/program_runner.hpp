#pragma once

#include "automation/engine.hpp"
#include "automation/hal.hpp"

namespace automation {

enum class RunStatus { idle, running, busy, no_program, unsuitable_loop, stopped, expired, fault, safe_error };

// Requires a validated program. Every output must derive from one pulse window.
bool supports_loop(const Program& program);

// A single owner calls this runner and its IoManager. Time is monotonic milliseconds.
class ProgramRunner final {
public:
    static constexpr std::uint64_t lease_ms = 2000;
    static constexpr std::uint64_t loop_lease_ms = 300000;

    ProgramRunner(IoManager& io, const Profile& profile, const Modes& modes)
        : io_(io), profile_(profile), modes_(modes) {}

    bool stage(const Program& program, std::uint32_t fingerprint = 0);
    void clear_stage() { if (!running_) staged_ = false; }
    RunStatus start(std::uint64_t now_ms, bool loop = false);
    RunStatus start_standalone(std::uint64_t now_ms);
    RunStatus tick(std::uint64_t now_ms);
    RunStatus stop();
    bool running() const { return running_; }
    bool standalone() const { return running_ && standalone_; }
    bool inspect_inputs(std::uint8_t& mask);
    const Outputs& applied() const { return applied_; }
    std::uint32_t fingerprint() const { return fingerprint_; }
    std::size_t trace_size() const { return running_ ? program_.node_count : 0; }
    bool node_active(std::size_t index) const { return index < trace_size() && signals_[index]; }
    int loop_iteration(std::size_t index) const {
        return index < trace_size() ? engine_.loop_iteration(index) : -1;
    }
    std::uint32_t delay_remaining_ms(std::size_t index) const {
        return index < trace_size() ? engine_.delay_remaining_ms(index) : 0;
    }

private:
    RunStatus start_impl(std::uint64_t now_ms, bool loop, bool standalone);
    RunStatus finish(RunStatus reason);

    IoManager& io_;
    Profile profile_;
    Modes modes_;
    Program program_{};
    Engine engine_{};
    Outputs applied_{};
    std::array<bool, max_nodes> signals_{};
    std::uint32_t fingerprint_ = 0;
    std::uint8_t last_inputs_ = 0;
    std::uint64_t duration_ms_ = lease_ms;
    std::uint64_t started_ms_ = 0;
    std::uint64_t last_ms_ = 0;
    bool staged_ = false;
    bool running_ = false;
    bool standalone_ = false;
    bool faulted_ = false;
};

}  // namespace automation
