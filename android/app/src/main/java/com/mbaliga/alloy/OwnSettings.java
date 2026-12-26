package com.mbaliga.alloy;

import android.util.Xml;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.xmlpull.v1.XmlPullParser;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * What a 3MF sets for single objects, parts and heights, on top of the recipe of the project. Alloy prints a plate with one recipe. So a
 * setting that is the same for everything in the file goes into that recipe, and any other is named, because without it the print is another.
 */
final class OwnSettings {
    private static final int MAX_BYTES = 16 * 1024 * 1024;
    private static final String BAMBU = "Metadata/model_settings.config", PRUSA = "Metadata/Slic3r_PE_model.config";
    private static final Set<String> RANGES = names("Metadata/layer_config_ranges.xml", "Metadata/Prusa_Slicer_layer_config_ranges.xml"),
            HEIGHTS = names("Metadata/layer_heights_profile.txt", "Metadata/Slic3r_PE_layer_heights_profile.txt"),
            STOPS = names("Metadata/custom_gcode_per_layer.xml", "Metadata/Prusa_Slicer_custom_gcode_per_print_z.xml"),
            EARS = names("Metadata/brim_ear_points.txt", "Metadata/Slic3r_PE_brim_ear_points.txt");
    /** What stands beside the settings and is none. */
    private static final Set<String> NO_SETTING = names("name", "extruder", "matrix", "module", "volume_type", "text_info", "svg_info", "text", "shape",
            "mesh_shared", "object_id", "instance_id", "identify_id", "printable", "modifier", "thumbnail_file", "face_count");

    /** One thing that is printed, with all that is set for it. */
    private static final class Printed {
        final String name;
        final Map<String, String> values = new LinkedHashMap<>();
        Printed(String name) { this.name = name; }
    }

    private final List<Printed> printed = new ArrayList<>();
    /** The objects in the order of the file, which is how the lists beside the models count them. */
    private final List<String> objects = new ArrayList<>();
    private byte[] ranges, heights, stops, ears;

    private OwnSettings() { }

    private static Set<String> names(String... values) { return new HashSet<>(Arrays.asList(values)); }

    static OwnSettings read(File packageFile) throws IOException {
        OwnSettings found = new OwnSettings();
        byte[] settings = null;
        try (ZipFile zip = new ZipFile(packageFile, ZipNames.lenient())) {
            for (Enumeration<? extends ZipEntry> entries = zip.entries(); entries.hasMoreElements(); ) {
                ZipEntry entry = entries.nextElement();
                String name = entry.getName();
                if (name.equals(BAMBU) || name.equals(PRUSA) && settings == null) settings = bytes(zip, entry);
                else if (RANGES.contains(name)) found.ranges = bytes(zip, entry);
                else if (HEIGHTS.contains(name)) found.heights = bytes(zip, entry);
                else if (STOPS.contains(name)) found.stops = bytes(zip, entry);
                else if (EARS.contains(name)) found.ears = bytes(zip, entry);
            }
        }
        try {
            if (settings != null) found.readObjects(settings);
        } catch (IOException error) { throw error; }
        catch (Exception error) { throw new IOException("The settings of the objects in this 3MF could not be read", error); }
        return found;
    }

