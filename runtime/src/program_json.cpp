#include "automation/program_json.hpp"

#include <limits>
#include <memory>
#include <new>

namespace automation {
namespace {

constexpr std::size_t token_size = 32;

struct Token {
    std::array<char, token_size> chars{};
    std::size_t size = 0;
    std::string_view view() const { return {chars.data(), size}; }
};

constexpr std::array<std::string_view, 23> keys{
    "schema_version", "board", "nodes", "outputs", "id", "profile_version",
    "op", "channel", "value", "threshold_raw", "source", "left", "right", "ms",
    "mode", "duty_pct", "iterations", "metric", "comparison", "target", "reset", "auto_reset", ""
};
enum Key {
    version_key, board_key, nodes_key, outputs_key, id_key, profile_key, op_key, channel_key,
    value_key, threshold_key, source_key, left_key, right_key, ms_key, mode_key, duty_key,
    iterations_key, metric_key, comparison_key, target_key, reset_key, auto_reset_key, unknown_key
};
constexpr unsigned bit(Key key) { return 1U << key; }

struct NodeSpec {
    Token id;
    Token left;
    Token right;
    Node node;
};
struct BindingSpec {
    Token source;
    OutputBinding binding;
    Mode mode = Mode::digital;
};
struct Workspace {
    std::array<NodeSpec, max_nodes> nodes;
    std::array<BindingSpec, channels> bindings;
    Program program;
};

bool alpha(char c) { return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z'); }
bool digit(char c) { return c >= '0' && c <= '9'; }

bool identifier(std::string_view value) {
    if (value.empty() || !(alpha(value.front()) || value.front() == '_')) return false;
    for (char c : value) {
        if (!(alpha(c) || digit(c) || c == '_' || c == '-')) return false;
    }
    return true;
}

class Decoder {
public:
    Decoder(std::string_view json, Workspace& workspace) : json_(json), work_(workspace) {}

    JsonResult decode(const Profile& profile, const Modes& modes, Program& destination) {
        if (!valid(profile, modes)) {
            fail(JsonCode::incompatible_board);
            return error_;
        }
        const auto fields = bit(version_key) | bit(board_key) | bit(nodes_key) | bit(outputs_key);
        if (!object(fields, fields, [&](Key key) {
            switch (key) {
                case version_key: {
                    std::uint32_t version = 0;
                    return uint_value(version) && (version == 1 || fail(JsonCode::unsupported_version));
                }
                case board_key: return board(profile);
                case nodes_key: return nodes();
                case outputs_key: return outputs();
                default: return false;
            }
        })) return error_;
        skip_space();
        if (pos_ != json_.size()) {
            fail(JsonCode::syntax);
            return error_;
        }
        if (compile(profile, modes)) destination = work_.program;
        return error_;
    }

private:
    void skip_space() {
        while (pos_ < json_.size()) {
            const char c = json_[pos_];
            if (c != ' ' && c != '\t' && c != '\n' && c != '\r') break;
            ++pos_;
        }
    }

    bool take(char value) {
        skip_space();
        if (pos_ == json_.size() || json_[pos_] != value) return false;
        ++pos_;
        return true;
    }

    bool expect(char value) { return take(value) || fail(JsonCode::syntax); }

    bool fail(JsonCode code) {
        error_ = {code, section_, index_, field_, pos_};
        return false;
    }

    static int hex(char c) {
        if (digit(c)) return c - '0';
        if (c >= 'a' && c <= 'f') return c - 'a' + 10;
        if (c >= 'A' && c <= 'F') return c - 'A' + 10;
        return -1;
    }

    bool escaped_ascii(char& value) {
        if (pos_ == json_.size()) return fail(JsonCode::syntax);
        const char escape = json_[pos_++];
        if (escape != 'u') {
            constexpr std::string_view escapes = "\"\\/bfnrt";
            constexpr std::string_view decoded = "\"\\/\b\f\n\r\t";
            const auto index = escapes.find(escape);
            if (index == std::string_view::npos) return fail(JsonCode::syntax);
            value = decoded[index];
            return true;
        }
        unsigned code = 0;
        for (int i = 0; i < 4; ++i) {
            if (pos_ == json_.size()) return fail(JsonCode::syntax);
            const auto n = hex(json_[pos_++]);
            if (n < 0) return fail(JsonCode::syntax);
            code = (code << 4) | static_cast<unsigned>(n);
        }
        if (code > 127) return fail(JsonCode::invalid_value);
        value = static_cast<char>(code);
        return true;
    }

    bool string(Token& token) {
        if (!expect('"')) return false;
        token.size = 0;
        while (pos_ < json_.size()) {
            char c = json_[pos_++];
            if (c == '"') return true;
            if (static_cast<unsigned char>(c) < 32) return fail(JsonCode::syntax);
            if (c == '\\' && !escaped_ascii(c)) return false;
            if (static_cast<unsigned char>(c) > 127 || token.size == token.chars.size())
                return fail(JsonCode::invalid_value);
            token.chars[token.size++] = c;
        }
        return fail(JsonCode::syntax);
    }

    bool id(Token& token) {
        return string(token) && (identifier(token.view()) || fail(JsonCode::invalid_value));
    }

    bool uint_value(std::uint32_t& value) {
        skip_space();
        if (pos_ == json_.size() || !digit(json_[pos_])) return fail(JsonCode::invalid_value);
        const bool leading_zero = json_[pos_] == '0';
        value = 0;
        do {
            const auto next = static_cast<unsigned>(json_[pos_++] - '0');
            if (value > (std::numeric_limits<std::uint32_t>::max() - next) / 10)
                return fail(JsonCode::invalid_value);
            value = value * 10 + next;
        } while (pos_ < json_.size() && digit(json_[pos_]) && !leading_zero);
        if (pos_ < json_.size()) {
            const char suffix = json_[pos_];
            if (digit(suffix) || suffix == '.' || suffix == 'e' || suffix == 'E')
                return fail(JsonCode::invalid_value);
        }
        return true;
    }

    template <typename Integer>
    bool bounded(Integer& result, unsigned minimum, unsigned maximum) {
        std::uint32_t value = 0;
        if (!uint_value(value)) return false;
        if (value < minimum || value > maximum) return fail(JsonCode::invalid_value);
        result = static_cast<Integer>(value);
        return true;
    }

    bool boolean(std::uint32_t& result) {
        skip_space();
        const auto rest = json_.substr(pos_);
        if (rest.substr(0, 4) == "true") { pos_ += 4; result = 1; return true; }
        if (rest.substr(0, 5) == "false") { pos_ += 5; result = 0; return true; }
        return fail(JsonCode::invalid_value);
    }

    bool presence(unsigned seen, unsigned required, unsigned allowed) {
        for (unsigned i = 0; i < unknown_key; ++i) {
            const auto mask = 1U << i;
            if ((required & mask) && !(seen & mask)) {
                field_ = keys[i];
                return fail(JsonCode::missing_field);
            }
            if ((seen & mask) && !(allowed & mask)) {
                field_ = keys[i];
                return fail(JsonCode::unknown_field);
            }
        }
        field_ = {};
        return true;
    }

    template <typename Read>
    bool object(unsigned required, unsigned allowed, Read read, unsigned* observed = nullptr) {
        unsigned seen = 0;
        if (!expect('{')) return false;
        if (!take('}')) {
            do {
                field_ = {};
                Token name;
                if (!string(name)) return false;
                unsigned i = 0;
                while (i < unknown_key && keys[i] != name.view()) ++i;
                if (i == unknown_key) return fail(JsonCode::unknown_field);
                const auto key = static_cast<Key>(i);
                field_ = keys[i];
                if (!(allowed & bit(key))) return fail(JsonCode::unknown_field);
                if (seen & bit(key)) return fail(JsonCode::duplicate_field);
                seen |= bit(key);
                if (!expect(':') || !read(key)) return false;
            } while (take(','));
            if (!expect('}')) return false;
        }
        if (observed) *observed = seen;
        return presence(seen, required, allowed);
    }

    template <typename Read>
    bool array(JsonSection section, std::size_t& count, std::size_t maximum, Read read) {
        section_ = section;
        field_ = {};
        index_ = 0;
        if (!expect('[')) return false;
        if (!take(']')) {
            do {
                index_ = count;
                if (count == maximum) return fail(JsonCode::too_many_items);
                if (!read(count)) return false;
                ++count;
            } while (take(','));
            if (!expect(']')) return false;
        }
        section_ = JsonSection::root;
        index_ = 0;
        return true;
    }

    bool board(const Profile& profile) {
        section_ = JsonSection::board;
        const auto fields = bit(id_key) | bit(profile_key);
        if (!object(fields, fields, [&](Key key) {
            if (key == id_key) {
                Token value;
                return id(value) && (value.view() == profile.id || fail(JsonCode::incompatible_board));
            }
            std::uint32_t version = 0;
            return uint_value(version) &&
                   (version == profile.version || fail(JsonCode::incompatible_board));
        })) return false;
        section_ = JsonSection::root;
        return true;
    }

    bool nodes() {
        constexpr auto required = bit(id_key) | bit(op_key);
        constexpr auto allowed = required | bit(channel_key) | bit(value_key) | bit(threshold_key) |
                                 bit(source_key) | bit(left_key) | bit(right_key) | bit(ms_key) | bit(iterations_key) |
                                 bit(metric_key) | bit(comparison_key) | bit(target_key) | bit(reset_key) | bit(auto_reset_key);
        return array(JsonSection::nodes, work_.program.node_count, max_nodes, [&](std::size_t i) {
            auto& spec = work_.nodes[i];
            // Keep fields with shared storage separate until the operation and shape are known.
            Token source;
            std::uint32_t value = 0, threshold = 0, duration = 0, auto_reset = 0;
            unsigned seen = 0;
            if (!object(required, allowed, [&](Key key) {
                switch (key) {
                    case id_key: return id(spec.id);
                    case source_key: return id(source);
                    case left_key: return id(spec.left);
                    case reset_key: return id(spec.right);
                    case auto_reset_key: return boolean(auto_reset);
                    case right_key: return id(spec.right);
                    case channel_key: return bounded(spec.node.first, 1, channels);
                    case value_key: return boolean(value);
                    case threshold_key:
                        return uint_value(threshold) &&
                               (threshold <= 4095 || fail(JsonCode::invalid_value));
                    case metric_key:
                        return named(spec.node.metric, std::array<std::string_view, 2>{"iteration", "elapsed_ms"});
                    case comparison_key:
                        return named(spec.node.comparison, std::array<std::string_view, 3>{"eq", "gte", "lt"});
                    case target_key: return uint_value(spec.node.parameter);
                    case iterations_key:
                        return bounded(spec.node.iterations, 1, max_loop_iterations);
                    case ms_key: return uint_value(duration);
                    case op_key: return operation(spec.node.op);
                    default: return false;
                }
            }, &seen)) return false;

            unsigned shape = required;
            switch (spec.node.op) {
                case Op::literal: shape |= bit(value_key); spec.node.parameter = value; break;
                case Op::input: shape |= bit(channel_key); break;
                case Op::adc_at_least:
                    shape |= bit(threshold_key); spec.node.parameter = threshold; break;
                case Op::invert:
                    shape |= bit(source_key); spec.left = source; break;
                case Op::all:
                case Op::any: shape |= bit(left_key) | bit(right_key); break;
                case Op::elapsed_timer:
                    shape |= bit(source_key) | bit(ms_key);
                    spec.left = source;
                    spec.node.parameter = duration;
                    spec.node.second = no_reset_input;
                    spec.node.auto_reset = auto_reset != 0;
                    break;
                case Op::cycle_compare:
                    shape |= bit(source_key) | bit(metric_key) | bit(comparison_key) | bit(target_key);
                    spec.left = source;
                    break;
                case Op::on_delay:
                case Op::pulse_window:
                    shape |= bit(source_key) | bit(ms_key);
                    spec.left = source;
                    spec.node.parameter = duration;
                    break;
            }
            const unsigned optional = spec.node.op == Op::pulse_window ? bit(iterations_key)
                : spec.node.op == Op::elapsed_timer ? bit(reset_key) | bit(auto_reset_key) : 0;
            if (!presence(seen, shape, shape | optional)) return false;
            if (spec.node.op == Op::pulse_window &&
                (duration == 0 || duration > max_pulse_window_ms)) {
                field_ = keys[ms_key];
                return fail(JsonCode::invalid_value);
            }
            return true;
        });
    }

    template <typename Enum, std::size_t Size>
    bool named(Enum& result, const std::array<std::string_view, Size>& names) {
        Token value;
        if (!string(value)) return false;
        for (unsigned i = 0; i < names.size(); ++i) {
            if (names[i] == value.view()) {
                result = static_cast<Enum>(i);
                return true;
            }
        }
        return fail(JsonCode::invalid_value);
    }

    bool outputs() {
        constexpr auto required = bit(channel_key) | bit(mode_key) | bit(source_key);
        constexpr auto allowed = required | bit(duty_key);
        return array(JsonSection::outputs, work_.program.output_count, channels, [&](std::size_t i) {
            auto& spec = work_.bindings[i];
            spec.binding.duty = 100;
            unsigned seen = 0;
            if (!object(required, allowed, [&](Key key) {
                switch (key) {
                    case channel_key: return bounded(spec.binding.channel, 1, channels);
                    case source_key: return id(spec.source);
                    case duty_key: return bounded(spec.binding.duty, 0, 100);
                    case mode_key: {
                        Token value;
                        if (!string(value)) return false;
                        if (value.view() == "digital") spec.mode = Mode::digital;
                        else if (value.view() == "pwm") spec.mode = Mode::pwm;
                        else return fail(JsonCode::invalid_value);
                        return true;
                    }
                    default: return false;
                }
            }, &seen)) return false;
            const auto shape = spec.mode == Mode::pwm ? allowed : required;
            return presence(seen, shape, shape);
        });
    }

    std::size_t find(std::string_view id_value) const {
        for (std::size_t i = 0; i < work_.program.node_count; ++i) {
            if (work_.nodes[i].id.view() == id_value) return i;
        }
        return max_nodes;
    }

    bool operation(Op& op) {
        return named(op, std::array<std::string_view, 10>{
            "literal", "input", "adc_at_least", "invert", "all", "any", "on_delay", "pulse_window", "cycle_compare", "elapsed_timer"
        });
    }

    bool reference(const Token& token, std::uint8_t& index, Key key) {
        const auto found = find(token.view());
        field_ = keys[key];
        if (found == max_nodes) return fail(JsonCode::missing_reference);
        index = static_cast<std::uint8_t>(found);
        return true;
    }

    bool compile(const Profile& profile, const Modes& modes) {
        const auto count = work_.program.node_count;
        section_ = JsonSection::nodes;
        for (index_ = 0; index_ < count; ++index_) {
            if (find(work_.nodes[index_].id.view()) != index_) {
                field_ = keys[id_key];
                return fail(JsonCode::duplicate_id);
            }
        }
        for (index_ = 0; index_ < count; ++index_) {
            auto& spec = work_.nodes[index_];
            const bool binary = spec.right.size != 0;
            const bool elapsed = spec.node.op == Op::elapsed_timer;
            if (spec.left.size && !reference(spec.left, spec.node.first, binary && !elapsed ? left_key : source_key))
                return false;
            if (spec.node.op == Op::cycle_compare &&
                work_.nodes[spec.node.first].node.op != Op::pulse_window &&
                (work_.nodes[spec.node.first].node.op != Op::elapsed_timer || spec.node.metric != CycleMetric::elapsed_ms))
                return fail(JsonCode::invalid_value);
            if (binary && !reference(spec.right, spec.node.second, elapsed ? reset_key : right_key)) return false;
        }

        // Stable topological sort. Scan the bounded graph until every dependency is emitted.
        std::array<std::uint8_t, max_nodes> order{};
        order.fill(static_cast<std::uint8_t>(max_nodes));
        std::size_t emitted = 0;
        while (emitted < count) {
            const auto before = emitted;
            for (std::size_t i = 0; i < count; ++i) {
                const auto& spec = work_.nodes[i];
                auto node = spec.node;
                if (order[i] != max_nodes ||
                    (spec.left.size && order[node.first] == max_nodes) ||
                    (spec.right.size && order[node.second] == max_nodes)) continue;
                if (spec.left.size) node.first = order[node.first];
                if (spec.right.size) node.second = order[node.second];
                order[i] = static_cast<std::uint8_t>(emitted);
                work_.program.nodes[emitted++] = node;
            }
            if (before == emitted) {
                field_ = {};
                index_ = 0;
                while (order[index_] != max_nodes) ++index_;
                return fail(JsonCode::cycle);
            }
        }

        section_ = JsonSection::outputs;
        std::array<bool, channels> used{};
        for (index_ = 0; index_ < work_.program.output_count; ++index_) {
            const auto& spec = work_.bindings[index_];
            auto binding = spec.binding;
            const auto channel = binding.channel - 1;
            field_ = keys[channel_key];
            if (used[channel]) return fail(JsonCode::duplicate_output);
            used[channel] = true;
            field_ = keys[mode_key];
            if (spec.mode != modes[channel]) return fail(JsonCode::incompatible_mode);
            if (!reference(spec.source, binding.node, source_key)) return false;
            binding.node = order[binding.node];
            work_.program.outputs[index_] = binding;
        }
        section_ = JsonSection::root;
        index_ = 0;
        field_ = {};
        return validate(work_.program, profile, modes) == EngineStatus::ok || fail(JsonCode::invalid_value);
    }

    std::string_view json_;
    Workspace& work_;
    std::size_t pos_ = 0;
    JsonSection section_ = JsonSection::root;
    std::size_t index_ = 0;
    std::string_view field_;
    JsonResult error_{};
};

}  // namespace

JsonResult decode_program_json(std::string_view json, const Profile& profile,
                               const Modes& modes, Program& destination) {
    if (json.size() > max_program_json_bytes) return {JsonCode::too_large, JsonSection::root, 0, {}, 0};
    const std::unique_ptr<Workspace> workspace(new (std::nothrow) Workspace{});
    if (!workspace) return {JsonCode::no_memory, JsonSection::root, 0, {}, 0};
    return Decoder(json, *workspace).decode(profile, modes, destination);
}

}  // namespace automation
