// SPDX-License-Identifier: AGPL-3.0-only
#include "alloycore/gcode_safety.hpp"

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>
#include <utility>

#include "numparse.hpp"

namespace alloy {
namespace {

// ---- Hand-written tokenizers reproducing the java.util.regex patterns (UTF-16 units like Java chars) ----
using U16 = std::u16string;
using U16View = std::u16string_view;

bool isSpace(char16_t c) { return c == 0x20 || (c >= 0x09 && c <= 0x0D); }  // Java \s
bool isDigit(char16_t c) { return c >= '0' && c <= '9'; }
bool isWord(char16_t c) { return isDigit(c) || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || c == '_'; }
char16_t upper(char16_t c) { return (c >= 'a' && c <= 'z') ? static_cast<char16_t>(c - 32) : c; }

bool boundary(U16View s, std::size_t end) {  // Java \b
    bool before = end > 0 && isWord(s[end - 1]);
    bool after = end < s.size() && isWord(s[end]);
    return before != after;
}

/// `[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?\b` at i with regex backtracking order.
std::optional<std::size_t> number(U16View s, std::size_t i) {
    std::size_t p = i;
    if (p < s.size() && (s[p] == '+' || s[p] == '-')) ++p;
    std::vector<std::size_t> mantissaEnds;
    if (p < s.size() && isDigit(s[p])) {
        std::size_t q = p;
        while (q < s.size() && isDigit(s[q])) ++q;
        for (std::size_t k = q; k > p; --k) mantissaEnds.push_back(k);
        if (q < s.size() && s[q] == '.') {
            std::size_t r = q + 1;
            std::vector<std::size_t> ends{r};
            while (r < s.size() && isDigit(s[r])) { ++r; ends.push_back(r); }
            mantissaEnds.insert(mantissaEnds.end(), ends.rbegin(), ends.rend());
        }
    } else if (p + 1 < s.size() && s[p] == '.' && isDigit(s[p + 1])) {
        std::size_t r = p + 1;
        std::vector<std::size_t> ends;
        while (r < s.size() && isDigit(s[r])) { ++r; ends.push_back(r); }
        mantissaEnds.assign(ends.rbegin(), ends.rend());
    } else {
        return std::nullopt;
    }
    // Longest first, de-duplicated (regex prefers the fraction-included alternative first).
    std::sort(mantissaEnds.begin(), mantissaEnds.end(), std::greater<>());
    mantissaEnds.erase(std::unique(mantissaEnds.begin(), mantissaEnds.end()), mantissaEnds.end());
    for (std::size_t m : mantissaEnds) {
        std::vector<std::size_t> candidates;
        if (m < s.size() && (s[m] == 'e' || s[m] == 'E')) {
            std::size_t e = m + 1;
            if (e < s.size() && (s[e] == '+' || s[e] == '-')) ++e;
            if (e < s.size() && isDigit(s[e])) {
                std::size_t d = e;
                while (d < s.size() && isDigit(s[d])) ++d;
                for (std::size_t k = d; k > e; --k) candidates.push_back(k);
            }
        }
        candidates.push_back(m);
        for (std::size_t end : candidates)
            if (boundary(s, end)) return end;
    }
    return std::nullopt;
}

std::string ascii(U16View v) {
    std::string out;
    out.reserve(v.size());
    for (char16_t c : v) out.push_back(c < 0x80 ? static_cast<char>(c) : '?');
    return out;
}

struct Command { std::string code; bool unreadable = false; };

/// The code of a line, such as "G1" for G1, G01 and G1.0; empty when it has none. `unreadable` is set for what starts like a command or
/// a coordinate and is neither a command, a variant of one such as G29.1 nor the name of a macro. GcodeSafetyValidator.java says it as
/// two patterns, COMMAND and UNREADABLE.
Command commandCode(U16View s) {
    auto skipSpace = [&](std::size_t i) { while (i < s.size() && isSpace(s[i])) ++i; return i; };
    auto digits = [&](std::size_t i) { while (i < s.size() && isDigit(s[i])) ++i; return i; };
    auto ends = [&](std::size_t i) { return i == s.size() || isSpace(s[i]); };
    std::size_t start = skipSpace(0);
    if (start < s.size() && upper(s[start]) == 'N') {
        const std::size_t d0 = skipSpace(start + 1), d1 = digits(d0);
        if (d1 == d0 || d1 == s.size() || !isSpace(s[d1])) return {};
        start = skipSpace(d1);
    }
    if (start >= s.size()) return {};
    const char16_t letter = upper(s[start]);
    const bool command = letter == 'G' || letter == 'M' || letter == 'T';
    if (!command && letter != 'X' && letter != 'Y' && letter != 'Z') return {};
    std::size_t d0 = skipSpace(start + 1);
    const std::size_t d1 = digits(d0);
    if (d1 == d0) {
        const bool sign = d0 + 1 < s.size() && (s[d0] == '-' || s[d0] == '+' || s[d0] == '.') && isDigit(s[d0 + 1]);
        return {"", sign};
    }
    while (d0 + 1 < d1 && s[d0] == '0') ++d0;
    const bool dot = d1 < s.size() && s[d1] == '.';
    const std::size_t end = dot ? digits(d1 + 1) : d1;
    const bool plain = !dot || std::all_of(s.begin() + d1 + 1, s.begin() + end, [](char16_t c) { return c == '0'; });
    if (command && plain && ends(end)) return {std::string(1, static_cast<char>(letter)) + ascii(s.substr(d0, d1 - d0)), false};
    const bool variant = dot && end > d1 + 1;
    if (letter == 'G' && variant && d1 == d0 + 1 && s[d0] <= '3') return {"", true};
    if (command && variant && ends(end)) return {};
    return {"", !(d1 < s.size() && s[d1] == '_')};
}

bool contains(U16View letters, char16_t c) { return letters.find(c) != U16View::npos; }

/// First match of `(?:^|\s)<letter>\s*NUM\b` for any letter in `letters`; returns the numeric text.
std::optional<std::string> prefixedParameter(U16View s, U16View letters) {
    for (std::size_t start = 0; start <= s.size(); ++start) {
        std::size_t idxs[2];
        int n = 0;
        if (start == 0) idxs[n++] = 0;
        if (start < s.size() && isSpace(s[start])) idxs[n++] = start + 1;
        for (int k = 0; k < n; ++k) {
            std::size_t idx = idxs[k];
            if (idx >= s.size() || !contains(letters, upper(s[idx]))) continue;
            std::size_t j = idx + 1;
            while (j < s.size() && isSpace(s[j])) ++j;
            if (auto end = number(s, j)) return ascii(s.substr(j, *end - j));
        }
    }
    return std::nullopt;
}

struct AxisMatch { char16_t axis; std::string value; };

/// All non-overlapping matches of `([<letters>])\s*NUM\b`, in order.
std::vector<AxisMatch> axisMatches(U16View s, U16View letters) {
    std::vector<AxisMatch> out;
    std::size_t i = 0;
    while (i < s.size()) {
        if (contains(letters, upper(s[i]))) {
            std::size_t j = i + 1;
            while (j < s.size() && isSpace(s[j])) ++j;
            if (auto end = number(s, j)) {
                out.push_back({upper(s[i]), ascii(s.substr(j, *end - j))});
                i = *end;
                continue;
            }
        }
        ++i;
    }
    return out;
}

std::string fmt0(float v) { return std::to_string(static_cast<long long>(std::llround(static_cast<double>(v)))); }
const char* kTimes = "\xC3\x97";  // U+00D7

double normalizeAngle(double a) {
    double n = std::fmod(a, M_PI * 2);
    return n < 0 ? n + M_PI * 2 : n;
}

bool onArcSweep(double sx, double sy, double ex, double ey, double cx, double cy, double cand, bool ccw) {
    double start = normalizeAngle(std::atan2(sy - cy, sx - cx));
    double end = normalizeAngle(std::atan2(ey - cy, ex - cx));
    double c = normalizeAngle(cand);
    if (ccw) return normalizeAngle(c - start) <= normalizeAngle(end - start) + 1e-9;
    return normalizeAngle(start - c) <= normalizeAngle(start - end) + 1e-9;
}

bool isLetter(char16_t c) { return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z'); }

/// The words of a line, without comments and checksum. A letter starts a word wherever it stands, as it does for a printer: G1X5E2 is G1 X5 E2.
U16 words(const U16& raw) {
    U16 result;
    result.reserve(raw.size() + 8);
    bool paren = false;
    for (char16_t c : raw) {
        if (c == ';' || c == '*') break;
        if (c == '(') { paren = true; continue; }
        if (c == ')') { paren = false; continue; }
        if (paren) continue;
        if (isLetter(c) && !result.empty() && result.back() != ' ') result.push_back(' ');
        result.push_back(c);
    }
    return result;
}

}  // namespace

// ---- UTF-8 -> UTF-16 with U+FFFD replacement of maximal invalid subparts ----
std::u16string utf8ToUtf16(std::string_view in, bool* incompleteTail, std::size_t* consumedOut) {
    std::u16string out;
    out.reserve(in.size());
    std::size_t i = 0;
    if (incompleteTail) *incompleteTail = false;
    auto cont = [&](std::size_t k, unsigned lo = 0x80, unsigned hi = 0xBF) {
        if (k >= in.size()) return false;
        unsigned b = static_cast<unsigned char>(in[k]);
        return b >= lo && b <= hi;
    };
    while (i < in.size()) {
        unsigned b = static_cast<unsigned char>(in[i]);
        if (b < 0x80) { out.push_back(static_cast<char16_t>(b)); ++i; continue; }
        int need = 0; unsigned lo2 = 0x80, hi2 = 0xBF; char32_t cp = 0;
        if (b >= 0xC2 && b <= 0xDF) { need = 1; cp = b & 0x1F; }
        else if (b >= 0xE0 && b <= 0xEF) { need = 2; cp = b & 0x0F; if (b == 0xE0) lo2 = 0xA0; if (b == 0xED) hi2 = 0x9F; }
        else if (b >= 0xF0 && b <= 0xF4) { need = 3; cp = b & 0x07; if (b == 0xF0) lo2 = 0x90; if (b == 0xF4) hi2 = 0x8F; }
        else { out.push_back(0xFFFD); ++i; continue; }
        std::size_t k = i + 1;
        int got = 0;
        bool bad = false;
        while (got < need) {
            if (k >= in.size()) {
                if (incompleteTail) { *incompleteTail = true; if (consumedOut) *consumedOut = i; return out; }
                bad = true; break;
            }
            if (!cont(k, got == 0 ? lo2 : 0x80, got == 0 ? hi2 : 0xBF)) { bad = true; break; }
            cp = (cp << 6) | (static_cast<unsigned char>(in[k]) & 0x3F);
            ++k; ++got;
        }
        if (bad) { out.push_back(0xFFFD); i = k; continue; }
        if (cp >= 0x10000) {
            cp -= 0x10000;
            out.push_back(static_cast<char16_t>(0xD800 + (cp >> 10)));
            out.push_back(static_cast<char16_t>(0xDC00 + (cp & 0x3FF)));
        } else {
            out.push_back(static_cast<char16_t>(cp));
        }
        i = k;
    }
    if (consumedOut) *consumedOut = in.size();
    return out;
}

// ---- Scanner ----
namespace {

class Scanner {
public:
    static constexpr std::size_t kMostErrors = 64;
    explicit Scanner(std::optional<BuildVolume> strict) : strict_(strict) {
        const BuildVolume v = strict.value_or(BuildVolume{});
        fullLine_ = double(v.nozzle) * double(v.nozzle) / (M_PI / 4 * double(v.filamentDiameter) * double(v.filamentDiameter));
        coldest_ = strict ? v.coldestPrint : 150;
    }

