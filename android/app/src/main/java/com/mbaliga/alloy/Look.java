package com.mbaliga.alloy;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;

/**
 * How everything on screen looks: the colours of the theme that is on, two corner sizes, and the few kinds of text and button there are.
 * The colours come from the family's tokens by way of res/values/colors.xml, which has the light ones, and res/values-night/colors.xml.
 */
final class Look {
    /** Corners of bars and cards, and of what stands inside them, in dp. */
    static final int CARD = 20, CONTROL = 14;
    /** The smallest side of anything to tap, in dp, and the smallest text, in sp. */
    static final int TOUCH = 48;
    static final float SMALLEST_TEXT = 10f;

    final Context context;
    final float density;
    final boolean dark;
    /** Behind everything, cards on it, buttons on both, and panels that stand over a 3D view. */
    final int ground, panel, control, glass;
    /** Text that is read, text beside it, and the one accent for what can be done next or is chosen. */
    final int ink, dim, accent, onAccent;
    /** States. Each always comes with a word. */
    final int ok, warn, bad;

    Look(Context context) {
        this.context = context;
        density = context.getResources().getDisplayMetrics().density;
        dark = !context.getResources().getBoolean(R.bool.look_is_light);
        ground = context.getColor(R.color.look_ground);
        panel = context.getColor(R.color.look_panel);
        control = context.getColor(R.color.look_control);
        glass = context.getColor(R.color.look_glass);
        ink = context.getColor(R.color.look_ink);
        dim = context.getColor(R.color.look_dim);
        accent = context.getColor(R.color.look_accent);
        onAccent = context.getColor(R.color.look_on_accent);
        ok = context.getColor(R.color.look_ok);
        warn = context.getColor(R.color.look_warn);
        bad = context.getColor(R.color.look_bad);
    }

    int dp(float value) { return Math.round(value * density); }

    private static int faint(int color, int alpha) { return color & 0x00FFFFFF | alpha << 24; }

    // ---- grounds

    GradientDrawable fill(int color, float corners) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(dp(corners));
        return shape;
    }

    Drawable card() { return fill(panel, CARD); }

    /** A panel over a 3D view. */
    Drawable glass() { return fill(glass, CARD); }

    /** What can be tapped: a wave from the finger, a ring when a keyboard or a switch stands on it, and paler while it is off. */
    Drawable tappable(int color, float corners) {
        int[][] states = {{-android.R.attr.state_enabled}, {}};
        GradientDrawable shape = fill(color, corners);
        shape.setColor(new ColorStateList(states, new int[]{faint(color, (color >>> 24) * 2 / 5), color}));
        shape.setStroke(dp(2), new ColorStateList(new int[][]{{android.R.attr.state_focused}, {}}, new int[]{accent, 0}));
        return new RippleDrawable(ColorStateList.valueOf(faint(ink, 0x33)), shape, fill(0xFFFFFFFF, corners));
    }

    private static ColorStateList offPaler(int color) {
        return new ColorStateList(new int[][]{{-android.R.attr.state_enabled}, {}}, new int[]{faint(color, 0x80), color});
    }

    // ---- words

    /** A screen reader can go from one of these to the next, from Android 9 on. */
    static void heading(View view) {
        if (Build.VERSION.SDK_INT >= 28) view.setAccessibilityHeading(true);
    }

    TextView text(CharSequence words, float size, int color) {
        TextView view = new TextView(context);
        view.setText(words);
        view.setTextSize(Math.max(SMALLEST_TEXT, size));
        view.setTextColor(color);
        view.setFontFeatureSettings("kern");
        return view;
    }

    /** The small line above something: capitals of one width, far apart. */
    TextView mark(String words) {
        TextView view = text(words.toUpperCase(java.util.Locale.US), 10.5f, dim);
        view.setTypeface(Typeface.MONOSPACE);
        view.setLetterSpacing(0.1f);
        return view;
    }

    TextView title(CharSequence words, float size) {
        TextView view = text(words, size, ink);
        view.setTypeface(null, Typeface.BOLD);
        return view;
    }

    // ---- things to tap

    Button button(CharSequence words, View.OnClickListener tapped) { return button(words, control, ink, tapped); }

    /** The one button of a page that goes on. */
    Button main(CharSequence words, View.OnClickListener tapped) {
        Button button = button(words, accent, onAccent, tapped);
        button.setTypeface(null, Typeface.BOLD);
        return button;
    }

    private Button button(CharSequence words, int ground, int color, View.OnClickListener tapped) {
        Button button = new Button(context);
        button.setText(words);
        button.setTextSize(13);
        button.setTextColor(offPaler(color));
        button.setAllCaps(false);
        button.setStateListAnimator(null);
        button.setMinHeight(dp(TOUCH));
        button.setMinWidth(dp(TOUCH));
        button.setPadding(dp(14), dp(6), dp(14), dp(6));
        button.setBackground(tappable(ground, CONTROL));
        button.setOnClickListener(tapped);
        return button;
    }

    /** One of several that are on or off: the chosen one is filled, says so to a screen reader, and keeps its place. */
    void choose(Button button, boolean chosen) {
        button.setSelected(chosen);
        button.setBackground(tappable(chosen ? accent : control, CONTROL));
        button.setTextColor(offPaler(chosen ? onAccent : ink));
    }

    Drawable icon(int which, int color) { return icon(which, offPaler(color)); }

    private Drawable icon(int which, ColorStateList color) {
        Drawable icon = context.getDrawable(which).mutate();
        icon.setTintList(color);
        return icon;
    }

    /** An icon with its word under it, without a ground of its own. */
    TextView control(int which, String word, String said, View.OnClickListener tapped) {
        TextView view = text(word, SMALLEST_TEXT, ink);
        view.setTextColor(offPaler(ink));
        view.setGravity(Gravity.CENTER);
        view.setSingleLine(true);
        view.setContentDescription(said);
        Drawable icon = icon(which, ink);
        icon.setBounds(0, 0, dp(20), dp(20));
        view.setCompoundDrawables(null, icon, null, null);
        view.setCompoundDrawablePadding(dp(2));
        view.setPadding(dp(4), dp(6), dp(4), dp(4));
        view.setMinWidth(dp(TOUCH));
        view.setMinHeight(dp(TOUCH));
        view.setBackground(tappable(faint(panel, 0), CONTROL));
        view.setOnClickListener(tapped);
        return view;
    }

    /** What a field of a page stands on; the fields of a dialog have the platform's line. */
    void field(EditText field) {
        field.setTextColor(ink);
        field.setHintTextColor(dim);
        field.setBackground(tappable(control, CONTROL));
        field.setPadding(dp(14), 0, dp(14), 0);
    }
}
