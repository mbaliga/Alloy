package android.widget;

/** Desktop stand-in. A picture is as large as it is told to be. */
public class ImageView extends android.view.View {
    public enum ScaleType { CENTER_CROP, FIT_CENTER, CENTER_INSIDE }
    private android.graphics.Bitmap picture;
    private android.graphics.drawable.Drawable drawable;
    private ScaleType type = ScaleType.FIT_CENTER;

    public ImageView(android.content.Context c) { super(c); }
    public void setImageResource(int i) { if (getResources().file(i).getName().endsWith(".xml")) setImageDrawable(getResources().getDrawable(i)); else picture = android.graphics.BitmapFactory.decodeResource(getResources(), i); }
    public void setImageBitmap(android.graphics.Bitmap b) { picture = b; }
    public void setImageDrawable(android.graphics.drawable.Drawable d) { drawable = d; }
    public void setScaleType(ScaleType t) { type = t; }
    public void setAdjustViewBounds(boolean b) { }
    public void setColorFilter(int c) { }
    @Override protected void onDraw(android.graphics.Canvas c) {
        int wide = getMeasuredWidth() - getPaddingLeft() - getPaddingRight(), high = getMeasuredHeight() - getPaddingTop() - getPaddingBottom();
        c.save();
        c.clipRect(0, 0, getMeasuredWidth(), getMeasuredHeight());
        c.translate(getPaddingLeft(), getPaddingTop());
        if (drawable != null) { drawable.setBounds(0, 0, wide, high); drawable.draw(c); }
        else if (picture != null && picture.image != null) {
            float w = picture.image.getWidth(), h = picture.image.getHeight(), scale = type == ScaleType.CENTER_CROP ? Math.max(wide / w, high / h) : Math.min(wide / w, high / h);
            c.drawBitmap(picture, null, new android.graphics.RectF((wide - w * scale) / 2, (high - h * scale) / 2, (wide + w * scale) / 2, (high + h * scale) / 2), null);
        }
        c.restore();
    }
}
