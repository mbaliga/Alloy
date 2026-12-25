package android.graphics;

/** Desktop stand-in: knows the size of a PNG or JPEG, and shows none. */
public class BitmapFactory {
    public static class Options { public boolean inJustDecodeBounds; public int outWidth = -1, outHeight = -1, inSampleSize = 1; }

    public static Bitmap decodeStream(java.io.InputStream input) { return decodeStream(input, null, new Options()); }
    public static Bitmap decodeStream(java.io.InputStream input, Rect padding, Options options) {
        try {
            java.awt.image.BufferedImage image = javax.imageio.ImageIO.read(input);
            if (image == null) return null;
            options.outWidth = image.getWidth();
            options.outHeight = image.getHeight();
            return options.inJustDecodeBounds ? null : new Bitmap();
        } catch (java.io.IOException error) { return null; }
    }
    public static Bitmap decodeByteArray(byte[] data, int from, int length) { return decodeByteArray(data, from, length, new Options()); }
    public static Bitmap decodeByteArray(byte[] data, int from, int length, Options options) { return decodeStream(new java.io.ByteArrayInputStream(data, from, length), null, options); }
    public static Bitmap decodeResource(android.content.res.Resources resources, int id) { return new Bitmap(); }
}
