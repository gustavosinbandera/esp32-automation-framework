#pragma once

#include <memory>

#include "automation/program_runner.hpp"
#include "program_store.hpp"

namespace automation {

// Explicitly enabled USB/UART provisioning. Supports LF and CRLF.
class ProgramReceiver final {
public:
    esp_err_t begin();
    void poll(const ProgramStore& store, const Profile& profile, const Modes& modes, ProgramRunner& runner);

private:
    void accept(const ProgramStore& store, const Profile& profile, const Modes& modes, ProgramRunner& runner);

    std::unique_ptr<char[]> line_;
    std::size_t size_ = 0;
    bool overflow_ = false;
};

}  // namespace automation
