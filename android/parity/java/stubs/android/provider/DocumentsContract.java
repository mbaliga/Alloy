package android.provider;
/** Desktop stand-in: a document is a file. */
public final class DocumentsContract {
    private DocumentsContract() { }
    public static boolean deleteDocument(android.content.ContentResolver resolver, android.net.Uri document) { return new java.io.File(document.getPath()).delete(); }
}
