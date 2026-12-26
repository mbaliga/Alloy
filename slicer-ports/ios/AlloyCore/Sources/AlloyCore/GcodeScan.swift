// SPDX-License-Identifier: AGPL-3.0-only
// Hand-written tokenizers that reproduce the java.util.regex patterns used by
// GcodeSafetyValidator.java. They work on UTF-16 code units (like Java chars)
// so offsets, line-length limits and word-boundary behaviour match the source.

enum GcodeScan {
    static func isSpace(_ c: UInt16) -> Bool {
        // Java \s: [ \t\n\x0B\f\r]
        c == 0x20 || (c >= 0x09 && c <= 0x0D)
    }
    static func isDigit(_ c: UInt16) -> Bool { c >= 0x30 && c <= 0x39 }
    /// Java \w (ASCII): [a-zA-Z_0-9]
    static func isWord(_ c: UInt16) -> Bool {
        isDigit(c) || (c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A) || c == 0x5F
    }
    static func upper(_ c: UInt16) -> UInt16 { (c >= 0x61 && c <= 0x7A) ? c - 32 : c }

    /// Match `[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?\b` at `i`, trying
    /// the longest candidate first and backtracking like a regex engine.
    /// Returns the end index (exclusive) of the first candidate whose end
    /// satisfies `\b`, or nil.
    static func number(_ s: [UInt16], at i: Int) -> Int? {
        var p = i
        if p < s.count, s[p] == 0x2B || s[p] == 0x2D { p += 1 }
        var mantissaEnds: [Int] = []
        if p < s.count, isDigit(s[p]) {
            var q = p
            while q < s.count, isDigit(s[q]) { q += 1 }
            // greedy \d+ can give back digits
            var k = q
            while k > p { mantissaEnds.append(k); k -= 1 }
            // optional fraction after the full digit run
            if q < s.count, s[q] == 0x2E {
                var r = q + 1
                var ends: [Int] = [r]
                while r < s.count, isDigit(s[r]) { r += 1; ends.append(r) }
                mantissaEnds.append(contentsOf: ends.reversed())
            }
        } else if p + 1 < s.count, s[p] == 0x2E, isDigit(s[p + 1]) {
            var r = p + 1
            var ends: [Int] = []
            while r < s.count, isDigit(s[r]) { r += 1; ends.append(r) }
            mantissaEnds = ends.reversed()
        } else {
            return nil
        }
        // regex prefers fraction-included (longer) alternatives first
        mantissaEnds = orderLongestFirst(mantissaEnds)
        for m in mantissaEnds {
            var candidates: [Int] = []
            if m < s.count, s[m] == 0x65 || s[m] == 0x45 {
                var e = m + 1
                if e < s.count, s[e] == 0x2B || s[e] == 0x2D { e += 1 }
                if e < s.count, isDigit(s[e]) {
                    var d = e
                    while d < s.count, isDigit(s[d]) { d += 1 }
                    var k = d
                    while k > e { candidates.append(k); k -= 1 }
                }
            }
            candidates.append(m)
            for end in candidates where boundary(s, end) { return end }
        }
        return nil
    }

    private static func orderLongestFirst(_ ends: [Int]) -> [Int] {
        var seen = Set<Int>()
        return ends.sorted(by: >).filter { seen.insert($0).inserted }
    }

    /// Java `\b`: a word/non-word transition between index-1 and index.
    static func boundary(_ s: [UInt16], _ end: Int) -> Bool {
        let before = end > 0 && isWord(s[end - 1])
        let after = end < s.count && isWord(s[end])
        return before != after
    }

