package com.mbaliga.alloy;

import android.content.ContentResolver;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;

/**
 * "Save to…" makes the document before there is anything to put in it. When nothing comes, the empty document goes again, so that nobody
 * takes it for a saved file. A document that holds something, such as an older version somebody chose to replace, is never touched.
 */
final class EmptyDocument {
    private EmptyDocument() { }

    static void remove(ContentResolver resolver, Uri document) {
        if (resolver == null || document == null) return;
        try {
            if (size(resolver, document) == 0L) DocumentsContract.deleteDocument(resolver, document);
        } catch (Exception ignored) {
            // Not every place can delete. The message on screen already says that nothing was saved.
        }
    }

    /** Zero only when the place says so; -1 when it does not know. */
    private static long size(ContentResolver resolver, Uri document) throws Exception {
        try (ParcelFileDescriptor file = resolver.openFileDescriptor(document, "r")) {
            return file == null ? -1L : file.getStatSize();
        }
    }
}
