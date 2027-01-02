package com.mbaliga.alloy;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

/**
 * Projects from Bambu Studio, OrcaSlicer and PrusaSlicer: names in the package, settings of single objects, paint, supports by hand and
 * beds. test_app_files.py runs these one by one, and once more with a ZipFile that behaves like the one of Android 8.
 */
public final class AppProjectCheck {
    public static void main(String[] args) throws Exception {
        AppFilesCheck.folder = new File(args[1]);
        AppProjectCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    private static final String MODEL = AppFilesCheck.model(AppFilesCheck.box(1, 20, 20, 10), "<item objectid=\"1\"/>");

    private static JSONObject recipe() throws Exception {
        return new JSONObject().put("version", "1.9").put("printer_settings_id", "Bambu Lab A1 mini 0.4 nozzle").put("printer_model", "Bambu Lab A1 mini")
                .put("print_settings_id", "0.20mm Standard @BBL A1M").put("filament_settings_id", new JSONArray().put("PLA mine")).put("filament_type", new JSONArray().put("PLA"))
                .put("layer_height", "0.2").put("wall_loops", "2").put("sparse_infill_density", "15%").put("enable_support", "0").put("support_type", "tree(auto)")
                .put("top_shell_layers", "5").put("printable_area", new JSONArray().put("0x0").put("180x0").put("180x180").put("0x180"));
    }

    private static ProfileCatalog.Profile mini() throws Exception { return AppRecipeCheck.bundled("a1-mini-0.4-pla-basic.json"); }

    /** A package whose names are not marked as UTF-8, as many programs write it. */
    private static File packed(Charset names, String... entries) throws IOException {
        File file = File.createTempFile("project", ".3mf", AppFilesCheck.folder);
        try (ZipOutputStream zip = new ZipOutputStream(Files.newOutputStream(file.toPath()), StandardCharsets.ISO_8859_1)) {
            for (int index = 0; index < entries.length; index += 2) {
                zip.putNextEntry(new ZipEntry(new String(entries[index].getBytes(names), StandardCharsets.ISO_8859_1)));
                zip.write(entries[index + 1].getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
        }
        return file;
    }

    private static File project(String objects, String... more) throws Exception {
        String[] entries = Arrays.copyOf(new String[]{"3D/3dmodel.model", MODEL, "Metadata/project_settings.config", recipe().toString(),
                "Metadata/model_settings.config", "<config>" + objects.replace('\'', '"') + "</config>"}, 6 + more.length);
        System.arraycopy(more, 0, entries, 6, more.length);
        return packed(StandardCharsets.UTF_8, entries);
    }

    private static MeshModel open(File file) throws IOException {
        try (InputStream input = Files.newInputStream(file.toPath())) { return MeshModel.read("project.3mf", input); }
    }

    /** What the screen says after opening the files. */
    private static ImportReview review(File... files) throws Exception {
        FileRecipe recipe = new FileRecipe();
        ArrayList<String> leftOut = new ArrayList<>(), painted = new ArrayList<>();
        for (File file : files) {
            recipe.add(file);
            MeshModel model = open(file);
            leftOut.addAll(model.leftOut);
            painted.addAll(model.painted);
        }
        return recipe.review(mini(), leftOut, painted);
    }

    // ---- plates of a Bambu project

    private static String plate(int id, String more, int objects) {
        String text = "<plate><metadata key='plater_id' value='" + id + "'/><metadata key='plater_name' value=''/><metadata key='locked' value='false'/>" + more;
        for (int index = 0; index < objects; index++)
            text += "<model_instance><metadata key='object_id' value='2'/><metadata key='instance_id' value='" + index + "'/><metadata key='identify_id' value='7" + index + "'/></model_instance>";
        return text + "</plate>";
    }

    /** Bambu Studio lists the empty plates of a project as well. */
    static void emptyPlatesDoNotKeepAProjectFromOpening() throws Exception {
        String one = plate(1, "", 1), two = plate(2, "", 2);
        for (String plates : new String[]{one, one + plate(2, "", 0), plate(1, "", 0) + two, plate(1, "", 0) + plate(2, "", 0) + plate(3, "", 1), one + one, ""})
            require(!BambuPlateAssignmentExtractor.hasMultiplePlates(project(plates)), plates);
        require(BambuPlateAssignmentExtractor.hasMultiplePlates(project(one + two)), "two plates with objects");
        require(BambuPlateAssignmentExtractor.hasMultiplePlates(project(one + plate(2, "", 0) + plate(3, "", 1))), "the first and the third");
    }

    /** A plate can have another bed than the project, and is as warm as that one wants. */
    static void thePlateThatIsUsedBringsItsOwnBed() throws Exception {
        String bed = "<metadata key='bed_type' value='%s'/>", spiral = "<metadata key='spiral_mode' value='true'/>";
        JSONObject settings = recipe().put("curr_bed_type", "Textured PEI Plate").put("textured_plate_temp", new JSONArray().put("65")).put("cool_plate_temp", new JSONArray().put("35"))
                .put("eng_plate_temp", new JSONArray().put("0")).put("spiral_mode", "0");
        String[][] cases = {{plate(1, "", 1), "Textured PEI Plate", "0"}, {plate(1, String.format(bed, "Cool Plate"), 1), "Cool Plate", "0"},
                {plate(1, String.format(bed, "Engineering Plate"), 0) + plate(2, String.format(bed, "Cool Plate") + spiral, 1), "Cool Plate", "1"},
                {plate(1, String.format(bed, "Default Plate"), 1) + plate(2, String.format(bed, "Cool Plate"), 0), "Textured PEI Plate", "0"}};
        for (String[] each : cases) {
            File file = packed(StandardCharsets.UTF_8, "3D/3dmodel.model", MODEL, "Metadata/project_settings.config", settings.toString(),
                    "Metadata/model_settings.config", "<config>" + each[0].replace('\'', '"') + "</config>");
            JSONObject read = new JSONObject(new String(BambuFilamentSlots.read(file).settings, StandardCharsets.UTF_8));
            require(read.getString("curr_bed_type").equals(each[1]) && read.getString("spiral_mode").equals(each[2]), read + " for " + each[0]);
            ProfileCatalog.Profile profile = ProfileCatalog.importBambu(mini(), new byte[][]{BambuFilamentSlots.read(file).settings});
            require(profile.bedTemperature == (each[1].startsWith("Cool") ? 35f : 65f), each[1] + " at " + profile.bedTemperature);
        }
    }

    // ---- names in the package

    static void namesWithoutAMarkAreFound() throws Exception {
        File file = packed(StandardCharsets.UTF_8, "3D/3dmodel.model", MODEL, "Metadata/project_settings.config", recipe().put("wall_loops", "4").toString(),
                "Metadata/model_settings.config", "<config><object id=\"1\"/></config>");
        AppFilesCheck.size(open(file), 20, 20, 10);
        require(!BambuPlateAssignmentExtractor.hasMultiplePlates(file), "one plate");
        require(BambuProjectSettingsExtractor.extract(file) != null, "the settings");
        ImportReview review = review(file);
        require(review.profile != null && review.profile.perimeters == 4, review.message("mine"));
    }

    /** A model file with letters in its name, written as a Mac does it and as an old Windows program does it, and one that says how it is written. */
    static void lettersInTheNamesOfModelFiles() throws Exception {
        String root = AppFilesCheck.model("<object id=\"2\" type=\"model\"><components><component objectid=\"1\" p:path=\"/3D/Objects/Stück é.model\"/></components></object>",
                "<item objectid=\"2\"/>");
        String part = AppFilesCheck.model(AppFilesCheck.box(1, 20, 20, 10), "");
        String[] entries = {"3D/3dmodel.model", root, "3D/Objects/Stück é.model", part, "Metadata/Notizen für später – 你好.txt", "x"};
        AppFilesCheck.size(open(packed(StandardCharsets.UTF_8, entries)), 20, 20, 10);
        entries[4] = "Metadata/Größe.txt";
        AppFilesCheck.size(open(packed(Charset.forName("IBM437"), entries)), 20, 20, 10);
        AppFilesCheck.size(AppFilesCheck.read3mf(entries), 20, 20, 10);
    }

    /** The reader of names gives back the bytes that it read, which is what an Android before 14 asks it for. */
    static void everyNameLeadsBackToItsBytes() throws Exception {
        for (Charset names : new Charset[]{StandardCharsets.UTF_8, Charset.forName("IBM437")}) {
            File file = packed(names, "plain.txt", "a", "Größe/é.txt", "b", "½ ß Σ.txt", "c");
            try (ZipFile zip = new ZipFile(file, ZipNames.lenient())) {
                StringBuilder read = new StringBuilder();
                for (java.util.Enumeration<? extends ZipEntry> all = zip.entries(); all.hasMoreElements(); )
                    try (InputStream input = zip.getInputStream(all.nextElement())) { read.append((char) input.read()); }
                require(read.toString().equals("abc"), names + ": " + read);
                for (String name : new String[]{"plain.txt", "Größe/é.txt", "½ ß Σ.txt"}) require(zip.getEntry(name) != null, names + ": " + name);
                require(zip.getEntry("missing ü.txt") == null, "a name that is not there");
            }
        }
        require(Arrays.equals("Ü".getBytes(StandardCharsets.UTF_8), "Ü".getBytes(ZipNames.lenient())), "a new name is UTF-8");
    }

    // ---- settings of single objects

    private static String set(String key, String value) { return "<metadata key='" + key + "' value='" + value + "'/>"; }

    static void whatIsSetOnTheOnlyObjectIsInTheRecipe() throws Exception {
        for (String settings : new String[]{
                set("name", "Bracket") + set("extruder", "1") + set("enable_support", "1") + set("sparse_infill_density", "50%") + set("wall_loops", "5") + set("layer_height", "0.12")
                        + "<part id='1' subtype='normal_part'>" + set("name", "Body") + set("matrix", "1 0 0 0") + set("source_file", "a.stl") + "</part>",
                // On the part it counts over the object.
                set("name", "Bracket") + set("wall_loops", "3") + set("enable_support", "1") + set("layer_height", "0.12") + "<part id='1' subtype='normal_part'>"
                        + set("name", "Bracket") + set("wall_loops", "5") + set("sparse_infill_density", "50%") + "</part>"}) {
            ImportReview review = review(project("<object id='1'>" + settings + "</object>"));
            ProfileCatalog.Profile got = review.profile;
            require(got != null && got.supports && got.perimeters == 5 && got.infill == 0.5f && got.layerHeight == 0.12f && got.topLayers == 5, review.message("mine"));
            require(review.notUsed.isEmpty(), "" + review.notUsed);
            String said = review.message("mine");
            require(said.contains("“Bracket” has settings of its own") && said.contains("supports on") && said.contains("infill 50%") && said.contains("5 walls")
                    && said.contains("layer height 0.12 mm") && !said.contains("source") && !said.contains("extruder"), said);
        }
        // Where every object says the same, or what the project says anyway, nothing is lost and nothing is asked.
        String same = set("wall_loops", "5") + set("top_shell_layers", "5");
        ImportReview both = review(project("<object id='1'>" + set("name", "A") + same + "</object><object id='2'>" + set("name", "B") + same + "</object>"));
        require(both.profile.perimeters == 5 && both.notUsed.isEmpty() && both.message("mine").contains("The objects have settings of their own"), both.message("mine"));
    }

    static void whatOneRecipeCannotHoldIsNamed() throws Exception {
        ImportReview two = review(project("<object id='1'>" + set("name", "Box") + set("wall_loops", "5") + set("sparse_infill_density", "50%") + "</object><object id='2'>"
                + set("name", "Lid") + set("wall_loops", "2") + "<part id='1' subtype='normal_part'>" + set("name", "Top") + "</part><part id='2' subtype='normal_part'>"
                + set("name", "Rim") + set("enable_support", "1") + "</part><part id='3' subtype='modifier_part'>" + set("name", "Zone") + set("wall_loops", "9") + "</part></object>"));
        require(two.notUsed.equals(Arrays.asList("5 walls and infill 50% for “Box”", "supports on for “Rim”")), "" + two.notUsed);
        require(two.profile == null || two.profile.perimeters == 2 && !two.profile.supports, "one object's settings are not everybody's");
        require(!two.isEmpty() && two.message("mine").contains("• 5 walls and infill 50% for “Box”") && !two.message("mine").contains("9 walls"), two.message("mine"));
        // A setting that Alloy has no place for is named, also with one object.
        ImportReview fuzzy = review(project("<object id='1'>" + set("name", "Vase") + set("fuzzy_skin", "external") + "</object>"));
        require(fuzzy.notUsed.equals(Arrays.asList("fuzzy skin external for “Vase”")) && fuzzy.title().length() > 0, "" + fuzzy.notUsed);
        // Two files that are opened together are one plate.
        ImportReview pair = review(project("<object id='1'>" + set("name", "One") + set("wall_loops", "4") + "</object>"), project("<object id='1'>" + set("name", "Two") + "</object>"));
        require(pair.notUsed.equals(Arrays.asList("4 walls for “One”")), "" + pair.notUsed);
        // Without a recipe in the file there is none to put them in. PrusaSlicer has names of its own.
        File prusa = packed(StandardCharsets.UTF_8, "3D/3dmodel.model", MODEL, "Metadata/Slic3r_PE_model.config", ("<config><object id='1' instances_count='1'><metadata type='object' key='name' value='Hook'/>"
                + "<metadata type='object' key='perimeters' value='6'/><volume firstid='0' lastid='11'><metadata type='volume' key='name' value='Hook'/><metadata type='volume' key='volume_type' value='ModelPart'/>"
                + "<metadata type='volume' key='source_file' value='h.stl'/><metadata type='volume' key='fill_density' value='40%'/></volume></object></config>").replace('\'', '"'));
        require(review(prusa).notUsed.equals(Arrays.asList("6 walls and infill 40% for “Hook”")), "" + review(prusa).notUsed);
        require(review(project("<object id='1'>" + set("name", "Plain") + "</object>")).notUsed.isEmpty(), "nothing to say");
    }

    static void heightsWithSettingsOfTheirOwnAreNamed() throws Exception {
        String object = "<object id='4'>" + set("name", "Tower") + "</object>";
        ImportReview review = review(project(object, "Metadata/layer_heights_profile.txt", "object_id=1|0.0;0.2;5.0;0.2;9.0;0.08;10.0;0.08\n",
                "Metadata/layer_config_ranges.xml", "<?xml version=\"1.0\"?><objects><object id=\"1\"><range min_z=\"2\" max_z=\"4.5\"><option opt_key=\"extruder\">0</option>"
                        + "<option opt_key=\"layer_height\">0.2</option><option opt_key=\"sparse_infill_density\">80%</option></range>"
                        + "<range min_z=\"6\" max_z=\"8\"><option opt_key=\"layer_height\">0.2</option></range></object></objects>",
                "Metadata/custom_gcode_per_layer.xml", "<custom_gcodes_per_layer><plate><plate_info id=\"1\"/><layer top_z=\"6.2\" type=\"1\" extruder=\"1\" color=\"\" extra=\"\" gcode=\"M400 U1\"/></plate></custom_gcodes_per_layer>"));
        require(review.notUsed.equals(Arrays.asList("a layer height that varies for “Tower”", "infill 80% from 2 to 4.5 mm for “Tower”", "a pause at 6.2 mm")), "" + review.notUsed);
        // The same height everywhere, and the one of the recipe, is no news.
        require(review(project(object, "Metadata/layer_heights_profile.txt", "object_id=1|0.0;0.2;10.0;0.2\n")).notUsed.isEmpty(), "an even height");
        require(review(project(object, "Metadata/layer_heights_profile.txt", "object_id=1|0.0;0.1;10.0;0.1\n")).notUsed.equals(Arrays.asList("a layer height of 0.1 mm for “Tower”")), "a height of its own");
        // A list that is damaged keeps nothing from opening.
        require(review(project(object, "Metadata/layer_config_ranges.xml", "<objects><object id=\"1\"><range")).notUsed.equals(Arrays.asList("settings for single heights, which could not be read")), "a damaged list");
    }

    static void paintIsNamed() throws Exception {
        String painted = MODEL.replaceFirst("<triangle ", "<triangle paint_supports=\"4\" paint_seam=\"8\" ").replaceFirst("v3=\"1\"/>", "v3=\"1\" paint_color=\"\"/>");
        File file = packed(StandardCharsets.UTF_8, "3D/3dmodel.model", painted, "Metadata/project_settings.config", recipe().put("enable_support", "1").put("support_type", "tree(manual)").toString(),
                "Metadata/model_settings.config", "<config><object id=\"1\"><metadata key=\"name\" value=\"Dragon\"/></object></config>");
        ImportReview review = review(file);
        require(review.notUsed.equals(Arrays.asList("painted supports on “Dragon”", "a painted seam on “Dragon”")), "" + review.notUsed);
        MeshModel two = MeshModel.combine("both", new ArrayList<>(Arrays.asList(open(file), AppFilesCheck.box20())), new String[]{"a", "b"}, 180f);
        require(two.painted.size() == 2, "with other models: " + two.painted);
        MeshModel other = AppFilesCheck.read3mf("3D/3dmodel.model", MODEL.replaceFirst("<triangle ", "<triangle slic3rpe:custom_supports=\"4\" ").replaceFirst("<model ", "<model xmlns:slic3rpe=\"http://schemas.slic3r.org/3mf/2017/06\" "));
        require(other.painted.equals(Arrays.asList("painted supports")), "" + other.painted);
    }

    // ---- supports by hand, and beds

    static void supportsByHandAreNotAutomaticOnes() throws Exception {
        for (String type : new String[]{"tree(manual)", "normal(manual)"}) {
            ProfileCatalog.Imported got = ProfileCatalog.importPresets(mini(), new byte[][]{recipe().put("enable_support", "1").put("support_type", type).toString().getBytes(StandardCharsets.UTF_8)}, BundledPresets.NONE);
            require(!got.profile.supports && String.join(" ", got.notes).contains("only where they were painted"), type + ": " + got.notes);
        }
        for (String type : new String[]{"tree(auto)", "normal(auto)"}) {
            ProfileCatalog.Imported got = ProfileCatalog.importPresets(mini(), new byte[][]{recipe().put("enable_support", "1").put("support_type", type).toString().getBytes(StandardCharsets.UTF_8)}, BundledPresets.NONE);
            require(got.profile.supports && !String.join(" ", got.notes).contains("painted"), type + ": " + got.notes);
        }
        ProfileCatalog.Imported off = ProfileCatalog.importPresets(mini(), new byte[][]{recipe().put("support_type", "tree(manual)").toString().getBytes(StandardCharsets.UTF_8)}, BundledPresets.NONE);
        require(!off.profile.supports && !String.join(" ", off.notes).contains("painted"), "without supports there is nothing to say");
    }

    private static ProfileCatalog.Profile bed(Object... corners) throws Exception {
        JSONArray area = new JSONArray();
        for (Object corner : corners) area.put(corner);
        return ProfileCatalog.importBambu(mini(), new byte[][]{recipe().put("printer_model", "Shop printer").put("printable_area", area).toString().getBytes(StandardCharsets.UTF_8)});
    }

    static void aBedThatStartsInItsMiddleIsRefused() throws Exception {
        ProfileCatalog.Profile front = bed("0x0", "250x0", "250x210", "0x210"), over = bed("-3x-2", "220x-2", "220x220", "-3x220");
        require(front.bedX == 250f && front.bedY == 210f && over.bedX == 220f && over.bedY == 220f, front.bedX + " " + over.bedX);
        for (String[] middle : new String[][]{{"-100x-100", "100x-100", "100x100", "-100x100"}, {"100x0", "0x100", "-100x0", "0x-100"}}) try {
            throw new AssertionError("a bed of " + bed((Object[]) middle).bedX + " mm");
        } catch (IOException expected) { require(expected.getMessage().contains("middle of its bed"), expected.getMessage()); }
    }

    // ---- models with more triangles than are looked at

    static void aVeryDetailedModelIsNotCalledFaulty() throws Exception {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        // 9,000 boxes side by side make a plate of 108,000 triangles.
        for (int box = 0; box < 9_000; box++) AppFilesCheck.solid(vertices, triangles, box % 100, box % 100 + 0.5f, box / 100, box / 100 + 0.5f, 0, 5);
        MeshModel model = MeshModel.generated("fine", vertices, triangles, null);
        PreparationValidator.Report report = PreparationValidator.validate(model, new Slicer.Config(), null);
        String said = report.message();
        require(!said.toLowerCase().contains("topology") && !said.contains("deferred") && said.contains("This model is too detailed to check for holes."), said);
        for (String warning : report.warnings) require(!warning.contains("holes") && !warning.contains("surface of the model"), "not a warning: " + warning);
        require(model.geometryReport().summary().equals("too detailed to check for holes"), model.geometryReport().summary());
        MeshModel open = MeshModel.generated("open", new ArrayList<>(vertices.subList(0, 24)), new ArrayList<>(triangles.subList(0, 33)), null);
        require(PreparationValidator.validate(open, new Slicer.Config(), null).message().contains("The surface of the model has 3 open edges."), "a hole is still named");
    }

    private static String names(MeshModel model) {
        ArrayList<String> names = new ArrayList<>();
        for (MeshModel.Part part : model.parts) names.add(part.name);
        return String.join(" | ", names);
    }

    private static String wrapper(int id, int... parts) {
        StringBuilder text = new StringBuilder("<object id=\"" + id + "\" type=\"model\"><components>");
        for (int part : parts) text.append("<component objectid=\"").append(part).append("\"/>");
        return text.append("</components></object>").toString();
    }

    private static String settings(int object, String name, String... parts) {
        StringBuilder text = new StringBuilder("<object id=\"" + object + "\">" + (name == null ? "" : "<metadata key=\"name\" value=\"" + name + "\"/>"));
        for (int index = 0; index < parts.length; index += 2)
            text.append("<part id=\"").append(parts[index]).append("\" subtype=\"normal_part\"><metadata key=\"name\" value=\"").append(parts[index + 1]).append("\"/></part>");
        return text.append("</object>").toString();
    }

    /** Bambu Studio writes an object as a wrapper around its parts, and their names only into the settings beside the model. */
    static void partsAreCalledWhatTheyWereCalled() throws Exception {
        String boxes = AppFilesCheck.box(1, 20, 20, 10) + AppFilesCheck.box(3, 20, 20, 10) + AppFilesCheck.box(5, 20, 20, 10);
        String at = " transform=\"1 0 0 0 1 0 0 0 1 ", build = "<item objectid=\"2\"/><item objectid=\"4\"" + at + "40 0 0\"/>";
        String two = AppFilesCheck.model(boxes + wrapper(2, 1) + wrapper(4, 3), build);
        String[][] cases = {
                {two, settings(2, "Lid.stl", "1", "Lid.stl") + settings(4, "Box.stl", "3", "body"), "Lid.stl | Box.stl"},
                {two, settings(2, "Lid.stl", "1", "Lid.stl") + settings(4, "Lid.stl", "3", "Lid.stl"), "Lid.stl | Lid.stl 2"},
                {two, settings(2, null, "1", "Lid.stl"), "Lid.stl | Part 2"},
                {two, "", "Part 1 | Part 2"},
                {AppFilesCheck.model(boxes + wrapper(2, 1, 3, 5).replace("objectid=\"3\"", "objectid=\"3\"" + at + "40 0 0\"").replace("objectid=\"5\"", "objectid=\"5\"" + at + "80 0 0\""), "<item objectid=\"2\"/>"),
                        settings(2, "Lamp", "1", "Lamp", "3", "Shade"), "Lamp | Lamp · Shade | Lamp · Part 3"},
                // In one place they print as one, and that is the lamp.
                {AppFilesCheck.model(boxes + wrapper(2, 1, 3, 5), "<item objectid=\"2\"/>"), settings(2, "Lamp", "1", "Foot", "3", "Shade"), "Lamp"},
                {two.replace("<object id=\"2\"", "<object id=\"2\" name=\"In the model\""), settings(2, "Beside it"), "In the model | Part 2"}};
        for (String[] each : cases) {
            String found = names(open(packed(StandardCharsets.UTF_8, "3D/3dmodel.model", each[0], "Metadata/model_settings.config", "<config>" + each[1] + "</config>")));
            require(found.equals(each[2]), found + ", not " + each[2]);
        }
        MeshModel left = open(packed(StandardCharsets.UTF_8, "3D/3dmodel.model", two.replace("<item objectid=\"2\"", "<item printable=\"0\" objectid=\"2\""),
                "Metadata/model_settings.config", "<config>" + settings(2, "Case") + "</config>"));
        require(left.leftOut.equals(Arrays.asList("Case (marked not to print)")) && left.parts.length == 1, "" + left.leftOut);
        // PrusaSlicer names the object and its volumes in a file of its own.
        String prusa = "<config><object id=\"1\"><metadata type=\"object\" key=\"name\" value=\"Hook\"/><volume firstid=\"0\" lastid=\"5\"><metadata type=\"volume\" key=\"name\" value=\"Hook\"/></volume>"
                + "<volume firstid=\"6\" lastid=\"11\"><metadata type=\"volume\" key=\"name\" value=\"Screw\"/></volume></object></config>";
        String hook = names(open(packed(StandardCharsets.UTF_8, "3D/3dmodel.model", MODEL, "Metadata/Slic3r_PE_model.config", prusa)));
        require(hook.equals("Hook | Hook · Screw"), hook);
    }
}