    void accept(U16View text) {
        if (finished_) return;
        for (char16_t value : text) {
            // A line ends with \n, \r\n or, as a printer takes it too, \r alone.
            const bool sameEnd = value == 0x0A && afterReturn_;
            afterReturn_ = value == 0x0D;
            if (sameEnd) continue;
            if (value == 0x0A || value == 0x0D) {
                scanLine(pending_);
                pending_.clear();
            } else {
                if (pending_.size() < kMaxGcodeLineChars) pending_.push_back(value);
                if (pending_.size() >= kMaxGcodeLineChars && errors_.empty())
                    errors_.push_back("G-code line " + std::to_string(lineNumber_ + 1) + " exceeds the 1 MB limit");
            }
        }
    }

    GcodeSafetyReport finish() {
        if (!finished_) {
            if (!pending_.empty()) scanLine(pending_);
            finished_ = true;
            if (!hasAbs_) errors_.push_back("G-code is missing a G90 command");
            if (!hasExt_) errors_.push_back("G-code is missing an M82 or M83 command");
            if (!hasStopTemp_) errors_.push_back("G-code is missing an M104 S0 command");
            if (!hasMotion_) errors_.push_back("G-code contains no movement command");
            if (!hasPrintable_) errors_.push_back("G-code contains no printable extrusion move");
            if (strict_) {
                if (!hasHoming_) errors_.push_back("G-code is missing a G28 homing command");
                else if (unhomedLine_ > 0) errors_.push_back("G-code prints before the G28 homing command at line " + std::to_string(unhomedLine_));
                if (airLine_ > 0) errors_.push_back("G-code starts printing in the air, higher than the first layer, at line " + std::to_string(airLine_));
                if (!hasStopBed_) errors_.push_back("G-code is missing an M140 S0 bed shutdown command");
                if (hasStopTemp_ && nozzleTarget_ > 0) errors_.push_back("G-code leaves the nozzle heater on at the end");
                if (hasStopBed_ && bedTarget_ > 0) errors_.push_back("G-code leaves the bed heater on at the end");
                if (!floods_ && printedFilament_ > 10 && printedFilament_ > printedLength_ * fullLine_ * kMostInAll)
                    errors_.push_back("G-code extrudes far more plastic than its lines can hold");
                if (dragged_ > kMaxEndWipeMm) errors_.push_back("G-code drags the nozzle across the finished print before it lifts");
            }
        }
        GcodeSafetyReport r;
        r.errors = errors_;
        if (besideLine_ > 0)
            r.notes.push_back("The head goes up to " + std::to_string(static_cast<long long>(std::ceil(beside_))) + " mm past the plate, furthest at line " +
                              std::to_string(besideLine_) + ". How far it may go on this printer is not known here, so that was not checked.");
        r.hasAbsolutePositioning = hasAbs_; r.hasExtrusionMode = hasExt_; r.hasStopTemperature = hasStopTemp_;
        r.hasStopBed = hasStopBed_; r.hasHoming = hasHoming_; r.hasMotion = hasMotion_; r.hasPrintableMotion = hasPrintable_;
        return r;
    }

private:
    /// The temperature a command names: with S, or with R when a waiting command also waits for cooling.
    static std::optional<double> temperature(U16View line, U16View letters) {
        auto text = prefixedParameter(line, letters);
        if (!text) return std::nullopt;
        return detail::parseDecimal<double>(*text);
    }

