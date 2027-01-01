package android.graphics.drawable;

import java.awt.geom.Arc2D;
import java.awt.geom.Path2D;
import java.io.File;
import java.util.ArrayList;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Desktop stand-in: the strokes of an icon in res/drawable, read as Android reads them, which wants a space or a sign between the flags of an arc. */
public class VectorDrawable extends Drawable {
    private final ArrayList<Path2D.Float> paths = new ArrayList<>();
    private final ArrayList<Boolean> filled = new ArrayList<>();

    public VectorDrawable(File file) {
        String text;
        try { text = new String(java.nio.file.Files.readAllBytes(file.toPath()), java.nio.charset.StandardCharsets.UTF_8); }
        catch (java.io.IOException error) { throw new IllegalStateException(error); }
        for (Matcher each = Pattern.compile("<path android:pathData=\"([^\"]+)\"([^>]*)/>").matcher(text); each.find(); ) {
            paths.add(path(each.group(1)));
            filled.add(each.group(2).contains("fillColor"));
        }
        if (paths.isEmpty()) throw new IllegalArgumentException("nothing to draw in " + file);
    }

    static Path2D.Float path(String data) {
        Path2D.Float path = new Path2D.Float();
        float x = 0, y = 0, startX = 0, startY = 0;
        for (Matcher part = Pattern.compile("([a-zA-Z])([^a-zA-Z]*)").matcher(data); part.find(); ) {
            char kind = part.group(1).charAt(0);
            boolean from = Character.isLowerCase(kind);
            ArrayList<Float> n = new ArrayList<>();
            for (Matcher number = Pattern.compile("-?(?:\\d+\\.?\\d*|\\.\\d+)").matcher(part.group(2)); number.find(); ) n.add(Float.parseFloat(number.group()));
            int each = "MLmlTt".indexOf(kind) >= 0 ? 2 : "HVhv".indexOf(kind) >= 0 ? 1 : "Aa".indexOf(kind) >= 0 ? 7 : "Cc".indexOf(kind) >= 0 ? 6 : "SsQq".indexOf(kind) >= 0 ? 4 : 0;
            if (each == 0) { path.closePath(); x = startX; y = startY; continue; }
            if (n.isEmpty() || n.size() % each != 0) throw new IllegalArgumentException("path " + part.group());
            for (int at = 0; at < n.size(); at += each) {
                float dx = from ? x : 0, dy = from ? y : 0;
                switch (Character.toLowerCase(kind)) {
                    case 'm': x = n.get(at) + dx; y = n.get(at + 1) + dy; if (at == 0) { path.moveTo(x, y); startX = x; startY = y; } else path.lineTo(x, y); break;
                    case 'l': x = n.get(at) + dx; y = n.get(at + 1) + dy; path.lineTo(x, y); break;
                    case 'h': x = n.get(at) + dx; path.lineTo(x, y); break;
                    case 'v': y = n.get(at) + dy; path.lineTo(x, y); break;
                    case 'c': path.curveTo(n.get(at) + dx, n.get(at + 1) + dy, n.get(at + 2) + dx, n.get(at + 3) + dy, n.get(at + 4) + dx, n.get(at + 5) + dy); x = n.get(at + 4) + dx; y = n.get(at + 5) + dy; break;
                    case 'a': {
                        float toX = n.get(at + 5) + dx, toY = n.get(at + 6) + dy;
                        arc(path, x, y, n.get(at), n.get(at + 1), n.get(at + 3) != 0, n.get(at + 4) != 0, toX, toY);
                        x = toX; y = toY; break;
                    }
                    default: throw new IllegalArgumentException("path " + part.group());
                }
            }
        }
        return path;
    }

    private static void arc(Path2D.Float path, double x, double y, double rx, double ry, boolean large, boolean sweep, double toX, double toY) {
        double dx = (x - toX) / 2 / rx, dy = (y - toY) / 2 / ry, far = dx * dx + dy * dy;
        if (far == 0) return;
        if (far > 1) { rx *= Math.sqrt(far); ry *= Math.sqrt(far); dx /= Math.sqrt(far); dy /= Math.sqrt(far); far = 1; }
        double side = Math.sqrt((1 - far) / far) * (large == sweep ? -1 : 1), cx = side * dy, cy = -side * dx;
        double middleX = cx * rx + (x + toX) / 2, middleY = cy * ry + (y + toY) / 2;
        double from = Math.toDegrees(Math.atan2(dy - cy, dx - cx)), turn = Math.toDegrees(Math.atan2(-dy - cy, -dx - cx)) - from;
        if (sweep && turn < 0) turn += 360; else if (!sweep && turn > 0) turn -= 360;
        path.append(new Arc2D.Double(middleX - rx, middleY - ry, 2 * rx, 2 * ry, -from, -turn, Arc2D.OPEN), true);
    }

    @Override public void draw(android.graphics.Canvas c) {
        android.graphics.Paint paint = new android.graphics.Paint();
        paint.setColor(tint == null ? 0xff000000 : tint.getColorForState(state, 0xff000000));
        paint.setStrokeWidth(2);
        paint.setStrokeCap(android.graphics.Paint.Cap.ROUND);
        paint.setStrokeJoin(android.graphics.Paint.Join.ROUND);
        c.save();
        c.translate(bounds.left, bounds.top);
        c.scale(bounds.width() / 24f, bounds.height() / 24f);
        for (int index = 0; index < paths.size(); index++) {
            android.graphics.Path path = new android.graphics.Path();
            path.shape = paths.get(index);
            paint.setStyle(filled.get(index) ? android.graphics.Paint.Style.FILL_AND_STROKE : android.graphics.Paint.Style.STROKE);
            c.drawPath(path, paint);
        }
        c.restore();
    }
}
