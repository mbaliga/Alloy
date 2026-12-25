package com.mbaliga.alloy;

import java.math.BigDecimal;
import java.math.RoundingMode;

/** Numbers in boxes: shown short, and kept exact while nobody edits them. */
final class FieldValues {
    private FieldValues() { }

    /** At most so many decimals and no trailing zeros: 37.4, not 37 or 37.400. */
    static String text(float value, int decimals) {
        BigDecimal shown = new BigDecimal(Float.toString(value)).setScale(decimals, RoundingMode.HALF_UP);
        return shown.signum() == 0 ? "0" : shown.stripTrailingZeros().toPlainString();
    }

    /** What the box says, or the exact value it stands for when it still says what it was opened with. */
    static float read(String typed, String shown, float exact) {
        String value = typed.trim();
        return value.equals(shown) ? exact : Float.parseFloat(value);
    }
}
