package com.mbaliga.alloy;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.drawable.Drawable;
import android.widget.CheckBox;
import android.widget.Switch;

/**
 * On or off, as everywhere in Alloy: words at the left and a round disc at the right, the whole line to tap. Off is a grey disc with a dot,
 * on is one in the accent with a long pill, so the shape says it as well as the colour. A screen reader calls it a switch.
 */
final class Disc extends CheckBox {
    private static final float SIZE = 32, DOT = 8, PILL = 18;
    private final Look look;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

    Disc(Context context, Look look, CharSequence words, boolean on) {
        super(context);
        this.look = look;
        setButtonDrawable((Drawable) null);
        setBackground(look.tappable(0, Look.CONTROL));
        setText(words);
        setTextSize(Look.NAME);
        setTextColor(Look.offPaler(look.ink));
        setPadding(0, 0, look.dp(SIZE + 16), 0);
        setMinHeight(look.dp(Look.TOUCH));
        setChecked(on);
    }

    @Override public CharSequence getAccessibilityClassName() { return Switch.class.getName(); }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float radius = look.dp(SIZE) / 2f, x = getWidth() - radius, y = getHeight() / 2f, half = look.dp(isChecked() ? PILL : DOT) / 2f, thin = look.dp(DOT) / 2f;
        paint.setColor(isChecked() ? look.accent : look.dim);
        paint.setAlpha(isEnabled() ? 255 : 110);
        canvas.drawCircle(x, y, radius, paint);
        paint.setColor(isChecked() ? look.onAccent : look.panel);
        canvas.drawRoundRect(x - half, y - thin, x + half, y + thin, thin, thin, paint);
    }
}
