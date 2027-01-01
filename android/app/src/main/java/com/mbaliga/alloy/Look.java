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
import android.widget.LinearLayout;
import android.widget.Switch;
import android.widget.TextView;

/**
 * How everything on screen looks: the colours of the theme that is on, two corner sizes, one scale of text and of room, and the few kinds
 * of row, field and button there are. Pages put these together and set no sizes of their own.
 * The colours come from the family's tokens by way of res/values/colors.xml, which has the light ones, and res/values-night/colors.xml.
 */
final class Look {
    /** Corners of bars and cards, and of what stands inside them, in dp. */
    static final int CARD = 20, CONTROL = 14;
    /** The smallest side of anything to tap, in dp, and the smallest text, in sp. */
    static final int TOUCH = 48;
    static final float SMALLEST_TEXT = 10f;
    /** Text in sp: the name of a page, of a thing on it, what is read, and what stands beside it. */
    static final float TITLE = 20f, NAME = 15f, BODY = 14f, SMALL = 12.5f;
    /** Room in dp: from the edge of a page, inside a row that can be tapped, between things that belong together, and between groups; INSET is from the side of a button to its words. */
    static final int EDGE = 20, ROW = 12, INSET = 16, GAP = 8, GROUP = 24;
    /** A page of text is no wider than this, in dp, however wide the screen is. */
    static final int WIDEST = 640;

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

    /** Sentences, with room between their lines. */
    TextView words(CharSequence words, int color) {
        TextView view = text(words, BODY, color);
        view.setLineSpacing(dp(3), 1f);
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
        dress(button, ground, color);
        button.setOnClickListener(tapped);
        return button;
    }

    /** Makes a button of the platform one of these. */
    void dress(Button button, int ground, int color) {
        button.setTextSize(BODY);
        button.setTextColor(offPaler(color));
        button.setAllCaps(false);
        button.setStateListAnimator(null);
        button.setMinHeight(dp(TOUCH));
        button.setMinWidth(dp(TOUCH));
        button.setPadding(dp(INSET), dp(6), dp(INSET), dp(6));
        button.setBackground(tappable(ground, CONTROL));
    }

    /** What the accent looks like as a ground that text still reads on. */
    int tint() { return over(faint(accent, 0x24), ground); }

    private static int over(int color, int ground) {
        int part = color >>> 24, mixed = 0xFF;
        for (int shift = 16; shift >= 0; shift -= 8) mixed = mixed << 8 | ((color >> shift & 0xFF) * part + (ground >> shift & 0xFF) * (255 - part) + 127) / 255;
        return mixed;
    }

    /** One of several that are on or off: the chosen one has the accent and a ground of it, says so to a screen reader, and keeps its place. */
    void choose(Button button, boolean chosen) { choose(button, chosen, control); }

    /** @param rest the ground of those that are not chosen, or 0 for none */
    void choose(Button button, boolean chosen, int rest) {
        button.setSelected(chosen);
        button.setBackground(tappable(chosen ? tint() : rest, CONTROL));
        button.setTextColor(offPaler(chosen ? accent : ink));
    }

    /** On or off: its words at the left, the switch at the right, and the whole line to tap. */
    Switch toggle(CharSequence words, boolean on) {
        Switch view = new Switch(context);
        view.setText(words);
        view.setTextSize(NAME);
        view.setTextColor(offPaler(ink));
        view.setChecked(on);
        view.setMinHeight(dp(TOUCH));
        view.setSwitchPadding(dp(16));
        int[][] states = {{android.R.attr.state_checked}, {}};
        view.setThumbTintList(new ColorStateList(states, new int[]{accent, dim}));
        view.setTrackTintList(new ColorStateList(states, new int[]{faint(accent, 0x80), faint(dim, 0x80)}));
        return view;
    }

    // ---- lines of a page

