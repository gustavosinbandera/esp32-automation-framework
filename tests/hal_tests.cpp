#include "automation/engine.hpp"
#include "automation/program_json.hpp"
#include "automation/program_runner.hpp"
#include "automation/virtual_hal.hpp"

#include <cstdlib>
#include <iostream>
#include <string>
#include <string_view>

using namespace automation;

#define CHECK(expression) do { \
    if (!(expression)) { \
        std::cerr << __LINE__ << ": " << #expression << '\n'; \
        std::exit(EXIT_FAILURE); \
    } \
} while (false)

namespace {

class ProbeHal final : public Hal {
public:
    VirtualHal model;
    bool fail_configure = false;
    bool fail_io = false;
    bool fail_safe = false;
    unsigned starts = 0;
    unsigned safe_attempts = 0;

    bool configure(const Profile& profile, const Modes& modes) override {
        ++starts;
        return model.configure(profile, modes) && !fail_configure;
    }

    bool force_safe() override {
        ++safe_attempts;
        return !fail_safe && model.force_safe();
    }

    bool read_input(std::size_t i, bool& level) override {
        return model.read_input(i, level) && !fail_io;
    }

    bool write_output(std::size_t i, bool level) override {
        return model.write_output(i, level) && !fail_io;
    }

    bool read_raw(std::uint16_t& sample) override {
        return model.read_raw(sample) && !fail_io;
    }

