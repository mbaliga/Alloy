package com.mbaliga.alloy;

import android.content.res.AssetManager;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONException;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Loads versioned printer/process/filament data without embedding presets in UI code. */
public final class ProfileCatalog {
    private static final String DEFAULT_ASSET = "profiles/a1-mini-0.4-pla-basic.json";
    private static final String[] INITIAL_ASSETS = {
            DEFAULT_ASSET, "profiles/a1-0.4-pla-basic.json", "profiles/p1s-0.4-pla-basic.json"
    };
    private static final String[] A1_MINI_MATERIAL_ASSETS = {
            DEFAULT_ASSET,
            "profiles/a1-mini-0.4-petg-basic.json",
            "profiles/a1-mini-0.4-petg-hf.json",
            "profiles/a1-mini-0.4-petg-translucent.json",
            "profiles/a1-mini-0.4-tpu-95a-hf.json",
            "profiles/a1-mini-0.4-pva.json"
    };
    private static final String[] A1_MATERIAL_ASSETS = {
            INITIAL_ASSETS[1], "profiles/a1-0.4-petg-basic.json", "profiles/a1-0.4-tpu-95a.json"
    };
    private static final String[] P1S_MATERIAL_ASSETS = {
            INITIAL_ASSETS[2], "profiles/p1s-0.4-petg-hf.json", "profiles/p1s-0.4-tpu-95a-hf.json"
    };
    private static final int MAX_PROFILE_BYTES = 256 * 1024;
    /** The longest name a recipe may hold; SliceRequestStore and BatchSliceRequestStore refuse a longer one. */
    private static final int MAX_NAME = 150;

    private ProfileCatalog() { }

    /** Every bundled profile, those of one printer together. */
    static List<String> assetNames() {
        ArrayList<String> names = new ArrayList<>();
        for (String[] group : new String[][]{A1_MINI_MATERIAL_ASSETS, A1_MATERIAL_ASSETS, P1S_MATERIAL_ASSETS}) Collections.addAll(names, group);
        return names;
    }

    public static Profile loadDefault(AssetManager assets) throws IOException {
        return loadAsset(assets, DEFAULT_ASSET);
    }

    /**
     * The initial planning scope is intentionally finite and source-labelled:
     * A1 mini, A1 and P1S at their supplied 0.4 mm / PLA Basic starting
     * recipes. These profiles support fitting, arrangement and inspection;
     * their unverified state prevents them from qualifying a physical send.
     */
    public static List<Profile> loadInitial(AssetManager assets) throws IOException {
        ArrayList<Profile> profiles = new ArrayList<>();
        for (String asset : INITIAL_ASSETS) profiles.add(loadAsset(assets, asset));
        if (profiles.size() != 3
                || !"bambu.a1-mini".equals(profiles.get(0).printerId)
                || !"bambu.a1".equals(profiles.get(1).printerId)
                || !"bambu.p1s".equals(profiles.get(2).printerId))
            throw new IOException("Initial planning profiles must contain A1 mini, A1 and P1S in order");
        return Collections.unmodifiableList(profiles);
    }

    public static Profile loadInitialByPrinterId(AssetManager assets, String printerId) throws IOException {
        String requested = printerId == null ? "" : printerId.trim();
        for (Profile profile : loadInitial(assets)) if (profile.printerId.equals(requested)) return profile;
        return loadDefault(assets);
    }

    /** Load a persisted planning profile from the bundled, source-backed catalog. */
    public static Profile loadPlanningById(AssetManager assets, String profileId) throws IOException {
        String requested = profileId == null ? "" : profileId.trim();
        if (requested.isEmpty()) return loadDefault(assets);
        for (String asset : INITIAL_ASSETS) {
            Profile profile = loadAsset(assets, asset);
            if (requested.equals(profile.id)) return profile;
        }
        for (String[] group : new String[][]{A1_MINI_MATERIAL_ASSETS, A1_MATERIAL_ASSETS, P1S_MATERIAL_ASSETS}) {
            for (String asset : group) {
                Profile profile = loadAsset(assets, asset);
                if (requested.equals(profile.id)) return profile;
            }
        }
        return loadDefault(assets);
    }

    /** Retained compatibility entry point for A1 Mini 0.4 mm material recipes. */
    public static List<Profile> loadA1MiniMaterialProfiles(AssetManager assets) throws IOException {
        return loadMaterialProfiles(assets, "bambu.a1-mini");
    }

    /** Source-backed planning recipes for a selected printer; never send-qualified. */
    public static List<Profile> loadMaterialProfiles(AssetManager assets, String printerId) throws IOException {
        String[] selectedAssets;
        int expectedCount;
        if ("bambu.a1-mini".equals(printerId)) {
            selectedAssets = A1_MINI_MATERIAL_ASSETS;
            expectedCount = 6;
        } else if ("bambu.a1".equals(printerId)) {
            selectedAssets = A1_MATERIAL_ASSETS;
            expectedCount = 3;
        } else if ("bambu.p1s".equals(printerId)) {
            selectedAssets = P1S_MATERIAL_ASSETS;
            expectedCount = 3;
        } else {
            throw new IOException("No bundled material recipes for this printer");
        }
        ArrayList<Profile> profiles = new ArrayList<>();
        for (String asset : selectedAssets) {
            Profile profile = loadAsset(assets, asset);
            if (!printerId.equals(profile.printerId) || profile.nozzle != 0.4f
                    || profile.verified || profile.provenanceRevision.length() != 40)
                throw new IOException("Bundled material recipes must remain source-backed, planning-only 0.4 mm profiles");
            profiles.add(profile);
        }
        if (profiles.size() != expectedCount || !"PLA".equalsIgnoreCase(profiles.get(0).material)
                || ("bambu.a1-mini".equals(printerId)
                && (!"PETG".equalsIgnoreCase(profiles.get(1).material)
                || !"PETG".equalsIgnoreCase(profiles.get(2).material)
                || !"PETG".equalsIgnoreCase(profiles.get(3).material)
                || !"TPU".equalsIgnoreCase(profiles.get(4).material)
                || !"PVA".equalsIgnoreCase(profiles.get(5).material)))
                || (("bambu.a1".equals(printerId) || "bambu.p1s".equals(printerId))
                && (!"PETG".equalsIgnoreCase(profiles.get(1).material)
                || !"TPU".equalsIgnoreCase(profiles.get(2).material))))
            throw new IOException("Bundled printer material recipe coverage is incomplete");
        return Collections.unmodifiableList(profiles);
    }

    /** The profiles of the app that were read already. They come with it, so they stay as they are for as long as it runs. */
    private static final Map<String, Profile> READ = new java.util.concurrent.ConcurrentHashMap<>();

    private static Profile loadAsset(AssetManager assets, String asset) throws IOException {
        Profile known = READ.get(asset);
        if (known != null) return known;
        try (InputStream input = assets.open(asset)) { known = load(input); }
        READ.put(asset, known);
        return known;
    }

    /** Load an Alloy-normalized profile from the app's private profile store. */
    public static Profile load(InputStream input) throws IOException {
        byte[] data = readAll(input);
        try {
            return parse(new JSONObject(new String(data, StandardCharsets.UTF_8)));
        } catch (Exception error) {
            throw new IOException("Invalid printer profile: " + error.getMessage(), error);
        }
    }

    /** Read a bounded user-selected preset before it reaches the importer. */
    public static byte[] readProfileDocument(InputStream input) throws IOException {
        if (input == null) throw new IOException("Profile document is missing");
        return readAll(input);
    }

    /** A recipe from a file, and what of it did not come from there. */
    static final class Imported {
        final Profile profile;
        /** Whole sentences: which bundled preset it builds on, and what was taken from the recipe in use. */
        final List<String> notes;
        /** The profile with what a person had set in the recipe in use, where the file leaves that alone; else the same. */
        final Profile set;
        /** The profile of the app it was saved from, or null. */
        private String saved;
        Imported(Profile profile, List<String> notes) { this(profile, notes, profile); }
        Imported(Profile profile, List<String> notes, Profile set) { this.profile = profile; this.notes = Collections.unmodifiableList(notes); this.set = set; }
    }

    /**
     * As below for a recipe in use. What a person set in it stays apart from the profile that comes out, so that the next change still knows
     * it from what the files say.
     */
    static Imported importPresets(Profile inUse, Slicer.Config recipe, byte[][] documents, BundledPresets catalogue, String... called) throws IOException {
        Imported own = importPresets(inUse.with(recipe), documents, catalogue, called);
        // Somebody's own recipe, saved from a profile of the app.
        Profile from = own.saved == null ? null : catalogue.whole(own.saved);
        if (from != null && from.printerId.equals(own.profile.printerId) && from.filamentId.equals(own.profile.filamentId) && from.name.equals(own.profile.name)
                && from.bedX == own.profile.bedX && from.bedY == own.profile.bedY && from.buildZ == own.profile.buildZ && from.nozzle == own.profile.nozzle)
            return new Imported(from, own.notes, own.profile);
        return new Imported(importPresets(inUse.onItsPlate(), documents, catalogue, called).profile, own.notes, own.profile);
    }

    /** As below, for files that hold all they build on. */
    public static Profile importBambu(Profile baseline, byte[][] documents) throws IOException {
        return importPresets(baseline, documents, BundledPresets.NONE).profile;
    }

