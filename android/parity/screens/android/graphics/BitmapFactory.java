package android.graphics;

/** Desktop stand-in: knows the size of a PNG, JPEG or WebP, and shows none. Java here cannot read a WebP, so a picture has a grey one. */
public class BitmapFactory {
    /** Whether a check makes pictures of the screens, and needs what is in the pictures of the app. */
    public static boolean pictures;

    public static class Options { public boolean inJustDecodeBounds; public int outWidth = -1, outHeight = -1, inSampleSize = 1; }

    public static Bitmap decodeStream(java.io.InputStream input) { return decodeStream(input, null, new Options()); }
    public static Bitmap decodeStream(java.io.InputStream input, Rect padding, Options options) {
        try {
            byte[] data = input.readAllBytes();
            java.awt.image.BufferedImage image = webp(data);
            if (image == null) image = javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(data));
            if (image == null) return null;
            options.outWidth = image.getWidth();
            options.outHeight = image.getHeight();
            if (options.inJustDecodeBounds) return null;
            Bitmap made = Bitmap.createBitmap(image.getWidth(), image.getHeight(), Bitmap.Config.ARGB_8888);
            if (pictures) made.image = image;
            return made;
        } catch (java.io.IOException error) { return null; }
    }
    private static java.awt.image.BufferedImage webp(byte[] data) {
        if (data.length < 30 || !new String(data, 0, 4, java.nio.charset.StandardCharsets.ISO_8859_1).equals("RIFF")
                || !new String(data, 8, 4, java.nio.charset.StandardCharsets.ISO_8859_1).equals("WEBP")) return null;
        // The extended kind has its size less one in three bytes, and the plain kind in fourteen bits.
        boolean extended = data[15] == 'X';
        int width = extended ? 1 + (data[24] & 255 | (data[25] & 255) << 8 | (data[26] & 255) << 16) : (data[26] & 255 | (data[27] & 255) << 8) & 0x3FFF;
        int height = extended ? 1 + (data[27] & 255 | (data[28] & 255) << 8 | (data[29] & 255) << 16) : (data[28] & 255 | (data[29] & 255) << 8) & 0x3FFF;
        java.awt.image.BufferedImage image = new java.awt.image.BufferedImage(width, height, java.awt.image.BufferedImage.TYPE_INT_ARGB);
        java.awt.Graphics2D graphics = image.createGraphics();
        graphics.setColor(new java.awt.Color(0x8A9499));
        graphics.fillRect(0, 0, width, height);
        graphics.dispose();
        return image;
    }
    public static Bitmap decodeByteArray(byte[] data, int from, int length) { return decodeByteArray(data, from, length, new Options()); }
    public static Bitmap decodeByteArray(byte[] data, int from, int length, Options options) { return decodeStream(new java.io.ByteArrayInputStream(data, from, length), null, options); }
    public static Bitmap decodeResource(android.content.res.Resources resources, int id) {
        if (!pictures) return new Bitmap();
        try (java.io.InputStream input = new java.io.FileInputStream(resources.file(id))) { return decodeStream(input); } catch (java.io.IOException error) { return new Bitmap(); }
    }
}
