package com.mbaliga.alloy;

import java.util.ArrayList;
import java.util.Locale;

/** Says before a slice starts what is wrong with its temperatures: a slip of the finger, or a bed the printer does not have. */
final class HeatReview {
    /** What a material is commonly printed at, wide enough for every maker's own advice, and the coldest bed it sticks to. */
    private static final Object[][] MATERIALS = {
            // Longer names come first, because PLA and PA are also found inside other words.
            {"PETG", 215f, 280f, 50f}, {"PVA", 180f, 250f, 0f}, {"TPU", 190f, 260f, 0f}, {"ABS", 220f, 290f, 80f}, {"ASA", 220f, 290f, 80f},
            {"PLA", 180f, 250f, 0f}, {"PC", 240f, 320f, 80f}, {"PA", 230f, 320f, 60f}};

    private HeatReview() { }

    static void add(Slicer.Config config, ProfileCatalog.Profile profile, ArrayList<String> errors, ArrayList<String> warnings) {
        float[] nozzle = {config.nozzleTemperature, config.firstLayerNozzleTemperature}, bed = {config.bedTemperature, config.firstLayerBedTemperature};
        float nozzleLimit = (float) GcodeSafetyValidator.nozzleLimit(config), bedLimit = (float) GcodeSafetyValidator.bedLimit(config);
        float coldest = (float) GcodeSafetyValidator.COLDEST_PRINT_C;
        boolean possible = true;
        for (int layer = 0; layer < 2 && possible; layer++) {
            String where = layer == 0 ? "" : " for the first layer";
            // Also true for a number that is none.
            if (!(nozzle[layer] >= coldest && nozzle[layer] <= nozzleLimit)) {
                errors.add(String.format(Locale.US, "The nozzle is set to %.0f °C%s. This printer needs %.0f to %.0f °C.", nozzle[layer], where, coldest, nozzleLimit));
                possible = false;
            }
        }
        for (int layer = 0; layer < 2; layer++) {
            if (bed[layer] >= 0f && bed[layer] <= bedLimit) continue;
            errors.add(String.format(Locale.US, "The bed is set to %.0f °C%s. This printer's bed goes up to %.0f °C.", bed[layer],
                    layer == 0 ? "" : " for the first layer", bedLimit));
            break;
        }
        String cold = errors.isEmpty() ? unsuitablePlate(config) : null;
        if (cold != null) warnings.add(cold);
        else if (errors.isEmpty() && BuildPlate.borrowed(config.nativeSettings)) {
            String plate = BuildPlate.engineName(BuildPlate.key(config.nativeSettings.get("curr_bed_type"), false));
            warnings.add(String.format(Locale.US, "The recipe has no bed temperature for the %s, so the bed goes to %.0f °C, which is meant for another plate. "
                    + "Open Print recipe and enter the one on the filament's label.", plate, bed[0]));
        }
        Object[] material = material(profile == null ? config.filament : profile.material + " " + config.filament);
        if (material == null || !errors.isEmpty()) return;
        float low = Math.min(nozzle[0], nozzle[1]), high = Math.max(nozzle[0], nozzle[1]);
        if (low < (float) material[1] || high > (float) material[2])
            warnings.add(String.format(Locale.US, "The nozzle is set to %.0f °C, but %s is usually printed at %.0f to %.0f °C",
                    low < (float) material[1] ? low : high, material[0], material[1], material[2]));
        if (cold == null && Math.min(bed[0], bed[1]) < (float) material[3])
            warnings.add(String.format(Locale.US, "The bed is set to %.0f °C, but %s needs about %.0f °C or more to stay on the plate",
                    Math.min(bed[0], bed[1]), material[0], material[3]));
    }

    /** Bambu's presets give a plate 0 °C where the filament is not meant for it. The bed would stay cold, so nothing would hold. */
    private static String unsuitablePlate(Slicer.Config config) {
        String plate = config.nativeSettings.get("curr_bed_type");
        boolean first = config.firstLayerBedTemperature == 0f && FieldValues.first(config.nativeSettings.get(BuildPlate.key(plate, true)), Float.NaN) == 0f;
        boolean rest = config.bedTemperature == 0f && FieldValues.first(config.nativeSettings.get(BuildPlate.key(plate, false)), Float.NaN) == 0f;
        if (!first && !rest) return null;
        return "The recipe has 0 °C for the " + BuildPlate.engineName(BuildPlate.key(plate, false)) + ", which means that this filament is not made for it. "
                + "The bed would stay cold, so choose another plate or set a bed temperature.";
    }

    private static Object[] material(String text) {
        String name = text == null ? "" : text.toUpperCase(Locale.US);
        for (Object[] material : MATERIALS)
            if (name.matches("(?s).*(?<![A-Z])" + material[0] + "(?![A-Z]).*")) return material;
        return null;
    }
}
