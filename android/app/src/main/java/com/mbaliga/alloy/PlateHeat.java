package com.mbaliga.alloy;

import android.content.SharedPreferences;

import java.util.Map;

/** Plate temperatures that somebody entered because the recipe of a material had none, so that they are asked for once and not every time. */
final class PlateHeat {
    private final SharedPreferences kept;

    PlateHeat(SharedPreferences kept) { this.kept = kept; }

    private static final String[] PLATES = {"cool_plate_temp", "textured_cool_plate_temp", "eng_plate_temp", "textured_plate_temp", "supertack_plate_temp"};

    /** Keeps what a recipe says for plates that its profile says nothing about. */
    void keep(ProfileCatalog.Profile profile, Map<String, String> settings) {
        if (profile == null || ProfileCatalog.isImported(profile)) return;
        SharedPreferences.Editor edit = kept.edit();
        for (String plate : PLATES) for (String key : new String[]{plate, plate + "_initial_layer"}) {
            float value = FieldValues.first(settings.get(key), Float.NaN);
            if (!profile.nativeSettings.containsKey(key) && value >= 0f && value <= 150f) edit.putString(profile.id + " " + key, FieldValues.text(value, 3));
        }
        edit.apply();
    }

    /** Adds what the profile has for its plates and what was entered earlier, where the settings have nothing of their own. */
    void addTo(ProfileCatalog.Profile profile, Map<String, String> settings) {
        for (String plate : PLATES) for (String key : new String[]{plate, plate + "_initial_layer"}) {
            String value = profile.nativeSettings.getOrDefault(key, kept.getString(profile.id + " " + key, null));
            if (value != null) settings.putIfAbsent(key, value);
        }
    }
}
