package com.mbaliga.alloy;

import android.content.ContentResolver;
import android.net.Uri;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.CancellationException;

/** The files somebody opens together. What can be read of them is opened, and the rest is kept by name, with the reason. */
final class OpenedFiles {
    final ArrayList<MeshModel> models = new ArrayList<>();
    final ArrayList<Uri> uris = new ArrayList<>();
    final ArrayList<String> names = new ArrayList<>();
    final FileRecipe recipe = new FileRecipe();
    private final List<String> unopened = new ArrayList<>(), unread = new ArrayList<>();
    private final File appFiles;
    private final ContentResolver resolver;
    /** For a STEP file, which is turned into triangles. */
    private final Slicer.Config config;
    /** Whether what the files say about printer and recipe counts: when they are opened, not each time a plate is loaded again. */
    private final boolean readRecipe;
    /** As the plate that is loaded again has it. */
    boolean piecesApart;

    OpenedFiles(File appFiles, ContentResolver resolver, Slicer.Config config, boolean readRecipe) {
        this.appFiles = appFiles;
        this.resolver = resolver;
        this.config = config;
        this.readRecipe = readRecipe;
    }

    /** One of several files: when it cannot be read, the others are opened without it. */
    void addIfReadable(Uri uri, String name) {
        // An OBJ comes with its colours, and a download with pictures.
        if (ModelBundleExtractor.isCompanion(name)) return;
        if (ModelBundleExtractor.isOtherModel(name) && !name.toLowerCase(Locale.US).endsWith(".zip") || ModelFormats.isStep(name) && !BuildConfig.NATIVE_ENGINE_ENABLED) {
            unopened.add(name);
            return;
        }
        try {
            add(uri, name);
        } catch (IOException | RuntimeException | OutOfMemoryError failure) {
            if (failure instanceof CancellationException || Thread.currentThread().isInterrupted()) throw new CancellationException("Import cancelled");
            unread.add(name + ": " + JobFailure.sentence(failure));
        }
    }

    void add(Uri uri, String name) throws IOException {
        try {
            open(uri, name);
        } catch (IOException failure) {
            // What is in a file counts, and only when that is no model what its name says.
            String other = ModelFormats.other(name);
            if (other == null || Thread.currentThread().isInterrupted()) throw failure;
            throw new IOException(other, failure);
        }
    }

    private void open(Uri uri, String name) throws IOException {
        if (uri == null) throw new IOException("one of the files is missing");
        if (ModelBundleExtractor.isSliced(name)) throw new IOException(ModelFormats.SLICED);
        try (InputStream raw = OtherApps.open(resolver, uri)) {
            if (raw == null) throw new IOException("the app it is kept in does not hand it over");
            BufferedInputStream probe = new BufferedInputStream(raw);
            boolean own = ModelBundleExtractor.isOwnCopy(appFiles, uri);
            if (own || !ModelBundleExtractor.isZip(probe) || ModelBundleExtractor.isDirect3mf(name, OtherApps.askFor(10_000L, "", () -> resolver.getType(uri))) || isPackage3mf(uri))
                take(ModelStore.materialize(appFiles, resolver, uri, name), name);
            else unpack(probe, name);
        }
    }

    private void unpack(InputStream zip, String name) throws IOException {
        if (name.toLowerCase(Locale.US).endsWith(".alloy.zip")) throw new IOException(ProjectArchive.ON_ITS_OWN);
        for (ModelBundleExtractor.Extracted item : ModelBundleExtractor.extract(appFiles, zip, unopened, unread)) {
            if (".step".equals(item.materialized.extension) && !BuildConfig.NATIVE_ENGINE_ENABLED) {
                unopened.add(item.displayName);
                continue;
            }
            try {
                take(item.materialized, item.displayName);
            } catch (IOException | OutOfMemoryError failure) {
                ModelStore.takeBack(item.materialized);
                if (Thread.currentThread().isInterrupted()) throw new CancellationException("Import cancelled");
                unread.add(item.displayName + ": " + JobFailure.sentence(failure));
            }
        }
        // A plate that is loaded again comes back whole or not at all.
        if (!readRecipe && !unread.isEmpty()) throw new IOException(unread.get(0));
    }

    private void take(ModelStore.Materialized file, String name) throws IOException {
        boolean package3mf = ".3mf".equals(file.extension);
        if (package3mf && BambuPlateAssignmentExtractor.hasMultiplePlates(file.file))
            throw new IOException("This Bambu project has several plates, which Alloy cannot keep apart yet. In Bambu Studio, save each plate as a 3MF of its own and open those.");
        ModelStore.Materialized drawn = ".step".equals(file.extension) ? NativeStepImporter.convertTo3mf(appFiles, file, config, name) : file;
        models.add(PlateModel.read(resolver, drawn, name, piecesApart));
        uris.add(drawn.uri);
        names.add(name);
        if (package3mf && readRecipe) recipe.add(file.file);
    }

    /** Looks inside with a stream of its own, so the one being read stays at its start. */
    private boolean isPackage3mf(Uri uri) throws IOException {
        try (InputStream inside = OtherApps.open(resolver, uri)) {
            return inside != null && ModelBundleExtractor.isPackage3mf(inside);
        }
    }

    /** Fails when nothing was opened, and names what was tried. */
    void orFail() throws IOException {
        if (!models.isEmpty()) return;
        if (unread.isEmpty() && !unopened.isEmpty() && unopened.stream().allMatch(ModelFormats::isStep)) throw new IOException(ModelFormats.NO_STEP);
        String why = tell(new ImportReview(null, null, new ArrayList<>())).message("");
        throw new IOException(why.isEmpty() ? "There is no model in these files. Alloy opens " + ModelFormats.list(BuildConfig.NATIVE_ENGINE_ENABLED) + " files." : why);
    }

    ImportReview tell(ImportReview review) {
        review.unopened.addAll(unopened);
        review.unread.addAll(unread);
        return review;
    }
}
