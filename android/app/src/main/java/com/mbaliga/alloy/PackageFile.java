package com.mbaliga.alloy;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.CancellationException;

/** Gets the package of a slice ready to be saved, shared or sent. It checks and hashes whole files, so never on the screen's own thread. */
final class PackageFile {
    interface Picture { byte[] png(); }

    private PackageFile() { }

    /** The staged package if it is still the one that was made and has its picture; otherwise a new one. */
    static PrinterTransport.Artifact ready(File filesDir, MeshModel model, Slicer.Result slice, Slicer.Config config, String name,
                                           PrinterTransport.Artifact staged, Picture picture) throws IOException {
        return ready(filesDir, model, slice, config, name, staged, java.util.Collections.emptySet(), picture);
    }

    /** As above. The packages named in {@code inUse}, such as those of all sliced plates, stay as they are. */
    static PrinterTransport.Artifact ready(File filesDir, MeshModel model, Slicer.Result slice, Slicer.Config config, String name,
                                           PrinterTransport.Artifact staged, java.util.Set<String> inUse, Picture picture) throws IOException {
        ArtifactValidator.Report report = ArtifactValidator.validate(model, slice, config);
        if (!report.isValid()) throw new IOException(report.summary());
        stopIfCancelled();
        if (staged != null && staged.sourceFile != null && staged.sourceFile.length() == staged.sizeBytes
                && ArtifactStore.sha256(staged.sourceFile).equalsIgnoreCase(staged.sha256) && ArtifactStore.hasThumbnail(staged.sourceFile)) return staged;
        stopIfCancelled();
        PrinterTransport.Artifact made = ArtifactStore.stage(filesDir, model, slice, config,
                inUse.contains(ArtifactStore.fileName(name)) ? name + "-single" : name, picture.png(), inUse);
        stopIfCancelled();
        return made;
    }

    /** The whole file or an error; a copy that has begun is finished, because half a file helps nobody. */
    static void copy(PrinterTransport.Artifact artifact, OutputStream output) throws IOException {
        if (output == null) throw new IOException("Output destination could not be opened");
        byte[] buffer = new byte[32 * 1024];
        long written = 0L;
        try (InputStream input = new FileInputStream(artifact.sourceFile)) {
            for (int read; (read = input.read(buffer)) != -1; ) {
                written += read;
                if (written > artifact.sizeBytes) throw new IOException("Export source changed while copying");
                output.write(buffer, 0, read);
            }
        }
        if (written != artifact.sizeBytes) throw new IOException("Export destination received an incomplete artifact");
        output.flush();
    }

    private static void stopIfCancelled() {
        if (Thread.currentThread().isInterrupted()) throw new CancellationException("Cancelled");
    }
}