    bool write_duty(std::size_t i, unsigned percent) override {
        return model.write_duty(i, percent) && !fail_io;
    }
};

void profiles() {
    constexpr std::array<int, channels> inputs{25, 33, 32, 35, 21, 36, 39, 22};
    constexpr std::array<int, channels> outputs{13, 12, 14, 27, 26, 15, 2, 5};
    CHECK(valid(gps_io_v1, digital_modes));
    CHECK(valid(virtual_v1, digital_modes));
    CHECK((gps_io_v1.reserved == std::array<int, 6>{17, 16, 18, 19, 4, 23}));
    for (std::size_t i = 0; i < channels; ++i) {
        CHECK(gps_io_v1.inputs[i].pin == inputs[i] && gps_io_v1.inputs[i].active_low);
        CHECK(gps_io_v1.outputs[i].pin == outputs[i] && !gps_io_v1.outputs[i].active_low);
    }
    CHECK(gps_io_v1.analog.pin == 34 && gps_io_v1.analog.channel == 6);
    Modes all_pwm;
    all_pwm.fill(Mode::pwm);
    CHECK(valid(gps_io_v1, all_pwm));

    auto altered = gps_io_v1;
    altered.outputs[0].pin = 7;
    CHECK(!valid(altered, digital_modes));
    altered.outputs[0].pin = 35;
    altered.inputs[3].pin = 0;
    CHECK(!valid(altered, digital_modes));
    altered.outputs[0].pin = 16;
    CHECK(!valid(altered, digital_modes));
    altered = gps_io_v1;
    altered.analog.channel = 5;
    CHECK(!valid(altered, digital_modes));
    altered = gps_io_v1;
    altered.pwm_hz = 0;
    CHECK(!valid(altered, digital_modes));
    altered.pwm_hz = 501;
    CHECK(!valid(altered, digital_modes));
    altered = gps_io_v1;
    altered.inputs[0].pin = altered.outputs[0].pin;
    CHECK(!valid(altered, digital_modes));
    CHECK(!valid(virtual_v1, all_pwm));  // Output 2 is active-low.
}

void virtual_io() {
    VirtualHal hal;
    IoManager io(hal);
    auto modes = digital_modes;
    modes[7] = Mode::pwm;
    CHECK(io.start(virtual_v1, modes) == Status::ok);
    CHECK(io.state() == State::disarmed);
    CHECK(!hal.levels()[0] && hal.levels()[1] && hal.duties()[7] == 0);

    bool active = true;
    CHECK(io.input(1, active) == Status::ok && !active);
    CHECK(hal.inject_input(0, false));
    CHECK(io.input(1, active) == Status::ok && active);
    CHECK(hal.inject_input(1, true));
    CHECK(io.input(2, active) == Status::ok && active);
    std::uint16_t raw = 0;
    CHECK(hal.inject_adc(4095) && !hal.inject_adc(4096));
    CHECK(io.analog(raw) == Status::ok && raw == 4095);

    CHECK(io.arm() == Status::ok);
    CHECK(io.digital(1, true) == Status::ok && hal.levels()[0]);
    CHECK(io.digital(2, true) == Status::ok && !hal.levels()[1]);
    CHECK(io.pwm(8, 100) == Status::ok && hal.duties()[7] == 100);
    CHECK(io.pwm(8, 0) == Status::ok && hal.duties()[7] == 0);
    CHECK(io.pwm(8, 35) == Status::ok && hal.duties()[7] == 35);
    CHECK(io.stop() == Status::ok && io.state() == State::disarmed);
    CHECK(!hal.levels()[0] && hal.levels()[1] && hal.duties()[7] == 0);
    CHECK(io.arm() == Status::ok && hal.duties()[7] == 0);
}

void rejections() {
    ProbeHal hal;
    IoManager io(hal);
    auto altered = virtual_v1;
    altered.inputs[0].pin = -1;
    CHECK(io.start(altered, digital_modes) == Status::invalid_resource);
    CHECK(io.state() == State::uninitialized && hal.starts == 0 && hal.safe_attempts == 0);
    CHECK(io.arm() == Status::inactive);
    CHECK(io.stop() == Status::inactive);

    auto modes = digital_modes;
    modes[0] = Mode::pwm;
    CHECK(io.start(virtual_v1, modes) == Status::ok);
    CHECK(io.start(virtual_v1, modes) == Status::inactive && hal.starts == 1);
    CHECK(io.digital(2, true) == Status::inactive);
    CHECK(io.pwm(1, 50) == Status::inactive);
    CHECK(io.arm() == Status::ok);
    bool active = true;
    CHECK(io.input(0, active) == Status::invalid_resource && active);
    CHECK(io.input(9, active) == Status::invalid_resource && active);
    CHECK(io.digital(1, true) == Status::invalid_resource);
    CHECK(io.pwm(2, 50) == Status::invalid_resource);
    CHECK(io.pwm(1, 101) == Status::invalid_resource);
    CHECK(io.pwm(1, 50) == Status::ok);
    CHECK(io.pwm(1, 101) == Status::invalid_resource && hal.model.duties()[0] == 50);
}

void faults() {
    ProbeHal partial;
    partial.fail_configure = true;
    IoManager initial(partial);
    CHECK(initial.start(virtual_v1, digital_modes) == Status::io_error);
    CHECK(initial.state() == State::fault && partial.safe_attempts == 1);
    CHECK(initial.arm() == Status::inactive);

    ProbeHal hal;
    IoManager io(hal);
    CHECK(io.start(virtual_v1, digital_modes) == Status::ok && io.arm() == Status::ok);
    hal.fail_io = true;
    CHECK(io.digital(1, true) == Status::io_error && !hal.model.levels()[0]);
    CHECK(io.state() == State::fault && hal.safe_attempts == 2);
    CHECK(io.stop() == Status::ok && io.state() == State::fault);
    CHECK(io.arm() == Status::inactive);

    ProbeHal read_failure;
    IoManager reader(read_failure);
    CHECK(reader.start(virtual_v1, digital_modes) == Status::ok);
    CHECK(reader.arm() == Status::ok && reader.digital(1, true) == Status::ok);
    read_failure.fail_io = true;
    read_failure.fail_safe = true;
    std::uint16_t raw = 100;
    CHECK(reader.analog(raw) == Status::safe_error && raw == 100);
    CHECK(reader.state() == State::fault && read_failure.model.levels()[0]);
    read_failure.fail_safe = false;
    CHECK(reader.stop() == Status::ok && !read_failure.model.levels()[0]);
    CHECK(reader.state() == State::fault);

    ProbeHal failed_boot;
    failed_boot.fail_safe = true;
    IoManager unsafe(failed_boot);
    CHECK(unsafe.start(virtual_v1, digital_modes) == Status::safe_error);
    CHECK(unsafe.state() == State::fault && unsafe.arm() == Status::inactive);
}

Program demo_program() {
    Program program;
    program.node_count = 7;
    program.nodes[0] = {Op::input, 1, 0, 0};
    program.nodes[1] = {Op::adc_at_least, 0, 0, 2048};
    program.nodes[2] = {Op::all, 0, 1, 0};
    program.nodes[3] = {Op::on_delay, 2, 0, 20};
    program.nodes[4] = {Op::invert, 0, 0, 0};
    program.nodes[5] = {Op::literal, 0, 0, 0};
    program.nodes[6] = {Op::any, 4, 5, 0};
    program.output_count = 2;
    program.outputs[0] = {1, 3, 100};
    program.outputs[1] = {8, 6, 35};
    return program;
}

void engine() {
    auto modes = digital_modes;
    modes[7] = Mode::pwm;
    VirtualHal hal;
    IoManager io(hal);
    Engine runtime;
    CHECK(io.start(virtual_v1, modes) == Status::ok);
    CHECK(runtime.load(demo_program(), virtual_v1, modes) == EngineStatus::ok);
    CHECK(io.arm() == Status::ok);

    Sample sample{};
    Outputs outputs;
    const auto cycle = [&](std::uint64_t now, bool active, std::uint16_t raw) {
        CHECK(hal.inject_input(0, !active));
        CHECK(hal.inject_adc(raw));
        CHECK(io.input(1, sample.inputs[0]) == Status::ok);
        CHECK(io.analog(sample.adc_raw) == Status::ok);
        sample.now_ms = now;
        CHECK(runtime.step(sample, outputs) == EngineStatus::ok);
        CHECK(io.digital(1, outputs.duty[0] == 100) == Status::ok);
        CHECK(io.pwm(8, outputs.duty[7]) == Status::ok);
    };

    cycle(0, false, 0);
    CHECK(!hal.levels()[0] && hal.duties()[7] == 35);
    cycle(10, true, 2047);
    CHECK(!hal.levels()[0] && hal.duties()[7] == 0);
    cycle(20, true, 2048);
    CHECK(!hal.levels()[0]);
    cycle(39, true, 4095);
    CHECK(!hal.levels()[0]);
    cycle(40, true, 4095);
    CHECK(hal.levels()[0]);
    cycle(41, false, 4095);
    CHECK(!hal.levels()[0]);
    cycle(42, true, 4095);
    CHECK(!hal.levels()[0]);
    cycle(62, true, 4095);
    CHECK(hal.levels()[0]);

    sample.now_ms = 61;
    CHECK(runtime.step(sample, outputs) == EngineStatus::clock_reversed);
    CHECK(outputs.duty[0] == 0 && outputs.duty[7] == 0);
    CHECK(io.stop() == Status::ok && !hal.levels()[0]);
    CHECK(runtime.step(sample, outputs) == EngineStatus::inactive);
    CHECK(runtime.load(demo_program(), virtual_v1, modes) == EngineStatus::ok);
    sample.adc_raw = 4096;
    CHECK(runtime.step(sample, outputs) == EngineStatus::invalid_sample);
    CHECK(runtime.step(sample, outputs) == EngineStatus::inactive);
}

void engine_validation() {
    auto modes = digital_modes;
    modes[7] = Mode::pwm;
    const auto check = [&](const Program& program, EngineStatus status) {
        CHECK(validate(program, gps_io_v1, modes) == status);
    };

    const auto program = demo_program();
    check(program, EngineStatus::ok);
    CHECK(validate(program, gps_io_v1, digital_modes) == EngineStatus::invalid_output);
    auto changed = program;
    ++changed.version;
    check(changed, EngineStatus::invalid_version);
    changed = program;
    changed.node_count = max_nodes + 1;
    check(changed, EngineStatus::invalid_size);
    changed = program;
    changed.output_count = channels + 1;
    check(changed, EngineStatus::invalid_size);
    changed = program;
    changed.nodes[3].first = 3;
    check(changed, EngineStatus::invalid_node);
    changed.nodes[3].first = 4;
    check(changed, EngineStatus::invalid_node);
    changed = program;
    changed.nodes[0].first = 0;
    check(changed, EngineStatus::invalid_node);
    changed = program;
    changed.nodes[0].op = static_cast<Op>(255);
    check(changed, EngineStatus::invalid_node);
    changed = program;
    changed.outputs[1].channel = 1;
    check(changed, EngineStatus::invalid_output);
    changed.outputs[1].channel = 9;
    check(changed, EngineStatus::invalid_output);
    changed = program;
    changed.outputs[0].node = 7;
    check(changed, EngineStatus::invalid_output);
    changed = program;
    changed.outputs[1].duty = 101;
    check(changed, EngineStatus::invalid_output);

    Engine runtime;
    Outputs outputs;
    CHECK(runtime.load(program, gps_io_v1, modes) == EngineStatus::ok);
    CHECK(runtime.load(changed, gps_io_v1, modes) == EngineStatus::invalid_output);
    CHECK(runtime.step({}, outputs) == EngineStatus::inactive);

    Program full;
    full.node_count = max_nodes;
    full.nodes[0].parameter = 1;
    for (std::size_t i = 1; i < max_nodes; ++i) {
        full.nodes[i] = {Op::on_delay, static_cast<std::uint8_t>(i - 1), 0, 0};
    }
    full.output_count = 1;
    full.outputs[0] = {1, static_cast<std::uint8_t>(max_nodes - 1), 100};
    CHECK(runtime.load(full, gps_io_v1, modes) == EngineStatus::ok);
    CHECK(runtime.step({}, outputs) == EngineStatus::ok && outputs.duty[0] == 100);
}

constexpr std::string_view json_example = R"JSON({
  "schema_version": 1,
  "board": { "id": "gps_io_v1", "profile_version": 1 },
  "nodes": [
    { "ms": 500, "source": "sensor", "id": "confirmacion", "op": "on_delay" },
    { "id": "sensor", "op": "input", "channel": 1 }
  ],
  "outputs": [
    { "channel": 2, "mode": "digital", "source": "confirmacion" }
  ]
})JSON";

