package android.graphics;

import java.awt.Graphics2D;
import java.awt.Shape;
import java.awt.geom.AffineTransform;

/** Desktop stand-in: draws into a picture when it is given one, and nowhere otherwise. */
public class Canvas {
    private final Graphics2D to;
    private final java.util.ArrayDeque<Object[]> kept = new java.util.ArrayDeque<>();

    public Canvas() { to = null; }
    public Canvas(Bitmap b) { this(b == null ? null : b.image); }
    public Canvas(java.awt.image.BufferedImage picture) {
        to = picture == null ? null : picture.createGraphics();
        if (to == null) return;
        to.setRenderingHint(java.awt.RenderingHints.KEY_ANTIALIASING, java.awt.RenderingHints.VALUE_ANTIALIAS_ON);
        to.setRenderingHint(java.awt.RenderingHints.KEY_TEXT_ANTIALIASING, java.awt.RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        to.setRenderingHint(java.awt.RenderingHints.KEY_INTERPOLATION, java.awt.RenderingHints.VALUE_INTERPOLATION_BILINEAR);
        to.setRenderingHint(java.awt.RenderingHints.KEY_FRACTIONALMETRICS, java.awt.RenderingHints.VALUE_FRACTIONALMETRICS_ON);
        to.setRenderingHint(java.awt.RenderingHints.KEY_STROKE_CONTROL, java.awt.RenderingHints.VALUE_STROKE_PURE);
    }

    private void paint(Shape shape, Paint paint) {
        if (to == null) return;
        to.setPaint(paint.shader != null && paint.shader.paint != null ? paint.shader.paint : new java.awt.Color(paint.color, true));
        if (paint.style != Paint.Style.STROKE) to.fill(shape);
        if (paint.style != Paint.Style.FILL) { to.setStroke(paint.stroke()); to.draw(shape); }
    }

    public int getWidth() { return 0; }
    public int getHeight() { return 0; }
    public void drawColor(int c) { if (to != null) { to.setPaint(new java.awt.Color(c, true)); to.fill(new java.awt.Rectangle(-9999, -9999, 99999, 99999)); } }
    public void drawPath(Path p, Paint q) { paint(p.shape, q); }
    public void drawLine(float a, float b, float c, float d, Paint p) {
        Paint line = new Paint(p);
        line.setStyle(Paint.Style.STROKE);
        paint(new java.awt.geom.Line2D.Float(a, b, c, d), line);
    }
    public void drawLines(float[] f, Paint p) { for (int i = 0; i + 3 < f.length; i += 4) drawLine(f[i], f[i + 1], f[i + 2], f[i + 3], p); }
    public void drawRect(float a, float b, float c, float d, Paint p) { paint(new java.awt.geom.Rectangle2D.Float(a, b, c - a, d - b), p); }
    public void drawRect(RectF r, Paint p) { drawRect(r.left, r.top, r.right, r.bottom, p); }
    public void drawRoundRect(RectF r, float a, float b, Paint p) { drawRoundRect(r.left, r.top, r.right, r.bottom, a, b, p); }
    public void drawRoundRect(float x, float y, float z, float w, float a, float b, Paint p) { paint(new java.awt.geom.RoundRectangle2D.Float(x, y, z - x, w - y, Math.min(2 * a, z - x), Math.min(2 * b, w - y)), p); }
    public void drawCircle(float a, float b, float c, Paint p) { drawOval(a - c, b - c, a + c, b + c, p); }
    public void drawOval(RectF r, Paint p) { drawOval(r.left, r.top, r.right, r.bottom, p); }
    public void drawOval(float a, float b, float c, float d, Paint p) { paint(new java.awt.geom.Ellipse2D.Float(a, b, c - a, d - b), p); }
    public void drawArc(RectF r, float a, float b, boolean c, Paint p) { paint(new java.awt.geom.Arc2D.Float(r.left, r.top, r.width(), r.height(), -a, -b, c ? 2 : 0), p); }
    public void drawPoint(float a, float b, Paint p) { drawCircle(a, b, p.width / 2, p); }
    public void drawText(String s, float x, float y, Paint p) {
        if (to == null || s.isEmpty()) return;
        float wide = p.align == Paint.Align.LEFT ? 0 : p.measureText(s);
        to.setPaint(new java.awt.Color(p.color, true));
        to.setFont(p.face.font(p.size));
        to.drawString(s, x - (p.align == Paint.Align.CENTER ? wide / 2 : wide), y);
    }
    public void drawTextOnPath(String s, Path p, float along, float away, Paint q) {
        if (to == null) return;
        PathMeasure measure = new PathMeasure(p, false);
        Paint one = new Paint(q);
        one.setTextAlign(Paint.Align.CENTER);
        float at = along;
        for (char letter : s.toCharArray()) {
            float wide = q.measureText(String.valueOf(letter));
            float[] place = new float[2], way = new float[2];
            measure.getPosTan(at + wide / 2, place, way);
            save();
            to.translate(place[0], place[1]);
            to.rotate(Math.atan2(way[1], way[0]));
            drawText(String.valueOf(letter), 0, away, one);
            restore();
            at += wide;
        }
    }
    public void drawBitmap(Bitmap b, float x, float y, Paint p) { if (to != null && b != null && b.image != null) to.drawImage(b.image, Math.round(x), Math.round(y), null); }
    public void drawBitmap(Bitmap b, Rect r, RectF s, Paint p) { if (to != null && b != null && b.image != null) to.drawImage(b.image, Math.round(s.left), Math.round(s.top), Math.round(s.width()), Math.round(s.height()), null); }
    public void drawBitmap(Bitmap b, Rect r, Rect s, Paint p) { drawBitmap(b, r, new RectF(s.left, s.top, s.right, s.bottom), p); }

    public int save() { if (to != null) kept.push(new Object[]{to.getTransform(), to.getClip()}); return kept.size(); }
    public void restore() { if (to == null) return; Object[] was = kept.pop(); to.setTransform((AffineTransform) was[0]); to.setClip((Shape) was[1]); }
    public void restoreToCount(int i) { }
    public int saveLayer(RectF r, Paint p) { return save(); }
    public int saveLayerAlpha(RectF r, int a) { return save(); }
    public void translate(float a, float b) { if (to != null) to.translate(a, b); }
    public void rotate(float a) { if (to != null) to.rotate(Math.toRadians(a)); }
    public void rotate(float a, float b, float c) { if (to != null) to.rotate(Math.toRadians(a), b, c); }
    public void scale(float a, float b) { if (to != null) to.scale(a, b); }
    public void scale(float a, float b, float c, float d) { translate(c, d); scale(a, b); translate(-c, -d); }
    public void clipRound(float wide, float high, float corners) { if (to != null) to.clip(new java.awt.geom.RoundRectangle2D.Float(0, 0, wide, high, 2 * corners, 2 * corners)); }
    public boolean clipPath(Path p) { if (to != null) to.clip(p.shape); return true; }
    public boolean clipRect(RectF p) { return clipRect(p.left, p.top, p.right, p.bottom); }
    public boolean clipRect(float a, float b, float c, float d) { if (to != null) to.clip(new java.awt.geom.Rectangle2D.Float(a, b, c - a, d - b)); return true; }
}
