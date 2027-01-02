package com.mbaliga.alloy;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Recipes from other programs: where every value comes from, and what becomes of every setting. test_app_files.py runs these one by one. */
public final class AppImportCheck {
    public static void main(String[] args) throws Exception {
        AppFilesCheck.folder = new File(args[1]);
        AppImportCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    private static BundledPresets catalogue() throws IOException {
        File assets = new File(System.getProperty("profile")).getParentFile().getParentFile();
        return BundledPresets.load(new android.content.res.AssetManager() {
            @Override public InputStream open(String path) throws IOException { return new FileInputStream(new File(assets, path)); }
        });
    }

    private static JSONObject json(Object... settings) throws Exception {
        JSONObject json = new JSONObject();
        for (int index = 0; index < settings.length; index += 2) json.put((String) settings[index], settings[index + 1]);
        return json;
    }

    private static byte[] bytes(JSONObject json) { return json.toString().getBytes(StandardCharsets.UTF_8); }

    private static byte[] preset(String type, String name, String parent, Object... settings) throws Exception {
        JSONObject json = json(settings).put("type", type).put("name", name);
        if (parent != null) json.put("inherits", parent);
        return bytes(json);
    }

    private static ProfileCatalog.Imported read(ProfileCatalog.Profile current, byte[]... files) throws Exception {
        return ProfileCatalog.importPresets(current, files, catalogue());
    }

    // ---- presets that build on others

    static void aFilamentBuildsOnTheOneItNames() throws Exception {
        ProfileCatalog.Profile pla = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json"), petg = AppRecipeCheck.bundled("a1-mini-0.4-petg-basic.json");
        for (String parent : new String[]{"Bambu PETG Basic @BBL A1M 0.4 nozzle", "Bambu PETG Basic @BBL A1M", " bambu petg basic @bbl a1m"}) {
            ProfileCatalog.Imported mine = read(pla, preset("filament", "My PETG", parent, "filament_flow_ratio", new JSONArray("[\"0.95\"]")));
            ProfileCatalog.Profile got = mine.profile;
            require(got.nozzleTemperature == 245f && got.bedTemperature == 70f && got.firstLayerBedTemperature == 70f && got.material.equals("PETG"),
                    parent + ": " + got.nozzleTemperature + "/" + got.bedTemperature + " " + got.material);
            require(got.flowRatio == 0.95f && got.maxVolumetricSpeed == petg.maxVolumetricSpeed && got.fanMaxPercent == petg.fanMaxPercent, "its other values");
            for (Map.Entry<String, String> setting : got.nativeSettings.entrySet()) {
                ProfileCatalog.Profile from = BundledPresets.section(setting.getKey()).equals("filament") ? petg : pla;
                require(setting.getValue().equals(from.nativeSettings.get(setting.getKey())), setting + " is not from " + from.name);
            }
            String said = String.join("\n", mine.notes);
            require(said.contains("Bambu PETG Basic @BBL A1M 0.4 nozzle") && said.contains("printer and print settings stay"), said);
            require(!said.contains("Not in the file"), "nothing was filled in: " + said);
        }
    }

    static void theFileThatIsNoPresetIsNamed() throws Exception {
        ProfileCatalog.Profile mini = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        Slicer.Config recipe = new Slicer.Config();
        mini.applyTo(recipe);
        try {
            ProfileCatalog.importPresets(mini, recipe, new byte[][]{preset("process", "Mine", "0.20mm Standard @BBL A1M"), {'s', 'o', 'l', 'i', 'd'}}, catalogue(), "“mine.json”", "“lid.stl”");
            throw new AssertionError("a model was taken for a preset");
        } catch (IOException expected) { require(expected.getMessage().startsWith("“lid.stl” is not a preset"), expected.getMessage()); }
    }

    static void aMissingParentStopsTheImportAndIsNamed() throws Exception {
        ProfileCatalog.Profile mini = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        String[][] presets = {{"machine", "Bambu Lab A1 mini 0.6 nozzle"}, {"machine", "Bambu Lab X1 Carbon 0.4 nozzle"}, {"process", "0.08mm Extra Fine @BBL A1M"},
                {"filament", "Generic ASA @BBL X1C"}, {"filament", "Bambu PETG Basic @BBL X1C"}, {"filament", "fdm_filament_pla"}};
        for (String[] preset : presets) try {
            ProfileCatalog.Profile got = read(mini, preset(preset[0], "Mine", preset[1], "printer_model", "x", "layer_height", "0.1")).profile;
            throw new AssertionError(preset[1] + " was filled from the recipe in use: " + got.name);
        } catch (IOException expected) {
            require(expected.getMessage().contains("“" + preset[1] + "”") && expected.getMessage().contains("“Mine”"), expected.getMessage());
            // The maker's own presets cannot be exported. A project holds the whole recipe.
            require(expected.getMessage().contains("as a 3MF project in your desktop program and open that") && !expected.getMessage().contains("%"), expected.getMessage());
        }
        // A chain ends the same way: the file that is missing is named, not the one that is there.
        try {
            read(mini, preset("filament", "Mine", "Shop ASA"), preset("filament", "Shop ASA", "Generic ASA @base", "filament_type", "ASA"));
            throw new AssertionError("a chain without its end");
        } catch (IOException expected) { require(expected.getMessage().contains("“Generic ASA @base”") && expected.getMessage().contains("“Shop ASA”"), expected.getMessage()); }
        ProfileCatalog.Profile both = read(mini, preset("filament", "Mine", "Shop ASA", "nozzle_temperature", "255"),
                preset("filament", "Shop ASA", "", "filament_type", "ASA", "nozzle_temperature", "260", "hot_plate_temp", "75")).profile;
        require(both.nozzleTemperature == 255f && both.bedTemperature == 75f && both.material.equals("ASA"), "a chain that is complete");
    }

    static void aPrinterBringsItsOwnBedAndPrintSettings() throws Exception {
        ProfileCatalog.Profile mini = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json"), p1s = AppRecipeCheck.bundled("p1s-0.4-petg-hf.json");
        ProfileCatalog.Imported garage = read(mini, preset("machine", "Garage", "Bambu Lab P1S 0.4 nozzle", "retraction_length", "0.6"));
        ProfileCatalog.Profile got = garage.profile;
        require(got.bedX == 256f && got.bedY == 256f && got.buildZ == 250f && got.printerId.endsWith("bambu-lab-p1s"), got.bedX + " " + got.printerId);
        require(got.travelSpeed == p1s.travelSpeed && got.travelSpeed != mini.travelSpeed, "the print settings are still those of the A1 mini");
        for (Map.Entry<String, String> setting : got.nativeSettings.entrySet())
            require(setting.getKey().equals("retract_length") ? setting.getValue().equals("0.6") : setting.getValue().equals((BundledPresets.FILAMENT.equals(BundledPresets.section(setting.getKey())) ? mini : p1s).nativeSettings.get(setting.getKey())), "" + setting);
        String said = String.join("\n", garage.notes);
        require(said.contains("Bambu Lab P1S 0.4 nozzle") && said.contains("print settings are those") && said.contains("filament stays"), said);
        // The maker's own file builds on parts that only its program has. The catalogue holds the whole of it.
        require(read(mini, preset("machine", "Bambu Lab P1S 0.4 nozzle", "fdm_bbl_3dp_001_common")).profile.bedX == 256f, "the maker's own file");
        ProfileCatalog.Imported process = read(AppRecipeCheck.bundled("a1-0.4-pla-basic.json"), preset("process", "Strong", "0.20mm Standard @BBL A1", "wall_loops", "5"));
        require(process.profile.perimeters == 5 && process.profile.layerHeight == 0.2f && process.profile.bedX == 256f, "a process");
    }

    static void anAutomaticValueIsNotTakenForANumber() throws Exception {
        ProfileCatalog.Profile mini = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        for (String key : new String[]{"support_threshold_angle", "support_material_threshold"}) {
            ProfileCatalog.Imported automatic = read(mini, preset("process", "Mine", "0.20mm Standard @BBL A1M", key, "0", "enable_support", "1"));
            require(automatic.profile.supportThresholdDegrees == 30f && String.join(" ", automatic.notes).contains("support angle is automatic"), key + ": " + automatic.notes);
        }
        ProfileCatalog.Imported chosen = read(mini, preset("process", "Mine", "0.20mm Standard @BBL A1M", "support_threshold_angle", "45"));
        require(chosen.profile.supportThresholdDegrees == 45f && !String.join(" ", chosen.notes).contains("automatic"), "an angle: " + chosen.notes);
        // A recipe that an earlier version took over with the 0 in it gets supports too.
        Slicer.Config recipe = new Slicer.Config();
        recipe.supports = true;
        MeshModel table = AppFilesCheck.shelf(8f);
        int wanted = new SupportPlan(table, recipe, 90f, 90f, 100).size();
        recipe.supportThresholdDegrees = 0f;
        require(wanted > 0 && new SupportPlan(table, recipe, 90f, 90f, 100).size() == wanted, "supports with an automatic angle");
        // As many interface layers below as above.
        Map<String, String> own = read(mini, preset("process", "Mine", null, "support_interface_top_layers", "3", "support_interface_bottom_layers", "-1")).profile.nativeSettings;
        require("3".equals(own.get("support_material_bottom_interface_layers")), "" + own.get("support_material_bottom_interface_layers"));
        // A share of what the filament can melt is no speed in millimetres.
        ProfileCatalog.Imported share = read(mini, preset("process", "Mine", null, "outer_wall_speed", "50%", "inner_wall_speed", "120"));
        require(share.profile.outerWallSpeed == mini.outerWallSpeed && share.profile.innerWallSpeed == 120f && String.join(" ", share.notes).contains("speeds"),
                share.profile.outerWallSpeed + " " + share.notes);
    }

    static void theAreaAPrinterKeepsFreeComesWithIt() throws Exception {
        ProfileCatalog.Profile mini = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        for (String asset : ProfileCatalog.assetNames()) {
            ProfileCatalog.Profile bundled = AppRecipeCheck.bundled(new File(asset).getName());
            NoPrintArea area = area(bundled);
            require(bundled.printerId.equals("bambu.p1s") ? area.rectangles.size() == 1 && Arrays.equals(area.rectangles.get(0), new double[]{0, 0, 18, 28}) : area.isEmpty(), asset);
            // A recipe from before it was kept.
            Slicer.Config old = new Slicer.Config();
            bundled.applyTo(old);
            old.nativeSettings.remove(NoPrintArea.KEY);
            require(Slicer.noPrintArea(old).isEmpty() == area.isEmpty(), "an earlier recipe for " + asset);
        }
        JSONArray four = new JSONArray("[\"0x0\",\"18x0\",\"18x28\",\"0x28\"]");
        require(area(read(mini, preset("machine", "Shed", "Bambu Lab P1S 0.4 nozzle")).profile).rectangles.size() == 1, "from the preset it builds on");
        ProfileCatalog.Profile other = read(mini, preset("machine", "Bambu Lab X1 Carbon 0.4 nozzle", null, "printer_model", "Bambu Lab X1 Carbon", "bed_exclude_area", four,
                "printable_area", new JSONArray("[\"0x0\",\"256x0\",\"256x256\",\"0x256\"]"))).profile;
        require(area(other).rectangles.size() == 1, "in the preset itself");
        require(area(read(other, preset("filament", "Mine", null, "nozzle_temperature", "230")).profile).rectangles.size() == 1, "and stays with another filament");
        require(area(read(other, preset("machine", "Bambu Lab A1 0.4 nozzle", null, "printer_model", "Bambu Lab A1", "bed_exclude_area", new JSONArray())).profile).isEmpty(), "none");
        require(area(read(mini, preset("machine", "Shed", "Bambu Lab P1S 0.4 nozzle", "bed_exclude_area", new JSONArray("[\"0x0\"]"))).profile).isEmpty(), "taken away by hand");
        require(NoPrintArea.parse("0x0,28x0,28x28,0x28,0x28,8x28,8x256,0x256").rectangles.size() == 2, "two rectangles in one list");
    }

    private static NoPrintArea area(ProfileCatalog.Profile profile) {
        Slicer.Config config = new Slicer.Config();
        profile.applyTo(config);
        return Slicer.noPrintArea(config);
    }

    static void whatAFileLeavesOpenIsSaid() throws Exception {
        ProfileCatalog.Profile mini = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        String said = String.join("\n", read(mini, preset("filament", "Loose", null, "nozzle_temperature", "250")).notes);
        for (String word : new String[]{"bed temperature", "nozzle temperature", "flow", "fan speeds", "material", "the recipe in use"}) require(said.contains(word), word + " in " + said);
        require(!said.contains("layer height"), "nobody expects a layer height in a filament: " + said);
        said = String.join("\n", read(mini, preset("filament", "Loose", null, "nozzle_temperature", "250", "nozzle_temperature_initial_layer", "250")).notes);
        require(!said.contains("nozzle temperature"), said);
        said = String.join("\n", read(mini, preset("process", "Loose", null, "layer_height", "nil")).notes);
        require(said.contains("layer height") && said.contains("walls") && said.contains("speeds"), "a value that cannot be read: " + said);
        said = String.join("\n", read(mini, preset("machine", "Big", null, "printer_model", "Bambu Lab H2D")).notes);
        require(said.contains("bed size") && said.contains("build height") && said.contains("for another printer"), said);
        // A 3MF holds its whole recipe; the window that offers it says what is missing all the same.
        said = String.join("\n", ProfileCatalog.importPresets(mini, new byte[][]{bytes(json("printer_model", "Bambu Lab A1 mini", "printer_settings_id", "x",
                "layer_height", "0.2"))}, BundledPresets.NONE).notes);
        require(said.contains("infill") && said.contains("bed temperature") && !said.contains(", layer height"), said);
    }

    static void everyWholePresetOfTheCatalogueCanBeNamed() throws Exception {
        BundledPresets catalogue = catalogue();
        int found = 0;
        for (String asset : ProfileCatalog.assetNames()) {
            JSONObject root = new JSONObject(new String(Files.readAllBytes(new File(new File(System.getProperty("profile")).getParentFile().getParentFile(), asset).toPath()), StandardCharsets.UTF_8));
            JSONArray files = root.getJSONObject("provenance").getJSONArray("files");
            for (int index = 0; index < files.length(); index++) {
                String[] path = files.getJSONObject(index).getString("path").split("/");
                String type = path[path.length - 2], name = path[path.length - 1].replace(".json", "");
                boolean part = name.startsWith("fdm_") || name.endsWith("@base");
                BundledPresets.Preset preset = catalogue.named(type, name);
                require((preset == null) == part, type + " " + name + (part ? " is only a part of a preset" : " is missing"));
                if (!part) { require(preset.name.equals(name), name); found++; }
            }
        }
        require(found == 36, found + " presets");
    }

    static void oneEndOfTheFanRangeMovesTheOther() throws Exception {
        ProfileCatalog.Profile mini = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        for (String parent : new String[]{null, "Bambu PETG Basic @BBL A1M"}) {
            ProfileCatalog.Profile full = read(mini, preset("filament", "Always cooled", parent, "fan_min_speed", "100")).profile;
            require(full.fanMinPercent == 100f && full.fanMaxPercent == 100f, full.fanMinPercent + " to " + full.fanMaxPercent);
            ProfileCatalog.Profile still = read(mini, preset("filament", "Never cooled", parent, "fan_max_speed", new JSONArray("[\"0\"]"))).profile;
            require(still.fanMinPercent == 0f && still.fanMaxPercent == 0f, still.fanMinPercent + " to " + still.fanMaxPercent);
        }
        try {
            read(mini, preset("filament", "Upside down", null, "fan_min_speed", "90", "fan_max_speed", "20"));
            throw new AssertionError("a range that is given the wrong way round");
        } catch (IllegalArgumentException | IOException expected) { require(expected.getMessage().contains("fan"), expected.getMessage()); }
    }

    // ---- the engine's names

    /** What a setting with a choice is called in Bambu's files, which is also what the engine calls it. */
    private static String engineKey(String setting) {
        if (setting.equals("support_material_style")) return "support_style";
        for (java.util.Map.Entry<String, String> names : ProfileCatalog.RENAMED.entrySet()) if (names.getValue().equals(setting)) return names.getKey();
        return setting;
    }

    private static String told(ProfileCatalog.Imported file, String key) throws Exception {
        Slicer.Config config = new Slicer.Config();
        file.profile.applyTo(config);
        java.io.File written = new java.io.File(AppFilesCheck.folder, "engine.ini");
        NativeSlicerEngine.writeConfig(config, written);
        for (String line : new String(java.nio.file.Files.readAllBytes(written.toPath()), "UTF-8").split("\n")) if (line.startsWith(key + " = ")) return line.substring(key.length() + 3);
        return null;
    }

    static void theEngineIsToldWhatTheFileSays() throws Exception {
        ProfileCatalog.Profile mini = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        String engine = new String(java.nio.file.Files.readAllBytes(java.nio.file.Paths.get("app/src/main/jni/libslic3r/PrintConfig.cpp")), "UTF-8");
        for (String setting : EngineChoices.settings()) {
            String key = engineKey(setting);
            int at = engine.indexOf("this->add(\"" + key + "\"");
            require(at > 0, "the engine has no " + key);
            Set<String> names = new java.util.TreeSet<>();
            java.util.regex.Matcher name = java.util.regex.Pattern.compile("enum_values\\.(?:push|emplace)_back\\(\"([^\"]+)\"\\)").matcher(engine.substring(at, engine.indexOf("this->add(", at + 10)));
            while (name.find()) names.add(name.group(1));
            // These two take over the list of the top surface.
            if (names.isEmpty()) names.addAll(EngineChoices.names("top_fill_pattern"));
            require(names.equals(new java.util.TreeSet<>(EngineChoices.names(setting))), key + ": the engine has " + names);
            for (String value : names) {
                // Without a type, the default style says nothing.
                if (setting.equals("support_material_style") && value.equals("default")) continue;
                // The engine draws organic supports without a pattern of ours.
                byte[] process = setting.equals("support_material_pattern") ? preset("process", "Other", null, key, value, "support_style", "grid")
                        : preset("process", "Other", null, key, value);
                ProfileCatalog.Imported file = read(mini, process);
                require(value.equals(told(file, key)), key + " " + value + " reaches the engine as " + told(file, key));
                require(!String.join(" ", file.notes).contains("does not know"), file.notes.toString());
            }
            ProfileCatalog.Imported odd = read(mini, preset("process", "Odd", null, key, "swirl"));
            String notes = String.join(" ", odd.notes);
            require(notes.contains("does not know") && notes.contains("“swirl”"), key + ": " + notes);
            require(EngineChoices.names(setting).contains(told(odd, key)), key + " swirl reaches the engine as " + told(odd, key));
        }
        // Names of older files, and of the recipes here.
        for (String[] old : new String[][]{{"sparse_infill_pattern", "zig-zag", "rectilinear"}, {"top_surface_pattern", "monotoniclines", "monotonicline"}, {"seam_position", "rear", "back"},
                {"ironing_type", "no ironing", "no ironing"}, {"support_style", "tree", "tree_slim"}, {"support_base_pattern", "none", "hollow"}}) {
            ProfileCatalog.Imported file = read(mini, preset("process", "Older", null, old[0], old[1]));
            require(old[2].equals(told(file, old[0])), old[1] + " reaches the engine as " + told(file, old[0]));
            require(!String.join(" ", file.notes).contains("does not know"), file.notes.toString());
        }
    }

    /** Run with the native engine's build flag on. */
    static void aSavedRecipeWithAnUnknownNameIsToldBeforeSlicing() throws Exception {
        require(BuildConfig.NATIVE_ENGINE_ENABLED, "this is not a build with the native engine");
        ProfileCatalog.Profile mini = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        Slicer.Config config = new Slicer.Config();
        mini.applyTo(config);
        config.nativeSettings.put("fill_pattern", "gyroid");
        String warnings = PreparationValidator.validate(AppFilesCheck.box20(), config, mini).message();
        require(!warnings.contains("does not know"), warnings);
        for (String setting : EngineChoices.settings()) {
            String before = config.nativeSettings.put(setting, "swirl");
            warnings = "" + PreparationValidator.validate(AppFilesCheck.box20(), config, mini).warnings;
            require(warnings.split("“swirl”", -1).length == 2, setting + ": " + warnings);
            if (before == null) config.nativeSettings.remove(setting);
            else config.nativeSettings.put(setting, before);
        }
    }

    static void ordinarySupportsStayOrdinary() throws Exception {
        ProfileCatalog.Profile mini = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        for (String[] type : new String[][]{{"tree(auto)", "organic", "tree(auto)"}, {"normal(auto)", "grid", "normal(auto)"}, {"hybrid(auto)", "tree_hybrid", "tree(auto)"}})
            for (boolean style : new boolean[]{false, true}) {
                byte[] process = style ? preset("process", "Supported", null, "enable_support", "1", "support_type", type[0], "support_style", "default")
                        : preset("process", "Supported", null, "enable_support", "1", "support_type", type[0]);
                ProfileCatalog.Imported file = read(mini, process);
                require(type[1].equals(told(file, "support_style")) && type[2].equals(told(file, "support_type")),
                        type[0] + " becomes " + told(file, "support_style") + ", " + told(file, "support_type"));
            }
    }

    // ---- what becomes of a setting

    /** Values to try until one makes a difference: numbers, words and lists as the files of the maker have them. */
    private static final String[] TRIED = {"7", "0.31", "1", "0", "3", "61", "35%", "12%", "true", "ASA", "Cool Plate", "outer_only", "gyroid", "concentric", "arachne", "nearest", "tree_slim",
            "snug", "tree(auto)", "spiral lift", "top", "enabled", "150x150", "Bambu Lab P1S", "marlin"};

    private static final String[] TYPED = {"nozzle_diameter", "nozzle_diameter_mm", "printable_height", "build_z_mm", "printable_area", "layer_height", "layer_height_mm",
            "initial_layer_print_height", "first_layer_height", "initial_layer_height", "sparse_infill_density", "fill_density", "infill_percent", "wall_loops", "perimeters",
            "top_shell_layers", "top_solid_layers", "top_layers", "bottom_shell_layers", "bottom_solid_layers", "bottom_layers", "enable_support", "support_material", "supports",
            "support_threshold_angle", "support_material_threshold", "support_threshold_degrees", "travel_speed", "travel_speed_mm_s", "outer_wall_speed", "outer_wall_speed_mm_s",
            "inner_wall_speed", "inner_wall_speed_mm_s", "sparse_infill_speed", "infill_speed", "infill_speed_mm_s", "initial_layer_speed", "initial_layer_speed_mm_s",
            "filament_diameter", "diameter_mm", "nozzle_temperature", "nozzle_temperature_c", "nozzle_temperature_initial_layer", "first_layer_nozzle_temperature",
            "first_layer_nozzle_temperature_c", "filament_flow_ratio", "flow_ratio", "filament_max_volumetric_speed", "max_volumetric_speed_mm3_s", "fan_min_speed", "fan_min_percent",
            "fan_max_speed", "fan_max_percent", "bed_temperature", "bed_temperature_c", "first_layer_bed_temperature", "first_layer_bed_temperature_c"};

    /** A post, a ledge around it and a roof that rises at 55°, so that supports and their angle have something to do. */
    private static MeshModel table() throws IOException {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        AppFilesCheck.solid(vertices, triangles, 0, 6, 0, 10, 0, 14);
        AppFilesCheck.solid(vertices, triangles, 0, 12, 0, 10, 3, 5);
        int roof = vertices.size();
        AppFilesCheck.solid(vertices, triangles, 6, 11, 0, 10, 6, 14);
        for (int at = roof; at < vertices.size(); at += 3) if (vertices.get(at) == 11f && vertices.get(at + 2) == 6f) vertices.set(at + 2, 6f + 7.1f);
        return MeshModel.generated("table", vertices, triangles, null);
    }

    private static String moves(Slicer.Result result) { return result.gcode.substring(result.gcode.indexOf("M140 ")); }

    private static Slicer.Config recipe(ProfileCatalog.Profile current, String key, String value) throws Exception {
        JSONObject project = json("printer_model", "Bambu Lab A1 mini", "printer_settings_id", "x");
        // Some settings say something only beside another one.
        if (!key.equals("supports") && !key.equals("support_material")) project.put("enable_support", "1");
        if (key.contains("_plate_temp")) project.put("curr_bed_type", BuildPlate.engineName(key));
        if (key.equals("curr_bed_type")) project.put("cool_plate_temp", "35");
        if (key.equals("support_type")) project.put("support_style", "default");
        if (key.equals("brim_type")) project.put("brim_width", "5");
        else if (key.startsWith("brim_")) {
            project.put("brim_type", "outer_only");
            if (!key.equals("brim_width")) project.put("brim_width", "5");
        }
        if (key.startsWith("ironing_") && !key.equals("ironing_type")) project.put("ironing", "top");
        if (key.startsWith("skirt_") && !key.equals("skirt_loops")) project.put("skirts", "1");
        if (value != null) project.put(key, value);
        Slicer.Config config = new Slicer.Config();
        ProfileCatalog.importPresets(current, new byte[][]{bytes(project)}, BundledPresets.NONE).profile.applyTo(config);
        return config;
    }

    /** Every setting that the importer knows changes the print, is listed as not used, or is named as one that never changes a path. */
    static void everySettingIsUsedOrListed() throws Exception {
        // A recipe that holds nothing but its numbers, so that a line can only come from the setting that is tried.
        JSONObject bare = ProfileCatalog.encode(AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json"));
        bare.put("native_settings", json("printer_model", "Bambu Lab A1 mini"));
        ProfileCatalog.Profile current = ProfileCatalog.parse(bare);
        Set<String> known = new LinkedHashSet<>(Arrays.asList(TYPED));
        known.addAll(NativeSettings.approvedKeys());
        known.addAll(ProfileCatalog.RENAMED.keySet());
        Collections.addAll(known, "enable_arc_fitting", "support_type", "support_style", "spiral_mode");
        List<String> silent = new ArrayList<>();
        int used = 0, listed = 0;
        for (String key : known) {
            if (key.equals("printer_model")) continue;
            Slicer.Config plain = recipe(current, key, null);
            Set<String> lines = new HashSet<>(OfflineLimits.unused(plain));
            String before = moves(AppFilesCheck.slice(table(), plain));
            boolean arrives = false, told = false;
            for (String value : TRIED) {
                Slicer.Config changed;
                try { changed = recipe(current, key, value); } catch (IllegalArgumentException | IOException impossible) { continue; }
                if (SliceRestore.sameConfig(plain, changed)) continue;
                arrives = true;
                Slicer.Result result;
                try { result = AppFilesCheck.slice(table(), changed); } catch (IllegalArgumentException refused) { continue; }
                List<String> now = Slicer.unusedSettings(changed, result);
                Set<String> nativeKeys = new HashSet<>(changed.nativeSettings.keySet());
                nativeKeys.removeAll(plain.nativeSettings.keySet());
                boolean moves = !moves(result).equals(before);
                boolean says = !lines.containsAll(now);
                for (String name : nativeKeys) {
                    for (OfflineLimits.Line line : OfflineLimits.Line.values()) says |= line.keys.contains(name) && now.contains(line.says);
                    told |= OfflineLimits.NO_PATHS.contains(name);
                }
                if (moves) used++;
                else if (says) listed++;
                told |= moves || says;
                if (told) break;
            }
            // The fan never runs slower than its maximum; the list says so for every recipe.
            if (key.equals("printable_height") || key.equals("build_z_mm")) told |= recipe(current, key, "61").bedZ == 61f;
            if (key.equals(NoPrintArea.KEY)) told |= Slicer.noPrintArea(recipe(current, key, "0x0,9x0,9x9,0x9")).reachedBy(new float[]{0f, 0f, 0f, 5f, 0f, 0f, 0f, 5f, 0f}, new int[]{0, 1, 2}, 0d, 0d) != null;
            if (key.startsWith("fan_min")) told |= lines.stream().anyMatch(line -> line.startsWith("Minimum fan"));
            if (!arrives) silent.add(key + " (does not reach the recipe)");
            else if (!told) silent.add(key);
        }
        require(silent.isEmpty(), "dropped without a word: " + silent);
        require(used > 40 && listed > 100, used + " used, " + listed + " listed");
    }

    static void everySettingHasOnePlace() throws Exception {
        for (String key : NativeSettings.approvedKeys()) {
            int places = (OfflineLimits.USED.contains(key) ? 1 : 0) + (OfflineLimits.NO_PATHS.contains(key) ? 1 : 0);
            for (OfflineLimits.Line line : OfflineLimits.Line.values()) if (line.keys.contains(key)) places++;
            require(places == 1, key + " is in " + places + " places");
        }
        for (String name : ProfileCatalog.RENAMED.values()) require(NativeSettings.isApprovedKey(name), name + " is thrown away after it was read");
    }

    static void aBrimRaftOrVaseIsMissedBeforeTheSlice() throws Exception {
        ProfileCatalog.Profile mini = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        Object[][] asked = {{"a brim", "brim_type", "outer_only", "brim_width", "8"}, {"a raft", "raft_layers", "3"}, {"vase mode", "spiral_mode", "1"},
                {null, "brim_type", "no_brim", "brim_width", "8"}, {null, "raft_layers", "0"}, {null, "spiral_mode", "0"}};
        for (Object[] item : asked) {
            Slicer.Config config = new Slicer.Config();
            read(mini, preset("process", "Mine", "0.20mm Standard @BBL A1M", Arrays.copyOfRange(item, 1, item.length))).profile.applyTo(config);
            String warnings = PreparationValidator.validate(AppFilesCheck.box20(), config, mini).message();
            if (item[0] == null) require(!warnings.contains("cannot print"), item[1] + ": " + warnings);
            else require(warnings.contains("asks for " + item[0] + ", which this version cannot print"), item[1] + ": " + warnings);
        }
        Slicer.Config all = new Slicer.Config();
        read(mini, preset("process", "Mine", "0.20mm Standard @BBL A1M", "spiral_mode", "1", "raft_layers", "3", "brim_type", "outer_and_inner", "sparse_infill_pattern", "gyroid",
                "slow_down_layer_time", "6")).profile.applyTo(all);
        String list = "" + Slicer.unusedSettings(all, AppFilesCheck.slice(AppFilesCheck.box20(), all));
        for (String line : new String[]{"Brim", "Raft", "Vase mode", "Infill pattern", "Minimum layer time"}) require(list.contains(line), line + " in " + list);
    }

    static void aPlateTheFilamentIsNotMadeForIsNamed() throws Exception {
        ProfileCatalog.Profile mini = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        for (String material : new String[]{"PLA", "PETG", "Wood"}) for (String plate : new String[]{"Engineering Plate", "Cool Plate"}) {
            Slicer.Config config = new Slicer.Config();
            ProfileCatalog.Profile recipe = ProfileCatalog.importBambu(mini, new byte[][]{bytes(json("printer_model", "Bambu Lab A1 mini", "printer_settings_id", "x",
                    "filament_type", material, "curr_bed_type", plate, "eng_plate_temp", "0", "eng_plate_temp_initial_layer", "0",
                    "cool_plate_temp", "55", "cool_plate_temp_initial_layer", "55"))});
            recipe.applyTo(config);
            List<String> warnings = PreparationValidator.validate(AppFilesCheck.box20(), config, recipe).warnings;
            int said = 0;
            for (String warning : warnings) if (warning.contains("0 °C") && !warning.contains("nozzle")) said++;
            require(said == (plate.startsWith("Eng") ? 1 : 0), material + " on the " + plate + ": " + warnings);
            if (plate.startsWith("Eng")) require(("" + warnings).contains("not made for it") && ("" + warnings).contains("Engineering Plate"), "" + warnings);
        }
        // Someone who turns the bed off for a recipe without plates knows what they do.
        Slicer.Config off = new Slicer.Config();
        mini.applyTo(off);
        off.bedTemperature = off.firstLayerBedTemperature = 0f;
        require(!("" + PreparationValidator.validate(AppFilesCheck.box20(), off, mini).warnings).contains("not made for"), "a bed that was turned off by hand");
    }

    // ---- files from other apps

    static void aSharedSelectionArrivesWhole() throws Exception {
        android.net.Uri box = android.net.Uri.parse("content://files/box.stl"), lid = android.net.Uri.parse("content://files/lid.stl");
        require(IncomingFiles.of(null, new ArrayList<>(Arrays.asList(box, lid, box, null))).equals(Arrays.asList(box, lid)), "a selection");
        require(IncomingFiles.of(null, box).equals(Arrays.asList(box)) && IncomingFiles.of(lid, null).equals(Arrays.asList(lid)), "one file");
        require(IncomingFiles.of(null, null).isEmpty() && IncomingFiles.of(null, new ArrayList<>()).isEmpty() && IncomingFiles.of(null, "text").isEmpty(), "nothing");
        require(IncomingFiles.parse(IncomingFiles.texts(Arrays.asList(box, lid))).equals(Arrays.asList(box, lid)) && IncomingFiles.parse(null).isEmpty(), "put away and back");
    }

    // ---- a recipe in a file

    static void aFileThatIsNoModelIsCalledThat() throws Exception {
        for (String name : new String[]{"part.ply", "photo.jpg", "notes.txt", "part.stl", "part"}) {
            byte[] data = ("ply\nformat ascii 1.0\n" + String.join("", Collections.nCopies(40, "element vertex 8\n"))).getBytes(StandardCharsets.UTF_8);
            try {
                MeshModel.read(name, new ByteArrayInputStream(data));
                throw new AssertionError(name + " opened");
            } catch (java.io.IOException expected) {
                require(expected.getMessage().contains("no model in this file") && expected.getMessage().contains("STL, OBJ and 3MF"), name + ": " + expected.getMessage());
            }
        }
        try {
            MeshModel.read("part.stl", new ByteArrayInputStream("solid a\nvertex 0 0 0\nvertex 1 0 0\n".getBytes(StandardCharsets.UTF_8)));
            throw new AssertionError("half a triangle opened");
        } catch (java.io.IOException expected) { require(expected.getMessage().contains("breaks off"), expected.getMessage()); }
    }

    static void anObjMayCommentAndContinueItsLines() throws Exception {
        String plain = "o Part #2\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nv 0 0 1\nf 1 4 3 2\nf 1 2 5\nf 2 3 5\nf 3 4 5\nf 4 1 5\n";
        String busy = "# made in C:\\cad\\\no Part #2\nv 0 0 0 # corner\\\nv 1 0 0# next\nv 1 1 \\\n0\nv 0 1 0\nv 0 0 1\nf 1 4 3 2 # bottom\nf 1 \\\n  2 \\\n 5\nf 2 3 5#side\nf 3 4 5\nf 4 1 5 \\";
        MeshModel one = MeshModel.read("a.obj", new ByteArrayInputStream(plain.getBytes(StandardCharsets.UTF_8)));
        MeshModel two = MeshModel.read("a.obj", new ByteArrayInputStream(busy.getBytes(StandardCharsets.UTF_8)));
        require(Arrays.equals(one.vertices, two.vertices) && Arrays.equals(one.triangles, two.triangles), "read differently");
        require(two.parts[0].name.equals("Part #2"), two.parts[0].name);
    }

    static void aRecipeThatCannotBeReadStillLeavesTheModel() throws Exception {
        StringBuilder many = new StringBuilder("{\"printer_model\":\"Bambu Lab A1 mini\",\"printer_settings_id\":\"x\",\"notes\":\"");
        while (many.length() < 300_000) many.append("0123456789");
        String model = AppFilesCheck.model(AppFilesCheck.box(1, 20, 20, 20), "<item objectid=\"1\"/>");
        ProfileCatalog.Profile mini = AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json");
        String[][] recipes = {{many + "\"}", "256 KB"}, {"", "empty"}, {"{not json", "JSON"}, {"{\"printer_model\":\"Bambu Lab A1 mini\",\"printer_settings_id\":\"x\"}", null}};
        for (String[] recipe : recipes) {
            byte[] bytes = AppFilesCheck.zip("_rels/.rels", AppFilesCheck.relationships("/3D/3dmodel.model"), "3D/3dmodel.model", model,
                    "Metadata/project_settings.config", recipe[0]);
            File file = new File(AppFilesCheck.folder, "project.3mf");
            Files.write(file.toPath(), bytes);
            AppFilesCheck.size(MeshModel.read("project.3mf", new java.io.ByteArrayInputStream(bytes)), 20, 20, 20);
            FileRecipe found = new FileRecipe();
            found.add(file);
            ImportReview review = found.review(mini, new ArrayList<>());
            if (recipe[1] == null) { require(review.profile != null, "a good recipe is not offered"); continue; }
            String said = review.message("mine");
            require(review.profile == null && said.contains("yours stay") && said.contains(recipe[1]), said);
        }
        // Two projects at once: their models open side by side, and neither recipe is taken.
        FileRecipe two = new FileRecipe();
        for (String layer : new String[]{"0.2", "0.1"}) {
            File file = new File(AppFilesCheck.folder, "layer-" + layer + ".3mf");
            Files.write(file.toPath(), AppFilesCheck.zip("Metadata/project_settings.config", json("printer_model", "Bambu Lab A1 mini", "printer_settings_id", "x", "layer_height", layer).toString()));
            two.add(file);
        }
        require(two.review(mini, new ArrayList<>()).message("mine").contains("different recipes"), "two recipes");
    }
}
