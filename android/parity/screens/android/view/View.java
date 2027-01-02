package android.view;

/** Desktop stand-in that is measured and laid out like the real one, as far as the screens of the app need it. */
public class View {

    public CharSequence getAccessibilityClassName() { return getClass().getName(); }
    private final android.content.Context context;
    private ViewGroup.LayoutParams params;
    ViewGroup parent;
    private int padLeft, padTop, padRight, padBottom, id = -1, visibility = VISIBLE, minWidth, minHeight, measuredWidth, measuredHeight;
    private boolean enabled = true;
    private float alpha = 1f;
    private Object tag;
    private CharSequence description;
    private OnClickListener click;
    private final java.util.ArrayList<OnLayoutChangeListener> layoutChanges = new java.util.ArrayList<>();
    public int getLeft() { return left; }
    public int getTop() { return top; }
    public boolean hasWindowFocus() { return true; }
    public void onWindowFocusChanged(boolean focused) { }
    private CharSequence state;
    public void setStateDescription(CharSequence s) { state = s; }
    public CharSequence getStateDescription() { return state; }
    private boolean heading;
    public void setAccessibilityHeading(boolean b) { heading = b; }
    public boolean isAccessibilityHeading() { return heading; }
    /** Where the view lies in its parent, after a layout. */
    public int left, top;
    private static int ids = 1;

    public View(android.content.Context c) { context = c; }
    public View(android.content.Context c, android.util.AttributeSet a) { context = c; }

    public android.content.Context getContext() { return context; }
    public android.content.res.Resources getResources() { return context.getResources(); }
    public void setOnClickListener(OnClickListener l) { click = l; }
    public boolean performClick() { if (click == null) return false; click.onClick(this); return true; }
    public boolean hasOnClickListeners() { return click != null; }
    public void addOnLayoutChangeListener(OnLayoutChangeListener l) { layoutChanges.add(l); }
    public void setOnApplyWindowInsetsListener(OnApplyWindowInsetsListener l) { if (l != null) l.onApplyWindowInsets(this, new WindowInsets()); }
    public void setPadding(int a, int b, int c, int d) { padLeft = a; padTop = b; padRight = c; padBottom = d; }
    public int getPaddingLeft() { return padLeft; }
    public int getPaddingTop() { return padTop; }
    public int getPaddingRight() { return padRight; }
    public int getPaddingBottom() { return padBottom; }
    public void setVisibility(int v) { visibility = v; }
    public int getVisibility() { return visibility; }
    public boolean isShown() { return visibility == VISIBLE; }
    public void setEnabled(boolean b) { enabled = b; drawableStateChanged(); }
    public boolean isEnabled() { return enabled; }
    public void setAlpha(float f) { alpha = f; }
    public float getAlpha() { return alpha; }
    public void setContentDescription(CharSequence s) { description = s; }
    public CharSequence getContentDescription() { return description; }
    public void setTag(Object o) { tag = o; }
    public Object getTag() { return tag; }
    public void setId(int i) { id = i; }
    public int getId() { return id; }
    public static int generateViewId() { return ids++; }
    public void setMinimumHeight(int h) { minHeight = h; }
    public void setMinimumWidth(int w) { minWidth = w; }
    protected int getSuggestedMinimumHeight() { return minHeight; }
    protected int getSuggestedMinimumWidth() { return minWidth; }
    public void setLayoutParams(ViewGroup.LayoutParams p) { params = p; }
    public ViewGroup.LayoutParams getLayoutParams() { return params; }
    public ViewParent getParent() { return parent; }
    public int getMeasuredWidth() { return measuredWidth; }
    public int getMeasuredHeight() { return measuredHeight; }
    /** As on a phone, nothing until it has its place, and then the place it was given and not the size it asked for. */
    private int width, height;
    public int getWidth() { return width; }
    public int getHeight() { return height; }
    public boolean post(Runnable r) { return new android.os.Handler(null).post(r); }
    public boolean postDelayed(Runnable r, long l) { return new android.os.Handler(null).postDelayed(r, l); }

