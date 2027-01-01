package com.mbaliga.alloy;

import android.content.Context;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;

/**
 * Product viewport container. The Stage 2 renderer lives behind this stable
 * API so the task flow, thumbnails and selection callbacks do not depend on
 * the rendering implementation.
 */
public final class ViewportView extends FrameLayout {
    /** The most triangles one picture is made of; a larger model is drawn with points joined, see {@link DrawnMesh}. */
    public static final int MAX_DRAW_TRIANGLES = 200_000;

    public interface PartSelectionListener {
        void onPartSelected(int part);
    }

    public interface PngCaptureListener {
        void onCaptured(byte[] png);
    }

    private final GlesViewportSurface surface;
    private final TextView emptyHint;
    private boolean machineStudy;
    private boolean hasModel;
    private MeshModel shownModel;
    private Slicer.Result shownResult;

    public ViewportView(Context context) {
        super(context);
        Look look = new Look(context);
        setBackgroundColor(look.ground);
        setClipChildren(true);
        surface = new GlesViewportSurface(context, MAX_DRAW_TRIANGLES);
        addView(surface, new FrameLayout.LayoutParams(-1, -1));
        emptyHint = new TextView(context);
        emptyHint.setText("Add a model to begin  ·  " + ModelFormats.list(BuildConfig.NATIVE_ENGINE_ENABLED));
        emptyHint.setTextColor(look.dim);
        emptyHint.setTextSize(15f);
        emptyHint.setGravity(android.view.Gravity.CENTER);
        emptyHint.setPadding(look.dp(24), look.dp(18), look.dp(24), look.dp(18));
        emptyHint.setContentDescription("Add a model to begin  ·  " + ModelFormats.list(BuildConfig.NATIVE_ENGINE_ENABLED));
        addView(emptyHint, new FrameLayout.LayoutParams(-2, -2, android.view.Gravity.CENTER));
        describe();
    }

    /** The drawing itself says nothing to a screen reader, so its surface carries what is on it in words. */
    private void describe() {
        surface.setContentDescription(machineStudy ? "3D view of the printer."
                : ViewWords.description(shownModel, shownResult, surface.getSelectedLayer(), surface.isToolpathOnly()));
    }

    public void setModel(MeshModel model) {
        hasModel = model != null;
        shownModel = model;
        shownResult = null;
        surface.setModel(model);
        describe();
        emptyHint.setVisibility(model == null && !machineStudy ? VISIBLE : GONE);
    }
    public void setBuildVolume(float x, float y, float z) { surface.setBuildVolume(x, y, z); }
    public void setResult(Slicer.Result result) { shownResult = result; surface.setResult(result); describe(); }
    public void setToolpathOnly(boolean value) { surface.setToolpathOnly(value); describe(); }
    public void setPresentationMode(boolean value) { surface.setPresentationMode(value); }
    public void setCleanPresentation(boolean value) { surface.setCleanPresentation(value); }
    public void setExplodedPresentation(boolean value) { surface.setExplodedPresentation(value); }
    public boolean isExplodedPresentation() { return surface.isExplodedPresentation(); }
    public void setFinishMode(int value) { surface.setFinishMode(value); }
    public int getFinishMode() { return surface.getFinishMode(); }
    public void setNightStage(boolean value) { surface.setNightStage(value); }
    public boolean isNightStage() { return surface.isNightStage(); }
    public boolean hasReferenceMachineModel() { return surface.hasReferenceMachineModel(); }
    /** Show the printer as a standalone study subject, without a print model. */
    public void setMachineStudy(boolean value) {
        machineStudy = value;
        surface.setMachineStudy(value);
        describe();
        emptyHint.setVisibility(value || hasModel ? GONE : VISIBLE);
    }
    public boolean isMachineStudy() { return machineStudy; }
    public boolean isToolpathOnly() { return surface.isToolpathOnly(); }
    public void setSelectedLayer(int layer) { surface.setSelectedLayer(layer); describe(); }
    public int getSelectedLayer() { return surface.getSelectedLayer(); }
    public void setSelectedPart(int part) { surface.setSelectedPart(part); }
    public int getSelectedPart() { return surface.getSelectedPart(); }
    public void setPartSelectionListener(PartSelectionListener listener) {
        surface.setPartSelectionListener(listener);
    }
    public void fitModel() { surface.fitModel(); }
    public void resetView() { surface.resetView(); }
    public byte[] thumbnailPng(int maxSize) { return surface.thumbnailPng(maxSize); }
    public void capturePng(int maxSize, PngCaptureListener listener) {
        surface.capturePng(maxSize, listener);
    }
    public void onHostPause() { surface.onPause(); }
    public void onHostResume() { surface.onResume(); }

    /** Exposes the underlying surface for future desktop/hover integrations. */
    public View renderSurface() { return surface; }
}