    /**
     * Import one or more Bambu preset JSON documents without importing their
     * executable G-code templates or arbitrary settings. A preset is usually
     * a small change to another one that it names. That one has to be among
     * the documents or in the catalogue of this app; without it the import
     * stops and says which one is missing. What a preset leaves open without
     * naming another comes from the recipe in use, and the notes say what.
     * @param baseline the profile in use {@linkplain Profile#with with the recipe} a person made of it, because that recipe is what stays
     */
    static Imported importPresets(Profile baseline, byte[][] documents, BundledPresets catalogue) throws IOException {
        return importPresets(baseline, documents, catalogue, documents != null && documents.length == 1 ? "This file" : "One of the files");
    }

    /** As above; {@code called} is what a message calls a document without a name: one word for all, or one for each. */
    static Imported importPresets(Profile baseline, byte[][] documents, BundledPresets catalogue, String... called) throws IOException {
        if (baseline == null) throw new IllegalArgumentException("A baseline profile is required");
        if (documents == null || documents.length == 0 || documents.length > 32)
            throw new IOException("Choose between one and 32 files.");
        LinkedHashMap<String, Object> all = new LinkedHashMap<>();
        LinkedHashMap<String, Object> machine = new LinkedHashMap<>();
        LinkedHashMap<String, Object> process = new LinkedHashMap<>();
        LinkedHashMap<String, Object> filament = new LinkedHashMap<>();
        LinkedHashMap<String, JSONObject> presets = new LinkedHashMap<>();
        ArrayList<JSONObject> roots = new ArrayList<>();
        JSONObject projectSettings = null;
        MessageDigest digest;
        try {
            digest = MessageDigest.getInstance("SHA-1");
        } catch (Exception error) {
            throw new IOException("SHA-1 is unavailable", error);
        }
        int totalBytes = 0, at = 0;
        for (byte[] document : documents) {
            String one = called[Math.min(at++, called.length - 1)];
            if (document == null || document.length == 0 || document.length > MAX_PROFILE_BYTES)
                throw new IOException(one + " is empty or larger than 256 KB.");
            totalBytes += document.length;
            if (totalBytes > 4 * 1024 * 1024) throw new IOException("Together these files are too large. Choose fewer.");
            digest.update(document);
            JSONObject root = json(document, one);
            if (isOwn(root)) {
                if (documents.length > 1) throw new IOException(called(root, one)
                        + " is a whole Alloy profile, with a printer, print settings and a filament of its own. Open it without other files.");
                return ownProfile(root, document, catalogue);
            }
            JSONObject recipe = "project".equals(scalar(root.opt("type"))) ? root.optJSONObject(GcodePackageWriter.RECIPE) : null;
            if (recipe != null && documents.length == 1) return new Imported(ofPackage(recipe, baseline), new ArrayList<>());
            String type = presetType(root);
            // Bambu exports the effective project as Metadata/project_settings.config.
            // Unlike a preset, it names a printer, a process and filaments and contains the
            // resolved scalar values directly. Accept exactly one such document so a user can
            // share/import a project from the phone without first splitting it
            // back into machine, process and filament presets.
            if (type.isEmpty() && isProjectSettings(root)) {
                if (projectSettings != null) throw new IOException("These files hold the settings of two projects. Choose one of them.");
                projectSettings = root;
                continue;
            }
            if (!WORDS.containsKey(type)) throw new IOException(called(root, one) + " " + NOT_A_RECIPE);
            String name = scalar(root.opt("name"));
            if (name.isEmpty()) name = scalar(root.opt(SETTINGS_ID.get(type)));
            if (name.isEmpty()) throw new IOException(one + " is a " + WORDS.get(type) + " without a name.");
            try {
                root.put("type", type);
                root.put("name", name);
            } catch (JSONException impossible) {
                throw new IOException("The preset could not be read", impossible);
            }
            roots.add(root);
            if (presets.put(type + ":" + name, root) != null) throw new IOException("Two of the files are the " + WORDS.get(type) + " “" + boundedText(name, type) + "”. Choose one of them.");
        }

        // Parents first, each preset over the one it builds on.
        Map<String, BundledPresets.Preset> bases = new LinkedHashMap<>();
        ArrayList<String> notes = new ArrayList<>();
        LinkedHashMap<String, Object> resolvedMachine = resolveSelected("machine", roots, presets, catalogue, bases, notes);
        LinkedHashMap<String, Object> resolvedProcess = resolveSelected("process", roots, presets, catalogue, bases, notes);
        LinkedHashMap<String, Object> resolvedFilament = resolveSelected("filament", roots, presets, catalogue, bases, notes);
        machine.putAll(resolvedMachine);
        process.putAll(resolvedProcess);
        filament.putAll(resolvedFilament);
        // Only a machine preset or a project says which printer this is.
        for (String key : PRINTER_KEYS) { process.remove(key); filament.remove(key); }
        all.putAll(machine);
        all.putAll(process);
        all.putAll(filament);
        if (projectSettings != null) {
            // The project file is already resolved, so it is the authoritative
            // fallback for values not present in any separately selected preset.
            // Native projection remains allowlisted below; arbitrary templates,
            // scripts and metadata never cross this boundary.
            java.util.Iterator<String> keys = projectSettings.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                all.put(key, projectSettings.opt(key));
            }
        }

        String ownModel = GcodeSafetyValidator.printer(baseline.nativeSettings, baseline.name);
        String namedModel = boundedText(text(machine, all, "printer_model"), "");
        BundledPresets.Preset machineBase = bases.get("machine"), processBase = bases.get("process"), filamentBase = bases.get("filament");
        if (namedModel.length() == 0 && machineBase != null) namedModel = GcodeSafetyValidator.printer(machineBase.profile.nativeSettings, machineBase.profile.name);
        // A filament or a process on its own is for the printer that is already chosen.
        boolean ownPrinter = machine.isEmpty() && (projectSettings == null || namedModel.length() == 0);
        String printerName = ownPrinter ? GcodeSafetyValidator.printerPart(baseline.name)
                : boundedText(projectSettings == null ? scalar(machine.get("name")) : namedModel, GcodeSafetyValidator.printerPart(baseline.name));
        String printerModel = ownPrinter ? ownModel : boundedText(namedModel, printerName);
        String filamentName = projectSettings == null
                ? boundedText(scalar(filament.get("name")), baseline.filamentName)
                : boundedText(chosenPreset(filament, all, "filament_settings_id", "filament_name", "default_filament_profile"), baseline.filamentName);
        String revision = hex(digest.digest());
        String processName = projectSettings == null
                ? boundedText(scalar(process.get("name")), "")
                : boundedText(chosenPreset(process, all, "print_settings_id", "process_name", "default_print_profile"), "");
        String profileName = joinedName(printerName, processName.equals(printerName) ? "" : processName,
                filamentName.equals(printerName) ? "" : filamentName);

        boolean samePrinter = ownPrinter || modelKey(printerModel).equals(modelKey(ownModel));
        // Another printer of the catalogue comes with print settings that suit it; those in use are for the old one.
        Profile printerFrom = machineBase == null ? baseline : machineBase.profile;
        Profile processFrom = processBase != null ? processBase.profile : samePrinter ? baseline : printerFrom;
        Profile filamentFrom = filamentBase == null ? baseline : filamentBase.profile;
        boolean project = projectSettings != null;
        Values ofPrinter = new Values(machine, all, project || !machine.isEmpty() && machineBase == null);
        Values ofProcess = new Values(process, all, project || !process.isEmpty() && processBase == null);
        Values ofFilament = new Values(filament, all, project || !filament.isEmpty() && filamentBase == null);
        double[] bed = printableArea(ofPrinter, printerFrom.bedX, printerFrom.bedY);
        double nozzle = ofPrinter.number("nozzle size", printerFrom.nozzle, "nozzle_diameter", "nozzle_diameter_mm");
        double buildZ = ofPrinter.number("build height", printerFrom.buildZ, "printable_height", "build_z_mm");
        double layer = ofProcess.number("layer height", processFrom.layerHeight, "layer_height", "layer_height_mm");
        double firstLayer = ofProcess.number("first layer height", processFrom.firstLayerHeight,
                "initial_layer_print_height", "first_layer_height", "initial_layer_height");
        double infill = ofProcess.percent("infill", processFrom.infill * 100d, "sparse_infill_density", "fill_density", "infill_percent");
        int perimeters = ofProcess.integer("walls", processFrom.perimeters, "wall_loops", "perimeters");
        int topLayers = ofProcess.integer("top layers", processFrom.topLayers, "top_shell_layers", "top_solid_layers", "top_layers");
        int bottomLayers = ofProcess.integer("bottom layers", processFrom.bottomLayers, "bottom_shell_layers", "bottom_solid_layers", "bottom_layers");
        boolean supports = ofProcess.bool("supports", processFrom.supports, "enable_support", "support_material", "supports");
        // "Manual" is support where somebody painted it or put an enforcer, and nowhere else. Neither can be read here.
        if (supports && (text(process, all, "support_type").toLowerCase(Locale.US).endsWith("(manual)") || "0".equals(text(process, all, "support_material_auto")))) {
            supports = false;
            notes.add("Its supports are manual: only where they were painted. Alloy cannot read those places, so supports are off. "
                    + "Turn them on in the recipe to have them placed automatically.");
        }
        double threshold = ofProcess.number("support angle", processFrom.supportThresholdDegrees,
                "support_threshold_angle", "support_material_threshold", "support_threshold_degrees");
        // In Bambu Studio, OrcaSlicer and PrusaSlicer 0 is no angle but leaves it to the program.
        if (threshold == 0d) {
            threshold = Slicer.Config.AUTOMATIC_SUPPORT_ANGLE;
            if (ofProcess.has("support_threshold_angle", "support_material_threshold", "support_threshold_degrees"))
                notes.add(String.format(Locale.US, "Its support angle is automatic. Alloy uses %.0f° for that; the recipe can change it.", threshold));
        }
        double travel = ofProcess.speed("speeds", processFrom.travelSpeed, "travel_speed", "travel_speed_mm_s");
        double outer = ofProcess.speed("speeds", processFrom.outerWallSpeed, "outer_wall_speed", "outer_wall_speed_mm_s");
        double inner = ofProcess.speed("speeds", processFrom.innerWallSpeed, "inner_wall_speed", "inner_wall_speed_mm_s");
        double infillSpeed = ofProcess.speed("speeds", processFrom.infillSpeed, "sparse_infill_speed", "infill_speed", "infill_speed_mm_s");
        double initialSpeed = ofProcess.speed("speeds", processFrom.initialLayerSpeed, "initial_layer_speed", "initial_layer_speed_mm_s");
        String material = ofFilament.words("material", filamentFrom.material, "filament_type", "material");
        double diameter = ofFilament.number("filament diameter", filamentFrom.filamentDiameter, "filament_diameter", "diameter_mm");
        double nozzleTemp = ofFilament.number("nozzle temperature", filamentFrom.nozzleTemperature,
                "nozzle_temperature", "nozzle_temperature_c");
        double firstNozzleTemp = ofFilament.number("nozzle temperature", filamentFrom.firstLayerNozzleTemperature,
                "nozzle_temperature_initial_layer", "first_layer_nozzle_temperature", "first_layer_nozzle_temperature_c");
        double flow = ofFilament.number("flow", filamentFrom.flowRatio, "filament_flow_ratio", "flow_ratio");
        double maxVolumetric = ofFilament.number("flow limit", filamentFrom.maxVolumetricSpeed,
                "filament_max_volumetric_speed", "max_volumetric_speed_mm3_s");
        double fanMin = ofFilament.number("fan speeds", filamentFrom.fanMinPercent, FAN_MIN);
        double fanMax = ofFilament.number("fan speeds", filamentFrom.fanMaxPercent, FAN_MAX);
        // A preset may change one end of a range so far that the other end, which it inherits, has to follow.
        if (fanMin > fanMax && ofFilament.has(FAN_MIN) && !ofFilament.has(FAN_MAX)) fanMax = fanMin;
        if (fanMin > fanMax && ofFilament.has(FAN_MAX) && !ofFilament.has(FAN_MIN)) fanMin = fanMax;