    public final void measure(int widthSpec, int heightSpec) { onMeasure(widthSpec, heightSpec); }
    protected void setMeasuredDimension(int a, int b) { measuredWidth = a; measuredHeight = b; }
    protected void onMeasure(int w, int h) {
        setMeasuredDimension(MeasureSpec.getMode(w) == MeasureSpec.UNSPECIFIED ? minWidth : MeasureSpec.getSize(w),
                MeasureSpec.getMode(h) == MeasureSpec.UNSPECIFIED ? minHeight : MeasureSpec.getSize(h));
    }
    /** As large as wanted, where the parent lets it. */
    public static int resolveSize(int wanted, int spec) {
        int mode = MeasureSpec.getMode(spec), size = MeasureSpec.getSize(spec);
        return mode == MeasureSpec.EXACTLY ? size : mode == MeasureSpec.AT_MOST ? Math.min(wanted, size) : wanted;
    }
    public void layout(int l, int t, int r, int b) {
        left = l;
        top = t;
        width = r - l;
        height = b - t;
        onLayout(true, l, t, r, b);
        for (OnLayoutChangeListener each : layoutChanges) each.onLayoutChange(this, l, t, r, b, 0, 0, 0, 0);
    }
    protected void onLayout(boolean changed, int l, int t, int r, int b) { }

    private android.graphics.drawable.Drawable background;
    private boolean selected, focused;
    private int liveRegion;
    public void setBackground(android.graphics.drawable.Drawable d) { background = d; }
    public android.graphics.drawable.Drawable getBackground() { return background; }
    public void setBackgroundColor(int c) { background = new android.graphics.drawable.ColorDrawable(c); }
    public void setSelected(boolean b) { selected = b; drawableStateChanged(); }
    public boolean isSelected() { return selected; }
    public void setAccessibilityLiveRegion(int i) { liveRegion = i; }
    public int getAccessibilityLiveRegion() { return liveRegion; }
    /** Stands a keyboard on it, for a check. */
    public void focus(boolean on) { focused = on; drawableStateChanged(); }
    protected void drawableStateChanged() { }
    public int[] getDrawableState() {
        int[] states = new int[3];
        int count = 0;
        if (enabled) states[count++] = android.R.attr.state_enabled;
        if (selected) states[count++] = android.R.attr.state_selected;
        if (focused) states[count++] = android.R.attr.state_focused;
        return java.util.Arrays.copyOf(states, count);
    }

    /** Draws it as it was laid out, with what is in it. */
    public void draw(android.graphics.Canvas c) {
        if (visibility != VISIBLE || measuredWidth == 0 || measuredHeight == 0) return;
        if (background != null) { background.setState(getDrawableState()); background.setBounds(0, 0, measuredWidth, measuredHeight); background.draw(c); }
        c.save();
        if (outline && background instanceof android.graphics.drawable.GradientDrawable) c.clipRound(measuredWidth, measuredHeight, ((android.graphics.drawable.GradientDrawable) background).getCornerRadius());
        onDraw(c);
        dispatchDraw(c);
        c.restore();
    }
    protected void dispatchDraw(android.graphics.Canvas c) { }

