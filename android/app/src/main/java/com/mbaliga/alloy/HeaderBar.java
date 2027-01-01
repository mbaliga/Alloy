package com.mbaliga.alloy;

import android.content.Context;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The line above the 3D view: which project is open, the two steps back and forward, and the menu. */
final class HeaderBar extends LinearLayout {
    static final int HEIGHT = ScreenLayout.HEADER;
    private final TextView name, undo, redo;

    HeaderBar(Context context, Look look, View.OnClickListener undone, View.OnClickListener redone, View.OnClickListener menu) {
        super(context);
        setGravity(Gravity.CENTER_VERTICAL);
        ImageView logo = new ImageView(context);
        logo.setImageResource(R.drawable.alloy_logo);
        logo.setScaleType(ImageView.ScaleType.CENTER_CROP);
        logo.setBackground(look.fill(context.getColor(R.color.splash_black), 18));
        logo.setClipToOutline(true);
        logo.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        addView(logo, new LayoutParams(look.dp(36), look.dp(36)));
        LinearLayout words = new LinearLayout(context);
        words.setOrientation(VERTICAL);
        words.setPadding(look.dp(10), 0, look.dp(4), 0);
        // The family in the accent, the product beside it.
        LinearLayout brand = new LinearLayout(context);
        TextView family = look.mark("Alloy"), product = look.mark("Slicer");
        family.setTextColor(look.accent);
        product.setPadding(look.dp(7), 0, 0, 0);
        for (TextView each : new TextView[]{family, product}) {
            each.setSingleLine(true);
            each.setEllipsize(TextUtils.TruncateAt.END);
        }
        brand.addView(family, new LayoutParams(-2, -2));
        brand.addView(product, new LayoutParams(0, -2, 1));
        words.addView(brand, new LayoutParams(-1, -2));
        name = look.title("", Look.NAME);
        name.setSingleLine(true);
        name.setEllipsize(TextUtils.TruncateAt.END);
        Look.heading(name);
        words.addView(name);
        addView(words, new LayoutParams(0, -2, 1));
        undo = look.control(R.drawable.ic_undo, "Undo", "Undo", undone);
        redo = look.control(R.drawable.ic_redo, "Redo", "Redo", redone);
        for (TextView each : new TextView[]{undo, redo, look.control(R.drawable.ic_menu, "Menu", "Menu: project, settings and help", menu)})
            addView(each, new LayoutParams(-2, -2));
        steps(false, false);
    }

    void show(String project) { name.setText(project); }

    String shown() { return name.getText().toString(); }

    /** Whether there is a step to take back and one to do again. */
    void steps(boolean back, boolean forward) {
        undo.setEnabled(back);
        redo.setEnabled(forward);
    }
}
