package com.mbaliga.alloy;

/** Numbers with a fixed count of decimals, as "%.3f" writes them but many times faster: a file can hold millions of them. */
final class DecimalText {
    private static final int[] POWERS = {1, 10, 100, 1_000, 10_000, 100_000};

    private DecimalText() { }

    static StringBuilder append(StringBuilder out, float value, int decimals) {
        // Exact in a double: a float has 24 bits and the power at most 17.
        double scaled = Math.abs((double) value) * POWERS[decimals];
        if (!(scaled < 9e15)) return out.append(String.format(java.util.Locale.US, "%." + decimals + "f", value));
        long units = Math.round(scaled);
        if (value < 0f || value == 0f && 1f / value < 0f) out.append('-');
        out.append(units / POWERS[decimals]);
        if (decimals == 0) return out;
        out.append('.');
        long rest = units % POWERS[decimals];
        for (int digit = decimals - 1; digit > 0 && rest < POWERS[digit]; digit--) out.append('0');
        return out.append(rest);
    }
}
