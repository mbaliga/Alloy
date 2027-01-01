package com.mbaliga.alloy;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PathMeasure;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;

/**
 * The way through the app on a phone: one curved band with the next step in its middle, and below it the five places. Both bands come from
 * Hyle's one curve, so they stay parallel at every width. Every place and step is a view of its own for touch, a keyboard and a screen
 * reader; only how it looks is drawn here. On half a screen, where the curves would take the room of the 3D view, both become one flat row.
 */
public final class ArcNavigationBar extends FrameLayout {
    // Canonical Hyle stage. Keep these values in lockstep with
    // outputs/hyle/arc-navigation/hyle-arc-navigation.tokens.json.
    private static final float STAGE_WIDTH = 400f;
    private static final float STAGE_HEIGHT = 150f;
    private static final float SAFE_SIDE_INSET = 8f;
    private static final float ARC_START_X = 22f;
    private static final float ARC_CONTROL_X = 200f;
    private static final float ARC_END_X = 378f;
    private static final float LOWER_ARC_END_Y = 118f;
    private static final float LOWER_ARC_CONTROL_Y = 83f;
    private static final float UPPER_ARC_OFFSET = 60f;
    private static final float[][] DESTINATIONS = {
            {46.8f, 113.4f, -9.6f}, {123.6f, 103.7f, -4.83f},
            {200f, 100.5f, 0f}, {276.4f, 103.7f, 4.83f}, {353.2f, 113.4f, 9.6f}
    };
    /** The part of the upper band that holds the next step. */
    static final float STEP_FROM = 0.3f, STEP_TO = 0.7f;
    private static final String[] DESTINATION_LABELS = {"Home", "Library", "Prepare", "History", "More"};
    private static final int[] DESTINATION_ICONS = {R.drawable.ic_home, R.drawable.ic_library, R.drawable.ic_prepare, R.drawable.ic_history, R.drawable.ic_more};
    private static final String FIND = "Find", CHECK = "Check";
    /** How high the two curves are, the flat row, and below which height the row takes their place. */
    static final int CURVED = ScreenLayout.BAR, FLAT = ScreenLayout.FLAT_BAR, LEAST_CURVED = 90;

    public interface Listener {
        void onContext();
        void onSearch();
        void onAlerts();
        void onHome();
        void onLibrary();
        void onPrepare();
        void onHistory();
        void onMore();
    }

    private final Look look;
    private final TextView context, search, alerts;
    private final TextView[] destinations = new TextView[5];
    private final Runnable comeHome = () -> { if (hasWindowFocus()) setSelectedDestination(0); };
    private Listener listener;
    private String contextLabel = "Slice";
    private boolean ready = true;
    private int previewIndex = -1, selectedIndex;

    public ArcNavigationBar(Context context) {
        super(context);
        look = new Look(context);
        setWillNotDraw(false);
        setClipChildren(false);
        setClipToPadding(false);
        setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);

