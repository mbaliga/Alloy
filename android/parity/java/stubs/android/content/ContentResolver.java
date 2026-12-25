package android.content;
/** Desktop stand-in: opens files only. */
public class ContentResolver {
    public java.io.InputStream openInputStream(android.net.Uri uri) throws java.io.FileNotFoundException { return new java.io.FileInputStream(uri.getPath()); }
}