    static bool off(double v) { return std::isfinite(v) && std::fabs(v) <= 0.0001; }

    void cannotRead() {
        if (!unreadable_) addError("G-code contains a command that cannot be read at line " + std::to_string(lineNumber_));
        unreadable_ = true;
    }

    void heatNozzle(double value) {
        nozzleTarget_ = value;
        if (value < coldest_) nozzleReached_ = false;
        if (strict_ && value > strict_->nozzleLimit) tooHot("nozzle", strict_->nozzleLimit);
    }

    void heatBed(double value) {
        bedTarget_ = value;
        if (value <= 0) bedReached_ = false;
        if (strict_ && value > strict_->bedLimit) tooHot("bed", strict_->bedLimit);
    }

    void tooHot(const char* heater, double limit) {
        if (tooHot_) return;
        tooHot_ = true;
        addError(std::string("G-code heats the ") + heater + " above the printer's limit of " + fmt0(static_cast<float>(limit)) +
                 " \xC2\xB0" "C at line " + std::to_string(lineNumber_));
    }

    /// A line needs both heaters on and waited for. A bed that is never spoken of, or that is meant to be cold, is left alone.
    void checkHeat() {
        const bool bedOff = bedTarget_ <= 0 && strict_->heatsBed, nozzleOff = nozzleTarget_ < coldest_;
        if (!printsOff_ && (bedOff || nozzleOff)) {
            printsOff_ = true;
            addError(std::string("G-code prints while the ") + (nozzleOff ? "nozzle" : "bed") + " heater is off at line " + std::to_string(lineNumber_));
        }
        const bool coldBed = bedTarget_ > 0 && !bedReached_, coldNozzle = nozzleTarget_ >= coldest_ && !nozzleReached_;
        if (!printsCold_ && (coldBed || coldNozzle)) {
            printsCold_ = true;
            addError(std::string("G-code prints before the ") + (coldBed ? "bed" : "nozzle") + " is hot at line " + std::to_string(lineNumber_));
        }
    }