        this.context = target(contextLabel, v -> { if (listener != null) listener.onContext(); });
        search = target("Find a model in the Library", v -> { if (listener != null) listener.onSearch(); });
        alerts = target("Check whether this can be printed", v -> { if (listener != null) listener.onAlerts(); });
        for (int i = 0; i < destinations.length; i++) {
            final int index = i;
            destinations[i] = target(DESTINATION_LABELS[i], v -> select(index));
            destinations[i].setOnTouchListener((view, event) -> onDestinationTouch(index, event));
        }
        setSelectedDestination(0);
    }

    /** What takes the finger, the keyboard and the screen reader over something that is drawn. */
    private TextView target(String said, OnClickListener tapped) {
        TextView view = new TextView(getContext());
        view.setContentDescription(said);
        view.setGravity(Gravity.CENTER);
        view.setFocusable(true);
        view.setBackground(look.tappable(0, Look.CARD));
        view.setOnClickListener(tapped);
        addView(view);
        return view;
    }

    public void setListener(Listener listener) { this.listener = listener; }

    public void setContextLabel(String label) { setContextLabel(label, true); }

    /** @param ready whether a tap does the step; while something runs it only says what */
    public void setContextLabel(String label, boolean ready) {
        contextLabel = label == null || label.trim().isEmpty() ? "Slice" : label.trim();
        this.ready = ready;
        context.setContentDescription(ready ? contextLabel : contextLabel + ", working. Tap to see it or to stop it.");
        invalidate();
    }

    public void setSelectedDestination(int selected) {
        selectedIndex = Math.max(0, Math.min(destinations.length - 1, selected));
        for (int i = 0; i < destinations.length; i++) {
            destinations[i].setSelected(i == selectedIndex);
            destinations[i].setContentDescription(DESTINATION_LABELS[i] + (i == selectedIndex ? ", selected" : ""));
        }
        invalidate();
    }

    private void select(int index) {
        setSelectedDestination(index);
        if (listener == null) return;
        switch (index) {
            case 0: listener.onHome(); break;
            case 1: listener.onLibrary(); break;
            case 2: listener.onPrepare(); break;
            case 3: listener.onHistory(); break;
            default: listener.onMore(); break;
        }
        // Where no page opened, because something else has to end first, the person is still at home.
        removeCallbacks(comeHome);
        postDelayed(comeHome, 600);
    }

    /** Every place opens over this bar, so whoever sees the bar again is back home. */
    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) setSelectedDestination(0);
    }

    private boolean flat() { return getHeight() < look.dp(LEAST_CURVED); }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        if (getWidth() <= 0) return;
        if (flat()) { drawFlat(canvas); return; }
        float scale = stageScale(getWidth()), left = stageLeft(), top = stageTop(scale);
        canvas.drawPath(arcPath(left, top, scale, 0f), rail(look.panel, 61f * scale));
        canvas.drawPath(arcPath(left, top, scale, UPPER_ARC_OFFSET), rail(look.panel, 44f * scale));
        canvas.drawPath(stepPath(left, top, scale), rail(ready ? look.accent : look.control, 36f * scale));
        drawUpper(canvas, left, top, scale);
        for (int i = 0; i < DESTINATIONS.length; i++) {
            float cx = x(DESTINATIONS[i][0], left, scale), cy = y(DESTINATIONS[i][1], top, scale);
            canvas.save();
            canvas.rotate(DESTINATIONS[i][2], cx, cy);
            drawDestination(canvas, i, cx, cy, 61f * scale, 74f * scale);
            canvas.restore();
        }
    }

    private void drawUpper(Canvas canvas, float left, float top, float scale) {
        Path band = arcPath(left, top, scale, UPPER_ARC_OFFSET);
        PathMeasure measure = new PathMeasure(band, false);
        float length = measure.getLength(), icon = Math.min(look.dp(18), 26f * scale), side = length * STEP_FROM - 18f * scale;
        // Drawn on a curve, so the phone's text size has to be followed by hand, as far as the band has room.
        Paint words = words(look.ink, Look.SMALLEST_TEXT, CHECK, 44f * scale * 0.5f, side - icon);
        float gap = icon / 2f + look.dp(4), drop = (words.descent() + words.ascent()) / -2f;
        canvas.drawTextOnPath(FIND, band, gap, drop, words);
        canvas.drawTextOnPath(CHECK, band, length - gap - words.measureText(CHECK), drop, words);
        float y = y(LOWER_ARC_END_Y - UPPER_ARC_OFFSET, top, scale);
        canvas.save(); canvas.rotate(arcTangentDegrees(0f), x(ARC_START_X, left, scale), y);
        drawIcon(canvas, R.drawable.ic_search, x(ARC_START_X, left, scale), y, icon, look.ink);
        canvas.restore(); canvas.save(); canvas.rotate(arcTangentDegrees(1f), x(ARC_END_X, left, scale), y);
        drawIcon(canvas, R.drawable.ic_alert, x(ARC_END_X, left, scale), y, icon, look.ink);
        canvas.restore();
        String shown = displayedContextLabel();
        Paint step = words(ready ? look.onAccent : look.ink, 14f, shown, 36f * scale * 0.62f, length * (STEP_TO - STEP_FROM));
        step.setTypeface(Typeface.DEFAULT_BOLD);
        canvas.drawTextOnPath(shown, band, Math.max(0f, (length - step.measureText(shown)) / 2f), (step.descent() + step.ascent()) / -2f, step);
    }

    /** Broken at the space that leaves both halves about as long. */
    static String[] inTwo(String words) {
        int best = -1;
        for (int at = words.indexOf(' '); at > 0; at = words.indexOf(' ', at + 1)) if (best < 0 || Math.abs(2 * at - words.length()) < Math.abs(2 * best - words.length())) best = at;
        return best < 0 ? new String[]{words, ""} : new String[]{words.substring(0, best), words.substring(best + 1)};
    }

    private void drawFlat(Canvas canvas) {
        int high = getHeight(), step = context.getWidth();
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(look.panel);
        canvas.drawRoundRect(new RectF(0, 0, getWidth(), high), look.dp(Look.CARD), look.dp(Look.CARD), paint);
        paint.setColor(ready ? look.accent : look.control);
        canvas.drawRoundRect(new RectF(look.dp(6), look.dp(6), step - look.dp(2), high - look.dp(6)), look.dp(Look.CONTROL), look.dp(Look.CONTROL), paint);
        String shown = displayedContextLabel();
        String[] lines = {shown};
        Paint words = words(ready ? look.onAccent : look.ink, 13f, shown, high * 0.4f, step - look.dp(20));
        if (words.getTextSize() < 11f * getResources().getDisplayMetrics().scaledDensity && shown.indexOf(' ') > 0) {
            // Two lines that can be read rather than one that cannot.
            lines = inTwo(shown);
            String longer = lines[0].length() > lines[1].length() ? lines[0] : lines[1];
            words = words(ready ? look.onAccent : look.ink, 12f, longer, high * 0.27f, step - look.dp(16));
        }
        words.setTypeface(Typeface.DEFAULT_BOLD);
        words.setTextAlign(Paint.Align.CENTER);
        float line = words.descent() - words.ascent(), y = high / 2f - line * lines.length / 2f - words.ascent();
        for (String each : lines) { canvas.drawText(each, (look.dp(6) + step - look.dp(2)) / 2f, y, words); y += line; }
        for (int i = 0; i < destinations.length; i++)
            drawDestination(canvas, i, destinations[i].getLeft() + destinations[i].getWidth() / 2f, high / 2f, high, destinations[i].getWidth());
    }

    /** An icon with its word, both in the accent on a ground of their own where the person is, or where the finger is. */
    private void drawDestination(Canvas canvas, int index, float cx, float cy, float high, float wide) {
        boolean on = index == (previewIndex >= 0 ? previewIndex : selectedIndex);
        int color = on ? look.accent : look.ink;
        float icon = Math.min(look.dp(20), high * 0.42f);
        Paint words = words(color, Look.SMALLEST_TEXT, DESTINATION_LABELS[index], high * 0.27f, wide - look.dp(4));
        words.setTextAlign(Paint.Align.CENTER);
        float letters = words.descent() - words.ascent(), top = cy - (icon + letters) / 2f;
        drawIcon(canvas, DESTINATION_ICONS[index], cx, top + icon / 2f, icon, color);
        canvas.drawText(DESTINATION_LABELS[index], cx, top + icon - words.ascent(), words);
    }

    private void drawIcon(Canvas canvas, int which, float cx, float cy, float size, int color) {
        android.graphics.drawable.Drawable icon = look.icon(which, color);
        int half = Math.round(size / 2f);
        icon.setBounds(Math.round(cx) - half, Math.round(cy) - half, Math.round(cx) + half, Math.round(cy) + half);
        icon.draw(canvas);
    }

    private Paint rail(int color, float width) {
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(color);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(width);
        paint.setStrokeCap(Paint.Cap.ROUND);
        return paint;
    }

    private Paint words(int color, float size, String shown, float mostHigh, float mostWide) {
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(color);
        paint.setTextSize(100f);
        paint.setTextSize(labelSize(size * getResources().getDisplayMetrics().scaledDensity, paint.measureText(shown) / 100f * 1.06f, mostHigh, mostWide));
        return paint;
    }

    @Override protected void onLayout(boolean changed, int left, int top, int right, int bottom) {
        boolean flat = flat();
        int beside = flat ? GONE : VISIBLE;
        if (search.getVisibility() != beside) { search.setVisibility(beside); alerts.setVisibility(beside); }
        if (flat) {
            int place = Math.min(look.dp(58), (getWidth() - look.dp(68)) / destinations.length), start = getWidth() - place * destinations.length - look.dp(4);
            context.layout(0, 0, start, getHeight());
            for (int i = 0; i < destinations.length; i++) destinations[i].layout(start + place * i, 0, start + place * (i + 1), getHeight());
            return;
        }
        float scale = stageScale(getWidth());
        float stageLeft = stageLeft();
        float stageTop = stageTop(scale);
        layoutTarget(search, x(ARC_START_X, stageLeft, scale),
                y(LOWER_ARC_END_Y - UPPER_ARC_OFFSET, stageTop, scale));
        layoutTarget(alerts, x(ARC_END_X, stageLeft, scale),
                y(LOWER_ARC_END_Y - UPPER_ARC_OFFSET, stageTop, scale));
        context.layout(Math.round(x(114f, stageLeft, scale)), 0,
                Math.round(x(286f, stageLeft, scale)), Math.round(y(70f, stageTop, scale)));
        for (int i = 0; i < destinations.length; i++) {
            layoutTarget(destinations[i], x(DESTINATIONS[i][0], stageLeft, scale),
                    y(DESTINATIONS[i][1], stageTop, scale));
        }
    }

    private boolean onDestinationTouch(int index, MotionEvent event) {
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                previewDestination(index);
                return true;
            case MotionEvent.ACTION_MOVE: {
                int target = nearestDestination(event.getRawX(), event.getRawY());
                if (target >= 0) previewDestination(target);
                return true;
            }
            case MotionEvent.ACTION_UP: {
                int target = nearestDestination(event.getRawX(), event.getRawY());
                // The touch listener consumes the gesture, so Android will not
                // synthesize the usual click. Route the release through the
                // target view to preserve its click event and accessibility
                // semantics (and select the item under a scrub-release).
                if (target >= 0) destinations[target].performClick();
                clearPreview();
                return true;
            }
            case MotionEvent.ACTION_CANCEL:
                clearPreview();
                return true;
            default:
                return true;
        }
    }

    private void previewDestination(int index) {
        if (previewIndex == index) return;
        previewIndex = index;
        context.announceForAccessibility(DESTINATION_LABELS[index]);
        invalidate();
    }

    private void clearPreview() {
        if (previewIndex < 0) return;
        previewIndex = -1;
        invalidate();
    }

    /** The wanted size, or less where the band is too low or the words are too long for it. */
    static float labelSize(float wanted, float widthPerSize, float mostHigh, float mostWide) {
        return Math.max(1f, Math.min(Math.min(wanted, mostHigh), widthPerSize <= 0f ? wanted : mostWide / widthPerSize));
    }

    String displayedContextLabel() {
        return previewIndex >= 0 ? DESTINATION_LABELS[previewIndex] : contextLabel;
    }

    private int nearestDestination(float rawX, float rawY) {
        int[] location = new int[2];
        getLocationOnScreen(location);
        float localX = rawX - location[0];
        float localY = rawY - location[1];
        int nearest = -1;
        float bestDistance = Float.MAX_VALUE;
        for (int i = 0; i < destinations.length; i++) {
            float dx = localX - (destinations[i].getLeft() + destinations[i].getWidth() / 2f);
            float dy = localY - (destinations[i].getTop() + destinations[i].getHeight() / 2f);
            float distance = dx * dx + dy * dy;
            if (distance < bestDistance) { bestDistance = distance; nearest = i; }
        }
        float maximum = look.dp(46);
        return bestDistance <= maximum * maximum ? nearest : -1;
    }

    static float lowerArcY(float t) {
        float inverse = 1f - t;
        return inverse * inverse * LOWER_ARC_END_Y
                + 2f * inverse * t * LOWER_ARC_CONTROL_Y
                + t * t * LOWER_ARC_END_Y;
    }

    static float upperArcY(float t) { return lowerArcY(t) - UPPER_ARC_OFFSET; }

    static float arcTangentDegrees(float t) {
        float dx = 2f * (1f - t) * (ARC_CONTROL_X - ARC_START_X)
                + 2f * t * (ARC_END_X - ARC_CONTROL_X);
        float dy = 2f * (1f - t) * (LOWER_ARC_CONTROL_Y - LOWER_ARC_END_Y)
                + 2f * t * (LOWER_ARC_END_Y - LOWER_ARC_CONTROL_Y);
        return (float) Math.toDegrees(Math.atan2(dy, dx));
    }

    private float stageScale(int width) {
        float widthScale = (width - look.dp(SAFE_SIDE_INSET * 2f)) / STAGE_WIDTH;
        float heightScale = getHeight() / STAGE_HEIGHT;
        return Math.max(0.1f, Math.min(widthScale, heightScale));
    }
    private float stageLeft() { return (getWidth() - STAGE_WIDTH * stageScale(getWidth())) / 2f; }
    private float stageTop(float scale) { return Math.max(0f, (getHeight() - STAGE_HEIGHT * scale) / 2f); }
    private float x(float token, float left, float scale) { return left + token * scale; }
    private float y(float token, float top, float scale) { return top + token * scale; }
    /** The middle of the upper band, as a curve of its own. */
    private Path stepPath(float left, float top, float scale) {
        float a = STEP_FROM, b = STEP_TO;
        Path path = new Path();
        path.moveTo(x(arcX(a), left, scale), y(upperArcY(a), top, scale));
        // The control point of a piece of a curve of this kind is the curve's own mixture of both ends.
        float cx = (1 - a) * (1 - b) * ARC_START_X + (a * (1 - b) + b * (1 - a)) * ARC_CONTROL_X + a * b * ARC_END_X;
        float cy = (1 - a) * (1 - b) * LOWER_ARC_END_Y + (a * (1 - b) + b * (1 - a)) * LOWER_ARC_CONTROL_Y + a * b * LOWER_ARC_END_Y - UPPER_ARC_OFFSET;
        path.quadTo(x(cx, left, scale), y(cy, top, scale), x(arcX(b), left, scale), y(upperArcY(b), top, scale));
        return path;
    }
    static float arcX(float t) { return (1 - t) * (1 - t) * ARC_START_X + 2 * t * (1 - t) * ARC_CONTROL_X + t * t * ARC_END_X; }
    private Path arcPath(float left, float top, float scale, float verticalOffset) {
        Path path = new Path();
        path.moveTo(x(ARC_START_X, left, scale), y(LOWER_ARC_END_Y - verticalOffset, top, scale));
        path.quadTo(x(ARC_CONTROL_X, left, scale), y(LOWER_ARC_CONTROL_Y - verticalOffset, top, scale),
                x(ARC_END_X, left, scale), y(LOWER_ARC_END_Y - verticalOffset, top, scale));
        return path;
    }
    private void layoutTarget(View target, float cx, float cy) {
        int hit = look.dp(Look.TOUCH);
        int left = Math.max(0, Math.min(getWidth() - hit, Math.round(cx - hit / 2f)));
        int top = Math.max(0, Math.min(getHeight() - hit, Math.round(cy - hit / 2f)));
        target.layout(left, top, left + hit, top + hit);
    }
}
