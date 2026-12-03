#pragma once

#include "automation/engine.hpp"
#include "automation/hal.hpp"

namespace automation {

enum class RunStatus { idle, running, busy, no_program, unsuitable_loop, stopped, expired, fault, safe_error };

// A single owner calls this runner and its IoManager. Time is monotonic milliseconds.
class ProgramRunner final {
public:
    static constexpr std::uint64_t lease_ms = 2000;
    static constexpr std::uint64_t loop_lease_ms = 300000;

    ProgramRunner(IoManager& io, const Profile& profile, const Modes& modes)
        : io_(io), profile_(profile), modes_(modes) {}

    bool stage(const Program& program);
    void clear_stage() { if (!running_) staged_ = false; }
    RunStatus start(std::uint64_t now_ms, bool loop = false);
    RunStatus tick(std::uint64_t now_ms);
    RunStatus stop();
    bool running() const { return running_; }
    bool inspect_inputs(std::uint8_t& mask);
    const Outputs& applied() const { return applied_; }

private:
    RunStatus finish(RunStatus reason);

    IoManager& io_;
    Profile profile_;
    Modes modes_;
    Program program_{};
    Engine engine_{};
    Outputs applied_{};
    std::uint8_t last_inputs_ = 0;
    std::uint64_t duration_ms_ = lease_ms;
    std::uint64_t started_ms_ = 0;
    std::uint64_t last_ms_ = 0;
    bool staged_ = false;
    bool running_ = false;
    bool faulted_ = false;
};

}  // namespace automation
