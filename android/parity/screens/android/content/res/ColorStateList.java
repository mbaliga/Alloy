package android.content.res;

/** Desktop stand-in. */
public class ColorStateList {
    private final int[][] states;
    private final int[] colors;

    public ColorStateList(int[][] states, int[] colors) {
        if (states.length != colors.length) throw new IllegalArgumentException("a colour for each state");
        this.states = states;
        this.colors = colors;
    }
    public static ColorStateList valueOf(int c) { return new ColorStateList(new int[][]{{}}, new int[]{c}); }
    public int getDefaultColor() { return colors[colors.length - 1]; }
    /** @param on the states that are on */
    public int getColorForState(int[] on, int otherwise) {
        for (int index = 0; index < states.length; index++) {
            boolean fits = true;
            for (int wanted : states[index]) {
                boolean is = false;
                for (int state : on) is |= state == Math.abs(wanted);
                fits &= is == wanted > 0;
            }
            if (fits) return colors[index];
        }
        return otherwise;
    }
}
