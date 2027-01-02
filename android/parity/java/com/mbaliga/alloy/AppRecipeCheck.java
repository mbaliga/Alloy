package com.mbaliga.alloy;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Printers, recipes and the plates they are for. test_app_files.py runs these one by one. */
public final class AppRecipeCheck {
    public static void main(String[] args) throws Exception {
        AppFilesCheck.folder = new File(args[1]);
        AppRecipeCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    private static final File PROFILES = new File(System.getProperty("profile")).getParentFile();

    private static final android.content.res.AssetManager ASSETS = new android.content.res.AssetManager() {
        @Override public InputStream open(String path) throws IOException { return new FileInputStream(new File(PROFILES.getParentFile(), path)); }
    };

    static ProfileCatalog.Profile bundled(String name) throws IOException {
        try (InputStream input = new FileInputStream(new File(PROFILES, name))) { return ProfileCatalog.load(input); }
    }

    private static File[] bundledFiles() {
        File[] files = PROFILES.listFiles((folder, name) -> name.endsWith(".json"));
        require(files != null && files.length >= 12, "bundled profiles");
        return files;
    }

    // The numbers of the recipe screen

    static void everyBundledNumberCanBeShownAndSaved() throws Exception {
        for (File file : bundledFiles()) {
            Map<String, String> opened = bundled(file.getName()).nativeSettings;
            for (RecipeNumber number : RecipeNumber.values()) {
                String where = file.getName() + " " + number.key + " = " + opened.get(number.key);
                float shown = Float.parseFloat(number.shown(opened));
                require(shown >= number.min && shown <= number.max, where);
                if (opened.get(number.key) != null) require(shown == FieldValues.first(opened.get(number.key), Float.NaN), where);
                Map<String, String> edited = new LinkedHashMap<>(opened);
                number.read(" " + number.shown(opened) + " ", opened, edited);
                require(edited.equals(opened), "an untouched box changed " + where);
                float next = shown + 1 <= number.max ? shown + 1 : shown - 1;
                number.read(FieldValues.text(next, 5), opened, edited);
                String saved = edited.get(number.key);
                require(FieldValues.first(saved, Float.NaN) == next, where + " became " + saved);
                if (opened.get(number.key) != null) require(saved.split(",").length == opened.get(number.key).split(",").length
                        && saved.endsWith("%") == opened.get(number.key).endsWith("%"), where + " became " + saved);
            }
        }
        Map<String, String> p1s = bundled("p1s-0.4-pla-basic.json").nativeSettings, edited = new LinkedHashMap<>(p1s);
        require("10000,10000".equals(p1s.get("default_acceleration")) && "10000".equals(RecipeNumber.DEFAULT_ACCELERATION.shown(p1s)), "the P1S has two motion modes");
        RecipeNumber.DEFAULT_ACCELERATION.read("8000", p1s, edited);
        require("8000,8000".equals(edited.get("default_acceleration")), edited.get("default_acceleration"));
    }

    static void everyBundledSettingThatLooksLikeANumberIsOne() throws Exception {
        int numbers = 0;
        for (File file : bundledFiles()) for (Map.Entry<String, String> setting : bundled(file.getName()).nativeSettings.entrySet())
            for (String value : setting.getValue().split(",")) {
                if (!value.trim().matches("[-+.]?[0-9].*") || setting.getKey().equals("printer_variant") || setting.getKey().equals(NoPrintArea.KEY)) continue;
                numbers++;
                require(!Float.isNaN(FieldValues.first(value, Float.NaN)), file.getName() + " " + setting);
            }
        require(numbers > 500, "only " + numbers + " numbers");
    }

    static void aBoxSaysWhatIsWrongWithIt() throws Exception {
        for (String typed : new String[]{"", " ", "abc", "1,5", "NaN", "0.5", "21", "1e9"})
            try {
                FieldValues.whole(typed, 1, 20);
                throw new AssertionError("accepted " + typed);
            } catch (FieldValues.Mistake mistake) { require(mistake.getMessage().endsWith("from 1 to 20"), mistake.getMessage()); }
        try {
            FieldValues.whole("2.5", 1, 20);
            throw new AssertionError("accepted 2.5");
        } catch (FieldValues.Mistake mistake) { require(mistake.getMessage().contains("whole"), mistake.getMessage()); }
        require(FieldValues.whole(" 20 ", 1, 20) == 20 && FieldValues.number("0.08", 0.08f, 0.4f) == 0.08f, "the limits themselves");
        // A profile may hold more than the box lets anyone type.
        require(FieldValues.read("0.6", "0.6", 0.6f, 0.08f, 0.4f) == 0.6f, "an untouched box");
    }

    static void layerHeightsFollowTheNozzle() throws Exception {
        Slicer.Config config = new Slicer.Config();
        require(LayerHeights.least(config) == 0.08f && LayerHeights.most(config) == 0.4f, "0.4 mm: " + LayerHeights.least(config) + " to " + LayerHeights.most(config));
        for (float nozzle : new float[]{0.2f, 0.25f, 0.6f, 0.8f, 1.2f}) {
            config.nozzle = nozzle;
            require(LayerHeights.least(config) <= nozzle * 0.21f && LayerHeights.most(config) >= nozzle * 0.75f && LayerHeights.most(config) <= nozzle, "" + nozzle);
        }
        config.nozzle = 0.6f;
        config.nativeSettings.put("min_layer_height", "0.1,0.1");
        config.nativeSettings.put("max_layer_height", "0.7,0.7");
        require(LayerHeights.least(config) == 0.1f && LayerHeights.most(config) == 0.7f, "what the profile allows");
        config.nativeSettings.put("min_layer_height", "0");
        config.nativeSettings.put("max_layer_height", "0");
        require(LayerHeights.least(config) == 0.12f && LayerHeights.most(config) == 0.6f, "0 says nothing");
        // And what is chosen there is still there after a restart.
        MemoryPreferences phone = new MemoryPreferences();
        config.layerHeight = 0.55f;
        config.firstLayerHeight = 0.05f;
        config.innerWallSpeed = 0.5f;
        new ProjectStore(phone).saveRecipe(config);
        Slicer.Config back = new Slicer.Config();
        new ProjectStore(phone).restoreRecipe(back);
        require(back.layerHeight == 0.55f && back.firstLayerHeight == 0.05f && back.innerWallSpeed == 0.5f, back.layerHeight + " " + back.firstLayerHeight + " " + back.innerWallSpeed);
    }

    static void aPatternTheScreenDoesNotKnowIsNotSwapped() throws Exception {
        String[][] options = {{"Monotonic", "monotoniclines", "monotonicline"}, {"Concentric", "concentric"}};
        require(FieldValues.choice(options, "monotonicline") == 0 && FieldValues.choice(options, "Concentric") == 1, "known");
        require(FieldValues.choice(options, "hilbertcurve") == -1, "unknown");
    }

    // Bed temperature

    private static byte[] project(String... settings) throws Exception {
        JSONObject json = new JSONObject().put("printer_model", "Bambu Lab A1 mini").put("printer_settings_id", "Bambu Lab A1 mini 0.4 nozzle");
        for (int index = 0; index < settings.length; index += 2) json.put(settings[index], settings[index + 1]);
        return json.toString().getBytes(StandardCharsets.UTF_8);
    }

    private static final String[][] PLATES = {{"Cool Plate", "cool_plate_temp"}, {"Engineering Plate", "eng_plate_temp"}, {"High Temp Plate", "hot_plate_temp"},
            {"Textured PEI Plate", "textured_plate_temp"}, {"Supertack Plate", "supertack_plate_temp"}, {"Textured Cool Plate", "textured_cool_plate_temp"}};

    static void theBedIsAsWarmAsItsPlateWants() throws Exception {
        ProfileCatalog.Profile base = bundled("a1-mini-0.4-pla-basic.json");
        for (int plate = 0; plate < PLATES.length; plate++) {
            ArrayList<String> settings = new ArrayList<>(Arrays.asList("curr_bed_type", PLATES[plate][0]));
            for (int index = 0; index < PLATES.length; index++) {
                Collections.addAll(settings, PLATES[index][1], Integer.toString(30 + index * 5));
                Collections.addAll(settings, PLATES[index][1] + "_initial_layer", Integer.toString(32 + index * 5));
            }
            ProfileCatalog.Profile imported = ProfileCatalog.importBambu(base, new byte[][]{project(settings.toArray(new String[0]))});
            require(imported.bedTemperature == 30 + plate * 5 && imported.firstLayerBedTemperature == 32 + plate * 5,
                    PLATES[plate][0] + " at " + imported.bedTemperature + ", first layer " + imported.firstLayerBedTemperature);
            Slicer.Config config = new Slicer.Config();
            imported.applyTo(config);
            require(config.bedTemperature == BuildPlate.temperature(config.nativeSettings, PLATES[plate][0], false, -1f), "the screen and the file differ");
            // A profile stored by an earlier version holds the hot plate's value.
            JSONObject stored = new JSONObject(new String(ProfileCatalog.serialize(imported), StandardCharsets.UTF_8));
            stored.getJSONObject("filament").put("bed_temperature_c", 60).put("first_layer_bed_temperature_c", 60);
            Slicer.Config again = new Slicer.Config();
            ProfileCatalog.load(new ByteArrayInputStream(stored.toString().getBytes(StandardCharsets.UTF_8))).applyTo(again);
            require(again.bedTemperature == config.bedTemperature && again.firstLayerBedTemperature == config.firstLayerBedTemperature, "a stored profile");
        }
        require("supertack_plate_temp".equals(BuildPlate.key("Cool Plate SuperTack", false)), "SuperTack");
    }

    /** No plate loses its temperature without a word: a name that nobody here knows is told. */
    static void aPlateNobodyKnowsIsTold() throws Exception {
        ProfileCatalog.Profile base = bundled("a1-mini-0.4-pla-basic.json");
        for (String[] plate : PLATES) require(!notes(base, plate[0]).contains("does not know the plate"), plate[0]);
        require(!notes(base, "Default Plate").contains("does not know"), "the plate of the printer itself");
        String said = notes(base, "Epoxy Resin Plate");
        require(said.contains("does not know the plate “Epoxy Resin Plate”"), said);
    }

    private static String notes(ProfileCatalog.Profile base, String plate) throws Exception {
        return "" + ProfileCatalog.importPresets(base, new byte[][]{project("curr_bed_type", plate)}, BundledPresets.NONE).notes;
    }

    static void aChosenTemperatureStaysWithItsPlate() throws Exception {
        Map<String, String> settings = new LinkedHashMap<>();
        BuildPlate.keep(settings, "Hot Plate", false, 62f);
        require(settings.isEmpty(), "a recipe without plates gained one");
        settings.put("curr_bed_type", "Cool Plate"); settings.put("cool_plate_temp", "35,35"); settings.put("hot_plate_temp", "60");
        BuildPlate.keep(settings, "Cool Plate", false, 35f);
        require("35,35".equals(settings.get("cool_plate_temp")), "untouched");
        BuildPlate.keep(settings, "Cool Plate", false, 40f);
        require("40,40".equals(settings.get("cool_plate_temp")) && "60".equals(settings.get("hot_plate_temp")), "" + settings);
        // A plate nobody gave a temperature is left without one: the number shown there was another plate's.
        BuildPlate.change(settings, "Cool Plate", 40f, 40f, "Textured PEI Plate");
        BuildPlate.change(settings, "Textured PEI Plate", 60f, 60f, "Cool Plate");
        require(!settings.containsKey("textured_plate_temp") && "40,40".equals(settings.get("cool_plate_temp")), "" + settings);
    }

    /** A plate that a recipe has no temperature for may not be heated to that of another one without a word. */
    static void aPlateWithoutATemperatureIsAskedAbout() throws Exception {
        int asked = 0, unfit = 0;
        for (File file : new File("app/src/main/assets/profiles").listFiles()) {
            ProfileCatalog.Profile profile = bundled(file.getName());
            for (String[] plate : PLATES) {
                Slicer.Config config = new Slicer.Config();
                profile.applyTo(config);
                float hot = config.bedTemperature;
                boolean known = config.nativeSettings.containsKey(plate[1]) || plate[1].startsWith("hot");
                String shown = BuildPlate.shown(config.nativeSettings, plate[0], false, BuildPlate.DEFAULT, hot);
                require(shown.isEmpty() != known, file.getName() + " on the " + plate[0] + " shows " + shown);
                BuildPlate.change(config.nativeSettings, BuildPlate.DEFAULT, hot, config.firstLayerBedTemperature, plate[0]);
                String warnings = "" + PreparationValidator.validate(AppFilesCheck.box20(), config, profile).warnings;
                require(warnings.contains("no bed temperature for the " + plate[0]) != known, file.getName() + " on the " + plate[0] + ": " + warnings);
                boolean cold = known && BuildPlate.own(config.nativeSettings, plate[0], false) == 0f;
                BuildPlate.use(config, plate[0]);
                String trouble = BuildPlate.trouble(config.nativeSettings);
                require(cold ? trouble.startsWith("Not for this plate.") && trouble.contains(plate[0]) : known == (trouble == null), file.getName() + ": " + trouble);
                if (cold) {
                    unfit++;
                    warnings = "" + PreparationValidator.validate(AppFilesCheck.box20(), config, profile).warnings;
                    require(warnings.contains("is not made for it"), warnings);
                }
                if (known) continue;
                asked++;
                require(BuildPlate.ask(plate[0]).contains(plate[0]), BuildPlate.ask(plate[0]));
                config.bedTemperature = 37f; config.firstLayerBedTemperature = 38f;
                BuildPlate.keep(config.nativeSettings, plate[0], false, 37f);
                BuildPlate.keep(config.nativeSettings, plate[0], true, 38f);
                warnings = "" + PreparationValidator.validate(AppFilesCheck.box20(), config, profile).warnings;
                require(!warnings.contains("no bed temperature"), warnings);
                require(AppFilesCheck.slice(AppFilesCheck.box20(), config).gcode.contains("M190 S38\n"), "the typed one is used");
                require(BuildPlate.shown(config.nativeSettings, BuildPlate.DEFAULT, false, plate[0], 37f).equals(FieldValues.text(hot, 3)), "and the hot plate keeps its own");
            }
        }
        require(asked >= 12 && unfit >= 10, "plates asked about: " + asked + ", plates that are not for a filament: " + unfit);
    }

    /** Every plate is heated to what the maker's preset has for it, and the A1 printers start on the one they come with. */
    static void everyPlateHasItsOwnTemperature() throws Exception {
        ProfileCatalog.Profile pla = bundled("a1-mini-0.4-pla-basic.json");
        Object[][] wanted = {{"Cool Plate", 35f}, {"Engineering Plate", 0f}, {"High Temp Plate", 60f}, {"Textured PEI Plate", 65f}, {"Supertack Plate", 45f}};
        for (Object[] plate : wanted) {
            Slicer.Config config = new Slicer.Config();
            pla.applyTo(config);
            BuildPlate.use(config, (String) plate[0]);
            require(config.bedTemperature == (Float) plate[1] && config.firstLayerBedTemperature == (Float) plate[1], plate[0] + ": " + config.bedTemperature);
        }
        for (Object[] start : new Object[][]{{"a1-mini-0.4-pla-basic.json", "Textured PEI Plate", 65f}, {"a1-0.4-tpu-95a.json", "Textured PEI Plate", 45f}, {"p1s-0.4-pla-basic.json", null, 55f}}) {
            Slicer.Config config = new Slicer.Config();
            bundled((String) start[0]).startIn(config);
            require(java.util.Objects.equals(config.nativeSettings.get("curr_bed_type"), start[1]) && config.bedTemperature == (Float) start[2], start[0] + " starts at " + config.bedTemperature);
        }
        // The profile as it was saved on that plate is still the one of the app, and no stranger.
        ProfileCatalog.Imported back = ProfileCatalog.importPresets(pla, new byte[][]{ProfileCatalog.serialize(pla.onItsPlate())}, BundledPresets.load(ASSETS));
        require(!ProfileCatalog.isImported(back.profile), "the profile of the app came back as " + back.profile.id);
    }

    /** A preset for one thing leaves the rest as the person set it, and what it does replace is named. */
    static void aPresetIsPutOverTheRecipeInUse() throws Exception {
        BundledPresets catalogue = BundledPresets.load(ASSETS);
        ProfileCatalog.Profile pla = bundled("a1-mini-0.4-pla-basic.json");
        Slicer.Config mine = new Slicer.Config(), next = new Slicer.Config();
        pla.startIn(mine);
        require(RecipeChange.gone(pla, mine, mine).isEmpty(), "nobody set anything");
        mine.layerHeight = 0.12f; mine.infill = 0.4f; mine.perimeters = 5; mine.supports = true; mine.nativeSettings.put("support_material_contact_distance", "0.25");
        ProfileCatalog.Imported filament = ProfileCatalog.importPresets(pla.with(mine), new byte[][]{preset("filament", "My PETG", "inherits", "Bambu PETG HF @BBL A1M", "nozzle_temperature", "245")}, catalogue);
        filament.profile.applyTo(next);
        require(next.layerHeight == 0.12f && Math.abs(next.infill - 0.4f) < 0.0001f && next.perimeters == 5 && next.supports && "0.25".equals(next.nativeSettings.get("support_material_contact_distance")), "the print settings went");
        require("Textured PEI Plate".equals(next.nativeSettings.get("curr_bed_type")) && next.nozzleTemperature == 245f, "the plate " + next.nativeSettings.get("curr_bed_type"));
        require(RecipeChange.gone(pla, mine, next).isEmpty(), "" + RecipeChange.gone(pla, mine, next));
        // The other way round.
        pla.startIn(mine);
        mine.nozzleTemperature = mine.firstLayerNozzleTemperature = 250f; mine.extrusionMultiplier = 0.93f; mine.supports = true; mine.infill = 0.4f;
        mine.bedTemperature = mine.firstLayerBedTemperature = 72f;
        BuildPlate.keep(mine.nativeSettings, "Textured PEI Plate", false, 72f); BuildPlate.keep(mine.nativeSettings, "Textured PEI Plate", true, 72f);
        ProfileCatalog.importPresets(pla.with(mine), new byte[][]{preset("process", "Strong", "inherits", "0.20mm Standard @BBL A1M", "wall_loops", "4")}, catalogue).profile.applyTo(next);
        require(next.nozzleTemperature == 250f && next.bedTemperature == 72f && next.extrusionMultiplier == 0.93f && next.perimeters == 4, "the filament went: " + next.nozzleTemperature + "/" + next.bedTemperature);
        List<String> gone = RecipeChange.gone(pla, mine, next);
        require(gone.equals(Arrays.asList("infill", "supports")), "what goes is named: " + gone);
        // A filament that has a temperature for one plate takes none of another filament's for the rest.
        pla.startIn(mine);
        ProfileCatalog.importPresets(pla.with(mine), new byte[][]{preset("filament", "My ABS", "filament_type", "ABS", "hot_plate_temp", "90")}, catalogue).profile.applyTo(next);
        require(BuildPlate.borrowed(next.nativeSettings) && !next.nativeSettings.containsKey("textured_plate_temp"), "ABS at the temperature of PLA: " + next.bedTemperature);
    }

    static void aSavedProfileHoldsTheRecipeInUse() throws Exception {
        ProfileCatalog.Profile pla = bundled("a1-mini-0.4-pla-basic.json");
        Slicer.Config mine = new Slicer.Config(), back = new Slicer.Config();
        pla.startIn(mine);
        mine.infill = 0.4f; mine.supports = true; mine.nozzleTemperature = 228f;
        ProfileCatalog.load(new ByteArrayInputStream(ProfileCatalog.serialize(pla.with(mine)))).applyTo(back);
        require(SliceRestore.sameConfig(mine, back), "infill " + back.infill + ", nozzle " + back.nozzleTemperature);
        pla.applyTo(mine);
        require(pla.with(mine) == pla, "an untouched profile stays itself");
    }

    static void theFilamentIsTheOneTheProjectUsed() throws Exception {
        ProfileCatalog.Profile imported = ProfileCatalog.importBambu(bundled("a1-mini-0.4-pla-basic.json"), new byte[][]{project(
                "filament_settings_id", "Workshop PETG", "default_filament_profile", "Bambu PLA Basic @BBL A1M", "filament_type", "PETG",
                "print_settings_id", "0.28mm Draft", "default_print_profile", "0.20mm Standard @BBL A1M")});
        require("Workshop PETG".equals(imported.filamentName) && "PETG".equals(imported.material), imported.filamentName);
        require(imported.name.contains("0.28mm Draft") && !imported.name.contains("PLA Basic"), imported.name);
        imported = ProfileCatalog.importBambu(bundled("a1-mini-0.4-pla-basic.json"), new byte[][]{project(
                "print_settings_id", "project_settings", "default_print_profile", "0.20mm Standard @BBL A1M")});
        require(imported.name.contains("0.20mm Standard"), imported.name);
    }

    // One preset at a time

    private static byte[] preset(String type, String name, String... settings) throws Exception {
        JSONObject json = new JSONObject().put("type", type).put("name", name);
        for (int index = 0; index < settings.length; index += 2) json.put(settings[index], settings[index + 1]);
        return json.toString().getBytes(StandardCharsets.UTF_8);
    }

    private static double[] limits(ProfileCatalog.Profile profile) throws Exception {
        Slicer.Config config = new Slicer.Config();
        profile.applyTo(config);
        config.supports = false;
        config.nozzleTemperature = config.firstLayerNozzleTemperature = 230f;
        config.bedTemperature = config.firstLayerBedTemperature = 60f;
        double[] found = {Double.NaN, Double.NaN};
        for (int heater = 0; heater < 2; heater++) for (int degrees = 60; degrees <= 360 && Double.isNaN(found[heater]); degrees += 10) {
            Slicer.Config tried = config.copy();
            if (heater == 0) tried.bedTemperature = tried.firstLayerBedTemperature = degrees;
            else tried.nozzleTemperature = tried.firstLayerNozzleTemperature = Math.max(200, degrees);
            ArrayList<String> errors = new ArrayList<>();
            HeatReview.add(tried, profile, errors, new ArrayList<>());
            if (!errors.isEmpty()) found[heater] = degrees - 10;
        }
        return found;
    }

    static void aFilamentOrProcessLeavesThePrinterAsItIs() throws Exception {
        for (String name : new String[]{"a1-mini-0.4-pla-basic.json", "a1-0.4-pla-basic.json", "p1s-0.4-pla-basic.json"}) {
            ProfileCatalog.Profile printer = bundled(name);
            double[] own = limits(printer);
            String[] called = printer.name.split(" · ");
            byte[][][] choices = {{preset("filament", "My ABS @BBL H2D", "filament_type", "ABS", "hot_plate_temp", "100")},
                    {preset("process", "Strong 0.2 for X1E", "wall_loops", "4")}, {preset("filament", "PETG @BBL A1M", "printer_model", "Bambu Lab X1E")},
                    {preset("process", "Mine", "printable_height", "900"), preset("filament", "a1 mini pla")}};
            for (byte[][] files : choices) {
                ProfileCatalog.Profile imported = ProfileCatalog.importBambu(printer, files);
                String where = name + ": " + imported.name;
                require(imported.name.startsWith(called[0] + " · "), where);
                require(imported.printerId.equals(printer.printerId) && imported.buildZ == printer.buildZ, where + " is for " + imported.printerId);
                java.util.Set<String> kept = new java.util.HashSet<>(printer.nativeSettings.keySet());
                // The temperatures of the filament before are not those of this one.
                if (files == choices[0]) kept.removeIf(key -> key.contains("_plate_temp") && !key.equals("hot_plate_temp"));
                require(imported.nativeSettings.keySet().containsAll(kept), where + " has " + imported.nativeSettings.size() + " settings");
                require(imported.nativeSettings.get("printer_model").equals(printer.nativeSettings.get("printer_model")), where);
                require(Arrays.equals(limits(imported), own), where + " allows " + Arrays.toString(limits(imported)) + ", not " + Arrays.toString(own));
            }
            // One after the other, and the way back from the phone's own store.
            ProfileCatalog.Profile both = ProfileCatalog.importBambu(ProfileCatalog.importBambu(printer, choices[0]), choices[1]);
            both = ProfileCatalog.load(new ByteArrayInputStream(ProfileCatalog.serialize(both)));
            require(both.name.equals(called[0] + " · Strong 0.2 for X1E · My ABS @BBL H2D"), both.name);
            require(both.perimeters == 4 && "ABS".equals(both.material) && Arrays.equals(limits(both), own), both.name);
        }
    }

    static void anotherPrinterBringsItsOwnLimits() throws Exception {
        ProfileCatalog.Profile mini = bundled("a1-mini-0.4-pla-basic.json");
        BundledPresets catalogue = BundledPresets.load(ASSETS);
        ProfileCatalog.Profile garage = ProfileCatalog.importPresets(mini, new byte[][]{preset("machine", "Garage", "inherits", "Bambu Lab P1S 0.4 nozzle")}, catalogue).profile;
        require(garage.name.startsWith("Garage · ") && limits(garage)[0] == 100d && garage.printerId.endsWith("bambu-lab-p1s"), garage.name + " " + garage.printerId);
        Map<String, String> p1s = bundled("p1s-0.4-petg-hf.json").nativeSettings;
        for (Map.Entry<String, String> setting : garage.nativeSettings.entrySet())
            require(setting.getValue().equals((BundledPresets.FILAMENT.equals(BundledPresets.section(setting.getKey())) ? mini.nativeSettings : p1s).get(setting.getKey())),
                    "neither a setting of the P1S nor of the filament that stays: " + setting);
        ProfileCatalog.Profile desk = ProfileCatalog.importPresets(mini, new byte[][]{preset("machine", "Desk", "inherits", "Bambu Lab A1 mini 0.4 nozzle")}, catalogue).profile;
        require(limits(desk)[0] == 80d && desk.nativeSettings.size() >= mini.nativeSettings.size(), desk.name);
        // Some files leave the maker out of the model. It is the same printer.
        ProfileCatalog.Profile plain = ProfileCatalog.importBambu(mini, new byte[][]{preset("machine", "Shelf", "printer_model", "A1 mini")});
        require(plain.nativeSettings.size() >= mini.nativeSettings.size(), "an A1 mini by its short name: " + plain.nativeSettings.size());
        // The other way round: an A1 mini gets nothing of the P1S that was chosen before.
        ProfileCatalog.Profile back = ProfileCatalog.importBambu(bundled("p1s-0.4-pla-basic.json"), new byte[][]{project("curr_bed_type", "Cool Plate")});
        require(limits(back)[0] == 80d && back.nativeSettings.size() < 5, back.name + " " + back.nativeSettings.size());
        require(limits(ProfileCatalog.importBambu(mini, new byte[][]{preset("machine", "Big", "printer_model", "Bambu Lab H2D")}))[1] == 350d, "H2D");
    }

    static void aLongProfileNameStillFitsTheRecipe() throws Exception {
        String longest = String.join("", Collections.nCopies(40, "name"));
        ProfileCatalog.Profile imported = ProfileCatalog.importBambu(bundled("a1-mini-0.4-pla-basic.json"), new byte[][]{
                preset("machine", "P" + longest, "printer_model", "Bambu Lab A1 mini"), preset("process", "Q" + longest), preset("filament", "F" + longest,
                "filament_type", "PLA" + longest)});
        require(imported.name.length() <= 150 && imported.name.matches("P.+ · Q.+ · F.+"), imported.name);
        JSONObject foreign = ProfileCatalog.encode(bundled("a1-mini-0.4-pla-basic.json")).put("name", "Line\none " + longest);
        for (ProfileCatalog.Profile profile : new ProfileCatalog.Profile[]{imported, ProfileCatalog.decodeForeign(foreign)}) {
            Slicer.Config config = new Slicer.Config();
            profile.applyTo(config);
            Slicer.Config read = BatchSliceRequestStore.parseConfig(BatchSliceRequestStore.encodeConfig(config));
            require(SliceRestore.sameConfig(read, config) && read.printer.equals(profile.name), read.printer);
        }
    }

    // A file's own recipe

    static void openingAFileSaysWhatItBrings() throws Exception {
        ProfileCatalog.Profile theirs = bundled("p1s-0.4-pla-basic.json");
        require(new ImportReview(null, null, new ArrayList<>()).isEmpty(), "a plain model has nothing to say");
        ImportReview both = new ImportReview(theirs, null, Arrays.asList("Hole (a cut-out)"));
        String text = both.message("My A1 mini");
        require(!both.isEmpty() && text.contains(theirs.name) && text.contains("My A1 mini") && text.contains("Hole (a cut-out)"), text);
        ImportReview left = both.withoutProfile();
        require(!left.isEmpty() && !left.message("mine").contains(theirs.name) && !left.title().equals(both.title()), left.title());
        String problem = new ImportReview(null, "fan speed", new ArrayList<>()).message("mine");
        require(problem.contains("fan speed") && problem.contains("yours stay"), problem);
    }

    // The printer of a project

    private static ProjectArchive.ImportedProject savedWith(ProfileCatalog.Profile profile, Slicer.Config config) throws Exception {
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        plates.add(AppFilesCheck.plate(0, new ArrayList<>(), false, AppFilesCheck.modelFile("box.stl", 20f)));
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        ProjectArchive.write(bytes, 0, plates, config, AppFilesCheck.files(), null, null, null, profile);
        return ProjectArchive.read(new ByteArrayInputStream(bytes.toByteArray()), new File(AppFilesCheck.folder, "opened"));
    }

    /** What the app does on its next start: the stored profile first, then the recipe over it. */
    private static Slicer.Config restarted(ProfileCatalog.Profile profile, Slicer.Config recipe) throws Exception {
        ProjectStore store = new ProjectStore(new MemoryPreferences());
        store.saveRecipe(recipe);
        Slicer.Config config = new Slicer.Config();
        ProfileCatalog.load(new ByteArrayInputStream(ProfileCatalog.serialize(profile))).applyTo(config);
        store.restoreRecipe(config);
        return config;
    }

    static void aProjectBringsItsPrinter() throws Exception {
        ProfileCatalog.Profile p1s = bundled("p1s-0.4-petg-hf.json");
        Slicer.Config recipe = new Slicer.Config();
        p1s.applyTo(recipe);
        recipe.perimeters = 5;
        for (ProfileCatalog.Profile saved : new ProfileCatalog.Profile[]{p1s, null}) {
            ProjectArchive.ImportedProject opened = savedWith(saved, recipe);
            require((opened.profile == null) == (saved == null), "the archive's profile");
            ProfileCatalog.Profile profile = ProfileCatalog.forProject(ASSETS, opened.profile, opened.config);
            require(profile.id.equals(p1s.id) && !ProfileCatalog.isImported(profile), "opened as " + profile.id);
            Slicer.Config after = restarted(profile, opened.config);
            require(after.bedX == 256f && after.bedZ == p1s.buildZ && after.printer.equals(p1s.name) && after.filament.equals("PETG") && after.perimeters == 5,
                    after.printer + " " + after.bedX);
        }
    }

    static void aProjectFromAPrinterTheAppDoesNotKnowKeepsItsBed() throws Exception {
        Slicer.Config recipe = new Slicer.Config();
        recipe.printer = "Workshop 300"; recipe.bedX = 300f; recipe.bedY = 310f; recipe.bedZ = 320f; recipe.nozzle = 0.6f;
        recipe.nativeSettings.clear();
        ProfileCatalog.Profile profile = ProfileCatalog.forProject(ASSETS, null, savedWith(null, recipe).config);
        require(ProfileCatalog.isImported(profile) && !profile.verified, profile.id);
        Slicer.Config after = restarted(profile, recipe);
        require(after.bedX == 300f && after.bedY == 310f && after.bedZ == 320f && after.nozzle == 0.6f && after.printer.equals("Workshop 300"), after.printer);
    }

    static void aProfileFromAFileCannotCallItselfChecked() throws Exception {
        JSONObject encoded = ProfileCatalog.encode(bundled("a1-mini-0.4-pla-basic.json")).put("id", "bambu.imported.stranger").put("verified", true);
        ProfileCatalog.Profile stranger = ProfileCatalog.load(new ByteArrayInputStream(encoded.toString().getBytes(StandardCharsets.UTF_8)));
        require(stranger.verified, "the test needs a profile that says it is checked");
        ProjectArchive.ImportedProject opened = savedWith(stranger, new Slicer.Config());
        require(!opened.profile.verified && !ProfileCatalog.forProject(ASSETS, opened.profile, opened.config).verified, "taken at its word");
    }

    static void thePreviousProjectKeepsItsPrinter() throws Exception {
        PlateStore plates = new PlateStore(new MemoryPreferences());
        ModelHistoryStore history = new ModelHistoryStore(new MemoryPreferences());
        plates.save(AppFilesCheck.plate(0, new ArrayList<>(), false, AppFilesCheck.modelFile("box.stl", 20f)));
        ProfileCatalog.Profile p1s = bundled("p1s-0.4-pla-basic.json");
        Slicer.Config recipe = new Slicer.Config();
        p1s.applyTo(recipe);
        PreviousProject previous = new PreviousProject(new MemoryPreferences());
        previous.keep("P1S job", plates, history, new PlateRecipes(new PlateRecipes.Recipe(recipe, p1s)), null);
        ProjectArchive.ImportedProject back = previous.load();
        require(ProfileCatalog.forProject(ASSETS, back.profile, back.config).id.equals(p1s.id), "another printer came back");
        previous.keep("No profile", plates, history, PlateRecipes.one(recipe), null);
        require(previous.load().profile == null, "a profile left over");
    }

    // Plates that do not arrive

    private static MeshModel.PartTransform moved(float x) { return new MeshModel.PartTransform(1f, 0f, 0f, 0f, x, 0f); }

    static void aPlateThatDoesNotArriveLeavesTheOpenOneOpen() throws Exception {
        PlateStore plates = new PlateStore(new MemoryPreferences());
        ProjectStore project = new ProjectStore(new MemoryPreferences());
        ModelHistoryStore history = new ModelHistoryStore(new MemoryPreferences());
        File file = AppFilesCheck.modelFile("box.stl", 20f), other = AppFilesCheck.modelFile("other.stl", 30f);
        PlateStore.Plate first = AppFilesCheck.plate(0, new ArrayList<>(Arrays.asList(moved(7f))), false, file);
        PlateStore.Plate second = AppFilesCheck.plate(1, new ArrayList<>(), true, other);
        plates.save(first); plates.save(second); plates.setActiveIndex(0);
        PlateChange change = new PlateChange(plates, project, history);
        change.begin(first, second);
        require(change.underWay() && plates.activeIndex() == 1 && project.savedGeometryRepair(), "the other plate is on its way");
        require(change.goBack().index == 0 && !change.underWay(), "the first plate is open and may be saved again");
        require(plates.activeIndex() == 0 && !project.savedGeometryRepair(), "stores");
        require(project.savedProject().uris.equals(first.uris) && project.savedPartTransforms(1).get(0).offsetX == 7f, "the checkpoint");
        require(change.goBack() == null, "there is nothing more to go back to");
        change.begin(first, second);
        change.arrived();
        require(!change.underWay() && change.goBack() == null && plates.activeIndex() == 1, "arrived");
        // Coming from an empty plate.
        change.begin(PlateStore.Plate.empty(2), first);
        require(change.goBack().uris.isEmpty() && project.savedProject() == null && plates.activeIndex() == 2, "an empty plate");
        // On a first start there is nothing on screen, so the saved plate stays protected until something arrives.
        change.begin(first);
        require(change.goBack() == null && change.underWay(), "a first start");
    }

    static void anUndoThatDoesNotArriveIsNotUndone() throws Exception {
        PlateStore plates = new PlateStore(new MemoryPreferences());
        ModelHistoryStore history = new ModelHistoryStore(new MemoryPreferences());
        File file = AppFilesCheck.modelFile("box.stl", 20f);
        PlateStore.Plate before = AppFilesCheck.plate(0, new ArrayList<>(), false, file);
        PlateStore.Plate after = AppFilesCheck.plate(0, new ArrayList<>(Arrays.asList(moved(5f))), false, file);
        history.resetDocument(0, before, "Opened"); history.append(0, after, "Moved a part"); plates.save(after);
        PlateChange change = new PlateChange(plates, new ProjectStore(new MemoryPreferences()), history);
        PlateStore.Plate target = history.undo(0);
        plates.save(target);
        change.begin(after, target, -1);
        change.goBack();
        require(history.canUndo(0) && !history.canRedo(0), "the undo step is still there");
        require(plates.plateAt(0).partTransforms.size() == 1, "the edit is still there");
        target = history.undo(0); change.begin(after, target, -1); change.arrived(); plates.save(target);
        PlateStore.Plate redone = history.redo(0);
        change.begin(target, redone, 1);
        change.goBack();
        require(history.canRedo(0) && !history.canUndo(0), "a redo likewise");
    }

    // The screen

    static void theModelKeepsRoomOnEveryScreen() throws Exception {
        // Width and height of common phones and tablets, upright and sideways, less the system bars.
        int[][] screens = {{324, 556}, {375, 760}, {412, 850}, {568, 300}, {640, 320}, {760, 340}, {880, 390}, {800, 1200}, {1240, 740}, {380, 380}, {560, 560}};
        for (int[] screen : screens) {
            ScreenLayout layout = ScreenLayout.of(screen[0], screen[1], 0);
            String name = screen[0] + " x " + screen[1];
            if (layout.beside) {
                require(screen[0] > screen[1] && screen[0] - layout.columnWidth - 12 >= 200 && layout.columnWidth >= 240, name + ": the view beside the column");
                require(screen[1] - 116 >= 56 + 76, name + ": rows above the bar");
            } else if (screen[1] >= 400) {
                require(layout.rowsHeight >= 56, name + ": the rows can be reached");
                if (screen[1] >= 540) require(screen[1] - 108 - layout.barHeight - layout.rowsHeight >= 200, name + ": the view above the rows");
            }
        }
        require(ScreenLayout.of(760, 340, 0).beside && !ScreenLayout.of(412, 850, 0).beside && !ScreenLayout.of(1240, 740, 0).beside, "which is which");
        require(ScreenLayout.of(412, 850, 178).rowsHeight == ScreenLayout.of(412, 850, 0).rowsHeight - 90, "rows above that grew with the letters");
        require(ScreenLayout.of(284, 420, 0).tight && !ScreenLayout.of(284, 540, 0).tight, "the status line scrolls on the lowest screens");
        // Half a screen: the bar becomes one row, and where even that is too little the rows go and the view stays.
        for (int[] half : new int[][]{{328, 268}, {379, 328}, {379, 278}, {400, 380}}) {
            ScreenLayout layout = ScreenLayout.of(half[0], half[1], 0);
            int left = half[1] - ScreenLayout.HEADER - layout.barHeight - 20 - layout.rowsHeight;
            require(layout.barHeight == ScreenLayout.FLAT_BAR && left >= ScreenLayout.LEAST_VIEW, half[0] + " x " + half[1] + ": " + left + " for the view");
        }
    }

    // Long results

    static void textAndNumbersReadTheSameAsBefore() throws Exception {
        java.util.Random random = new java.util.Random(7);
        for (int run = 0; run < 200_000; run++) {
            float value = (float) ((random.nextDouble() - 0.3) * Math.pow(10, random.nextInt(6) - 1));
            for (int decimals : new int[]{2, 3, 5}) {
                String text = DecimalText.append(new StringBuilder(), value, decimals).toString();
                require(Math.abs(Double.parseDouble(text) - value) <= 0.50001 * Math.pow(10, -decimals)
                        && text.length() - text.indexOf('.') - 1 == decimals, value + " became " + text);
            }
        }
        require(JobFailure.reason(new OutOfMemoryError()).equals(JobFailure.NO_MEMORY) && !JobFailure.reason(new IOException()).isEmpty(), "reasons");
    }
}
