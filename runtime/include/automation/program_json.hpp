#pragma once

#include <string_view>

#include "automation/engine.hpp"

namespace automation {

inline constexpr std::size_t max_program_json_bytes = 16 * 1024;

enum class JsonCode {
    ok, too_large, no_memory, syntax, unknown_field, duplicate_field, missing_field,
    invalid_value, unsupported_version, incompatible_board, too_many_items, duplicate_id,
    missing_reference, cycle, duplicate_output, incompatible_mode
};

enum class JsonSection { root, board, nodes, outputs };

struct JsonResult {
    JsonCode code = JsonCode::ok;
    JsonSection section = JsonSection::root;
    std::size_t index = 0; // Zero-based for nodes and outputs.
    std::string_view field; // Static storage. Empty when the error concerns the whole value.
    std::size_t offset = 0; // Byte offset. Semantic errors point to the end of the document.

    explicit operator bool() const { return code == JsonCode::ok; }
};

// On failure, leaves destination intact. Does not arm outputs or alter engine state.
JsonResult decode_program_json(std::string_view json, const Profile& profile,
                               const Modes& modes, Program& destination);

}  // namespace automation
