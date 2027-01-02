package com.mbaliga.alloy;

import android.content.ContentResolver;
import android.net.Uri;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Slices each non-empty project plate in sequence and stages every result, holding one plate's paths at a time.
 *
 * A batch is deliberately a sequence of ordinary Alloy artifacts rather than
 * one printer transaction: Bambu LAN upload/start remains a one-plate,
 * explicitly confirmed operation until multi-plate printer semantics have
 * been verified against hardware.
 */
public final class BatchSliceJobController {
    public static final int MAX_PLATES = PlateStore.MAX_PLATES;

    public interface Callback {
        void onProgress(long jobId, int percent, String phase);
        void onComplete(long jobId, BatchResult result);
        void onFailure(long jobId, Exception error);
    }

    /** Called after one plate has been sliced, validated, and staged. */
    public interface PlateCallback {
        void onPlate(PlateResult result, int completedPlates, int totalPlates) throws Exception;
    }

    public static final class PlateResult {
        public final PlateStore.Plate plate;
        public final MeshModel model;
        public final Slicer.Result slice;
        public final PrinterTransport.Artifact artifact;
        public final int layers;
        /** What it was sliced with, and {@link BatchSliceRequestStore#identity} of the plate then; null where nobody asked. */
        Slicer.Config recipe;
        String identity;

        PlateResult madeFrom(Slicer.Config recipe, String identity) {
            this.recipe = recipe;
            this.identity = identity;
            return this;
        }

        PlateResult(PlateStore.Plate plate, MeshModel model, Slicer.Result slice,
                    PrinterTransport.Artifact artifact) {
            this(plate, model, slice, artifact, slice == null || slice.layers == null ? 0 : slice.layers.size());
        }

        private PlateResult(PlateStore.Plate plate, MeshModel model, Slicer.Result slice,
                            PrinterTransport.Artifact artifact, int layers) {
            this.plate = plate;
            this.model = model;
            this.slice = slice;
            this.artifact = artifact;
            this.layers = layers;
        }

        /**
         * The numbers without the model, the G-code and the paths. Eight plates of those do not fit in a phone's memory together, so
         * only this much is kept of each; {@link BatchSliceResultStore#readPlate} brings the rest back for the plate on screen.
         */
        PlateResult numbers() {
            return new PlateResult(plate, null, new Slicer.Result("", new ArrayList<>(), slice.filamentMm, slice.warnings, slice.engineId,
                    slice.engineVerified, slice.printTimeSeconds, slice.printTimeSource, slice.travelMm, slice.supportFilamentMm,
                    slice.startupFilamentMm, slice.previewLayers), artifact, layers).madeFrom(recipe, identity);
        }
    }

    public static final class BatchResult {
        public final ArrayList<PlateResult> plates;

        BatchResult(ArrayList<PlateResult> plates) {
            this.plates = new ArrayList<>(plates);
        }

        public int totalLayers() {
            int total = 0;
            for (PlateResult result : plates) total += result.layers;
            return total;
        }

        public float totalFilamentMm() {
            float total = 0f;
            for (PlateResult result : plates) total += Math.max(0f, result.slice.filamentMm);
            return total;
        }

        public float totalPrintTimeSeconds() {
            float total = 0f;
            for (PlateResult result : plates) {
                if (result.slice.printTimeSeconds >= 0f) total += result.slice.printTimeSeconds;
            }
            return total;
        }
    }

    private final ExecutorService executor = Executors.newSingleThreadExecutor(r -> {
        Thread thread = new Thread(r, "alloy-batch-slice");
        thread.setPriority(Thread.NORM_PRIORITY);
        return thread;
    });
    private final android.os.Handler main = new android.os.Handler(android.os.Looper.getMainLooper());
    private final AtomicLong ids = new AtomicLong();
    private final SlicerEngine engine;
    private Future<?> active;
    private long activeId;

    public BatchSliceJobController(SlicerEngine engine) {
        if (engine == null) throw new IllegalArgumentException("Slicer engine is required");
        this.engine = engine;
    }

    public synchronized long start(ContentResolver resolver, File filesDir,
                                    ArrayList<PlateStore.Plate> plates,
                                    Slicer.Config config, Callback callback) {
        if (resolver == null || filesDir == null || plates == null || config == null || callback == null)
            throw new IllegalArgumentException("Batch slice inputs are required");
        cancel();
        final long jobId = ids.incrementAndGet();
        activeId = jobId;
        final ArrayList<PlateStore.Plate> snapshot = new ArrayList<>(plates);
        final Slicer.Config recipe = config.copy();
        active = executor.submit(() -> {
            try {
                BatchResult result = run(resolver, filesDir, snapshot, recipe,
                        engine, null,
                        (percent, phase) -> postIfActive(jobId, () -> callback.onProgress(jobId, percent, phase)));
                postIfActive(jobId, () -> callback.onComplete(jobId, result));
            } catch (Exception | OutOfMemoryError error) {
                postIfActive(jobId, () -> callback.onFailure(jobId, JobFailure.asException(error)));
            }
        });
        return jobId;
    }

    public synchronized void cancel() {
        activeId = 0L;
        engine.cancel();
        if (active != null) {
            active.cancel(true);
            active = null;
        }
    }

    public synchronized void close() {
        cancel();
        executor.shutdownNow();
        main.removeCallbacksAndMessages(null);
    }

