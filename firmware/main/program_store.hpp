#pragma once

#include "automation/program_json.hpp"
#include "esp_err.h"

namespace automation {

struct StoreResult {
    esp_err_t storage = ESP_OK;
    JsonResult validation{};
    std::uint32_t fingerprint = 0;
    bool standalone = false;
};

// The caller serializes operations. Initialization and writes run outside the control cycle.
class ProgramStore final {
public:
    esp_err_t begin();
    StoreResult load(const Profile& profile, const Modes& modes, Program& program) const;
    StoreResult save(std::string_view json, const Profile& profile, const Modes& modes, bool standalone) const;
};

}  // namespace automation
