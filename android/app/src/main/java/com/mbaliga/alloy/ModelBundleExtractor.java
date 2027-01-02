package com.mbaliga.alloy;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Bounded model-bundle intake for downloaded ZIPs. STL, OBJ, 3MF and STEP
 * entries become model sources; materials, images, documentation and scripts
 * are intentionally ignored. No ZIP entry is ever used as a filesystem path.
 */
public final class ModelBundleExtractor {
    public static final int MAX_MODELS = PlateStore.MAX_MODELS;
    /** Pictures, licences and folders around the models; more than this is no download of someone's design. */
    static final int MAX_ENTRIES = 4_096;
    public static final long MAX_ENTRY_BYTES = ModelStore.MAX_MODEL_BYTES;
    public static final long MAX_TOTAL_BYTES = 256L * 1024L * 1024L;
    private static final int ZIP_SIGNATURE_BYTES = 4;

    private ModelBundleExtractor() { }

    /**
     * A 3MF is itself a ZIP package. Use the document name/type to keep a
     * direct 3MF on the MeshModel reader path instead of treating its internal
     * .model and metadata entries as an ordinary multi-file download bundle.
     * The content parser still validates the package structure after intake.
     */
    static boolean isDirect3mf(String displayName, String mimeType) {
        String name = displayName == null ? "" : displayName.trim().toLowerCase(Locale.US);
        String mime = mimeType == null ? "" : mimeType.trim().toLowerCase(Locale.US);
        return name.endsWith(".3mf")
                || "model/3mf".equals(mime)
                || "application/vnd.ms-package.3dmanufacturing-3dmodel+xml".equals(mime);
    }

    /** One of the app's own copies: those are single models, whatever name the person sees and whatever a provider would call them. */
    static boolean isOwnCopy(java.io.File appFilesDir, android.net.Uri uri) {
        if (uri == null || !"file".equalsIgnoreCase(uri.getScheme()) || uri.getPath() == null) return false;
        try {
            return new java.io.File(uri.getPath()).getCanonicalPath().startsWith(appFilesDir.getCanonicalPath() + java.io.File.separator);
        } catch (IOException error) {
            return false;
        }
    }

    /** Whether a ZIP is itself a 3MF, by what is in it: shared files often arrive without a name or type that says so. The caller owns the stream. */
    static boolean isPackage3mf(InputStream input) throws IOException {
        boolean relations = false, model = false;
        ZipInputStream zip = new ZipInputStream(input, ZipNames.lenient());
        byte[] buffer = new byte[32 * 1024];
        long left = MAX_TOTAL_BYTES;
        try {
            for (ZipEntry entry; (entry = zip.getNextEntry()) != null; ) {
                String path = entry.getName().replace('\\', '/').toLowerCase(Locale.US);
                relations |= path.equals("_rels/.rels") || path.equals("[content_types].xml");
                model |= path.endsWith(".model");
                if (relations && model) return true;
                for (int read; (read = zip.read(buffer)) != -1; ) if ((left -= read) < 0) return false;
            }
        } catch (java.io.EOFException | java.util.zip.ZipException damaged) {
            // Unpacking it tells what is wrong, and gives what is whole.
        }
        return false;
    }

    /** Reads and rewinds four bytes so a caller can safely probe a stream. */
    public static boolean isZip(InputStream input) throws IOException {
        if (input == null) throw new IOException("model source could not be opened");
        if (!input.markSupported()) throw new IOException("model source does not support bounded probing");
        input.mark(ZIP_SIGNATURE_BYTES);
        byte[] signature = new byte[ZIP_SIGNATURE_BYTES];
        int offset = 0;
        while (offset < signature.length) {
            int read = input.read(signature, offset, signature.length - offset);
            if (read < 0) break;
            if (read == 0) continue;
            offset += read;
        }
        input.reset();
        return offset >= ZIP_SIGNATURE_BYTES && signature[0] == 'P' && signature[1] == 'K'
                && ((signature[2] == 3 && signature[3] == 4)
                || (signature[2] == 5 && signature[3] == 6)
                || (signature[2] == 7 && signature[3] == 8));
    }

    public static ArrayList<Extracted> extract(java.io.File appFilesDir, InputStream input) throws IOException {
        return extract(appFilesDir, input, new ArrayList<>(), new ArrayList<>());
    }

    /** @param others gets the names of models in there that this build does not open
     *  @param unread gets the name of each model that is there and cannot be read, with the reason; the others are opened without it */
    static ArrayList<Extracted> extract(java.io.File appFilesDir, InputStream input, java.util.List<String> others, java.util.List<String> unread) throws IOException {
        return extract(appFilesDir, input, others, unread, MAX_MODELS, MAX_ENTRY_BYTES, MAX_TOTAL_BYTES);
    }

