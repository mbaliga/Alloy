package com.mbaliga.alloy;

/**
 * How far a slice is, in percent of the whole wait. Writing the file and checking it take longer than the layers of a large model do, so those
 * end well below 100. The shares are measured on a model of 100,000 triangles.
 */
final class SliceSteps {
    /** One slice: its layers, its G-code written, the result looked over and the package written. Checking the package is the rest. */
    private static final int LAYERS = 40, WRITTEN = 51, LOOKED_OVER = 66, PACKED = 81, LAST = 99;
    /** Of a batch, what slicing and writing the plates takes. At the end each is read back once more. */
    private static final int PLATES = 64;

    private SliceSteps() { }

    static int layers(int percent) { return Math.max(1, within(percent) * LAYERS / 100); }

    /** Tells each step of {@link ArtifactStore#stage} as a share of one slice. */
    static ArtifactStore.Steps file(Slicer.ProgressListener listener) {
        return step -> listener.onProgress(step == ArtifactStore.Step.LOOK_OVER ? WRITTEN : step == ArtifactStore.Step.PACK ? LOOKED_OVER : PACKED,
                step == ArtifactStore.Step.PACK ? "Writing the file" : "Checking the file");
    }

    static int plates(int percent) { return Math.max(1, within(percent) * PLATES / 100); }

    /** While the plates are read back at the end. */
    static int readBack(int done, int total) { return Math.min(LAST, PLATES + (LAST - PLATES) * done / Math.max(1, total)); }

    private static int within(int percent) { return Math.max(0, Math.min(100, percent)); }
}
