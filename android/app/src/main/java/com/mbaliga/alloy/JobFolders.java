package com.mbaliga.alloy;

import java.io.File;
import java.util.Collection;
import java.util.HashSet;
import java.util.Locale;

/**
 * Clears the working folders of slices nobody needs any more. Each one holds the model, the G-code and, for a batch, the hold on its source
 * files, so a few dozen fill a phone. Models, projects and exported packages are kept elsewhere and are never touched here.
 */
final class JobFolders {
    private static final String[] ROOTS = {"slice-jobs", "batch-slice-jobs"};

    private JobFolders() { }

    /** Deletes every job folder except those named, which are the ones on screen, running or able to come back. Says how many went. */
    static synchronized int clear(File filesDir, Collection<String> needed) {
        if (filesDir == null || needed == null || PrinterTransport.isSymbolicLink(filesDir)) return 0;
        HashSet<String> keep = new HashSet<>();
        for (String id : needed) if (id != null) keep.add(id.toLowerCase(Locale.US));
        int cleared = 0;
        for (String name : ROOTS) {
            File root = new File(filesDir, name);
            File[] jobs = PrinterTransport.isSymbolicLink(root) ? null : root.listFiles();
            if (jobs == null) continue;
            for (File job : jobs) {
                if (!job.getName().matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}") || keep.contains(job.getName())
                        || PrinterTransport.isSymbolicLink(job) || !job.isDirectory()) continue;
                if (delete(job)) cleared++;
            }
        }
        return cleared;
    }

    /** A link inside a folder goes, but what it points to stays. */
    private static boolean delete(File file) {
        if (!PrinterTransport.isSymbolicLink(file)) {
            File[] inside = file.listFiles();
            if (inside != null) for (File next : inside) delete(next);
        }
        return file.delete();
    }
}
