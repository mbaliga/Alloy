package com.mbaliga.alloy;

import android.content.res.AssetManager;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * The maker's presets that the profiles of this app were resolved from, by the name another preset builds on them with. A profile
 * lists its files, the chosen printer, process and filament before what these inherit; only those three are whole in it.
 */
final class BundledPresets {
    static final String MACHINE = "machine", PROCESS = "process", FILAMENT = "filament";
    static final BundledPresets NONE = new BundledPresets();

    /** One preset of the catalogue: its own name and a profile that holds its values. */
    static final class Preset {
        final String name;
        final ProfileCatalog.Profile profile;
        Preset(String name, ProfileCatalog.Profile profile) { this.name = name; this.profile = profile; }
    }

    private final Map<String, Preset> presets = new LinkedHashMap<>();
    private final Map<String, ProfileCatalog.Profile> profiles = new LinkedHashMap<>();

    private BundledPresets() { }

    static BundledPresets load(AssetManager assets) throws IOException {
        BundledPresets found = new BundledPresets();
        for (String asset : ProfileCatalog.assetNames()) try (InputStream input = assets.open(asset)) {
            JSONObject root = new JSONObject(new String(ProfileCatalog.readProfileDocument(input), StandardCharsets.UTF_8));
            ProfileCatalog.Profile profile = ProfileCatalog.parse(root);
            found.profiles.put(profile.id, profile);
            JSONArray files = root.getJSONObject("provenance").getJSONArray("files");
            for (String type : new String[]{MACHINE, PROCESS, FILAMENT}) {
                String name = chosen(files, type);
                if (name == null) continue;
                Preset known = found.presets.get(key(type, name));
                // Profiles of one printer agree with each other, but some hold more of it than others.
                if (known == null || size(profile, type) > size(known.profile, type)) found.presets.put(key(type, name), new Preset(name, profile));
            }
        } catch (JSONException error) {
            throw new IOException("A bundled profile could not be read: " + error.getMessage(), error);
        }
        return found;
    }

    /** The profile with this name among those that come with the app, or null. */
    ProfileCatalog.Profile whole(String profileId) { return profiles.get(profileId); }

    private static String chosen(JSONArray files, String type) throws JSONException {
        for (int index = 0; index < files.length(); index++) {
            String path = files.getJSONObject(index).getString("path");
            int at = path.indexOf("/" + type + "/");
            if (at >= 0 && path.endsWith(".json")) return path.substring(at + type.length() + 2, path.length() - 5);
        }
        return null;
    }

    private static int size(ProfileCatalog.Profile profile, String type) {
        int count = 0;
        for (String setting : profile.nativeSettings.keySet()) if (type.equals(section(setting))) count++;
        return count;
    }

    private static String key(String type, String name) { return type + ":" + name.trim().toLowerCase(Locale.US); }

    /**
     * The preset with this name, or null. The maker calls the 0.4 mm version of a preset either by its plain name or by that name
     * with the nozzle after it, and a catalogue holds only one of the two.
     */
    Preset named(String type, String name) {
        Preset exact = presets.get(key(type, name));
        return exact != null || MACHINE.equals(type) ? exact : presets.get(key(type, name + " 0.4 nozzle"));
    }

    /** Which of the three a setting of a recipe belongs to. */
    static String section(String setting) {
        if (setting.startsWith("machine_") || setting.startsWith("retract") || setting.startsWith("printer_") || MACHINE_KEYS.contains(setting)) return MACHINE;
        if (setting.startsWith("filament_") || setting.contains("_plate_temp") || FILAMENT_KEYS.contains(setting)) return FILAMENT;
        return PROCESS;
    }

    private static final java.util.Set<String> MACHINE_KEYS = new java.util.HashSet<>(java.util.Arrays.asList(NoPrintArea.KEY, "deretract_speed", "z_hop_types", "wipe", "wipe_distance",
            "max_layer_height", "min_layer_height", "silent_mode", "single_extruder_multi_material", "gcode_flavor"));
    private static final java.util.Set<String> FILAMENT_KEYS = new java.util.HashSet<>(java.util.Arrays.asList("fan_below_layer_time", "full_fan_speed_layer",
            "bridge_fan_speed", "chamber_temperature", "slowdown_below_layer_time", "min_print_speed"));
}