    /// The code of a line, such as "G1" for G1, G01 and G1.0; nil when it has none. `unreadable` is set for what starts like a command or
    /// a coordinate and is neither a command, a variant of one such as G29.1 nor the name of a macro. GcodeSafetyValidator.java says it as
    /// two patterns, COMMAND and UNREADABLE.
    static func command(_ s: [UInt16]) -> (code: String?, unreadable: Bool) {
        func skipSpace(_ i: Int) -> Int { var j = i; while j < s.count, isSpace(s[j]) { j += 1 }; return j }
        func digits(_ i: Int) -> Int { var j = i; while j < s.count, isDigit(s[j]) { j += 1 }; return j }
        func ends(_ i: Int) -> Bool { i == s.count || isSpace(s[i]) }
        var start = skipSpace(0)
        if start < s.count, upper(s[start]) == 0x4E {
            let d0 = skipSpace(start + 1), d1 = digits(d0)
            guard d1 > d0, d1 < s.count, isSpace(s[d1]) else { return (nil, false) }
            start = skipSpace(d1)
        }
        guard start < s.count else { return (nil, false) }
        let letter = upper(s[start])
        let isCommand = letter == 0x47 || letter == 0x4D || letter == 0x54
        guard isCommand || (letter >= 0x58 && letter <= 0x5A) else { return (nil, false) }
        var d0 = skipSpace(start + 1)
        let d1 = digits(d0)
        if d1 == d0 {
            let signed = d0 + 1 < s.count && (s[d0] == 0x2B || s[d0] == 0x2D || s[d0] == 0x2E) && isDigit(s[d0 + 1])
            return (nil, signed)
        }
        while d0 + 1 < d1, s[d0] == 0x30 { d0 += 1 }
        let dot = d1 < s.count && s[d1] == 0x2E
        let end = dot ? digits(d1 + 1) : d1
        let plain = !dot || s[(d1 + 1)..<end].allSatisfy { $0 == 0x30 }
        if isCommand && plain && ends(end) {
            return (String(UnicodeScalar(UInt8(letter))) + String(decoding: s[d0..<d1], as: UTF16.self), false)
        }
        let variant = dot && end > d1 + 1
        if letter == 0x47 && variant && d1 == d0 + 1 && s[d0] <= 0x33 { return (nil, true) }
        if isCommand && variant && ends(end) { return (nil, false) }
        return (nil, !(d1 < s.count && s[d1] == 0x5F))
    }

    /// First match of `(?:^|\s)<letter>\s*NUM\b` for any letter in `letters`.
    /// Returns the numeric text.
    static func prefixedParameter(_ s: [UInt16], letters: Set<UInt16>) -> String? {
        var start = 0
        while start <= s.count {
            var idxs: [Int] = []
            if start == 0 { idxs.append(0) }
            if start < s.count, isSpace(s[start]) { idxs.append(start + 1) }
            for idx in idxs {
                guard idx < s.count, letters.contains(upper(s[idx])) else { continue }
                var j = idx + 1
                while j < s.count, isSpace(s[j]) { j += 1 }
                // \s* may also give back, but NUM cannot start with a space
                if let end = number(s, at: j) {
                    return String(decoding: s[j..<end], as: UTF16.self)
                }
            }
            start += 1
        }
        return nil
    }

    /// Like prefixedParameter but only tests for presence of `(?:^|\s)[XY]NUM\b`.
    static func hasPrefixedParameter(_ s: [UInt16], letters: Set<UInt16>) -> Bool {
        prefixedParameter(s, letters: letters) != nil
    }

    /// All non-overlapping matches of `([<letters>])\s*NUM\b` (no prefix), in order.
    static func axisMatches(_ s: [UInt16], letters: Set<UInt16>) -> [(axis: UInt16, value: String)] {
        var out: [(UInt16, String)] = []
        var i = 0
        while i < s.count {
            if letters.contains(upper(s[i])) {
                var j = i + 1
                while j < s.count, isSpace(s[j]) { j += 1 }
                if let end = number(s, at: j) {
                    out.append((upper(s[i]), String(decoding: s[j..<end], as: UTF16.self)))
                    i = end
                    continue
                }
            }
            i += 1
        }
        return out
    }
}
