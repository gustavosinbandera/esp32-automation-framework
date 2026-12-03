#include "program_receiver.hpp"

#include <array>
#include <cstdio>
#include <new>

#include "driver/uart.h"
#include "esp_timer.h"

namespace automation {
namespace {

constexpr auto console = UART_NUM_0;
constexpr std::string_view prefix = "PUT ";
constexpr auto maximum_line = prefix.size() + max_program_json_bytes + 1; // Optional CR.

const char* section_name(JsonSection section) {
    switch (section) {
        case JsonSection::root: return "root";
        case JsonSection::board: return "board";
        case JsonSection::nodes: return "nodes";
        case JsonSection::outputs: return "outputs";
    }
    return "root";
}

}  // namespace

esp_err_t ProgramReceiver::begin() {
    line_.reset(new (std::nothrow) char[maximum_line]);
    if (!line_) return ESP_ERR_NO_MEM;
    const auto status = uart_driver_install(console, 4096, 0, 0, nullptr, 0);
    if (status != ESP_OK) line_.reset();
    return status;
}

void ProgramReceiver::poll(const ProgramStore& store, const Profile& profile, const Modes& modes, ProgramRunner& runner) {
    if (!line_) return;
    std::array<char, 128> chunk;
    // At most 2048 bytes per poll. Use a small scratch buffer while validation runs.
    for (unsigned batch = 0; batch < (runner.running() ? 1U : 16U); ++batch) {
        const int received = uart_read_bytes(console, chunk.data(), chunk.size(), 0);
        if (received <= 0) return;
        for (int i = 0; i < received; ++i) {
            const char byte = chunk[static_cast<std::size_t>(i)];
            if (byte == '\n' || byte == '\x18') {
                if (byte == '\n') accept(store, profile, modes, runner);
                else if (runner.running()) {
                    const auto stopped = runner.stop();
                    std::puts(stopped == RunStatus::stopped ? "PROGRAM OK stopped" :
                                                              "PROGRAM ERR stop_failed");
                    std::fflush(stdout);
                }
                size_ = 0;
                overflow_ = false;
            } else if (size_ < maximum_line) {
                line_[size_++] = byte;
            } else {
                overflow_ = true;
            }
        }
    }
}

void ProgramReceiver::accept(const ProgramStore& store, const Profile& profile, const Modes& modes, ProgramRunner& runner) {
    if (overflow_) {
        std::puts("PROGRAM ERR line_too_long");
    } else {
        std::string_view line(line_.get(), size_);
        if (!line.empty() && line.back() == '\r') line.remove_suffix(1);
        if (line.empty()) return;
        if (line == "STATUS" || line == "INPUTS") {
            std::uint8_t mask = 0;
            if (!runner.inspect_inputs(mask)) {
                std::puts("PROGRAM ERR inputs_unavailable");
            } else if (line == "INPUTS") {
                std::printf("PROGRAM OK inputs 0x%02x\n", static_cast<unsigned>(mask));
            } else {
                const auto& duty = runner.applied().duty;
                std::printf("PROGRAM OK status %s 0x%02x %u,%u,%u,%u,%u,%u,%u,%u\n",
                            runner.running() ? "running" : "disarmed",
                            static_cast<unsigned>(mask), duty[0], duty[1], duty[2], duty[3],
                            duty[4], duty[5], duty[6], duty[7]);
            }
        } else if (line == "STOP") {
            const auto status = runner.stop();
            std::puts(status == RunStatus::stopped ? "PROGRAM OK stopped" : "PROGRAM ERR stop_failed");
        } else if (line == "RUN" || line == "LOOP") {
            const bool loop = line == "LOOP";
            const auto status = runner.start(static_cast<std::uint64_t>(esp_timer_get_time() / 1000), loop);
            switch (status) {
                case RunStatus::running:
                    std::printf("PROGRAM OK running %u\n", static_cast<unsigned>(
                        loop ? ProgramRunner::loop_lease_ms : ProgramRunner::lease_ms));
                    break;
                case RunStatus::busy: std::puts("PROGRAM ERR busy"); break;
                case RunStatus::no_program: std::puts("PROGRAM ERR no_program"); break;
                case RunStatus::unsuitable_loop: std::puts("PROGRAM ERR unsuitable_loop"); break;
                default: std::puts("PROGRAM ERR arm_failed"); break;
            }
        } else if (runner.running()) {
            std::puts("PROGRAM ERR busy");
        } else if (line.substr(0, prefix.size()) != prefix) {
            std::puts("PROGRAM ERR unknown_command");
        } else {
            const auto result = store.save(line.substr(prefix.size()), profile, modes);
            if (result.storage != ESP_OK) {
                std::printf("PROGRAM ERR storage %s\n", esp_err_to_name(result.storage));
            } else if (!result.validation) {
                const auto error = result.validation;
                std::printf("PROGRAM ERR json %u %s %u %.*s %u\n",
                            static_cast<unsigned>(error.code), section_name(error.section),
                            static_cast<unsigned>(error.index), static_cast<int>(error.field.size()),
                            error.field.empty() ? "-" : error.field.data(),
                            static_cast<unsigned>(error.offset));
            } else {
                runner.clear_stage();
                std::puts("PROGRAM OK stored");
            }
        }
    }
    std::fflush(stdout);
}

}  // namespace automation
