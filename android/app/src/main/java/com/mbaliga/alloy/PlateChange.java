package com.mbaliga.alloy;

/**
 * A plate on its way to the screen. Until its model is there the screen still holds the plate before it, so nothing on screen may be
 * saved; and when the model does not come, the plate before it is the open one again, edits included.
 */
final class PlateChange {
    private final PlateStore plates;
    private final ProjectStore project;
    private final ModelHistoryStore history;
    private boolean underWay;
    private PlateStore.Plate before;
    private int historyStep;
    private float packingWidth;

    PlateChange(PlateStore plates, ProjectStore project, ModelHistoryStore history) {
        this.plates = plates;
        this.project = project;
        this.history = history;
    }

    boolean underWay() { return underWay; }

    /** True when there is no plate to go back to should this one not come. */
    boolean isAlone() { return underWay && before == null; }

    /** Nothing usable is on screen: a first start, or a project that was just opened. */
    void begin(PlateStore.Plate target) { begin(null, target, 0); }

    /** The plate on screen gives way to another one. */
    void begin(PlateStore.Plate onScreen, PlateStore.Plate target) { begin(onScreen, target, 0); }

    /** Step is how far it has already moved through the plate's edits: -1 for an undo, 1 for a redo, more for a tap in the history. */
    void begin(PlateStore.Plate onScreen, PlateStore.Plate target, int step) {
        underWay = true;
        before = onScreen;
        historyStep = step;
        packingWidth = target.packingWidth;
        plates.setActiveIndex(target.index);
        checkpoint(target);
    }

    /** The width the files of the plate on its way were laid out in, or this one where it does not say. */
    float packingWidth(float otherwise) { return underWay && packingWidth > 0f ? packingWidth : otherwise; }

    void arrived() {
        underWay = false;
        before = null;
        historyStep = 0;
    }

    /** The plate that is on screen after all, or null when there is none to go back to. */
    PlateStore.Plate goBack() {
        if (!underWay || before == null) return null;
        PlateStore.Plate kept = before;
        if (historyStep != 0) history.goTo(kept.index, history.current(kept.index) - historyStep);
        plates.save(kept);
        plates.setActiveIndex(kept.index);
        checkpoint(kept);
        arrived();
        return kept;
    }

    private void checkpoint(PlateStore.Plate plate) {
        if (plate.uris.isEmpty()) {
            project.clearModel();
            return;
        }
        project.saveModels(plate.uris, plate.names);
        project.saveTransform(plate.scale, plate.rotationDegrees, plate.tiltXDegrees, plate.tiltYDegrees);
        project.saveSelectedPart(plate.selectedPart);
        project.savePartTransforms(new java.util.ArrayList<>(plate.partTransforms), plate.piecesApart);
        project.saveGeometryRepair(plate.geometryRepairEnabled);
    }
}