        LinkedHashMap<String, String> nativeSettings = new LinkedHashMap<>();
        boolean otherHeat = false;
        if (ofFilament.asked) for (String key : BED_KEYS) otherHeat |= ofFilament.has(key);
        // The chosen printer's values are the ones a process, a filament or another
        // preset of that printer builds on, but must not silently become the
        // machine limits of a different printer.
        for (Map.Entry<String, String> setting : baseline.nativeSettings.entrySet()) {
            String section = BundledPresets.section(setting.getKey());
            BundledPresets.Preset base = bases.get(section);
            // What the files say nothing about stays, also on another printer. Only its limits are its own.
            boolean stays = !project && (BundledPresets.FILAMENT.equals(section) || "curr_bed_type".equals(setting.getKey()) ? filament.isEmpty()
                    : BundledPresets.PROCESS.equals(section) && process.isEmpty() && processFrom == baseline);
            // A filament with a temperature for one plate says nothing about the others, and those in use are for another filament.
            if (otherHeat && setting.getKey().contains("_plate_temp")) continue;
            if (stays || samePrinter && (base == null || "curr_bed_type".equals(setting.getKey()))) nativeSettings.put(setting.getKey(), setting.getValue());
        }
        Map<String, Profile> sections = new LinkedHashMap<>();
        sections.put(BundledPresets.MACHINE, printerFrom);
        sections.put(BundledPresets.PROCESS, processFrom);
        sections.put(BundledPresets.FILAMENT, filamentFrom);
        for (Map.Entry<String, Profile> from : sections.entrySet()) if (from.getValue() != baseline)
            for (Map.Entry<String, String> setting : from.getValue().nativeSettings.entrySet())
                if (from.getKey().equals(BundledPresets.section(setting.getKey()))) nativeSettings.put(setting.getKey(), setting.getValue());
        for (Map.Entry<String, Object> entry : all.entrySet()) {
            String nativeKey = importedNativeKey(entry.getKey(), all);
            if (nativeKey == null || !NativeSettings.isApprovedKey(nativeKey)) continue;
            String value = importedNativeValue(nativeKey, entry.getKey(), entry.getValue(), all);
            String unknown = EngineChoices.unknown(nativeKey, value);
            if (unknown != null) {
                if (!notes.contains(unknown)) notes.add(unknown);
                value = EngineChoices.used(nativeKey, value);
            }
            if (value.length() <= 4_096 && value.indexOf('\n') < 0 && value.indexOf('\r') < 0)
                nativeSettings.put(nativeKey, value);
        }
        // -1 stands for as many interface layers under the support as over it.
        String under = "support_material_bottom_interface_layers", over = nativeSettings.get("support_material_interface_layers");
        if (FieldValues.first(nativeSettings.get(under), 0f) == -1f) {
            if (over == null) nativeSettings.remove(under);
            else nativeSettings.put(under, over);
        }
        nativeSettings.put("printer_model", printerModel);
        // Presets hold a temperature for every plate; the one that counts is that of the plate the recipe is for.
        String plate = nativeSettings.get("curr_bed_type");
        double bedTemp = BuildPlate.temperature(nativeSettings, plate, false, (float) ofFilament.number(null, filamentFrom.bedTemperature,
                "bed_temperature", "bed_temperature_c", "hot_plate_temp"));
        double firstBedTemp = BuildPlate.temperature(nativeSettings, plate, true, (float) ofFilament.number(null, filamentFrom.firstLayerBedTemperature,
                "first_layer_bed_temperature", "first_layer_bed_temperature_c", "hot_plate_temp_initial_layer"));
        boolean bedGiven = ofFilament.has(BuildPlate.key(plate, false)) || ofFilament.has("bed_temperature", "bed_temperature_c", "hot_plate_temp");
        if (plate != null && BuildPlate.knownKey(plate, false) == null && !plate.trim().toLowerCase(Locale.US).startsWith("default"))
            notes.add("Alloy does not know the plate “" + boundedText(plate, "curr_bed_type") + "”, so the bed is heated as for the hot plate. Check the bed temperature.");
        if (ofFilament.asked && !bedGiven) ofFilament.filled.add("bed temperature");
        String printerId = ownPrinter ? baseline.printerId : "bambu.imported." + slug(printerModel);
        String filamentId = "bambu.imported." + slug(filamentName);
        java.util.LinkedHashSet<String> filled = new java.util.LinkedHashSet<>(ofPrinter.filled);
        filled.addAll(ofProcess.filled);
        filled.addAll(ofFilament.filled);
        if (!filled.isEmpty()) notes.add("Not in the " + (project || documents.length == 1 ? "file" : "files") + ", so taken from the recipe in use: "
                + String.join(", ", filled).replaceFirst(", ([^,]*)$", " and $1") + ".");
        if (!project) {
            ArrayList<String> kept = new ArrayList<>();
            if (machine.isEmpty()) kept.add("printer");
            if (process.isEmpty() && processFrom == baseline) kept.add("print settings");
            if (filament.isEmpty()) kept.add("filament");
            if (!kept.isEmpty()) notes.add("Your " + MeshModel.leftOutText(kept) + " stay" + (kept.size() == 1 && !kept.get(0).endsWith("settings") ? "s as it was." : " as they were."));
            if (process.isEmpty() && processFrom != baseline) notes.add("The print settings are those Alloy has for the " + printerModel + ".");
            if (!samePrinter && process.isEmpty() && processFrom == baseline) notes.add("Those print settings are for another printer, so check the speeds.");
        }
        return new Imported(new Profile(
                "bambu.imported." + revision.substring(0, 12), profileName, false,
                "Bambu JSON preset import", revision, printerId, bed[0], bed[1], buildZ, nozzle,
                layer, firstLayer, infill, perimeters, topLayers, bottomLayers, supports, threshold,
                travel, outer, inner, infillSpeed, initialSpeed, filamentId, filamentName, material,
                diameter, nozzleTemp, firstNozzleTemp, bedTemp, firstBedTemp, flow, maxVolumetric,
                fanMin, fanMax, nativeSettings, filament.isEmpty() ? baseline.filamentBase : filamentBase == null ? null : filamentFrom.filamentName), notes);
    }

    private static final String[] BED_KEYS = {"bed_temperature", "bed_temperature_c", "hot_plate_temp", "textured_plate_temp", "cool_plate_temp", "eng_plate_temp", "supertack_plate_temp", "textured_cool_plate_temp"};
    private static final String[] FAN_MIN = {"fan_min_speed", "fan_min_percent"}, FAN_MAX = {"fan_max_speed", "fan_max_percent"};

    /** The values of one preset with all it builds on, and a list of those it does not have. */
    private static final class Values {
        final Map<String, Object> own, all;
        /** Whether anybody would expect the values here: there is such a preset, and it names no other for the rest. */
        final boolean asked;
        final ArrayList<String> filled = new ArrayList<>();

        Values(Map<String, Object> own, Map<String, Object> all, boolean asked) { this.own = own; this.all = all; this.asked = asked; }

        boolean has(String... keys) { return !Double.isNaN(ProfileCatalog.number(own, all, Double.NaN, keys)); }

        private void missing(String what) { if (asked && what != null && !filled.contains(what)) filled.add(what); }

        double number(String what, double fallback, String... keys) {
            double value = ProfileCatalog.number(own, all, Double.NaN, keys);
            if (!Double.isNaN(value)) return value;
            missing(what);
            return fallback;
        }

        /** OrcaSlicer can give a speed as a share of what the filament can melt. That is not a number of millimetres per second. */
        double speed(String what, double fallback, String... keys) {
            if (!text(own, all, keys).endsWith("%")) return number(what, fallback, keys);
            missing(what);
            return fallback;
        }

        double percent(String what, double fallback, String... keys) {
            double value = ProfileCatalog.percent(own, all, Double.NaN, keys);
            if (!Double.isNaN(value)) return value;
            missing(what);
            return fallback;
        }

        int integer(String what, int fallback, String... keys) { return (int) Math.round(number(what, fallback, keys)); }

        boolean bool(String what, boolean fallback, String... keys) {
            boolean given = ProfileCatalog.bool(own, all, false, keys);
            if (given == ProfileCatalog.bool(own, all, true, keys)) return given;
            missing(what);
            return fallback;
        }

        String words(String what, String fallback, String... keys) {
            String value = boundedText(text(own, all, keys), "");
            if (value.length() > 0) return value;
            missing(what);
            return fallback;
        }
    }

    private static final String[] PRINTER_KEYS = {"printer_model", "printer_variant", "printer_settings_id", "printable_area", "printable_height",
            "nozzle_diameter"};

    /** The printer of the app that this profile is for, whether it came with a file or not; null for one the app has no recipes for. */
    static Profile printerOf(AssetManager assets, Profile profile) throws IOException {
        if (profile == null) return null;
        String model = modelKey(GcodeSafetyValidator.printer(profile.nativeSettings, profile.name));
        for (Profile printer : loadInitial(assets))
            if (printer.printerId.equals(profile.printerId) || modelKey(GcodeSafetyValidator.printer(printer.nativeSettings, printer.name)).equals(model)) return printer;
        return null;
    }

    private static String modelKey(String model) {
        return model.toLowerCase(Locale.US).replaceFirst("^bambu lab ", "").replaceAll("\\s*\\d+(?:\\.\\d+)?\\s*(?:mm\\s*)?nozzle\\s*$", "").trim();
    }

    /** All three names, the longest cut first when together they are longer than a recipe may say. */
    private static String joinedName(String... parts) {
        while (true) {
            StringBuilder name = new StringBuilder();
            int longest = 0;
            for (int index = 0; index < parts.length; index++) {
                if (parts[index].length() > parts[longest].length()) longest = index;
                if (parts[index].length() > 0) name.append(name.length() == 0 ? "" : GcodeSafetyValidator.NAME_SEPARATOR).append(parts[index]);
            }
            if (name.length() <= MAX_NAME) return name.toString();
            parts[longest] = FileNames.shortened(parts[longest], parts[longest].length() - 1).trim();
        }
    }

    private static final String NOT_A_RECIPE = "is not a printer, process or filament preset, the settings of a project, or a profile saved by Alloy.";

    private static String called(JSONObject root, String one) {
        String name = boundedText(scalar(root.opt("name")), "");
        return name.isEmpty() ? one : "“" + name + "”";
    }

    private static JSONObject json(byte[] document, String one) throws IOException {
        if (ModelBundleExtractor.isZip(new java.io.ByteArrayInputStream(document)))
            throw new IOException(one + " is a package and not a preset. Models and 3MF files open under More, and a bundle of presets has to be unpacked first.");
        String text = new String(document, StandardCharsets.UTF_8);
        try {
            return new JSONObject(text.startsWith("\uFEFF") ? text.substring(1) : text);
        } catch (JSONException error) {
            throw new IOException(one + " is not a preset. Those are text in JSON.", error);
        }
    }

    /** Where a preset keeps its own name. The desktop programs leave the kind of a preset out of those their users save. */
    private static final Map<String, String> SETTINGS_ID = new LinkedHashMap<>();
    static { SETTINGS_ID.put("machine", "printer_settings_id"); SETTINGS_ID.put("process", "print_settings_id"); SETTINGS_ID.put("filament", "filament_settings_id"); }

    /** Which kind of preset this is, or nothing when it is none. A project names one of every kind, a preset only itself. */
    private static String presetType(JSONObject root) {
        String given = scalar(root.opt("type")).toLowerCase(Locale.US);
        if (!given.isEmpty() && !given.equals("project")) return given;
        String name = scalar(root.opt("name")), found = "";
        if ("project_settings".equalsIgnoreCase(name)) return "";
        for (Map.Entry<String, String> id : SETTINGS_ID.entrySet()) if (root.has(id.getValue())) {
            if (!found.isEmpty()) return "";
            found = id.getKey();
        }
        return name.isEmpty() && isProjectSettings(root) ? "" : found;
    }

    /** Whether this is what {@link #serialize} wrote. */
    private static boolean isOwn(JSONObject root) {
        return root.has("schema_version") && root.optJSONObject("provenance") != null && root.optJSONObject("printer") != null;
    }

    private static Imported ownProfile(JSONObject root, byte[] document, BundledPresets catalogue) throws IOException {
        try {
            Profile saved = decodeForeign(root);
            ArrayList<String> notes = new ArrayList<>();
            Profile known = catalogue.whole(saved.id);
            if (known != null && (same(known, saved) || same(known.onItsPlate(), saved))) return new Imported(known, notes);
            if (isImported(saved)) return new Imported(saved, notes);
            // It has the name of a profile of the app and other values, from another version of the app or by hand. Under its own name those would be lost.
            String revision = hex(MessageDigest.getInstance("SHA-1").digest(document));
            JSONObject renamed = encode(saved).put("id", "alloy.project." + revision.substring(0, 12));
            Imported changed = new Imported(decodeForeign(renamed), notes);
            changed.saved = saved.id;
            return changed;
        } catch (Exception error) {
            throw new IOException("This Alloy profile could not be read. " + JobFailure.reason(error), error);
        }
    }

    /** Whether two profiles hold the same once they have been saved. */
    private static boolean same(Profile one, Profile other) throws JSONException {
        JSONObject first = encode(decodeForeign(encode(one))), second = encode(decodeForeign(encode(other)));
        first.remove("native_settings");
        second.remove("native_settings");
        return one.nativeSettings.equals(other.nativeSettings) && first.toString().equals(second.toString());
    }

    private static boolean isProjectSettings(JSONObject root) {
        if (root == null) return false;
        String name = scalar(root.opt("name")).toLowerCase(Locale.US);
        return "project_settings".equals(name) || "project".equalsIgnoreCase(scalar(root.opt("type"))) && root.has("printer_model")
                || (root.has("printer_model")
                && (root.has("default_print_profile") || root.has("default_filament_profile")
                || root.has("printer_settings_id") || root.has("print_settings_id")
                || root.has("filament_settings_id")));
    }

    /** Serialize an imported or built-in profile for the private app profile store. */
    public static byte[] serialize(Profile profile) throws IOException {
        if (profile == null) throw new IllegalArgumentException("Profile is missing");
        try {
            return encode(profile).toString().getBytes(StandardCharsets.UTF_8);
        } catch (Exception error) {
            throw new IOException("Could not serialize profile: " + error.getMessage(), error);
        }
    }

    /** A profile that came with a file. Whatever it says of itself, it has not been checked here. */
    static Profile decodeForeign(JSONObject encoded) throws JSONException {
        return parse(encoded.put("verified", false));
    }

    /** The profile with this name among those that come with the app, or null. */
    static Profile bundled(AssetManager assets, String profileId) throws IOException {
        Profile found = loadPlanningById(assets, profileId);
        return found.id.equals(profileId) ? found : null;
    }

    /** Whether a profile came with a file; the others come with the app. */
    static boolean isImported(Profile profile) {
        return profile != null && (profile.id.startsWith("bambu.imported.") || profile.id.startsWith("alloy.project."));
    }

    /** The profile a project belongs to. A project from an earlier version has only its recipe, which names its printer and bed. */
    static Profile forProject(AssetManager assets, Profile saved, Slicer.Config recipe) throws IOException {
        Profile known = saved == null ? null : bundled(assets, saved.id);
        if (known != null) return known;
        if (saved != null) return saved;
        for (String[] group : new String[][]{A1_MINI_MATERIAL_ASSETS, A1_MATERIAL_ASSETS, P1S_MATERIAL_ASSETS})
            for (String asset : group) {
                Profile profile = loadAsset(assets, asset);
                if (profile.name.equals(recipe.printer) && profile.bedX == recipe.bedX && profile.bedY == recipe.bedY
                        && profile.nozzle == recipe.nozzle) return profile;
            }
        return fromRecipe(recipe);
    }

    /** The recipe in a package that Alloy wrote. Where it is for the printer in use, it is known as that printer. */
    private static Profile ofPackage(JSONObject recipe, Profile current) throws IOException {
        try {
            Slicer.Config config = BatchSliceRequestStore.parseConfig(recipe);
            Profile saved = fromRecipe(config);
            if (!current.name.equals(config.printer) || current.bedX != config.bedX || current.bedY != config.bedY || current.nozzle != config.nozzle) return saved;
            JSONObject own = encode(saved);
            own.getJSONObject("printer").put("id", current.printerId);
            own.getJSONObject("filament").put("id", current.filamentId).put("name", current.filamentName);
            return decodeForeign(own);
        } catch (JSONException | RuntimeException error) {
            throw new IOException("The recipe in this package is damaged.", error);
        }
    }

    private static Profile fromRecipe(Slicer.Config recipe) throws IOException {
        try {
            byte[] encoded = BatchSliceRequestStore.encodeConfig(recipe).toString().getBytes(StandardCharsets.UTF_8);
            String revision = hex(MessageDigest.getInstance("SHA-1").digest(encoded));
            LinkedHashMap<String, String> nativeSettings = new LinkedHashMap<>(recipe.nativeSettings);
            // A stored profile has to have some; this one says no more than the recipe did.
            if (nativeSettings.isEmpty()) nativeSettings.put("curr_bed_type", BuildPlate.DEFAULT);
            return new Profile("alloy.project." + revision.substring(0, 12), boundedText(recipe.printer, "Printer of this project"), false,
                    "Alloy project", revision, "alloy.project." + slug(recipe.printer), recipe.bedX, recipe.bedY, recipe.bedZ, recipe.nozzle,
                    recipe.layerHeight, recipe.firstLayerHeight, recipe.infill * 100d, recipe.perimeters, recipe.topLayers, recipe.bottomLayers,
                    recipe.supports, recipe.supportThresholdDegrees, recipe.travelSpeed, recipe.outerWallSpeed, recipe.innerWallSpeed,
                    recipe.infillSpeed, recipe.initialLayerSpeed, "alloy.project." + slug(recipe.filament),
                    boundedText(recipe.filament, "PLA"), boundedText(recipe.filament, "PLA"), recipe.filamentDiameter, recipe.nozzleTemperature,
                    recipe.firstLayerNozzleTemperature, recipe.bedTemperature, recipe.firstLayerBedTemperature, recipe.extrusionMultiplier,
                    recipe.maxVolumetricSpeed, recipe.fanMinPercent, recipe.fanMaxPercent, nativeSettings, null);
        } catch (Exception error) {
            throw new IOException("The printer of this project could not be read: " + error.getMessage(), error);
        }
    }

    static JSONObject encode(Profile profile) throws JSONException {
        JSONObject root = new JSONObject();
        root.put("schema_version", 1);
        root.put("id", profile.id);
        root.put("name", profile.name);
        root.put("verified", profile.verified);
        JSONObject provenance = new JSONObject();
        provenance.put("source", profile.provenanceSource);
        provenance.put("revision", profile.provenanceRevision);
        root.put("provenance", provenance);
        JSONObject printer = new JSONObject();
        printer.put("id", profile.printerId);
        printer.put("bed_x_mm", profile.bedX);
        printer.put("bed_y_mm", profile.bedY);
        printer.put("build_z_mm", profile.buildZ);
        printer.put("nozzle_mm", profile.nozzle);
        root.put("printer", printer);
        JSONObject process = new JSONObject();
        process.put("layer_height_mm", profile.layerHeight);
        process.put("first_layer_height_mm", profile.firstLayerHeight);
        process.put("infill_percent", profile.infill * 100f);
        process.put("perimeters", profile.perimeters);
        process.put("top_layers", profile.topLayers);
        process.put("bottom_layers", profile.bottomLayers);
        process.put("support_enabled", profile.supports);
        process.put("support_threshold_degrees", profile.supportThresholdDegrees);
        process.put("travel_speed_mm_s", profile.travelSpeed);
        process.put("outer_wall_speed_mm_s", profile.outerWallSpeed);
        process.put("inner_wall_speed_mm_s", profile.innerWallSpeed);
        process.put("infill_speed_mm_s", profile.infillSpeed);
        process.put("initial_layer_speed_mm_s", profile.initialLayerSpeed);
        root.put("process", process);
        JSONObject filament = new JSONObject();
        filament.put("id", profile.filamentId);
        filament.put("name", profile.filamentName);
        filament.put("material", profile.material);
        filament.put("diameter_mm", profile.filamentDiameter);
        filament.put("nozzle_temperature_c", profile.nozzleTemperature);
        filament.put("first_layer_nozzle_temperature_c", profile.firstLayerNozzleTemperature);
        filament.put("bed_temperature_c", profile.bedTemperature);
        filament.put("first_layer_bed_temperature_c", profile.firstLayerBedTemperature);
        filament.put("flow_ratio", profile.flowRatio);
        filament.put("max_volumetric_speed_mm3_s", profile.maxVolumetricSpeed);
        filament.put("fan_min_percent", profile.fanMinPercent);
        filament.put("fan_max_percent", profile.fanMaxPercent);
        if (profile.filamentBase != null) filament.put("builds_on", profile.filamentBase);
        root.put("filament", filament);
        root.put("native_settings", NativeSettings.encode(profile.nativeSettings));
        return root;
    }

    static Profile parse(JSONObject root) throws JSONException {
        JSONObject printer = root.getJSONObject("printer");
        JSONObject process = root.getJSONObject("process");
        JSONObject filament = root.getJSONObject("filament");
        JSONObject provenance = root.getJSONObject("provenance");
        int schema = root.getInt("schema_version");
        if (schema != 1) throw new IllegalArgumentException("Unsupported profile schema " + schema);
        String provenanceSource = required(provenance, "source");
        String provenanceRevision = required(provenance, "revision");
        if (!provenanceRevision.matches("[0-9a-fA-F]{40}"))
            throw new IllegalArgumentException("Profile provenance revision must be a commit SHA");
        Map<String, String> nativeSettings = parseNativeSettings(root.optJSONObject("native_settings"));
        return new Profile(
                root.getString("id"),
                root.getString("name"),
                root.getBoolean("verified"),
                provenanceSource,
                provenanceRevision,
                printer.getString("id"),
                printer.getDouble("bed_x_mm"),
                printer.getDouble("bed_y_mm"),
                printer.getDouble("build_z_mm"),
                printer.getDouble("nozzle_mm"),
                process.getDouble("layer_height_mm"),
                process.getDouble("first_layer_height_mm"),
                process.getDouble("infill_percent"),
                process.getInt("perimeters"),
                process.getInt("top_layers"),
                process.getInt("bottom_layers"),
                process.getBoolean("support_enabled"),
                process.getDouble("support_threshold_degrees"),
                process.getDouble("travel_speed_mm_s"),
                process.getDouble("outer_wall_speed_mm_s"),
                process.getDouble("inner_wall_speed_mm_s"),
                process.getDouble("infill_speed_mm_s"),
                process.getDouble("initial_layer_speed_mm_s"),
                filament.getString("id"),
                filament.getString("name"),
                filament.getString("material"),
                filament.getDouble("diameter_mm"),
                filament.getDouble("nozzle_temperature_c"),
                filament.getDouble("first_layer_nozzle_temperature_c"),
                filament.getDouble("bed_temperature_c"),
                filament.getDouble("first_layer_bed_temperature_c"),
                filament.getDouble("flow_ratio"),
                filament.getDouble("max_volumetric_speed_mm3_s"),
                filament.getDouble("fan_min_percent"),
                filament.getDouble("fan_max_percent"),
                nativeSettings,
                filament.has("builds_on") ? filament.getString("builds_on") : null);
    }

    /**
     * Read only scalar settings that are safe to project into the
     * Prusa/SliceBeam config. Machine and layer G-code templates deliberately
     * stay Alloy-owned so Bambu-specific commands cannot leak into a generic
     * native job.
     */
    private static Map<String, String> parseNativeSettings(JSONObject object) throws JSONException {
        return NativeSettings.parse(object, true);
    }

    /** Settings that have another name in Bambu's files than in a recipe here. Those with a rule of their own are in importedNativeKey. */
    static final Map<String, String> RENAMED = new LinkedHashMap<>();
    static {
        for (String[] names : new String[][]{
            {"support_base_pattern", "support_material_pattern"}, {"support_base_pattern_spacing", "support_material_spacing"},
            {"support_interface_pattern", "support_material_interface_pattern"},
            {"support_interface_spacing", "support_material_interface_spacing"},
            {"support_interface_speed", "support_material_interface_speed"},
            {"support_interface_top_layers", "support_material_interface_layers"},
            {"support_interface_bottom_layers", "support_material_bottom_interface_layers"},
            {"support_top_z_distance", "support_material_contact_distance"},
            {"support_bottom_z_distance", "support_material_bottom_contact_distance"},
            {"support_line_width", "support_material_extrusion_width"}, {"support_object_xy_distance", "support_material_xy_spacing"},
            {"support_on_build_plate_only", "support_material_buildplate_only"}, {"support_speed", "support_material_speed"},
            {"tree_support_branch_angle", "support_tree_angle"}, {"tree_support_branch_diameter", "support_tree_branch_diameter"},
            {"tree_support_branch_distance", "support_tree_branch_distance"},
            {"tree_support_branch_diameter_organic", "support_tree_branch_diameter_organic"},
            {"tree_support_branch_distance_organic", "support_tree_branch_distance_organic"},
            {"tree_support_branch_diameter_angle", "support_tree_branch_diameter_angle"},
            {"tree_support_wall_count", "support_tree_branch_diameter_double_wall"}, {"spiral_mode", "spiral_vase"},
            {"sparse_infill_pattern", "fill_pattern"}, {"top_surface_pattern", "top_fill_pattern"},
            {"bottom_surface_pattern", "bottom_fill_pattern"}, {"line_width", "extrusion_width"},
            {"outer_wall_line_width", "external_perimeter_extrusion_width"}, {"inner_wall_line_width", "perimeter_extrusion_width"},
            {"sparse_infill_line_width", "infill_extrusion_width"}, {"internal_solid_infill_line_width", "solid_infill_extrusion_width"},
            {"top_surface_line_width", "top_infill_extrusion_width"}, {"initial_layer_line_width", "first_layer_extrusion_width"},
            {"internal_solid_infill_speed", "solid_infill_speed"}, {"top_surface_speed", "top_solid_infill_speed"},
            {"initial_layer_flow_ratio", "first_layer_flow_ratio"}, {"bridge_flow", "bridge_flow_ratio"},
            {"bridge_no_support", "dont_support_bridges"}, {"gap_infill_speed", "gap_fill_speed"},
            {"infill_wall_overlap", "infill_overlap"}, {"only_one_wall_top", "top_one_perimeter_type"}, {"ironing_type", "ironing"},
            {"ironing_flow", "ironing_flowrate"}, {"deretraction_speed", "deretract_speed"},
            {"minimum_sparse_infill_area", "solid_infill_below_area"}, {"enable_overhang_speed", "enable_dynamic_overhang_speeds"},
            {"overhang_1_4_speed", "overhang_speed_0"}, {"overhang_2_4_speed", "overhang_speed_1"},
            {"overhang_3_4_speed", "overhang_speed_2"}, {"overhang_4_4_speed", "overhang_speed_3"},
            {"fan_cooling_layer_time", "fan_below_layer_time"}, {"slow_down_min_speed", "min_print_speed"},
            {"retract_when_changing_layer", "retract_layer_change"}, {"reduce_infill_retraction_mode", "reduce_infill_retraction"},
            {"retraction_length", "retract_length"}, {"retraction_speed", "retract_speed"}, {"z_hop", "retract_lift"},
            {"skirt_loops", "skirts"}, {"wall_generator", "perimeter_generator"}, {"infill_direction", "fill_angle"},
            {"sparse_infill_anchor", "infill_anchor"}, {"sparse_infill_anchor_max", "infill_anchor_max"},
            {"top_shell_thickness", "top_solid_min_thickness"}, {"bottom_shell_thickness", "bottom_solid_min_thickness"},
            {"detect_thin_wall", "thin_walls"}, {"machine_max_speed_x", "machine_max_feedrate_x"},
            {"machine_max_speed_y", "machine_max_feedrate_y"}, {"machine_max_speed_z", "machine_max_feedrate_z"},
            {"machine_max_speed_e", "machine_max_feedrate_e"},
        }) RENAMED.put(names[0], names[1]);
    }

    /**
     * Translate the current Bambu/Orca vocabulary into the bounded legacy
     * names consumed by Alloy's typed native adapter. The importer must do
     * this explicitly: silently dropping these keys makes an imported Bambu
     * support recipe look valid while changing its generated toolpaths.
     */
    private static String importedNativeKey(String key, Map<String, Object> all) {
        if (key == null) return null;
        if (NativeSettings.isApprovedKey(key)) {
            // A current Bambu preset's "support_style=default" is not a
            // standalone style. With tree(auto), Orca resolves it to its
            // organic implementation; retain that meaning in Alloy's
            // legacy profile field.
            if ("support_style".equals(key)) {
                String value = scalar(all.get(key)).trim().toLowerCase(Locale.US);
                if ("default".equals(value)) {
                    String type = scalar(all.get("support_type")).trim().toLowerCase(Locale.US);
                    if (type.startsWith("tree")) return "support_material_style";
                }
            }
            return key;
        }
        switch (key) {
            case "enable_arc_fitting":
                // Bambu exports this user choice as a boolean while the
                // native adapter consumes the bounded Orca enum. Preserve an
                // explicit project override instead of silently inheriting
                // the bundled profile's default.
                return "arc_fitting";
            case "support_type": {
                // When the provider supplies both keys, support_style is the
                // more specific value. Avoid making JSON member order change
                // the resulting recipe.
                if (all.containsKey("support_style")) return null;
                return scalar(all.get(key)).trim().isEmpty() ? null : "support_material_style";
            }
            case "support_style": {
                String value = scalar(all.get(key)).trim().toLowerCase(Locale.US);
                if ("default".equals(value)) {
                    // Which style that is depends on the type.
                    return scalar(all.get("support_type")).trim().isEmpty() ? null : "support_material_style";
                }
                return value.isEmpty() ? null : "support_material_style";
            }
            default: return RENAMED.get(key);
        }
    }

    /** What a recipe holds as a value of its own, by its name in Bambu's files. */
    private static final java.util.Set<String> TYPED = new java.util.HashSet<>(java.util.Arrays.asList("layer_height", "initial_layer_print_height", "sparse_infill_density",
            "wall_loops", "top_shell_layers", "bottom_shell_layers", "enable_support", "support_type", "support_style", "support_threshold_angle", "travel_speed",
            "outer_wall_speed", "inner_wall_speed", "sparse_infill_speed", "initial_layer_speed", "enable_arc_fitting"));

    /** Whether a print setting of a Bambu or Orca project has a place in a recipe here. */
    static boolean takes(String key) {
        return TYPED.contains(key) || NativeSettings.isApprovedKey(key) || NativeSettings.isApprovedKey(RENAMED.get(key));
    }

    private static String importedNativeValue(String nativeKey, String sourceKey,
                                              Object raw, Map<String, Object> all) {
        String value = arrayText(raw);
        if ("arc_fitting".equals(nativeKey) && "enable_arc_fitting".equals(sourceKey)) {
            String normalized = value.trim().toLowerCase(Locale.US);
            return "1".equals(normalized) || "true".equals(normalized)
                    ? "emit_center" : "disabled";
        }
        if ("fill_pattern".equals(nativeKey) || "top_fill_pattern".equals(nativeKey)
                || "bottom_fill_pattern".equals(nativeKey)
                || "internal_solid_infill_pattern".equals(nativeKey)) {
            String normalized = value.trim().toLowerCase(Locale.US);
            if ("zig-zag".equals(normalized)) return "rectilinear";
            if ("monotoniclines".equals(normalized)) return "monotonicline";
            return normalized;
        }
        if ("reduce_infill_retraction".equals(nativeKey)) {
            String normalized = value.trim().toLowerCase(Locale.US);
            return "auto".equals(normalized) || "always".equals(normalized)
                    || "true".equals(normalized) || "1".equals(normalized) ? "1" : "0";
        }
        if ("only_one_wall_top".equals(sourceKey)) return "1".equals(value.trim()) || "true".equalsIgnoreCase(value.trim()) ? "top" : "none";
        if ("ironing_type".equals(sourceKey)) return "no ironing".equalsIgnoreCase(value.trim()) ? "0" : value.trim().toLowerCase(Locale.US);
        if (!"support_material_style".equals(nativeKey)) return value;
        String normalized = value.trim().toLowerCase(Locale.US);
        if ("support_type".equals(sourceKey) || "default".equals(normalized)) {
            String type = scalar(all.get("support_type")).trim().toLowerCase(Locale.US);
            if (type.startsWith("tree")) return "organic";
            if (type.startsWith("hybrid")) return "tree_hybrid";
            return "grid";
        }
        if ("tree_slim".equals(normalized) || "tree".equals(normalized)) return "tree";
        if ("tree_organic".equals(normalized)) return "organic";
        return normalized;
    }

    /** The preset a project was made with. "project_settings" only says that the project has its own values. */
    private static String chosenPreset(Map<String, Object> primary, Map<String, Object> fallback, String... keys) {
        for (String key : keys) {
            String value = text(primary, fallback, key);
            if (value.length() > 0 && !"project_settings".equalsIgnoreCase(value)) return value;
        }
        return "";
    }

    private static String text(Map<String, Object> primary, Map<String, Object> fallback, String... keys) {
        for (String key : keys) {
            String value = scalar(primary.get(key));
            if (value.length() > 0) return value;
            value = scalar(fallback.get(key));
            if (value.length() > 0) return value;
        }
        return "";
    }

    private static LinkedHashMap<String, Object> resolveSelected(String type,
                                                                   ArrayList<JSONObject> roots,
                                                                   Map<String, JSONObject> presets, BundledPresets catalogue,
                                                                   Map<String, BundledPresets.Preset> bases, List<String> notes) throws IOException {
        ArrayList<JSONObject> candidates = new ArrayList<>();
        java.util.HashSet<String> referenced = new java.util.HashSet<>();
        for (JSONObject root : roots) {
            if (!type.equalsIgnoreCase(scalar(root.opt("type")))) continue;
            candidates.add(root);
            addReferencedParents(type, root.opt("inherits"), referenced);
        }
        if (candidates.isEmpty()) return new LinkedHashMap<>();
        ArrayList<JSONObject> topLevel = new ArrayList<>();
        for (JSONObject candidate : candidates) {
            String name = scalar(candidate.opt("name"));
            if (!referenced.contains(type + ":" + name)) topLevel.add(candidate);
        }
        if (topLevel.size() != 1) {
            throw new IOException("There " + (topLevel.isEmpty() ? "is no" : "are " + topLevel.size()) + " " + WORDS.get(type) + (topLevel.isEmpty() ? "" : "s")
                    + " to use among the files. Choose one, with those it builds on.");
        }
        JSONObject selected = topLevel.get(0);
        LinkedHashMap<String, Object> result = new LinkedHashMap<>();
        resolveInto(type, selected, presets, catalogue, new java.util.HashSet<>(), result, bases, notes);
        return result;
    }

    /** Bambu exports use either a delimited string or a JSON array for parents. */
    private static void addReferencedParents(String type, Object rawParent, java.util.Set<String> referenced) {
        if (rawParent instanceof JSONArray) {
            JSONArray parents = (JSONArray) rawParent;
            for (int index = 0; index < parents.length(); index++) {
                String name = scalar(parents.opt(index));
                if (name.length() > 0) referenced.add(type + ":" + name);
            }
            return;
        }
        String parent = scalar(rawParent);
        for (String item : parent.split("[;,]")) {
            String name = item.trim();
            if (name.length() > 0) referenced.add(type + ":" + name);
        }
    }

    private static void resolveInto(String type, JSONObject root, Map<String, JSONObject> presets, BundledPresets catalogue,
                                    java.util.Set<String> visiting, LinkedHashMap<String, Object> result,
                                    Map<String, BundledPresets.Preset> bases, List<String> notes) throws IOException {
        String name = scalar(root.opt("name"));
        String identity = type + ":" + name;
        if (!visiting.add(identity)) throw new IOException("Bambu " + type + " preset inheritance cycle at " + name);
        java.util.LinkedHashSet<String> parents = new java.util.LinkedHashSet<>();
        addReferencedParents(type, root.opt("inherits"), parents);
        for (String parent : parents) {
            JSONObject selected = presets.get(parent);
            if (selected != null) { resolveInto(type, selected, presets, catalogue, visiting, result, bases, notes); continue; }
            String wanted = parent.substring(type.length() + 1);
            BundledPresets.Preset base = catalogue.named(type, wanted);
            // The maker's own file builds on parts that only its program has, but the catalogue may have the whole of it.
            if (base == null) base = catalogue.named(type, name);
            if (base == null) throw new IOException(String.format(Locale.US, "“%s” builds on “%s”, which is not among the files and does not come with Alloy. "
                    + "Save any model with this %s as a 3MF project in your desktop program and open that: it holds the whole recipe. If “%2$s” is a preset of your own, choose both files together instead.",
                    boundedText(name, type), boundedText(wanted, "another preset"), WORDS.get(type)));
            if (bases.put(type, base) == null) notes.add("“" + boundedText(name, type) + "” builds on “" + base.name + "”, which comes with Alloy.");
        }
        java.util.Iterator<String> keys = root.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            if (!"inherits".equals(key)) result.put(key, root.opt(key));
        }
        visiting.remove(identity);
    }

    private static final Map<String, String> WORDS = new LinkedHashMap<>();
    static { WORDS.put("machine", "printer preset"); WORDS.put("process", "process preset"); WORDS.put("filament", "filament preset"); }

    private static double number(Map<String, Object> primary, Map<String, Object> fallback, double defaultValue, String... keys) {
        String value = text(primary, fallback, keys).replace("mm/s", "").replace("mm", "").trim();
        if (value.endsWith("%")) value = value.substring(0, value.length() - 1).trim();
        try { return Double.parseDouble(value); } catch (Exception ignored) { return defaultValue; }
    }

    private static double percent(Map<String, Object> primary, Map<String, Object> fallback, double defaultValue, String... keys) {
        String value = text(primary, fallback, keys).trim();
        boolean marked = value.endsWith("%");
        if (marked) value = value.substring(0, value.length() - 1).trim();
        try {
            double parsed = Double.parseDouble(value);
            if (!marked && parsed >= 0d && parsed <= 1d) parsed *= 100d;
            return parsed;
        } catch (Exception ignored) { return defaultValue; }
    }

    private static boolean bool(Map<String, Object> primary, Map<String, Object> fallback, boolean defaultValue, String... keys) {
        String value = text(primary, fallback, keys).toLowerCase(Locale.US);
        if ("1".equals(value) || "true".equals(value) || "yes".equals(value) || "on".equals(value)) return true;
        if ("0".equals(value) || "false".equals(value) || "no".equals(value) || "off".equals(value)) return false;
        return defaultValue;
    }

    private static double[] printableArea(Values given, double defaultX, double defaultY) throws IOException {
        Object raw = given.own.get("printable_area");
        if (raw == null) raw = given.all.get("printable_area");
        double minX = 0d, minY = 0d, maxX = 0d, maxY = 0d;
        for (String value : arrayText(raw).split(",")) {
            double[] point = point(value);
            if (point == null) continue;
            minX = Math.min(minX, point[0]); maxX = Math.max(maxX, point[0]);
            minY = Math.min(minY, point[1]); maxY = Math.max(maxY, point[1]);
        }
        // Some beds reach a few millimetres past zero. One that starts far behind it is counted from its middle, and every position
        // that Alloy writes would be in the wrong place there.
        if (minX < -0.1d * (maxX - minX) || minY < -0.1d * (maxY - minY))
            throw new IOException("This printer counts from the middle of its bed, and Alloy counts from the front left corner. "
                    + "Its prints would come out in the wrong place, so Alloy cannot be used with it.");
        if (!(maxX > 1d) || !(maxY > 1d)) given.missing("bed size");
        return new double[]{maxX > 1d ? maxX : defaultX, maxY > 1d ? maxY : defaultY};
    }

    private static double[] point(Object value) {
        String text = scalar(value).toLowerCase(Locale.US).trim();
        int split = text.indexOf('x');
        if (split <= 0) return null;
        try { return new double[]{Double.parseDouble(text.substring(0, split)), Double.parseDouble(text.substring(split + 1))}; }
        catch (Exception ignored) { return null; }
    }

    private static String arrayText(Object raw) {
        if (!(raw instanceof JSONArray)) return scalar(raw);
        JSONArray array = (JSONArray) raw;
        StringBuilder value = new StringBuilder();
        for (int index = 0; index < array.length(); index++) {
            if (index > 0) value.append(',');
            value.append(scalar(array.opt(index)));
        }
        return value.toString();
    }

    private static String scalar(Object raw) {
        if (raw == null || raw == JSONObject.NULL) return "";
        if (raw instanceof JSONArray) {
            JSONArray array = (JSONArray) raw;
            return array.length() == 0 ? "" : scalar(array.opt(0));
        }
        return String.valueOf(raw).trim();
    }

    private static String slug(String value) {
        String result = value == null ? "profile" : value.toLowerCase(Locale.US).replaceAll("[^a-z0-9]+", "-");
        result = result.replaceAll("^-+|-+$", "");
        return result.length() == 0 ? "profile" : result.substring(0, Math.min(48, result.length()));
    }

    private static String boundedText(String value, String fallback) {
        String result = value == null ? "" : value.replaceAll("[\\r\\n\\t]+", " ").trim();
        if (result.length() == 0) result = fallback == null ? "" : fallback;
        return FileNames.shortened(result, MAX_NAME);
    }

    private static String hex(byte[] bytes) {
        StringBuilder result = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) result.append(String.format(Locale.US, "%02x", value & 0xff));
        return result.toString();
    }

    private static byte[] readAll(InputStream input) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[8192];
        int count;
        while ((count = input.read(buffer)) != -1) {
            if (output.size() > MAX_PROFILE_BYTES - count)
                throw new IOException("Printer profile exceeds the 256 KB limit");
            output.write(buffer, 0, count);
        }
        return output.toByteArray();
    }

    private static String required(JSONObject object, String key) {
        String value = object.optString(key, "").trim();
        if (value.length() == 0) throw new IllegalArgumentException("Profile provenance field is missing: " + key);
        return value;
    }

    public static final class Profile {
        public final String id;
        public final String name;
        public final boolean verified;
        public final String provenanceSource;
        public final String provenanceRevision;
        public final String printerId;
        public final float bedX;
        public final float bedY;
        public final float buildZ;
        public final float nozzle;
        public final float layerHeight;
        public final float firstLayerHeight;
        public final float infill;
        public final int perimeters;
        public final int topLayers;
        public final int bottomLayers;
        public final boolean supports;
        public final float supportThresholdDegrees;
        public final float travelSpeed;
        public final float outerWallSpeed;
        public final float innerWallSpeed;
        public final float infillSpeed;
        public final float initialLayerSpeed;
        public final String filamentId;
        public final String filamentName;
        public final String material;
        public final float filamentDiameter;
        public final float nozzleTemperature;
        public final float firstLayerNozzleTemperature;
        public final float bedTemperature;
        public final float firstLayerBedTemperature;
        public final float flowRatio;
        public final float maxVolumetricSpeed;
        public final float fanMinPercent;
        public final float fanMaxPercent;
        /** Safe scalar settings projected from the pinned upstream profile chain. */
        public final Map<String, String> nativeSettings;
        /** The name of the app's filament that the one of a file builds on, or null. */
        final String filamentBase;

        /** Where it came from, in words; the address and the revision are in the profile itself. */
        String sourceName() {
            return provenanceSource.contains("github.com/OrcaSlicer/") ? "OrcaSlicer's Bambu Lab profiles"
                    : provenanceSource.contains("github.com/bambulab/") ? "Bambu Studio's profiles" : provenanceSource;
        }

        Profile(String id, String name, boolean verified, String provenanceSource, String provenanceRevision,
                String printerId, double bedX, double bedY, double buildZ, double nozzle,
                double layerHeight, double firstLayerHeight, double infillPercent, int perimeters, int topLayers,
                int bottomLayers, boolean supports, double supportThresholdDegrees, double travelSpeed,
                double outerWallSpeed, double innerWallSpeed, double infillSpeed, double initialLayerSpeed,
                String filamentId, String filamentName, String material, double filamentDiameter,
                double nozzleTemperature, double firstLayerNozzleTemperature, double bedTemperature,
                double firstLayerBedTemperature, double flowRatio, double maxVolumetricSpeed,
                double fanMinPercent, double fanMaxPercent, Map<String, String> nativeSettings, String filamentBase) {
            if (id == null || name == null || id.trim().length() == 0 || name.trim().length() == 0)
                throw new IllegalArgumentException("Profile identity is empty");
            requireText("printer id", printerId);
            requireText("filament id", filamentId);
            requireText("filament name", filamentName);
            requireText("material", material);
            requireRange("bed X", bedX, 1d, 5_000d);
            requireRange("bed Y", bedY, 1d, 5_000d);
            requireRange("build Z", buildZ, 1d, 5_000d);
            requireRange("nozzle", nozzle, 0.05d, 2d);
            requireRange("layer height", layerHeight, 0.01d, 2d);
            requireRange("first-layer height", firstLayerHeight, 0.01d, 2d);
            requireRange("infill", infillPercent, 0d, 100d);
            if (perimeters < 1 || perimeters > 20 || topLayers < 0 || topLayers > 100
                    || bottomLayers < 0 || bottomLayers > 100)
                throw new IllegalArgumentException("Profile wall or solid-layer count is invalid");
            requireRange("support threshold", supportThresholdDegrees, 0d, 90d);
            requireRange("travel speed", travelSpeed, 0.1d, 2_000d);
            requireRange("outer wall speed", outerWallSpeed, 0.1d, 1_000d);
            requireRange("inner wall speed", innerWallSpeed, 0.1d, 1_000d);
            requireRange("infill speed", infillSpeed, 0.1d, 1_000d);
            requireRange("initial layer speed", initialLayerSpeed, 0.1d, 1_000d);
            requireRange("filament diameter", filamentDiameter, 1d, 4d);
            requireRange("nozzle temperature", nozzleTemperature, 0d, 400d);
            requireRange("first-layer nozzle temperature", firstLayerNozzleTemperature, 0d, 400d);
            requireRange("bed temperature", bedTemperature, 0d, 150d);
            requireRange("first-layer bed temperature", firstLayerBedTemperature, 0d, 150d);
            requireRange("flow ratio", flowRatio, 0.01d, 2d);
            requireRange("max volumetric speed", maxVolumetricSpeed, 0.01d, 200d);
            requireRange("minimum fan", fanMinPercent, 0d, 100d);
            requireRange("maximum fan", fanMaxPercent, 0d, 100d);
            if (fanMinPercent > fanMaxPercent)
                throw new IllegalArgumentException("Profile minimum fan exceeds maximum fan");
            this.id = id;
            this.name = recipeText(name);
            this.verified = verified;
            this.provenanceSource = provenanceSource;
            this.provenanceRevision = provenanceRevision;
            this.printerId = printerId;
            this.bedX = (float) bedX;
            this.bedY = (float) bedY;
            this.buildZ = (float) buildZ;
            this.nozzle = (float) nozzle;
            this.layerHeight = (float) layerHeight;
            this.firstLayerHeight = (float) firstLayerHeight;
            this.infill = (float) (infillPercent / 100.0);
            this.perimeters = perimeters;
            this.topLayers = topLayers;
            this.bottomLayers = bottomLayers;
            this.supports = supports;
            this.supportThresholdDegrees = (float) supportThresholdDegrees;
            this.travelSpeed = (float) travelSpeed;
            this.outerWallSpeed = (float) outerWallSpeed;
            this.innerWallSpeed = (float) innerWallSpeed;
            this.infillSpeed = (float) infillSpeed;
            this.initialLayerSpeed = (float) initialLayerSpeed;
            this.filamentId = filamentId;
            this.filamentName = filamentName;
            this.material = recipeText(material);
            this.filamentDiameter = (float) filamentDiameter;
            this.nozzleTemperature = (float) nozzleTemperature;
            this.firstLayerNozzleTemperature = (float) firstLayerNozzleTemperature;
            this.bedTemperature = (float) bedTemperature;
            this.firstLayerBedTemperature = (float) firstLayerBedTemperature;
            this.flowRatio = (float) flowRatio;
            this.maxVolumetricSpeed = (float) maxVolumetricSpeed;
            this.fanMinPercent = (float) fanMinPercent;
            this.fanMaxPercent = (float) fanMaxPercent;
            this.nativeSettings = Collections.unmodifiableMap(new LinkedHashMap<>(nativeSettings));
            this.filamentBase = filamentBase == null ? null : recipeText(filamentBase);
        }

        public void applyTo(Slicer.Config config) {
            config.layerHeight = layerHeight;
            config.firstLayerHeight = firstLayerHeight;
            config.nozzle = nozzle;
            config.filamentDiameter = filamentDiameter;
            config.infill = infill;
            config.perimeters = perimeters;
            config.topLayers = topLayers;
            config.bottomLayers = bottomLayers;
            config.supports = supports;
            config.supportThresholdDegrees = supportThresholdDegrees;
            config.travelSpeed = travelSpeed;
            config.outerWallSpeed = outerWallSpeed;
            config.innerWallSpeed = innerWallSpeed;
            config.infillSpeed = infillSpeed;
            config.initialLayerSpeed = initialLayerSpeed;
            config.nozzleTemperature = nozzleTemperature;
            config.firstLayerNozzleTemperature = firstLayerNozzleTemperature;
            // Profiles saved by an earlier version hold the hot plate's value here, whatever plate they are for.
            String plate = nativeSettings.get("curr_bed_type");
            config.bedTemperature = plate == null ? bedTemperature
                    : BuildPlate.temperature(nativeSettings, plate, false, bedTemperature);
            config.firstLayerBedTemperature = plate == null ? firstLayerBedTemperature
                    : BuildPlate.temperature(nativeSettings, plate, true, firstLayerBedTemperature);
            config.extrusionMultiplier = flowRatio;
            config.maxVolumetricSpeed = maxVolumetricSpeed;
            config.fanMinPercent = fanMinPercent;
            config.fanMaxPercent = fanMaxPercent;
            config.bedX = bedX;
            config.bedY = bedY;
            config.bedZ = buildZ;
            config.printer = name;
            // The native core expects the material family (for example PLA),
            // while the display name remains the user-facing preset label.
            config.filament = material;
            config.nativeSettings.clear();
            config.nativeSettings.putAll(nativeSettings);
        }

        /** This profile with the values of a recipe that was made from it; itself where nobody changed any. */
        Profile with(Slicer.Config recipe) {
            Slicer.Config own = new Slicer.Config();
            applyTo(own);
            if (SliceRestore.sameConfig(own, recipe)) return this;
            return new Profile(id, name, false, provenanceSource, provenanceRevision, printerId, bedX, bedY, buildZ, nozzle,
                    recipe.layerHeight, recipe.firstLayerHeight, recipe.infill * 100d, recipe.perimeters, recipe.topLayers, recipe.bottomLayers,
                    recipe.supports, recipe.supportThresholdDegrees, recipe.travelSpeed, recipe.outerWallSpeed, recipe.innerWallSpeed,
                    recipe.infillSpeed, recipe.initialLayerSpeed, filamentId, filamentName, material, recipe.filamentDiameter,
                    recipe.nozzleTemperature, recipe.firstLayerNozzleTemperature, recipe.bedTemperature, recipe.firstLayerBedTemperature,
                    recipe.extrusionMultiplier, recipe.maxVolumetricSpeed, recipe.fanMinPercent, recipe.fanMaxPercent, recipe.nativeSettings, filamentBase);
        }

        /** As the app starts it: on the plate the printer comes with. */
        Profile onItsPlate() {
            Slicer.Config start = new Slicer.Config();
            startIn(start);
            return with(start);
        }

        /** Gives a recipe these values, on the plate the printer comes with. */
        void startIn(Slicer.Config config) {
            applyTo(config);
            BuildPlate.use(config, BuildPlate.startsOn(this));
        }

        public String buildVolumeLabel() {
            return String.format(java.util.Locale.US, "%.0f × %.0f × %.0f mm", bedX, bedY, buildZ);
        }

        public String shortLabel() {
            return String.format(java.util.Locale.US, "%.1f mm nozzle · %s", nozzle, material);
        }
    }

    /** Both end up in the recipe, and a recipe with a longer name or a line break in it is refused by everything that keeps one. */
    private static String recipeText(String value) {
        String clean = FileNames.shortened(value.replaceAll("[\\x00-\\x1f\\x7f-\\x9f]+", " ").trim(), MAX_NAME).trim();
        return clean.length() == 0 ? "Unnamed" : clean;
    }

    private static void requireText(String label, String value) {
        if (value == null || value.trim().length() == 0) throw new IllegalArgumentException("Profile " + label + " is empty");
    }

    private static void requireRange(String label, double value, double min, double max) {
        if (Double.isNaN(value) || Double.isInfinite(value) || value < min || value > max)
            throw new IllegalArgumentException("Profile " + label + " is outside its allowed range");
    }
}