    /** An icon that nobody taps and a screen reader passes over. */
    TextView sign(int which, int color) {
        TextView view = text("", SMALLEST_TEXT, color);
        Drawable drawn = icon(which, color);
        drawn.setBounds(0, 0, dp(18), dp(18));
        view.setCompoundDrawables(drawn, null, null, null);
        view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        view.setMinWidth(dp(18));
        view.setMinHeight(dp(18));
        return view;
    }

    /** A name with a few words under it and, at the end, a mark or a word; the whole line is one thing to tap and to say. */
    LinearLayout row(CharSequence name, CharSequence beside, int color, View end, View.OnClickListener tapped) {
        LinearLayout row = new LinearLayout(context);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(ROW), dp(8), dp(ROW), dp(8));
        row.setMinimumHeight(dp(TOUCH));
        LinearLayout words = new LinearLayout(context);
        words.setOrientation(LinearLayout.VERTICAL);
        words.addView(text(name, NAME, color));
        if (beside != null && beside.length() > 0) {
            TextView more = text(beside, SMALL, dim);
            more.setPadding(0, dp(2), 0, 0);
            words.addView(more);
        }
        row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        if (end != null) {
            LinearLayout.LayoutParams place = new LinearLayout.LayoutParams(-2, -2);
            place.leftMargin = dp(12);
            row.addView(end, place);
        }
        row.setContentDescription(beside == null || beside.length() == 0 ? name : name + ". " + beside);
        if (tapped != null) {
            row.setFocusable(true);
            row.setBackground(tappable(0, CONTROL));
            row.setOnClickListener(tapped);
        }
        return row;
    }

    /** As above, for what opens a page of its own. */
    LinearLayout opens(CharSequence name, CharSequence beside, View.OnClickListener tapped) {
        return row(name, beside, ink, sign(R.drawable.ic_chevron_right, dim), tapped);
    }

    /** What is not needed to go on, behind an i. */
    TextView tip(String about, String more) {
        TextView info = text("", SMALLEST_TEXT, dim);
        Drawable drawn = icon(R.drawable.ic_info, dim);
        drawn.setBounds(0, 0, dp(20), dp(20));
        info.setCompoundDrawables(drawn, null, null, null);
        info.setPadding(dp(14), dp(14), dp(14), dp(14));
        info.setMinWidth(dp(TOUCH));
        info.setMinHeight(dp(TOUCH));
        info.setContentDescription(about);
        info.setBackground(tappable(0, CONTROL));
        info.setFocusable(true);
        info.setOnClickListener(view -> new Sheet(context, this).setTitle(about).setMessage(more).setNegativeButton("Close", null).show());
        return info;
    }

    /** What stands where something will be: what is missing, what to do, and a button for it. */
    LinearLayout empty(String what, String next, String word, View.OnClickListener tapped) {
        LinearLayout middle = new LinearLayout(context);
        middle.setOrientation(LinearLayout.VERTICAL);
        middle.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView name = title(what, NAME), more = words(next, dim);
        name.setGravity(Gravity.CENTER);
        more.setGravity(Gravity.CENTER);
        more.setMaxWidth(dp(208));
        more.setPadding(0, dp(4), 0, dp(14));
        middle.addView(name, new LinearLayout.LayoutParams(-2, -2));
        middle.addView(more, new LinearLayout.LayoutParams(-2, -2));
        middle.addView(button(word, tapped), new LinearLayout.LayoutParams(-2, -2));
        return middle;
    }

    /** The name of a page that fills the screen, with the way out beside it. */
    LinearLayout head(String name, int icon, String word, String said, Runnable leave) {
        LinearLayout head = new LinearLayout(context);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = title(name, TITLE);
        heading(title);
        head.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        head.addView(control(icon, word, said, view -> leave.run()), new LinearLayout.LayoutParams(-2, -2));
        return head;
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

    /** What is typed into. */
    void field(EditText field) {
        field.setTextSize(NAME);
        field.setMinHeight(dp(TOUCH));
        field.setTextColor(ink);
        field.setHintTextColor(dim);
        field.setBackground(tappable(control, CONTROL));
        field.setPadding(dp(14), dp(8), dp(14), dp(8));
    }
}