    void checkFlow(double filament) {
        filament *= flow_;
        printedLength_ += moved_;
        printedFilament_ += filament;
        if (floods_ || filament <= 5 || filament <= moved_ * fullLine_ * kMostInOneMove) return;
        floods_ = true;
        addError("G-code extrudes far more plastic than its line can hold at line " + std::to_string(lineNumber_));
    }

    /// What comes out while the head stands still. Before the first line and beside the plate it is purged.
    void checkSpot(double filament) {
        filament *= flow_;
        if (moved_ > 1) blob_ = 0;
        if (filament < 0) {
            pulled_ -= filament;
            return;
        }
        const double extra = std::max(0.0, filament - pulled_);
        pulled_ = std::max(0.0, pulled_ - filament);
        if (moved_ > 0.001 || std::isnan(lastPrintZ_) || outsideBed(x_, y_, 0.5, *strict_)) return;
        blob_ += extra;
        if (floods_ || blob_ <= (z_ > lastPrintZ_ + kClearOfThePrintMm ? kMostInTheAirMm : kMostInOneSpotMm)) return;
        floods_ = true;
        addError("G-code lays a blob of plastic in one spot at line " + std::to_string(lineNumber_));
    }

    void scanLine(const U16& raw) {
        ++lineNumber_;
        const U16 line = words(raw);
        const Command command = commandCode(line);
        if (command.unreadable) cannotRead();
        if (command.code.empty()) return;
        const std::string& code = command.code;
        // S1e2 is 1 to one printer and 100 to another.
        const bool moves = code == "G0" || code == "G1" || code == "G2" || code == "G3";
        const bool heats = code == "M104" || code == "M109" || code == "M140" || code == "M190";
        if ((moves || heats) && std::count_if(line.begin(), line.end(), [](char16_t c) { return upper(c) == 'E'; }) > (moves ? 1 : 0)) cannotRead();
        if (code == "G20") addError("G-code measures in inches, which cannot be checked, at line " + std::to_string(lineNumber_));
        else if (code == "G90") { hasAbs_ = true; absoluteXYZ_ = true; }
        else if (code == "G91") { absoluteXYZ_ = false; }
        else if (code == "M82" || code == "M83") { hasExt_ = true; absoluteE_ = (code == "M82"); }
        else if (code == "M104") {
            if (auto t = temperature(line, u"S")) { if (off(*t)) hasStopTemp_ = true; heatNozzle(*t); }
        }
        else if (code == "M140") {
            if (auto t = temperature(line, u"S")) { if (off(*t)) hasStopBed_ = true; heatBed(*t); }
        }
        // Waiting for a cold heater waits for nothing.
        else if (code == "M190") {
            if (auto t = temperature(line, u"SR")) heatBed(*t);
            bedReached_ = !(bedTarget_ <= 0);
        }
        else if (code == "M109") {
            if (auto t = temperature(line, u"SR")) heatNozzle(*t);
            nozzleReached_ = !(nozzleTarget_ < coldest_);
        }
        else if (code == "G28") {
            hasHoming_ = true;
            const bool xa = hasWord(line, 'X'), ya = hasWord(line, 'Y'), za = hasWord(line, 'Z'), all = !xa && !ya && !za;
            if (all || xa) { x_ = offsetX_ = 0; homedX_ = true; }
            if (all || ya) { y_ = offsetY_ = 0; homedY_ = true; }
            if (all || za) { z_ = offsetZ_ = 0; homedZ_ = true; }
        }
        else if (code == "M18" || code == "M84") {
            // With S this sets how long the motors wait before they let go, and with E alone only the filament goes loose.
            const bool axis = hasWord(line, 'X') || hasWord(line, 'Y') || hasWord(line, 'Z');
            if (axis || (!hasWord(line, 'S') && !hasWord(line, 'E'))) homedX_ = homedY_ = homedZ_ = false;
        }
        else if (code == "M221") {
            if (auto share = temperature(line, u"S")) flow_ = std::max(0.0, *share / 100);
        }
        else if (code == "G92") { if (strict_) updatePosition(line, true, false, false, false); }
        else if (moves) {
            hasMotion_ = true;
            bool prints = false;
            double filament = 0;
            // An arc without X and Y is a whole turn.
            const bool travels = prefixedParameter(line, u"XY") || ((code == "G2" || code == "G3") && !axisMatches(line, u"IJR").empty());
            if (auto et = prefixedParameter(line, u"E")) {
                if (auto ev = detail::parseDecimal<double>(*et)) {
                    filament = absoluteE_ ? *ev - e_ : *ev;
                    prints = travels && (absoluteE_ ? *ev > e_ : *ev > 0);
                    if (travels && *ev > 0) hasPrintable_ = true;
                }
            }
            const double fromX = x_, fromY = y_;
            if (strict_) {
                updatePosition(line, false, code == "G2" || code == "G3", code == "G3", prints);
                checkSpot(filament);
                if (prints) {
                    if (!homedZ_ && unhomedLine_ == 0) unhomedLine_ = lineNumber_;
                    checkHeat();
                    checkFlow(filament);
                }
                if (prints && !purges(fromX, fromY)) {
                    if (!inThePlate_ && z_ <= kLowestLineMm) {
                        inThePlate_ = true;
                        addError("G-code prints with the nozzle in the build plate at line " + std::to_string(lineNumber_));
                    }
                    if (std::isnan(lastPrintZ_) && z_ > double(strict_->firstLayerHeight) + kFirstLineSlackMm) airLine_ = lineNumber_;
                    lastPrintZ_ = z_;
                    dragged_ = 0;
                } else if (!prints && !std::isnan(lastPrintZ_) && z_ <= lastPrintZ_ + 0.05) {
                    dragged_ += moved_;
                }
            }
        }
    }

