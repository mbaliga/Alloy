package android.graphics;
/** Desktop stand-in: measures a picture with the JDK's own reader. */
public final class BitmapFactory {
    public static class Options {
        public boolean inJustDecodeBounds;
        public int outWidth = -1, outHeight = -1;
    }
    private BitmapFactory() { }
    public static Object decodeByteArray(byte[] data, int offset, int length, Options options) {
        try {
            java.awt.image.BufferedImage read = javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(data, offset, length));
            if (read != null) { options.outWidth = read.getWidth(); options.outHeight = read.getHeight(); }
        } catch (java.io.IOException unreadable) { /* stays unknown */ }
        return null;
    }
}