std::string replace_once(std::string_view original, std::string_view before, std::string_view after) {
    std::string result(original);
    const auto position = result.find(before);
    CHECK(position != std::string::npos);
    result.replace(position, before.size(), after);
    return result;
}

void program_json() {
    Program program;
    CHECK(decode_program_json(json_example, gps_io_v1, digital_modes, program));
    CHECK(program.nodes[0].op == Op::input && program.nodes[1].first == 0);

    // The GPS program keeps its deployment profile and runs on virtual I/O.
    VirtualHal hal;
    IoManager io(hal);
    Engine runtime;
    CHECK(io.start(virtual_v1, digital_modes) == Status::ok);
    CHECK(runtime.load(program, gps_io_v1, digital_modes) == EngineStatus::ok);
    CHECK(io.state() == State::disarmed);
    CHECK(io.arm() == Status::ok);
    const auto cycle = [&](std::uint64_t now, bool active) {
        Sample sample{now, {}, 0};
        Outputs output;
        CHECK(hal.inject_input(0, !active));
        CHECK(io.input(1, sample.inputs[0]) == Status::ok);
        CHECK(runtime.step(sample, output) == EngineStatus::ok);
        CHECK(io.digital(2, output.duty[1] != 0) == Status::ok);
    };
    cycle(0, true);
    CHECK(hal.levels()[1]); // Virtual output 2 is active-low.
    cycle(499, true);
    CHECK(hal.levels()[1]);
    cycle(500, true);
    CHECK(!hal.levels()[1]);
    cycle(501, false);
    CHECK(hal.levels()[1]);
    CHECK(io.stop() == Status::ok);

    auto modes = digital_modes;
    modes[7] = Mode::pwm;
    const auto pwm_graph = R"JSON({
      "schema_version": 1, "board": {"id": "virtual_v1", "profile_version": 1},
      "nodes": [
        {"id":"either","op":"any","left":"both","right":"nothing"},
        {"id":"nothing","op":"literal","value":false},
        {"id":"high","op":"adc_at_least","threshold_raw":2000},
        {"id":"enable","op":"invert","source":"nothing"},
        {"id":"both","op":"all","left":"high","right":"enable"}
      ],
      "outputs":[{"channel":8,"mode":"pwm","source":"either","duty_pct":35}]
    })JSON";
    CHECK(decode_program_json(pwm_graph, virtual_v1, modes, program));
    CHECK(runtime.load(program, virtual_v1, modes) == EngineStatus::ok);
    Outputs output;
    CHECK(runtime.step({0, {}, 1999}, output) == EngineStatus::ok && output.duty[7] == 0);
    CHECK(runtime.step({1, {}, 2000}, output) == EngineStatus::ok && output.duty[7] == 35);

    const auto escaped = replace_once(json_example, "sensor", R"(sen\u0053or)");
    const auto matching = replace_once(escaped, R"("sensor")", R"("senSor")");
    CHECK(decode_program_json(matching, gps_io_v1, digital_modes, program));
}

