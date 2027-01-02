package android.content;

/** Desktop stand-in: opens files only. */
public class ContentResolver {
    public java.io.InputStream openInputStream(android.net.Uri uri) throws java.io.FileNotFoundException { return new java.io.FileInputStream(uri.getPath()); }
    public java.io.OutputStream openOutputStream(android.net.Uri uri, String mode) throws java.io.FileNotFoundException { return new java.io.FileOutputStream(uri.getPath(), !mode.contains("t")); }
    public android.os.ParcelFileDescriptor openFileDescriptor(android.net.Uri uri, String mode) throws java.io.FileNotFoundException { return new android.os.ParcelFileDescriptor(new java.io.File(uri.getPath()).length()); }
    public String getType(android.net.Uri uri) { return null; }
    public android.database.Cursor query(android.net.Uri u, String[] p, String s, String[] a, String o) { return null; }
    public void takePersistableUriPermission(android.net.Uri u, int f) { }
    public java.util.List<Object> getPersistedUriPermissions() { return new java.util.ArrayList<>(); }
    public void releasePersistableUriPermission(android.net.Uri u, int f) { }
}