    // Without an effect on the layout.
 public static final int VISIBLE=0,INVISIBLE=4,GONE=8,SYSTEM_UI_FLAG_LIGHT_STATUS_BAR=1,SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR=2,SYSTEM_UI_FLAG_FULLSCREEN=4,SYSTEM_UI_FLAG_HIDE_NAVIGATION=8,SYSTEM_UI_FLAG_IMMERSIVE_STICKY=16,SYSTEM_UI_FLAG_LAYOUT_STABLE=32,SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN=64,SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION=128,LAYER_TYPE_SOFTWARE=1,LAYER_TYPE_HARDWARE=2,IMPORTANT_FOR_ACCESSIBILITY_YES=1,IMPORTANT_FOR_ACCESSIBILITY_NO=2,IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS=4,TEXT_ALIGNMENT_CENTER=4,SCROLL_AXIS_VERTICAL=2,OVER_SCROLL_NEVER=2,ACCESSIBILITY_LIVE_REGION_NONE=0,ACCESSIBILITY_LIVE_REGION_POLITE=1,NO_ID=-1;
 public interface OnClickListener{void onClick(View v);} public interface OnLongClickListener{boolean onLongClick(View v);} public interface OnTouchListener{boolean onTouch(View v,MotionEvent e);} public interface OnApplyWindowInsetsListener{WindowInsets onApplyWindowInsets(View v,WindowInsets i);} public interface OnLayoutChangeListener{void onLayoutChange(View v,int a,int b,int c,int d,int e,int f,int g,int h);} public interface OnFocusChangeListener{void onFocusChange(View v,boolean b);}
 public static class MeasureSpec{public static final int EXACTLY=1<<30,AT_MOST=2<<30,UNSPECIFIED=0; public static int getSize(int s){return s&0x3fffffff;} public static int getMode(int s){return s&(3<<30);} public static int makeMeasureSpec(int s,int m){return Math.max(0,s)|m;}}
 public void setOnLongClickListener(OnLongClickListener l){} public void setOnTouchListener(OnTouchListener l){} public void requestApplyInsets(){} 
 
 private boolean outline; public void setClipToOutline(boolean b){outline=b;} public void setElevation(float f){} public void setClickable(boolean b){} public void setFocusable(boolean b){} public void setFocusableInTouchMode(boolean b){} public boolean requestFocus(){return true;} public void clearFocus(){}
 public <T extends View> T findViewById(int i){return null;} public <T extends View> T findViewWithTag(Object o){return null;}
 public void invalidate(){} public void postInvalidateOnAnimation(){} public void postInvalidate(){} public void requestLayout(){} public boolean removeCallbacks(Runnable r){return true;}
 protected void onDraw(android.graphics.Canvas c){} public boolean onTouchEvent(MotionEvent e){return false;} public boolean performHapticFeedback(int i){return true;} protected void onSizeChanged(int a,int b,int c,int d){} protected void onAttachedToWindow(){} protected void onDetachedFromWindow(){} public void setLayerType(int t,android.graphics.Paint p){} public void setWillNotDraw(boolean b){} public void setSystemUiVisibility(int f){} public int getSystemUiVisibility(){return 0;} public void setImportantForAccessibility(int i){} public boolean isAttachedToWindow(){return true;} public void setStateListAnimator(android.animation.StateListAnimator a){} public void setTranslationY(float f){} public void setTranslationX(float f){} public void setScaleX(float f){} public void setScaleY(float f){} public void setRotation(float f){} public ViewPropertyAnimator animate(){return null;} public void scrollTo(int a,int b){} public void bringToFront(){} public boolean dispatchTouchEvent(MotionEvent e){return true;} protected boolean dispatchHoverEvent(MotionEvent e){return true;} public WindowInsets getRootWindowInsets(){return null;} public WindowInsetsController getWindowInsetsController(){return null;} public void setKeepScreenOn(boolean b){} public void setHapticFeedbackEnabled(boolean b){} public void setTooltipText(CharSequence s){} public void setSoundEffectsEnabled(boolean b){} public void announceForAccessibility(CharSequence s){} public void setTextAlignment(int i){} public boolean requestRectangleOnScreen(android.graphics.Rect r){return true;} public boolean onInterceptTouchEvent(MotionEvent e){return true;} public View getRootView(){return null;}
 public boolean isLaidOut(){return true;} public void setPressed(boolean b){}public static final int TEXT_ALIGNMENT_VIEW_START=5; public void postInvalidateDelayed(long l){} public void getLocationOnScreen(int[] a){}
}
