package com.mbaliga.alloy;

import java.io.File;
import java.io.IOException;

/** Reads a finished slice back from its folder: seconds of work for a large file, so never on the screen's own thread. */
final class SliceRestore {
    static final class Found {
        final Slicer.Result slice;
        final PrinterTransport.Artifact artifact;
        Found(Slicer.Result slice, PrinterTransport.Artifact artifact) { this.slice = slice; this.artifact = artifact; }
    }

    private SliceRestore() { }

    /** The result of a single slice, or null when it was made from another model or recipe than this one. */
    static Found single(File filesDir, SliceJobStore.Job job, MeshModel model, Slicer.Config config) throws IOException {
        if (job == null || model == null || job.state != SliceJobStore.State.COMPLETED
                // The short file first: after a change of the recipe the model need not be looked at.
                || !sameConfig(SliceRequestStore.recipe(filesDir, job.jobId), config)
                || !job.modelSha256.equalsIgnoreCase(SliceRequestStore.fingerprint(model))) return null;
        SliceRequestStore.Request request = SliceRequestStore.read(filesDir, job.jobId);
        if (!sameConfig(request.config, config)) return null;
        Slicer.Result slice = SliceResultStore.read(SliceRequestStore.jobDirectory(filesDir, job.jobId), request.config);
        slice.pathBounds();
        return new Found(slice, ArtifactStore.recover(filesDir, job.artifactName, job.artifactSize, job.artifactSha256, request.config));
    }

    /** One plate of a batch, or null when the batch has no such plate. */
    static Found plate(File filesDir, String batchJobId, int plate) throws Exception {
        BatchSliceRequestStore.Request request = BatchSliceRequestStore.read(filesDir, batchJobId);
        Found found = BatchSliceResultStore.readPlate(filesDir, request, BatchSliceRequestStore.jobDirectory(filesDir, batchJobId), plate);
        if (found != null) found.slice.pathBounds();
        return found;
    }

    /** The same recipe, give or take what is lost when numbers are saved as text. */
    static boolean sameConfig(Slicer.Config left, Slicer.Config right) {
        if (left == null || right == null) return false;
        return close(left.layerHeight, right.layerHeight) && close(left.firstLayerHeight, right.firstLayerHeight)
                && close(left.nozzle, right.nozzle) && close(left.filamentDiameter, right.filamentDiameter)
                && close(left.infill, right.infill) && close(left.bedX, right.bedX) && close(left.bedY, right.bedY)
                && close(left.bedZ, right.bedZ) && safeEquals(left.printer, right.printer) && safeEquals(left.filament, right.filament)
                && close(left.nozzleTemperature, right.nozzleTemperature) && close(left.firstLayerNozzleTemperature, right.firstLayerNozzleTemperature)
                && close(left.bedTemperature, right.bedTemperature) && close(left.firstLayerBedTemperature, right.firstLayerBedTemperature)
                && close(left.extrusionMultiplier, right.extrusionMultiplier) && close(left.maxVolumetricSpeed, right.maxVolumetricSpeed)
                && close(left.travelSpeed, right.travelSpeed) && close(left.outerWallSpeed, right.outerWallSpeed)
                && close(left.innerWallSpeed, right.innerWallSpeed) && close(left.infillSpeed, right.infillSpeed)
                && close(left.initialLayerSpeed, right.initialLayerSpeed) && close(left.fanMinPercent, right.fanMinPercent)
                && close(left.fanMaxPercent, right.fanMaxPercent) && left.supports == right.supports
                && close(left.supportThresholdDegrees, right.supportThresholdDegrees) && left.perimeters == right.perimeters
                && left.topLayers == right.topLayers && left.bottomLayers == right.bottomLayers
                && left.nativeSettings.equals(right.nativeSettings);
    }

    private static boolean close(float left, float right) { return Math.abs(left - right) <= 0.0001f; }
    private static boolean safeEquals(String left, String right) { return left == null ? right == null : left.equals(right); }
}
