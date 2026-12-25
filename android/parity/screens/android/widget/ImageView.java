package android.widget;

/** Desktop stand-in. A picture is as large as it is told to be. */
public class ImageView extends android.view.View {
    public enum ScaleType { CENTER_CROP, FIT_CENTER, CENTER_INSIDE }
    public ImageView(android.content.Context c) { super(c); }
    public void setImageResource(int i) { }
    public void setImageBitmap(android.graphics.Bitmap b) { }
    public void setScaleType(ScaleType t) { }
    public void setAdjustViewBounds(boolean b) { }
    public void setColorFilter(int c) { }
}
