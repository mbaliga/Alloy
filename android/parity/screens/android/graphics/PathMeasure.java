package android.graphics;

/** Desktop stand-in, in short straight steps. */
public class PathMeasure {
    private final java.util.ArrayList<double[]> steps = new java.util.ArrayList<>();
    private double length;

    public PathMeasure(Path p, boolean closed) {
        double[] at = new double[6], last = null;
        for (java.awt.geom.PathIterator i = p.shape.getPathIterator(null, 0.05); !i.isDone(); i.next()) {
            int kind = i.currentSegment(at);
            if (kind == java.awt.geom.PathIterator.SEG_LINETO && last != null) {
                double far = Math.hypot(at[0] - last[0], at[1] - last[1]);
                steps.add(new double[]{last[0], last[1], at[0], at[1], length, far});
                length += far;
            }
            if (kind != java.awt.geom.PathIterator.SEG_CLOSE) last = new double[]{at[0], at[1]};
        }
    }
    public float getLength() { return (float) length; }
    public boolean getSegment(float a, float b, Path p, boolean c) { return true; }
    public boolean getPosTan(float d, float[] place, float[] way) {
        for (double[] step : steps) if (d <= step[4] + step[5] || step == steps.get(steps.size() - 1)) {
            double part = step[5] == 0 ? 0 : (d - step[4]) / step[5];
            if (place != null) { place[0] = (float) (step[0] + (step[2] - step[0]) * part); place[1] = (float) (step[1] + (step[3] - step[1]) * part); }
            if (way != null) { way[0] = (float) ((step[2] - step[0]) / step[5]); way[1] = (float) ((step[3] - step[1]) / step[5]); }
            return true;
        }
        return false;
    }
}