    private static byte[] bytes(ZipFile zip, ZipEntry entry) throws IOException {
        try (InputStream input = zip.getInputStream(entry)) {
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int count; (count = input.read(buffer)) != -1; ) {
                if (output.size() > MAX_BYTES - count) throw new IOException("The settings of the objects in this 3MF exceed 16 MB");
                output.write(buffer, 0, count);
            }
            return output.toByteArray();
        }
    }

    private static XmlPullParser parser(byte[] xml) throws Exception {
        XmlPullParser parser = Xml.newPullParser();
        parser.setInput(new ByteArrayInputStream(xml), "UTF-8");
        return parser;
    }

    private void readObjects(byte[] xml) throws Exception {
        XmlPullParser parser = parser(xml);
        Map<String, String> object = null, part = null;
        List<Map<String, String>> parts = new ArrayList<>();
        boolean solid = true;
        for (int event; (event = parser.next()) != XmlPullParser.END_DOCUMENT; ) {
            if (event != XmlPullParser.START_TAG && event != XmlPullParser.END_TAG) continue;
            String tag = parser.getName();
            boolean isPart = "part".equals(tag) || "volume".equals(tag);
            if (event == XmlPullParser.START_TAG && "object".equals(tag)) {
                object = new LinkedHashMap<>();
                parts.clear();
            } else if (event == XmlPullParser.START_TAG && isPart && object != null) {
                part = new LinkedHashMap<>();
                String kind = parser.getAttributeValue(null, "subtype");
                solid = kind == null || kind.equals("normal_part");
            } else if (event == XmlPullParser.START_TAG && "metadata".equals(tag) && object != null) {
                String key = parser.getAttributeValue(null, "key"), value = parser.getAttributeValue(null, "value");
                if (key == null || value == null || value.trim().isEmpty()) continue;
                if (part != null && "volume_type".equals(key)) solid = value.equalsIgnoreCase("ModelPart");
                if (part != null && "modifier".equals(key)) solid &= !value.equals("1");
                (part != null ? part : object).put(key, value.trim());
            } else if (event == XmlPullParser.END_TAG && isPart && part != null) {
                if (solid) parts.add(part);
                part = null;
            } else if (event == XmlPullParser.END_TAG && "object".equals(tag) && object != null) {
                String name = clean(object.get("name"));
                objects.add(name);
                if (parts.isEmpty()) parts.add(new LinkedHashMap<>());
                for (Map<String, String> own : parts) {
                    String partName = clean(own.get("name"));
                    Printed one = new Printed(parts.size() > 1 && !partName.isEmpty() ? partName : name);
                    keepSettings(object, one.values);
                    keepSettings(own, one.values);
                    printed.add(one);
                }
                object = null;
            }
        }
    }

    private static void keepSettings(Map<String, String> from, Map<String, String> to) {
        for (Map.Entry<String, String> entry : from.entrySet())
            if (!NO_SETTING.contains(entry.getKey()) && !entry.getKey().startsWith("source_")) to.put(entry.getKey(), entry.getValue());
    }

    /** What becomes of the settings of several files that are opened together. */
    static final class Fit {
        /** Set for everything alike: these belong in the recipe. */
        final Map<String, String> taken = new LinkedHashMap<>();
        /** The rest, in words. */
        final List<String> notTaken = new ArrayList<>();
        /** What was taken, in words, or null. */
        String note;
    }

    /** @param project the recipe of the files, or null when they came without one. */
    static Fit fit(List<OwnSettings> files, JSONObject project) {
        Fit fit = new Fit();
        List<Printed> all = new ArrayList<>();
        for (OwnSettings file : files) all.addAll(file.printed);
        LinkedHashSet<String> keys = new LinkedHashSet<>();
        for (Printed one : all) keys.addAll(one.values.keySet());
        LinkedHashSet<String> taken = new LinkedHashSet<>();
        Map<Printed, LinkedHashSet<String>> left = new LinkedHashMap<>();
        for (String key : keys) {
            String same = value(all.get(0), key, project);
            for (Printed one : all) if (same != null && !alike(same, value(one, key, project))) same = null;
            if (same != null && alike(same, scalar(project, key))) continue;
            if (same != null && project != null && ProfileCatalog.takes(key)) {
                fit.taken.put(key, same);
                taken.add(words(key, same));
            } else for (Printed one : all) {
                String own = one.values.get(key);
                if (own != null && !alike(own, scalar(project, key))) left.computeIfAbsent(one, ignored -> new LinkedHashSet<>()).add(words(key, own));
            }
        }
        if (!taken.isEmpty()) fit.note = (all.size() == 1 && !all.get(0).name.isEmpty() ? "“" + all.get(0).name + "” has settings of its own"
                : all.size() == 1 ? "The object has settings of its own" : "The objects have settings of their own") + ", and they are in this recipe: " + MeshModel.leftOutText(taken) + ".";
        LinkedHashSet<String> words = new LinkedHashSet<>();
        for (Map.Entry<Printed, LinkedHashSet<String>> one : left.entrySet()) words.add(MeshModel.leftOutText(one.getValue()) + of(one.getKey().name));
        for (OwnSettings file : files) file.addTheRest(words, project);
        fit.notTaken.addAll(words);
        return fit;
    }

    private void addTheRest(Set<String> words, JSONObject project) {
        try {
            if (heights != null) for (String line : lines(heights)) {
                String[] halves = line.split("\\|", 2);
                String[] values = halves.length < 2 ? new String[0] : halves[1].split(";");
                float usual = FieldValues.first(scalar(project, "layer_height"), Float.NaN), first = Float.NaN;
                boolean varies = false;
                for (int index = 1; index < values.length; index += 2) {
                    float height = FieldValues.first(values[index], Float.NaN);
                    if (Float.isNaN(first)) first = height;
                    varies |= Math.abs(height - first) > 0.0005f;
                }
                if (varies) words.add("a layer height that varies" + of(object(halves[0])));
                else if (!Float.isNaN(first) && !(Math.abs(first - usual) <= 0.0005f)) words.add("a layer height of " + FieldValues.text(first, 3) + " mm" + of(object(halves[0])));
            }
            if (ears != null) for (String line : lines(ears)) {
                String[] halves = line.split("\\|", 2);
                if (halves.length == 2 && !halves[1].trim().isEmpty()) words.add("brim ears" + of(object(halves[0])));
            }
            if (ranges != null) readRanges(words, project);
            if (stops != null) readStops(words);
        } catch (Exception unreadable) {
            words.add("settings for single heights, which could not be read");
        }
    }

    private void readRanges(Set<String> words, JSONObject project) throws Exception {
        XmlPullParser parser = parser(ranges);
        String object = "", between = "", key = null;
        LinkedHashSet<String> own = new LinkedHashSet<>();
        StringBuilder value = new StringBuilder();
        for (int event; (event = parser.next()) != XmlPullParser.END_DOCUMENT; ) {
            if (event == XmlPullParser.TEXT) { if (key != null) value.append(parser.getText()); continue; }
            if (event != XmlPullParser.START_TAG && event != XmlPullParser.END_TAG) continue;
            String tag = parser.getName();
            if (event == XmlPullParser.START_TAG && "object".equals(tag)) object = object("=" + parser.getAttributeValue(null, "id"));
            else if (event == XmlPullParser.START_TAG && "range".equals(tag)) {
                own.clear();
                between = " from " + millimetres(parser.getAttributeValue(null, "min_z")) + " to " + millimetres(parser.getAttributeValue(null, "max_z")) + " mm";
            } else if (event == XmlPullParser.START_TAG && "option".equals(tag)) {
                key = parser.getAttributeValue(null, "opt_key");
                value.setLength(0);
            } else if (event == XmlPullParser.END_TAG && "option".equals(tag) && key != null) {
                String text = value.toString().trim();
                if (!text.isEmpty() && !NO_SETTING.contains(key) && !alike(text, scalar(project, key))) own.add(words(key, text));
                key = null;
            } else if (event == XmlPullParser.END_TAG && "range".equals(tag) && !own.isEmpty()) words.add(MeshModel.leftOutText(own) + between + of(object));
        }
    }

    private void readStops(Set<String> words) throws Exception {
        XmlPullParser parser = parser(stops);
        for (int event; (event = parser.next()) != XmlPullParser.END_DOCUMENT; ) {
            if (event != XmlPullParser.START_TAG) continue;
            String height = parser.getAttributeValue(null, "top_z");
            if (height == null) height = parser.getAttributeValue(null, "print_z");
            if (height == null) continue;
            String kind = parser.getAttributeValue(null, "type");
            words.add(("0".equals(kind) ? "a colour change" : "1".equals(kind) ? "a pause" : "2".equals(kind) ? "a change of filament" : "G-code of its own")
                    + " at " + millimetres(height) + " mm");
        }
    }

    private static String[] lines(byte[] text) { return new String(text, StandardCharsets.UTF_8).split("\\r?\\n"); }

    /** The object a list calls "object_id=2", where the settings name it. */
    private String object(String label) {
        int number = (int) FieldValues.first(label.substring(label.indexOf('=') + 1), 0f);
        return number >= 1 && number <= objects.size() ? objects.get(number - 1) : "";
    }

    private static String of(String name) { return name.isEmpty() ? "" : " for “" + name + "”"; }

    private static String millimetres(String value) { return FieldValues.text(FieldValues.first(value, 0f), 2); }

    private static String value(Printed one, String key, JSONObject project) {
        String own = one.values.get(key);
        return own != null ? own : scalar(project, key);
    }

    private static String scalar(JSONObject root, String key) {
        Object value = root == null ? null : root.opt(key);
        if (value instanceof JSONArray) value = ((JSONArray) value).opt(0);
        return value == null || value == JSONObject.NULL ? null : String.valueOf(value).trim();
    }

    private static boolean alike(String one, String other) {
        if (one == null || other == null) return one == other;
        if (one.equalsIgnoreCase(other)) return true;
        float first = FieldValues.first(one, Float.NaN), second = FieldValues.first(other, Float.NaN);
        return first == second && one.endsWith("%") == other.endsWith("%") && one.indexOf(',') < 0 && other.indexOf(',') < 0;
    }

    private static String clean(String value) {
        return value == null ? "" : FileNames.shortened(value.replaceAll("[\\x00-\\x1f\\x7f-\\x9f]+", " ").trim(), 60);
    }

    /** Settings that people change on an object, as they are called here: before the value, and after it. */
    private static final Map<String, String[]> WORDS = new LinkedHashMap<>();
    static {
        for (String[] word : new String[][]{{"sparse_infill_density", "infill ", ""}, {"fill_density", "infill ", ""}, {"wall_loops", "", " walls"}, {"perimeters", "", " walls"},
                {"layer_height", "layer height ", " mm"}, {"top_shell_layers", "", " top layers"}, {"top_solid_layers", "", " top layers"},
                {"bottom_shell_layers", "", " bottom layers"}, {"bottom_solid_layers", "", " bottom layers"}, {"support_threshold_angle", "support angle ", "°"},
                {"support_material_threshold", "support angle ", "°"}, {"sparse_infill_pattern", "infill pattern ", ""}, {"fill_pattern", "infill pattern ", ""},
                {"brim_type", "brim ", ""}, {"brim_width", "brim width ", " mm"}, {"raft_layers", "", " raft layers"}, {"seam_position", "seam ", ""},
                {"outer_wall_speed", "outer wall speed ", " mm/s"}, {"inner_wall_speed", "inner wall speed ", " mm/s"},
                {"sparse_infill_speed", "infill speed ", " mm/s"}}) WORDS.put(word[0], word);
    }

    private static String words(String key, String value) {
        String shown = clean(value).replace('_', ' ');
        if ("enable_support".equals(key) || "support_material".equals(key)) return "1".equals(value) || "true".equalsIgnoreCase(value) ? "supports on" : "supports off";
        String[] word = WORDS.get(key);
        if (word != null && word[2].endsWith("s") && word[1].isEmpty() && "1".equals(shown)) return "1" + word[2].substring(0, word[2].length() - 1);
        return word == null ? clean(key).replace('_', ' ').toLowerCase(Locale.US) + " " + shown : word[1] + shown + word[2];
    }

    /** The recipe with what was taken in it. */
    static byte[] with(JSONObject project, Fit fit) throws JSONException {
        for (Map.Entry<String, String> entry : fit.taken.entrySet()) project.put(entry.getKey(), entry.getValue());
        return project.toString().getBytes(StandardCharsets.UTF_8);
    }
}