    static BatchResult run(ContentResolver resolver, File filesDir,
                           ArrayList<PlateStore.Plate> plates,
                           Slicer.Config config,
                           SlicerEngine engine,
                           PlateCallback plateCallback,
                           Slicer.ProgressListener listener) throws Exception {
        return run(resolver, filesDir, plates, PlateRecipes.one(config), engine, plateCallback, listener);
    }

    static BatchResult run(ContentResolver resolver, File filesDir,
                           ArrayList<PlateStore.Plate> plates,
                           PlateRecipes recipes,
                           SlicerEngine engine,
                           PlateCallback plateCallback,
                           Slicer.ProgressListener listener) throws Exception {
        return run(resolver, filesDir, plates, recipes, java.util.Collections.emptyMap(), engine, plateCallback, listener);
    }

    /** As below, for plates of which some are sliced already.
     *  @param there the names of their files, by plate; they are left alone and are not in the result */
    static BatchResult run(ContentResolver resolver, File filesDir,
                           ArrayList<PlateStore.Plate> plates,
                           PlateRecipes recipes,
                           java.util.Map<Integer, String> there,
                           SlicerEngine engine,
                           PlateCallback plateCallback,
                           Slicer.ProgressListener listener) throws Exception {
        if (engine == null) throw new IllegalArgumentException("Slicer engine is required");
        ArrayList<PlateStore.Plate> nonEmpty = new ArrayList<>();
        for (PlateStore.Plate plate : plates) {
            if (plate != null && plate.uris != null && !plate.uris.isEmpty()) nonEmpty.add(plate);
        }
        if (nonEmpty.isEmpty()) throw new IllegalArgumentException("Add a model to at least one plate before batch slicing");

        ArrayList<PlateResult> results = new ArrayList<>();
        HashSet<String> staged = new HashSet<>(there.values());
        final int total = nonEmpty.size();
        nonEmpty.removeIf(plate -> there.containsKey(plate.index));
        final int before = total - nonEmpty.size();
        for (int index = 0; index < nonEmpty.size(); index++) {
            if (Thread.currentThread().isInterrupted()) throw new CancellationException("Batch slice cancelled");
            PlateStore.Plate plate = nonEmpty.get(index);
            final int plateNumber = before + index;
            Slicer.ProgressListener ofPlate = (percent, phase) -> notify(listener, (plateNumber * 100 + percent) / total, plate.name + "  ·  " + phase);
            notify(listener, plateNumber * 100 / total, "Preparing " + plate.name);
            Slicer.Config plateConfig = recipes.config(plate.index).copy();
            MeshModel model = PlateModel.forEngine(loadPlate(resolver, filesDir, plate, plateConfig));
            Slicer.validate(model, plateConfig);
            Slicer.Result slice = engine.slice(model, plateConfig,
                    (percent, phase) -> ofPlate.onProgress(SliceSteps.layers(percent), phase == null ? "Slicing" : phase));
            if (Thread.currentThread().isInterrupted()) throw new CancellationException("Batch slice cancelled");
            PrinterTransport.Artifact artifact = ArtifactStore.stage(filesDir, model, slice, plateConfig,
                    plate.name + "-plate-" + (plate.index + 1), null, staged, SliceSteps.file(ofPlate));
            staged.add(artifact.displayName);
            PlateResult result = new PlateResult(plate, model, slice, artifact).madeFrom(plateConfig, BatchSliceRequestStore.identity(plate, plateConfig));
            if (plateCallback != null) plateCallback.onPlate(result, plateNumber + 1, total);
            results.add(result.numbers());
            notify(listener, (plateNumber + 1) * 100 / total, "Ready  ·  " + plate.name);
        }
        return new BatchResult(results);
    }

    static MeshModel loadPlate(ContentResolver resolver, File filesDir,
                               PlateStore.Plate plate) throws Exception {
        return loadPlate(resolver, filesDir, plate, null);
    }

    static MeshModel loadPlate(ContentResolver resolver, File filesDir,
                               PlateStore.Plate plate, Slicer.Config config) throws Exception {
        ArrayList<MeshModel> loaded = new ArrayList<>();
        ArrayList<String> names = new ArrayList<>();
        for (int index = 0; index < plate.uris.size(); index++) {
            if (Thread.currentThread().isInterrupted()) throw new CancellationException("Batch import cancelled");
            Uri source = plate.uris.get(index);
            String name = index < plate.names.size() ? plate.names.get(index) : "model.stl";
            names.add(name);
            loaded.add(PlateModel.read(resolver, ModelStore.materialize(filesDir, resolver, source, name), name, plate.piecesApart));
        }
        String name = plate.name == null ? "Plate " + (plate.index + 1) : plate.name;
        float packingWidth = plate.packingWidth > 0f ? plate.packingWidth : PlateStore.packingWidth(config);
        MeshModel source = PlateModel.together(name, loaded, names, plate.geometryRepairEnabled, packingWidth);
        return PartPlacement.place(source, name, plate.scale, plate.rotationDegrees, plate.tiltXDegrees, plate.tiltYDegrees, plate.partTransforms);
    }

    private void postIfActive(long jobId, Runnable callback) {
        main.post(() -> {
            synchronized (BatchSliceJobController.this) {
                if (jobId != activeId) return;
            }
            callback.run();
        });
    }

    private static void notify(Slicer.ProgressListener listener, int percent, String phase) {
        if (listener != null) listener.onProgress(Math.max(0, Math.min(100, percent)), phase);
    }
}
