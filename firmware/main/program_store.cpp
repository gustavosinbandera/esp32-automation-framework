#include "program_store.hpp"

#include "automation/program_runner.hpp"

#include <memory>
#include <new>

#include "nvs.h"
#include "nvs_flash.h"

namespace automation {
namespace {

constexpr char partition[] = "programs";
constexpr char storage_namespace[] = "automation";
constexpr char active_key[] = "program_v1";
constexpr char standalone_marker = '\x01';

struct NvsHandle {
    nvs_handle_t value = 0;
    ~NvsHandle() { if (value) nvs_close(value); }
};

}  // namespace

esp_err_t ProgramStore::begin() {
    // Report corruption, full pages and incompatible versions to the caller.
    return nvs_flash_init_partition(partition);
}

StoreResult ProgramStore::load(const Profile& profile, const Modes& modes, Program& program) const {
    NvsHandle handle;
    auto status = nvs_open_from_partition(partition, storage_namespace, NVS_READONLY, &handle.value);
    if (status != ESP_OK) return {status};

    std::size_t size = 0;
    status = nvs_get_blob(handle.value, active_key, nullptr, &size);
    if (status != ESP_OK) return {status};
    if (size == 0 || size > max_program_json_bytes + 1) return {ESP_ERR_INVALID_SIZE};

    const std::unique_ptr<char[]> buffer(new (std::nothrow) char[size]);
    if (!buffer) return {ESP_ERR_NO_MEM};
    status = nvs_get_blob(handle.value, active_key, buffer.get(), &size);
    if (status != ESP_OK) return {status};
    std::string_view json(buffer.get(), size);
    const bool standalone = json.front() == standalone_marker;
    if (standalone) json.remove_prefix(1);
    std::uint32_t fingerprint = 2166136261U;
    for (const unsigned char byte : json) fingerprint = (fingerprint ^ byte) * 16777619U;
    return {ESP_OK, decode_program_json(json, profile, modes, program), fingerprint, standalone};
}

StoreResult ProgramStore::save(std::string_view json, const Profile& profile, const Modes& modes, bool standalone) const {
    Program candidate;
    const auto validation = decode_program_json(json, profile, modes, candidate);
    if (!validation) return {ESP_OK, validation};

    if (standalone && !supports_loop(candidate)) return {ESP_ERR_NOT_SUPPORTED};

    // Store the boot setting and program together in a single NVS blob.
    std::unique_ptr<char[]> tagged;
    std::string_view stored = json;
    if (standalone) {
        tagged.reset(new (std::nothrow) char[json.size() + 1]);
        if (!tagged) return {ESP_ERR_NO_MEM};
        tagged[0] = standalone_marker;
        json.copy(tagged.get() + 1, json.size());
        stored = {tagged.get(), json.size() + 1};
    }
    NvsHandle handle;
    auto status = nvs_open_from_partition(partition, storage_namespace, NVS_READWRITE, &handle.value);
    if (status != ESP_OK) return {status};
    status = nvs_set_blob(handle.value, active_key, stored.data(), stored.size());
    if (status != ESP_OK) return {status};
    return {nvs_commit(handle.value)};
}

}  // namespace automation