    /// Whether a word starts with this letter, with or without a number behind it: G28 X homes one axis.
    static bool hasWord(U16View line, char16_t wanted) {
        return std::any_of(line.begin(), line.end(), [&](char16_t c) { return upper(c) == wanted; });
    }

    /// G92 gives the place where the head is another number. Before the printer knows that place, the number is all there is to go by.
    void rename(char16_t axis, double value) {
        if (axis == 'X') { offsetX_ = homedX_ ? x_ - value : 0; x_ = value + offsetX_; }
        else if (axis == 'Y') { offsetY_ = homedY_ ? y_ - value : 0; y_ = value + offsetY_; }
        else if (axis == 'Z') { offsetZ_ = homedZ_ ? z_ - value : 0; z_ = value + offsetZ_; }
        else if (axis == 'E') e_ = value;
    }

    void addError(const std::string& m) { if (errors_.size() < kMostErrors) errors_.push_back(m); }

    static bool crossesNoPrint(double fromX, double fromY, double toX, double toY, double tol, const BuildVolume& c) {
        return std::any_of(c.noPrint.begin(), c.noPrint.end(),
                           [&](const NoPrintRectangle& r) { return r.crossedBy(fromX, fromY, toX, toY, tol); });
    }

    /// An arc is followed in steps of a millimetre.
    bool crossesNoPrint(double startX, double startY, double i, double j, bool ccw, double tol, const BuildVolume& c) const {
        if (std::isnan(i) || std::isnan(j)) return crossesNoPrint(startX, startY, x_, y_, tol, c);
        const int steps = static_cast<int>(std::max(1.0, std::min(4096.0, std::ceil(moved_))));
        const double radius = std::hypot(i, j), sweep = radius > 0 ? moved_ / radius : 0, first = std::atan2(-j, -i);
        double fromX = startX, fromY = startY;
        for (int step = 1; step <= steps; ++step) {
            const double angle = first + (ccw ? sweep : -sweep) * step / steps;
            const double toX = step == steps ? x_ : startX + i + radius * std::cos(angle), toY = step == steps ? y_ : startY + j + radius * std::sin(angle);
            if (crossesNoPrint(fromX, fromY, toX, toY, tol, c)) return true;
            fromX = toX;
            fromY = toY;
        }
        return false;
    }

    bool outsideBed(double px, double py, double tol, const BuildVolume& c) const {
        return px < -tol || px > double(c.bedX) + tol || py < -tol || py > double(c.bedY) + tol;
    }

    /// The printer's surroundings are not known, and that is said instead of guessed.
    static bool unknownBeside(const BuildVolume& c) { return !c.reach() && c.notesMovesBeside; }

    bool allowed(double px, double py, double tol, bool free, const BuildVolume& c) {
        if (!outsideBed(px, py, tol, c)) return true;
        if (!free || !unknownBeside(c)) return free && c.reach() && c.reach()->holds(px, py);
        const double past = std::max({-px, px - double(c.bedX), -py, py - double(c.bedY)});
        if (past > kMostBesideMm + tol) return false;
        if (past > beside_) {
            beside_ = past;
            besideLine_ = lineNumber_;
        }
        return true;
    }

    /// Both ends lie beyond the same edge of the plate, so the way between them does not cross it.
    bool beside(double fromX, double fromY, double toX, double toY) const {
        const double tol = 0.5;
        return std::max(fromX, toX) < -tol || std::min(fromX, toX) > double(strict_->bedX) + tol ||
               std::max(fromY, toY) < -tol || std::min(fromY, toY) > double(strict_->bedY) + tol;
    }

    /// Whether the move from there to here lays its plastic beside the plate, before anything lies on it.
    bool purges(double fromX, double fromY) const {
        return (strict_->reach() || unknownBeside(*strict_)) && std::isnan(lastPrintZ_) && beside(fromX, fromY, x_, y_);
    }