    /** Limits are injectable only within this package so edge cases can be tested without huge fixtures. */
    static ArrayList<Extracted> extract(java.io.File appFilesDir, InputStream input,
                                        int maxModels, long maxEntryBytes, long maxTotalBytes) throws IOException {
        return extract(appFilesDir, input, new ArrayList<>(), new ArrayList<>(), maxModels, maxEntryBytes, maxTotalBytes);
    }

    private static ArrayList<Extracted> extract(java.io.File appFilesDir, InputStream input, java.util.List<String> others, java.util.List<String> unread,
                                                int maxModels, long maxEntryBytes, long maxTotalBytes) throws IOException {
        if (appFilesDir == null || input == null) throw new IllegalArgumentException("model bundle inputs are required");
        if (maxModels < 1 || maxEntryBytes < 1 || maxTotalBytes < 1)
            throw new IllegalArgumentException("model bundle limits must be positive");

        ArrayList<Extracted> result = new ArrayList<>();
        long[] totalBytes = {0L};
        int entries = 0;
        boolean sliced = false;
        String last = null;
        try (ZipInputStream zip = new ZipInputStream(input, ZipNames.lenient())) {
            ZipEntry entry;
            byte[] buffer = new byte[32 * 1024];
            while ((entry = next(zip, last, result, unread)) != null) {
                String path = validateEntryPath(entry.getName());
                boolean macCompanion = isMacCompanion(path);
                if (++entries > MAX_ENTRIES) throw new IOException("Model bundle has too many files");
                String lowerPath = path.toLowerCase(Locale.US);
                if (lowerPath.equals(ProjectArchive.MANIFEST) || lowerPath.equals("alloy-project.json") || lowerPath.endsWith("/alloy-project.json"))
                    throw new IOException(ProjectArchive.ON_ITS_OWN);

                boolean modelEntry = !entry.isDirectory() && !macCompanion && isSupportedMesh(path);
                BoundedEntryInputStream bounded =
                        new BoundedEntryInputStream(zip, maxEntryBytes, maxTotalBytes, totalBytes);
                if (modelEntry && result.size() >= maxModels)
                    throw new IOException("This ZIP holds more than " + maxModels + " models. Unpack it and open the ones you need.");
                if (!modelEntry && !entry.isDirectory() && !macCompanion && OTHER_MODEL.matcher(path).find()) {
                    if (lowerPath.endsWith(".zip")) unread.add(displayName(path) + ": " + ZIP_IN_ZIP);
                    else others.add(displayName(path));
                }
                sliced |= isSliced(path);
                try {
                    if (modelEntry) {
                        String name = displayName(path);
                        try {
                            result.add(new Extracted(name, ModelStore.materializeGenerated(appFilesDir, bounded, name)));
                        } catch (IOException failure) {
                            if (bounded.broken || bounded.full) throw failure;
                            unread.add(name + ": " + JobFailure.sentence(failure));
                            bounded = new BoundedEntryInputStream(zip, maxTotalBytes, maxTotalBytes, totalBytes);
                        }
                    }
                    while (bounded.read(buffer, 0, buffer.length) != -1) {
                        if (Thread.currentThread().isInterrupted())
                            throw new java.util.concurrent.CancellationException("Model bundle import cancelled");
                    }
                } catch (IOException failure) {
                    if (!bounded.broken || result.isEmpty()) throw failure;
                    unread.add(rest(modelEntry ? displayName(path) + " and what comes after it" : afterOne(last), failure));
                    break;
                }
                last = path;
                zip.closeEntry();
            }
        } catch (IOException | RuntimeException failure) {
            deleteMaterialized(result);
            throw failure;
        }

        if (result.isEmpty() && unread.isEmpty() && sliced) throw new IOException(ModelFormats.SLICED);
        if (result.isEmpty() && unread.isEmpty()) throw new IOException("There is no model in this ZIP. Alloy opens " + ModelFormats.list(BuildConfig.NATIVE_ENGINE_ENABLED) + " files.");
        return result;
    }

    /** The next file in a ZIP. One that breaks off there still gives what came before. */
    private static ZipEntry next(ZipInputStream zip, String last, ArrayList<Extracted> result, java.util.List<String> unread) throws IOException {
        try {
            return zip.getNextEntry();
        } catch (IOException failure) {
            if (result.isEmpty()) throw failure;
            unread.add(rest(afterOne(last), failure));
            return null;
        }
    }

    private static String afterOne(String last) { return "What comes after " + displayName(last); }