void program_json_rejections() {
    Program destination;
    destination.node_count = 17;
    const auto check = [&](std::string_view json, JsonCode expected, JsonSection section,
                           std::string_view field = {}) {
        const auto result = decode_program_json(json, gps_io_v1, digital_modes, destination);
        if (result.code != expected || result.section != section || result.field != field) {
            std::cerr << "Expected code " << static_cast<int>(expected)
                      << ", got " << static_cast<int>(result.code)
                      << ", field " << result.field << ", at byte " << result.offset << '\n';
            CHECK(false);
        }
        CHECK(destination.node_count == 17);
    };
    const auto change = [&](std::string_view before, std::string_view after, JsonCode expected,
                            JsonSection section, std::string_view field = {}) {
        check(replace_once(json_example, before, after), expected, section, field);
    };
    check("", JsonCode::syntax, JsonSection::root);
    check(std::string(max_program_json_bytes + 1, ' '), JsonCode::too_large, JsonSection::root);
    check(std::string(json_example) + "{}", JsonCode::syntax, JsonSection::root);
    change(R"("schema_version": 1)", R"("schema_version": 2)",
           JsonCode::unsupported_version, JsonSection::root, "schema_version");
    change("gps_io_v1", "virtual_v1", JsonCode::incompatible_board, JsonSection::board, "id");
    change(R"("profile_version": 1)", R"("profile_version": 2)",
           JsonCode::incompatible_board, JsonSection::board, "profile_version");
    for (auto invalid_ms : {"5e2", "4294967296", "0500", "-1", "500.0"}) {
        change(R"("ms": 500)", std::string(R"("ms": )") + invalid_ms,
               JsonCode::invalid_value, JsonSection::nodes, "ms");
    }
    change(R"("ms": 500,)", "", JsonCode::missing_field, JsonSection::nodes, "ms");
    change(R"("ms": 500)", R"("ms": 500, "channel": 1)",
           JsonCode::unknown_field, JsonSection::nodes, "channel");
    change(R"("ms": 500)", R"("ms": 500, "ms": 501)",
           JsonCode::duplicate_field, JsonSection::nodes, "ms");
    change(R"("source": "sensor")", R"("source": "missing")",
           JsonCode::missing_reference, JsonSection::nodes, "source");
    change(R"("source": "sensor")", R"("source": "confirmacion")",
           JsonCode::cycle, JsonSection::nodes);
    change(R"("id": "sensor")", R"("id": "confirmacion")",
           JsonCode::duplicate_id, JsonSection::nodes, "id");
    change(R"("mode": "digital")", R"("mode": "pwm")",
           JsonCode::missing_field, JsonSection::outputs, "duty_pct");
    change(R"("mode": "digital")", R"("mode": "pwm", "duty_pct": 35)",
           JsonCode::incompatible_mode, JsonSection::outputs, "mode");
    change(R"("channel": 2)", R"("channel": 2, "duty_pct": 35)",
           JsonCode::unknown_field, JsonSection::outputs, "duty_pct");
    change(R"("channel": 2)", R"("channel": 9)",
           JsonCode::invalid_value, JsonSection::outputs, "channel");
    change(R"("source": "confirmacion" })",
           R"("source": "confirmacion" }, {"channel":2,"mode":"digital","source":"sensor"})",
           JsonCode::duplicate_output, JsonSection::outputs, "channel");
}