    void updatePosition(U16View line, bool reset, bool arc, bool ccw, bool prints) {
        const BuildVolume cfg = *strict_;
        double startX = x_, startY = y_;
        double i = std::nan(""), j = std::nan("");
        bool radiusArc = false;
        std::string ln = std::to_string(lineNumber_);
        if (arc) {
            for (auto& m : axisMatches(line, u"IJR")) {
                auto value = detail::parseDecimal<double>(m.value);
                if (!value) { addError("G-code contains an invalid arc parameter at line " + ln); continue; }
                if (!std::isfinite(*value) || std::fabs(*value) > 1000000) {
                    addError("G-code contains an unsafe arc parameter at line " + ln);
                } else if (m.axis == 'I') i = *value;
                else if (m.axis == 'J') j = *value;
                else if (m.axis == 'R') radiusArc = true;
            }
            if (radiusArc) addError("G-code radius arcs cannot be bounded safely at line " + ln);
            // A printer takes the one that is left out as 0.
            if (std::isnan(i)) i = 0;
            if (std::isnan(j)) j = 0;
        }
        const bool centred = arc && !radiusArc;
        const double startZ = z_;
        bool named = false;
        for (auto& m : axisMatches(line, u"XYZEF")) {
            std::string axisName(1, static_cast<char>(m.axis));
            auto value = detail::parseDecimal<double>(m.value);
            if (!value) { addError("G-code contains an invalid " + axisName + " coordinate at line " + ln); continue; }
            if (!std::isfinite(*value) || std::fabs(*value) > 1000000) {
                addError("G-code contains an unsafe " + axisName + " coordinate at line " + ln);
                continue;
            }
            named |= m.axis != 'F';
            if (reset) { rename(m.axis, *value); continue; }
            switch (m.axis) {
                case 'X': x_ = absoluteXYZ_ ? *value + offsetX_ : x_ + *value; break;
                case 'Y': y_ = absoluteXYZ_ ? *value + offsetY_ : y_ + *value; break;
                case 'Z': z_ = absoluteXYZ_ ? *value + offsetZ_ : z_ + *value; break;
                case 'E': e_ = absoluteE_ ? *value : e_ + *value; break;
                default: break;
            }
        }
        if (reset) {
            // Alone it calls every axis 0.
            if (!named) for (char16_t axis : {u'X', u'Y', u'Z', u'E'}) rename(axis, 0);
            return;
        }
        moved_ = std::hypot(x_ - startX, y_ - startY);
        // From a spot back to the same spot is a whole turn.
        const bool wholeTurn = centred && moved_ < 0.001;
        if (centred) {
            const double from = std::atan2(-j, -i), to = std::atan2(y_ - startY - j, x_ - startX - i);
            const double sweep = normalizeAngle(ccw ? to - from : from - to);
            moved_ = std::hypot(i, j) * (wholeTurn ? M_PI * 2 : sweep);
        }
        const double tol = 0.5;
        // Only a move that lays nothing on the plate may leave it.
        const auto reach = cfg.reach();
        const bool leaves = reach || unknownBeside(cfg), free = leaves && (!prints || purges(startX, startY));
        if (!allowed(x_, y_, tol, free, cfg) || (leaves && prints && !free && outsideBed(startX, startY, tol, cfg)))
            addError("G-code moves outside the " + fmt0(cfg.bedX) + " " + kTimes + " " + fmt0(cfg.bedY) +
                     " mm build plate at line " + ln);
        const bool lifts = wholeTurn && !prints && z_ > startZ && std::hypot(i, j) <= kMaxLiftTurnMm;
        if (centred && !lifts) checkArcEnvelope(startX, startY, x_, y_, i, j, ccw, wholeTurn, tol, free, cfg);
        const double none = std::nan("");
        if (prints && !free && !printsWhereItCannot_ && !cfg.noPrint.empty() &&
            crossesNoPrint(startX, startY, centred ? i : none, centred ? j : none, ccw, tol, cfg)) {
            printsWhereItCannot_ = true;
            addError("G-code prints in the part of the plate that the printer keeps free at line " + ln);
        }
        const bool low = z_ < -tol && !(((unknownBeside(cfg) && z_ >= -kMostBelowMm) || (reach && reach->goesDownTo(z_))) && beside(startX, startY, x_, y_));
        if (low || z_ > double(cfg.bedZ) + 5)
            addError("G-code moves outside the configured Z range at line " + ln);
    }

    void checkArcEnvelope(double sx, double sy, double ex, double ey, double i, double j, bool ccw, bool wholeTurn, double tol,
                          bool free, const BuildVolume& cfg) {
        double cx = sx + i, cy = sy + j;
        double radius = std::hypot(i, j);
        std::string ln = std::to_string(lineNumber_);
        if (!std::isfinite(radius) || radius <= 1e-9) {
            addError("G-code contains an invalid arc radius at line " + ln);
            return;
        }
        if (!allowed(sx, sy, tol, free, cfg)) return;
        for (int q = 0; q < 4; ++q) {
            double angle = q * M_PI / 2;
            double px = cx + radius * std::cos(angle), py = cy + radius * std::sin(angle);
            if ((wholeTurn || onArcSweep(sx, sy, ex, ey, cx, cy, angle, ccw)) && !allowed(px, py, tol, free, cfg)) {
                addError("G-code arc leaves the " + fmt0(cfg.bedX) + " " + kTimes + " " + fmt0(cfg.bedY) +
                         " mm build plate at line " + ln);
                return;
            }
        }
    }

