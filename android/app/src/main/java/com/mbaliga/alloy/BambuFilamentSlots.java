package com.mbaliga.alloy;

import android.util.Xml;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.xmlpull.v1.XmlPullParser;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/** A Bambu project lists the settings of every filament that was loaded; its objects say which of them they are printed with. */
final class BambuFilamentSlots {
    private static final String ENTRY = "Metadata/model_settings.config";
    private static final int MAX_BYTES = 16 * 1024 * 1024;
    /** Settings of a filament whose names do not start with "filament_" or end as a plate temperature. */
    private static final Set<String> OF_FILAMENT = new HashSet<>(Arrays.asList("nozzle_temperature", "nozzle_temperature_initial_layer",
            "nozzle_temperature_range_low", "nozzle_temperature_range_high", "chamber_temperature", "chamber_temperatures", "activate_chamber_temp_control",
            "fan_min_speed", "fan_max_speed", "fan_cooling_layer_time", "slow_down_layer_time", "slow_down_min_speed", "slow_down_for_layer_cooling",
            "overhang_fan_speed", "overhang_fan_threshold", "enable_overhang_bridge_fan", "additional_cooling_fan_speed", "close_fan_the_first_x_layers",
            "full_fan_speed_layer", "reduce_fan_stop_start_freq", "temperature_vitrification", "required_nozzle_HRC", "enable_pressure_advance", "pressure_advance"));

    /** The project's settings as they are for the filament it prints with. */
    final byte[] settings;
    /** What to say when it prints with more than one, or null. */
    final String note;

    private BambuFilamentSlots(byte[] settings, String note) { this.settings = settings; this.note = note; }

    /** Reads the settings a package was saved with, or null when it has none. */
    static BambuFilamentSlots read(File packageFile) throws IOException {
        byte[] settings = BambuProjectSettingsExtractor.extract(packageFile);
        return settings == null ? null : choose(forPlate(settings, BambuPlateAssignmentExtractor.plateSettings(packageFile)), used(packageFile));
    }

    /** A plate may have a bed of its own, and then its temperatures are the ones that count. */
    private static byte[] forPlate(byte[] settings, java.util.Map<String, String> own) {
        if (own.isEmpty()) return settings;
        try {
            JSONObject root = new JSONObject(new String(settings, StandardCharsets.UTF_8));
            for (java.util.Map.Entry<String, String> setting : own.entrySet()) root.put(setting.getKey(), setting.getValue());
            return root.toString().getBytes(StandardCharsets.UTF_8);
        } catch (JSONException notSettings) {
            return settings;
        }
    }

    private static BambuFilamentSlots choose(byte[] settings, List<Integer> slots) throws IOException {
        try {
            JSONObject root = new JSONObject(new String(settings, StandardCharsets.UTF_8));
            int filaments = length(root.opt("filament_settings_id"));
            if (filaments == 0) filaments = length(root.opt("filament_type"));
            ArrayList<Integer> known = new ArrayList<>();
            for (int slot : slots) if (slot >= 1 && slot <= filaments) known.add(slot);
            if (filaments < 2 || known.isEmpty()) return new BambuFilamentSlots(settings, null);
            LinkedHashSet<String> names = new LinkedHashSet<>();
            for (int slot : known) names.add(name(root, slot));
            String note = names.size() < 2 ? null : "This file prints with more than one filament: " + String.join(", ", names)
                    + ". Alloy prints with one, so its recipe is the one for " + names.iterator().next() + ".";
            return new BambuFilamentSlots(one(root, known.get(0), filaments).toString().getBytes(StandardCharsets.UTF_8), note);
        } catch (JSONException notSettings) {
            // Whoever reads the settings says what is wrong with them.
            return new BambuFilamentSlots(settings, null);
        }
    }

    private static String name(JSONObject root, int slot) {
        for (String key : new String[]{"filament_settings_id", "filament_type"}) {
            JSONArray values = root.optJSONArray(key);
            String value = values == null ? "" : values.optString(slot - 1, "").replaceAll("[\\r\\n\\t]+", " ").trim();
            if (value.length() > 0) return value.length() > 80 ? value.substring(0, 80) : value;
        }
        return "filament " + slot;
    }

    private static int length(Object value) { return value instanceof JSONArray ? ((JSONArray) value).length() : 0; }

    private static JSONObject one(JSONObject root, int slot, int filaments) throws JSONException {
        JSONObject result = new JSONObject();
        Iterator<String> keys = root.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            Object value = root.get(key);
            int length = length(value);
            if (length >= filaments && length % filaments == 0
                    && (key.startsWith("filament_") || key.endsWith("_plate_temp") || key.endsWith("_plate_temp_initial_layer") || OF_FILAMENT.contains(key))) {
                // Several values for each filament where the printer has several nozzles.
                int each = length / filaments;
                JSONArray own = new JSONArray();
                for (int index = (slot - 1) * each; index < slot * each; index++) own.put(((JSONArray) value).get(index));
                value = own;
            }
            result.put(key, value);
        }
        return result;
    }

    /** The filaments that the parts are printed with, in the order of the file. The first one where it does not say. */
    private static List<Integer> used(File packageFile) throws IOException {
        LinkedHashSet<Integer> slots = new LinkedHashSet<>();
        try (ZipFile zip = new ZipFile(packageFile, ZipNames.lenient())) {
            ZipEntry entry = zip.getEntry(ENTRY);
            if (entry != null) try (InputStream input = zip.getInputStream(entry)) {
                XmlPullParser parser = Xml.newPullParser();
                parser.setFeature(XmlPullParser.FEATURE_PROCESS_DOCDECL, false);
                parser.setInput(new java.io.ByteArrayInputStream(bounded(input)), "UTF-8");
                int object = 1, part = 0;
                boolean inObject = false, inPart = false, solid = false, anyPart = false;
                int event;
                while ((event = parser.next()) != XmlPullParser.END_DOCUMENT) {
                    String tag = parser.getName();
                    if (event == XmlPullParser.START_TAG && "object".equals(tag)) { inObject = true; anyPart = false; object = 1; }
                    else if (event == XmlPullParser.START_TAG && "part".equals(tag) && inObject) {
                        inPart = true;
                        part = 0;
                        String kind = parser.getAttributeValue(null, "subtype");
                        solid = kind == null || kind.equals("normal_part");
                    } else if (event == XmlPullParser.START_TAG && "metadata".equals(tag) && inObject
                            && "extruder".equals(parser.getAttributeValue(null, "key"))) {
                        int slot = (int) FieldValues.first(parser.getAttributeValue(null, "value"), 0f);
                        if (inPart) part = slot;
                        else if (slot > 0) object = slot;
                    } else if (event == XmlPullParser.END_TAG && "part".equals(tag) && inPart) {
                        inPart = false;
                        if (solid) { anyPart = true; slots.add(part > 0 ? part : object); }
                    } else if (event == XmlPullParser.END_TAG && "object".equals(tag) && inObject) {
                        inObject = false;
                        if (!anyPart) slots.add(object);
                    }
                }
            }
        } catch (IOException error) { throw error; }
        catch (Exception error) { throw new IOException("Could not read which filaments this 3MF uses", error); }
        if (slots.isEmpty()) slots.add(1);
        return new ArrayList<>(slots);
    }

    private static byte[] bounded(InputStream input) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int count;
        while ((count = input.read(buffer)) != -1) {
            if (output.size() > MAX_BYTES - count) throw new IOException("Bambu model settings exceed the 16 MB safety limit");
            output.write(buffer, 0, count);
        }
        return output.toByteArray();
    }
}
