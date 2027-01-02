package android.graphics;

/** Desktop stand-in. */
public class Path {
    public enum Direction { CW, CCW }
    public enum FillType { EVEN_ODD, WINDING }
    public java.awt.geom.Path2D.Float shape = new java.awt.geom.Path2D.Float();

    public Path() { }
    public Path(Path p) { shape = (java.awt.geom.Path2D.Float) p.shape.clone(); }
    public void moveTo(float a, float b) { shape.moveTo(a, b); }
    public void lineTo(float a, float b) { shape.lineTo(a, b); }
    public void rLineTo(float a, float b) { shape.lineTo(shape.getCurrentPoint().getX() + a, shape.getCurrentPoint().getY() + b); }
    public void quadTo(float a, float b, float c, float d) { shape.quadTo(a, b, c, d); }
    public void cubicTo(float a, float b, float c, float d, float e, float f) { shape.curveTo(a, b, c, d, e, f); }
    public void close() { shape.closePath(); }
    public void reset() { shape.reset(); }
    public void rewind() { shape.reset(); }
    public void addRoundRect(RectF r, float a, float b, Direction d) { shape.append(new java.awt.geom.RoundRectangle2D.Float(r.left, r.top, r.width(), r.height(), 2 * a, 2 * b), false); }
    public void addCircle(float a, float b, float c, Direction d) { shape.append(new java.awt.geom.Ellipse2D.Float(a - c, b - c, 2 * c, 2 * c), false); }
    public void addOval(RectF r, Direction d) { shape.append(new java.awt.geom.Ellipse2D.Float(r.left, r.top, r.width(), r.height()), false); }
    public void addRect(RectF r, Direction d) { shape.append(new java.awt.geom.Rectangle2D.Float(r.left, r.top, r.width(), r.height()), false); }
    public void arcTo(RectF r, float a, float b) { shape.append(new java.awt.geom.Arc2D.Float(r.left, r.top, r.width(), r.height(), -a, -b, java.awt.geom.Arc2D.OPEN), true); }
    public void arcTo(RectF r, float a, float b, boolean f) { arcTo(r, a, b); }
    public void addArc(RectF r, float a, float b) { shape.append(new java.awt.geom.Arc2D.Float(r.left, r.top, r.width(), r.height(), -a, -b, java.awt.geom.Arc2D.OPEN), false); }
    public void setFillType(FillType f) { }
}