    std::vector<std::string> errors_;
    U16 pending_;
    std::optional<BuildVolume> strict_;
    // What would go wrong at the printer: a first layer on a cold bed, a cold nozzle, a finished top scraped by the park move.
    /// What each heater was last told; NaN until the file says anything about it.
    double bedTarget_ = std::nan(""), nozzleTarget_ = std::nan("");
    bool bedReached_ = false, nozzleReached_ = false, printsCold_ = false, printsOff_ = false, tooHot_ = false, floods_ = false, unreadable_ = false, printsWhereItCannot_ = false;
    int unhomedLine_ = 0, airLine_ = 0;
    /// How much higher than the first layer the first line may lie: no more than what rounding makes of it.
    static constexpr double kFirstLineSlackMm = 0.05;
    double moved_ = 0, printedLength_ = 0, printedFilament_ = 0, coldest_ = 150;
    /// Filament for one millimetre of a line one nozzle wide and one nozzle high.
    double fullLine_ = 0;
    /// Plastic for each millimetre of path, in squares of the nozzle: a normal line is about half of one, a purge line many.
    static constexpr double kMostInAll = 5, kMostInOneMove = 20;
    /// Filament that may come out while the nozzle stands still over a print, beyond what was pulled back before: a drop, and no more.
    static constexpr double kMostInOneSpotMm = 10;
    /// The same while it is held well clear of the print, where some files prime again after a pause.
    static constexpr double kMostInTheAirMm = 100, kClearOfThePrintMm = 2;
    /// Filament that was pulled back and is still to be pushed forward again, and what came out in one spot beyond that.
    double pulled_ = 0, blob_ = 0;
    /// The height of the last line on the plate; NaN until there is one. What is laid down beside the plate before that is purged.
    double lastPrintZ_ = std::nan(""), dragged_ = 0;
    /// A wipe at the end of the last line is normal; anything longer at that height is the park move.
    static constexpr double kMaxEndWipeMm = 12;
    /// Where the head of a printer is not known to stop: no printer of this size goes further past its plate, or down beside it, than this.
    static constexpr double kMostBesideMm = 60, kMostBelowMm = 5;
    /// The turn with which Bambu Studio and OrcaSlicer lift the nozzle is this wide at most, from its middle, and may pass the edge of the plate.
    static constexpr double kMaxLiftTurnMm = 3;
    bool hasAbs_ = false, hasExt_ = false, hasStopTemp_ = false, hasStopBed_ = false, hasHoming_ = false;
    bool hasMotion_ = false, hasPrintable_ = false, absoluteXYZ_ = true, absoluteE_ = true;
    /// Where the head is on the machine, which G92 does not change; what the file calls that place is less by the offset.
    double x_ = 0, y_ = 0, z_ = 0, e_ = 0;
    double offsetX_ = 0, offsetY_ = 0, offsetZ_ = 0;
    /// Whether the printer has found this end of the axis, and has held its motor since.
    bool homedX_ = false, homedY_ = false, homedZ_ = false, inThePlate_ = false;
    /// What M221 makes of every length of filament.
    double flow_ = 1;
    /// No first layer is this thin: a line at this height or below it is one with the nozzle in the plate.
    static constexpr double kLowestLineMm = 0.01;
    int lineNumber_ = 0;
    bool finished_ = false, afterReturn_ = false;
    /// How far the head went beside a plate whose surroundings are not known, and where first.
    double beside_ = 0;
    int besideLine_ = 0;
};

GcodeSafetyReport errorReport(const std::string& m) {
    GcodeSafetyReport r;
    r.errors.push_back(m);
    return r;
}

// Java String.trim(): strips code units <= U+0020 from both ends.
bool blank(const std::string& s) {
    return std::all_of(s.begin(), s.end(), [](unsigned char c) { return c <= 0x20; });
}

GcodeSafetyReport run(const std::optional<std::string>& g, std::optional<BuildVolume> strict) {
    if (!g || blank(*g)) return errorReport("G-code output is empty");
    std::u16string units = utf8ToUtf16(*g);
    if (units.size() > kMaxGcodeChars) return errorReport("G-code exceeds the 128 MB safety limit");
    Scanner scanner(strict);
    scanner.accept(units);
    return scanner.finish();
}

}  // namespace

bool NoPrintRectangle::crossedBy(double fromX, double fromY, double toX, double toY, double slack) const {
    const double inf = std::numeric_limits<double>::infinity();
    const double from[2] = {fromX, fromY}, way[2] = {toX - fromX, toY - fromY};
    const double low[2] = {left <= 0 ? -inf : left + slack, front <= 0 ? -inf : front + slack}, high[2] = {right - slack, back - slack};
    double enter = 0, leave = 1;
    for (int axis = 0; axis < 2; ++axis) {
        if (way[axis] == 0) {
            if (from[axis] <= low[axis] || from[axis] >= high[axis]) return false;
            continue;
        }
        const double one = (low[axis] - from[axis]) / way[axis], other = (high[axis] - from[axis]) / way[axis];
        enter = std::max(enter, std::min(one, other));
        leave = std::min(leave, std::max(one, other));
        if (enter >= leave) return false;
    }
    return true;
}

GcodeSafetyReport inspectGcode(const std::optional<std::string>& utf8) { return run(utf8, std::nullopt); }

GcodeSafetyReport inspectGcode(const std::optional<std::string>& utf8, const std::optional<BuildVolume>& volume) {
    if (!volume) return inspectGcode(utf8);
    const BuildVolume& v = *volume;
    if (!std::isfinite(v.bedX) || !std::isfinite(v.bedY) || !std::isfinite(v.bedZ) || v.bedX <= 0 || v.bedY <= 0 ||
        v.bedZ <= 0)
        return errorReport("G-code safety build volume is invalid");
    return run(utf8, volume);
}

struct GcodeStream::Impl {
    explicit Impl(std::optional<BuildVolume> v) : scanner(v) {}
    Scanner scanner;
    std::string carry;       // incomplete trailing UTF-8 sequence from the previous chunk
    std::size_t total = 0;
    bool tooLarge = false;
};

GcodeStream::GcodeStream(std::optional<BuildVolume> volume) : impl_(std::make_unique<Impl>(volume)) {}
GcodeStream::~GcodeStream() = default;

bool GcodeStream::accept(const char* bytes, std::size_t length) {
    if (impl_->tooLarge) return false;
    if (length > kMaxGcodeChars - impl_->total) { impl_->tooLarge = true; return false; }
    impl_->total += length;
    std::string buf = impl_->carry;
    buf.append(bytes, length);
    bool incomplete = false;
    std::size_t consumed = 0;
    std::u16string units = utf8ToUtf16(buf, &incomplete, &consumed);
    impl_->carry = buf.substr(consumed);
    impl_->scanner.accept(units);
    return true;
}

GcodeSafetyReport GcodeStream::finish() {
    if (impl_->tooLarge) return errorReport("G-code exceeds the 128 MB safety limit");
    if (!impl_->carry.empty()) {
        impl_->scanner.accept(utf8ToUtf16(impl_->carry));  // trailing truncated sequence becomes U+FFFD
        impl_->carry.clear();
    }
    return impl_->scanner.finish();
}

namespace {

/// What the errors of the scanner mean to somebody with a file. They keep their own form, because the Java class and both ports are held to the same one.
std::string plain(const std::string& error) {
    static const std::pair<const char*, const char*> kWords[] = {
        {"G-code is missing a G90 command", "It never says that places are counted from the corner of the plate (G90)"},
        {"G-code is missing an M82 or M83 command", "It never says how filament is counted (M82 or M83)"},
        {"G-code is missing an M104 S0 command", "The nozzle is not switched off at the end (M104 S0)"},
        {"G-code is missing an M140 S0 bed shutdown command", "The bed is not switched off at the end (M140 S0)"},
        {"G-code is missing a G28 homing command", "The printer is never told to find its corner first (G28)"},
        {"G-code prints before the G28 homing command", "It prints before the printer has found its corner (G28)"},
        {"G-code contains no movement command", "Nothing moves in it"},
        {"G-code contains no printable extrusion move", "It lays no plastic"},
        {"G-code leaves the nozzle heater on at the end", "The nozzle is still heated at the end"},
        {"G-code leaves the bed heater on at the end", "The bed is still heated at the end"},
        {"G-code moves outside the configured Z range", "It moves below the plate, or higher than the printer can"},
        {"G-code radius arcs cannot be bounded safely", "It gives arcs by their radius (R), which cannot be checked"},
        {"G-code contains a command that cannot be read", "A command in it cannot be read"},
        {"G-code output is empty", "The file is empty"},
        {"G-code exceeds the 128 MB safety limit", "The file is larger than 128 MB, which is more than can be checked"},
    };
    for (const auto& [from, to] : kWords) if (error == from) return to;
    const std::string own = "G-code ";
    if (error.compare(0, own.size(), own) != 0) return error;
    const std::string rest = error.substr(own.size());
    if (rest.compare(0, 4, "arc ") == 0) return "An " + rest;
    if (rest.compare(0, 5, "line ") == 0) return "L" + rest.substr(1);
    return "It " + rest;
}

}  // namespace

std::vector<std::string> findings(const GcodeSafetyReport& report) {
    struct Found { std::string words, line; int count; };
    std::vector<Found> all;
    const std::string at = " at line ";
    for (const std::string& error : report.errors) {
        const std::size_t where = error.rfind(at);
        const std::string words = plain(error.substr(0, where)), line = where == std::string::npos ? "" : error.substr(where + at.size());
        auto known = std::find_if(all.begin(), all.end(), [&](const Found& f) { return f.words == words; });
        if (known == all.end()) all.push_back({words, line, 1});
        else ++known->count;
    }
    // The scanner stops writing them down at a number of them.
    const bool more = report.errors.size() >= Scanner::kMostErrors;
    std::vector<std::string> out;
    for (const Found& f : all)
        out.push_back(f.words + (f.line.empty() ? "" : ", at line " + f.line) +
                      (f.count == 1 ? "" : " and " + std::string(more ? "at least " : "") + std::to_string(f.count - 1) + " more") + ".");
    return out;
}

bool isPackage(std::string_view firstBytes) { return firstBytes.substr(0, 4) == std::string_view("PK\x03\x04", 4); }

std::string notGcode(std::string_view firstBytes, const GcodeSafetyReport& report) {
    if (isPackage(firstBytes))
        return "it is a package, made like a ZIP. Open the G-code inside it.";
    const bool any = report.hasAbsolutePositioning || report.hasExtrusionMode || report.hasStopTemperature || report.hasStopBed || report.hasHoming ||
                     report.hasMotion;
    return any ? "" : "there is no G-code in it that can be read, so it is another kind of file.";
}

}  // namespace alloy
