package com.mbaliga.alloy;

import java.math.BigDecimal;
import java.math.RoundingMode;

/** Numbers in boxes: shown short, and kept exact while nobody edits them. */
final class FieldValues {
    /** What is wrong with a box, in words to show beside it. */
    static final class Mistake extends Exception {
        Mistake(String message) { super(message); }
    }

    private FieldValues() { }

    /** At most so many decimals and no trailing zeros: 37.4, not 37 or 37.400. */
    static String text(float value, int decimals) {
        BigDecimal shown = new BigDecimal(Float.toString(value)).setScale(decimals, RoundingMode.HALF_UP);
        return shown.signum() == 0 ? "0" : shown.stripTrailingZeros().toPlainString();
    }

    /** A length in mm: one decimal, or more for a model that is smaller than that, as one saved in metres is. */
    static String size(float value) { return value >= 1f ? String.format(java.util.Locale.US, "%.1f", value) : text(value, 4); }

    /** Width, depth and height. */
    static String sizes(float width, float depth, float height) { return size(width) + " × " + size(depth) + " × " + size(height); }

    /** 1,000 is a thousand to one person and one to another. */
    private static final java.util.regex.Pattern THOUSANDS = java.util.regex.Pattern.compile("[-+]?[1-9]\\d{0,2}(,\\d{3})+(\\.\\d*)?");

    /** Much of the world writes 0,12 for 0.12. */
    static float parse(String typed) {
        String value = typed.trim();
        return Float.parseFloat(THOUSANDS.matcher(value).matches() ? "" : value.replace(',', '.'));
    }

    /** What the box says, or the exact value it stands for when it still says what it was opened with. */
    static float read(String typed, String shown, float exact) {
        String value = typed.trim();
        return value.equals(shown) ? exact : parse(value);
    }

    /** As above, and a new value has to be within the limits. */
    static float read(String typed, String shown, float exact, float min, float max) throws Mistake {
        return typed.trim().equals(shown) ? exact : number(typed, min, max);
    }

    /** A typed number within its limits. */
    static float number(String typed, float min, float max) throws Mistake {
        float value;
        try { value = parse(typed); }
        catch (NumberFormatException error) { value = Float.NaN; }
        if (Float.isNaN(value) && THOUSANDS.matcher(typed.trim()).matches()) throw new Mistake("Leave the comma out, or write a point for decimals");
        if (value >= min && value <= max) return value;
        throw new Mistake((Float.isNaN(value) ? "Enter a number from " : "Use a number from ") + text(min, 3) + " to " + text(max, 3));
    }

    /** A typed whole number within its limits. */
    static int whole(String typed, int min, int max) throws Mistake {
        float value = number(typed, min, max);
        if (value == Math.rint(value)) return (int) value;
        throw new Mistake("Use a whole number from " + min + " to " + max);
    }

    /** The first number of a setting. Printers with two motion modes store one value for each: "10000,10000". */
    static float first(String setting, float fallback) {
        if (setting == null) return fallback;
        String value = setting.split(",", 2)[0].trim();
        if (value.endsWith("%")) value = value.substring(0, value.length() - 1).trim();
        try {
            float parsed = Float.parseFloat(value);
            return Float.isNaN(parsed) || Float.isInfinite(parsed) ? fallback : parsed;
        } catch (NumberFormatException error) { return fallback; }
    }

    /** Which option a setting stands for, by its value or another name for it: { label, value, other names }. Or -1. */
    static int choice(String[][] options, String setting) {
        for (int index = 0; index < options.length; index++)
            for (int name = 1; name < options[index].length; name++) if (options[index][name].equalsIgnoreCase(setting)) return index;
        return -1;
    }

    /** A setting with a new number in it, in the form it had: as many values, and a percent sign where there was one. */
    static String replaced(String setting, float value) {
        String old = setting == null ? "" : setting.trim();
        String number = text(value, 5) + (old.endsWith("%") ? "%" : "");
        StringBuilder all = new StringBuilder(number);
        for (int index = 0; index < old.length(); index++) if (old.charAt(index) == ',') all.append(',').append(number);
        return all.toString();
    }
}