void pulse_loop() {
    constexpr std::string_view json = R"({
        "schema_version":1,"board":{"id":"virtual_v1","profile_version":1},
        "nodes":[{"id":"in","op":"input","channel":1},
                 {"id":"cycle","op":"pulse_window","source":"in","ms":16000},
                 {"id":"next","op":"on_delay","source":"cycle","ms":2000}],
        "outputs":[{"channel":1,"mode":"digital","source":"cycle"},
                   {"channel":8,"mode":"digital","source":"next"}]
    })";
    Program program;
    CHECK(decode_program_json(json, virtual_v1, digital_modes, program));
    VirtualHal hal;
    IoManager io(hal);
    ProgramRunner runner(io, virtual_v1, digital_modes);
    CHECK(io.start(virtual_v1, digital_modes) == Status::ok);

    auto unsafe = program;
    unsafe.outputs[0].node = 0; // A direct input is not gated by the window.
    CHECK(runner.stage(unsafe));
    CHECK(runner.start(0, true) == RunStatus::unsuitable_loop);
    CHECK(io.state() == State::disarmed);
    CHECK(runner.stage(program));
    CHECK(runner.start(0, true) == RunStatus::running);

    const auto sample = [&](std::uint64_t ms, bool active) {
        CHECK(hal.inject_input(0, !active));
        CHECK(runner.tick(ms) == RunStatus::running);
    };
    sample(0, true);  // Already high on arm: wait for a new edge.
    sample(30000, true);
    CHECK(!hal.levels()[0]);
    sample(30010, false);
    sample(31000, true);
    CHECK(hal.levels()[0] && !hal.levels()[7]);
    sample(31010, false);
    sample(32999, false);
    CHECK(hal.levels()[0] && !hal.levels()[7]);
    sample(33000, false);
    CHECK(hal.levels()[0] && hal.levels()[7]);
    sample(40000, true);
    sample(47000, true); // Pulse during the window did not extend it.
    CHECK(!hal.levels()[0] && !hal.levels()[7]);
    sample(48000, true);
    CHECK(!hal.levels()[0]);
    sample(48010, false);
    sample(49000, true);
    CHECK(hal.levels()[0]);
    sample(49010, false);
    sample(51000, false);
    CHECK(hal.levels()[7]);
    CHECK(runner.tick(ProgramRunner::loop_lease_ms) == RunStatus::expired);
    CHECK(!hal.levels()[0] && !hal.levels()[7] && io.state() == State::disarmed);

    CHECK(runner.stage(unsafe));
    CHECK(runner.start_standalone(0) == RunStatus::unsuitable_loop);
    CHECK(io.state() == State::disarmed);
    CHECK(runner.stage(program));
    CHECK(runner.start_standalone(0) == RunStatus::running && runner.standalone());
    sample(0, true);
    const auto after_lease = ProgramRunner::loop_lease_ms + 1000;
    sample(after_lease, true);
    CHECK(!hal.levels()[0] && !hal.levels()[7]);
    sample(after_lease + 10, false);
    sample(after_lease + 20, true);
    CHECK(hal.levels()[0]);
    sample(after_lease + 30, false);
    sample(after_lease + 2020, false);
    CHECK(hal.levels()[7]);
    sample(after_lease + 16020, false);
    CHECK(!hal.levels()[0] && !hal.levels()[7]);
    sample(after_lease + 17000, true);
    CHECK(hal.levels()[0]);
    CHECK(runner.stop() == RunStatus::stopped && !runner.standalone());
    CHECK(!hal.levels()[0] && !hal.levels()[7] && io.state() == State::disarmed);
}

}  // namespace

int main(int argc, char** argv) {
    CHECK(argc == 2);
    const std::string_view suite(argv[1]);
    if (suite == "profiles") profiles();
    else if (suite == "virtual") virtual_io();
    else if (suite == "rejections") rejections();
    else if (suite == "faults") faults();
    else if (suite == "engine") engine();
    else if (suite == "engine_validation") engine_validation();
    else if (suite == "program_json") program_json();
    else if (suite == "program_json_rejections") program_json_rejections();
    else if (suite == "pulse_loop") pulse_loop();
    else CHECK(false);
}
