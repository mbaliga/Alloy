package com.mbaliga.alloy;

import org.junit.Assert;
import org.junit.Test;

import java.util.ArrayList;

/** Keeps estimated material copy honest when profiles or engines evolve. */
public final class PrintPlanEstimateTest {
    @Test public void profileDensityOverridesTheBroadMaterialFallback() {
        Slicer.Config config = new Slicer.Config();
        config.filament = "PLA Basic";
        config.filamentDiameter = 1.75f;
        config.nativeSettings.put("filament_density", "1.26");
        Slicer.Result slice = new Slicer.Result("", new ArrayList<>(), 1_000f, 0,
                "native", false, 120f, Slicer.Result.PRINT_TIME_SOURCE_ESTIMATED, 0f);
        PrintPlanEstimate estimate = PrintPlanEstimate.from(slice, config);
        Assert.assertEquals(3.03f, estimate.approximateReportedFilamentGrams, 0.02f);
        Assert.assertEquals("FILAMENT", estimate.filamentScope);
        Assert.assertEquals("Off", estimate.supportMaterial);
        Assert.assertEquals("2m 00s  ·  an estimate", estimate.time);
    }

    @Test public void modelTimeSourceIsVisibleWithoutClaimingPrinterVerification() {
        Slicer.Config config = new Slicer.Config();
        Slicer.Result slice = new Slicer.Result("", new ArrayList<>(), 100f, 0,
                "native", false, 3720f, Slicer.Result.PRINT_TIME_SOURCE_MODEL, 12f);
        PrintPlanEstimate estimate = PrintPlanEstimate.from(slice, config);
        Assert.assertEquals("1h 02m  ·  an estimate, without heating up", estimate.time);
    }

    @Test public void unsupportedSeparateConsumablesRemainExplicitlyUnavailable() {
        Slicer.Config config = new Slicer.Config();
        config.filament = "PETG";
        config.supports = true;
        Slicer.Result slice = new Slicer.Result("", new ArrayList<>(), 0f, 0,
                "native", false, -1f, -1f);
        PrintPlanEstimate estimate = PrintPlanEstimate.from(slice, config);
        Assert.assertEquals(0f, estimate.approximateReportedFilamentGrams, 0f);
        Assert.assertTrue(estimate.supportMaterial.equals("Part of the filament above"));
        Assert.assertEquals("FILAMENT, WITH SUPPORTS", estimate.filamentScope);
        Assert.assertTrue(estimate.primePurgeCleaning.startsWith("Not counted"));
        Assert.assertTrue(estimate.primePurgeCleaning.contains("at the start and for cleaning"));
        Assert.assertEquals("Time not known", estimate.time);
    }

    @Test public void reportedSupportAndPreLayerExtrusionAreSeparatedFromEngineTotal() {
        Slicer.Config config = new Slicer.Config();
        config.filament = "PETG";
        config.supports = true;
        config.nativeSettings.put("filament_density", "1.27");
        Slicer.Result slice = new Slicer.Result("", new ArrayList<>(), 100f, 0,
                "native", false, 600f, Slicer.Result.PRINT_TIME_SOURCE_ESTIMATED,
                25f, 20f, 3f);

        PrintPlanEstimate estimate = PrintPlanEstimate.from(slice, config);

        Assert.assertEquals(100f, estimate.reportedFilamentMm, 0f);
        Assert.assertTrue(estimate.supportMaterial.startsWith("20.0 mm"));
        Assert.assertTrue(estimate.supportMaterial.contains("about"));
        Assert.assertTrue(estimate.primePurgeCleaning.startsWith("3.0 mm"));
        Assert.assertTrue(estimate.primePurgeCleaning.contains("comes on top"));
    }

    @Test public void emittedSupportMovesOverrideARecipeThatClaimsSupportsAreOff() {
        Slicer.Config config = new Slicer.Config();
        config.supports = false;
        Slicer.Result slice = new Slicer.Result("", new ArrayList<>(), 100f, 0,
                "native", false, 600f, Slicer.Result.PRINT_TIME_SOURCE_ESTIMATED,
                25f, 20f, 3f);

        PrintPlanEstimate estimate = PrintPlanEstimate.from(slice, config);

        Assert.assertTrue(estimate.supportMaterial.startsWith("20.0 mm"));
        Assert.assertEquals("FILAMENT, WITH SUPPORTS", estimate.filamentScope);
    }
}