    private static String rest(String what, IOException failure) { return what + " in the ZIP: " + JobFailure.sentence(failure); }

    private static void deleteMaterialized(ArrayList<Extracted> extracted) {
        for (Extracted item : extracted) ModelStore.takeBack(item.materialized);
        extracted.clear();
    }

    /** Counts decompressed bytes from every ZIP entry without owning the ZIP stream. */
    private static final class BoundedEntryInputStream extends InputStream {
        private final ZipInputStream input;
        private final long maxEntryBytes;
        private final long maxTotalBytes;
        private final long[] totalBytes;
        private long entryBytes;
        /** The ZIP itself cannot be read on, or holds more than is unpacked. */
        boolean broken, full;

        BoundedEntryInputStream(ZipInputStream input, long maxEntryBytes,
                                long maxTotalBytes, long[] totalBytes) {
            this.input = input;
            this.maxEntryBytes = maxEntryBytes;
            this.maxTotalBytes = maxTotalBytes;
            this.totalBytes = totalBytes;
        }

        @Override public int read() throws IOException {
            byte[] one = new byte[1];
            return read(one, 0, 1) < 0 ? -1 : one[0] & 0xff;
        }

        @Override public int read(byte[] buffer, int offset, int length) throws IOException {
            int count;
            try {
                count = input.read(buffer, offset, length);
            } catch (IOException failure) {
                broken = true;
                throw failure;
            }
            if (count > 0) account(count);
            return count;
        }

        private void account(int count) throws IOException {
            full = count > maxTotalBytes - totalBytes[0];
            if (count > maxEntryBytes - entryBytes || count > maxTotalBytes - totalBytes[0])
                throw new IOException("Model bundle exceeds its decompressed size limit");
            entryBytes += count;
            totalBytes[0] += count;
        }

        /** ZipInputStream is owned by the extractor and must remain open for following entries. */
        @Override public void close() { }
    }

    private static String validateEntryPath(String raw) throws IOException {
        String path = raw == null ? "" : raw.replace('\\', '/').trim();
        if (path.length() == 0 || path.length() > 512 || path.startsWith("/") || path.indexOf('\0') >= 0)
            throw new IOException("Model bundle contains an invalid entry path");
        String[] segments = path.split("/");
        for (String segment : segments) {
            if (segment.equals("..") || segment.length() == 0) throw new IOException("Model bundle contains an unsafe entry path");
        }
        return path;
    }

    /** A Mac adds a "._part.stl" beside every "part.stl", in a folder of its own; it has the name of a model and none of its geometry. */
    static boolean isMacCompanion(String path) {
        return path.equals("__MACOSX") || path.startsWith("__MACOSX/") || path.contains("/__MACOSX/")
                || path.substring(path.lastIndexOf('/') + 1).startsWith("._");
    }

    /** What somebody would miss on the plate; a drawing, a text or a picture beside the models is not. */
    private static final java.util.regex.Pattern OTHER_MODEL = java.util.regex.Pattern.compile("(?i)\\.(iges|igs|brep|amf|ply|dae|glb|gltf|fbx|blend|scad|f3d|fcstd|sldprt|sldasm|ipt|zip)$");

    /** What a slicer makes of a model, by itself or in the package for a printer. */
    static boolean isSliced(String name) { return name != null && name.toLowerCase(Locale.US).endsWith(".gcode"); }

    private static final String ZIP_IN_ZIP = "Unpack this ZIP first, and open the files in it.";

    /** Nobody misses these on a plate: what belongs to a model, and pictures and papers beside it. */
    private static final java.util.regex.Pattern COMPANION = java.util.regex.Pattern.compile("(?i)\\.(mtl|jpe?g|png|gif|webp|bmp|heic|svg|tga|tiff?|txt|md|pdf|html?)$");

    static boolean isCompanion(String name) { return COMPANION.matcher(name).find(); }

    static boolean isOtherModel(String name) { return OTHER_MODEL.matcher(name).find(); }

    private static boolean isSupportedMesh(String path) {
        String lower = path.toLowerCase(Locale.US);
        return lower.endsWith(".stl") || lower.endsWith(".obj") || lower.endsWith(".3mf")
                || lower.endsWith(".step") || lower.endsWith(".stp");
    }

    private static String displayName(String path) {
        int slash = path.lastIndexOf('/');
        String name = slash >= 0 ? path.substring(slash + 1) : path;
        return FileNames.shortened(name, 160);
    }

    public static final class Extracted {
        public final String displayName;
        public final ModelStore.Materialized materialized;

        private Extracted(String displayName, ModelStore.Materialized materialized) {
            this.displayName = displayName;
            this.materialized = materialized;
        }
    }
}
