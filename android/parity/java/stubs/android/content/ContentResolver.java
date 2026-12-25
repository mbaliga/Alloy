package android.content;
/** Desktop stand-in: opens files only. */
public class ContentResolver {
    public java.io.InputStream openInputStream(android.net.Uri uri) throws java.io.FileNotFoundException { return new java.io.FileInputStream(uri.getPath()); }
    public java.io.OutputStream openOutputStream(android.net.Uri uri, String mode) throws java.io.FileNotFoundException { return new java.io.FileOutputStream(uri.getPath(), !mode.contains("t")); }
    public android.os.ParcelFileDescriptor openFileDescriptor(android.net.Uri uri, String mode) throws java.io.FileNotFoundException {
        java.io.File file = new java.io.File(uri.getPath());
        if (!file.isFile()) throw new java.io.FileNotFoundException(uri.getPath());
        return new android.os.ParcelFileDescriptor(file.length());
    }
}
