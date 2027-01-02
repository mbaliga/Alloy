package com.mbaliga.alloy;

import android.app.AlertDialog;
import android.app.Dialog;
import android.content.Context;
import android.content.res.Resources;
import android.os.Handler;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ListView;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.TreeMap;

/**
 * Opens every page of the app without a phone, lays it out for small, large and sideways screens and for large letters, and says what is
 * cut off, squeezed or out of reach. parity/test_screens.py runs it. Usage: ScreensCheck folder assets res width,height,letters ...
 */
public final class ScreensCheck {
    private static final TreeMap<String, LinkedHashSet<String>> FAULTS = new TreeMap<>();
    private static MainActivity activity;
    private static String page, screen;

    public static void main(String[] args) throws Exception {
        Context.assets = new File(args[1]);
        Resources.res = new File(args[2]);
        int pages = 0;
        for (int index = 3; index < args.length; index++) {
            String[] size = args[index].split(",");
            Resources.widthDp = Integer.parseInt(size[0]);
            Resources.heightDp = Integer.parseInt(size[1]);
            Resources.fontScale = Float.parseFloat(size[2]);
            screen = args[index];
            Context.folder = new File(args[0], "" + index);
            HashMap<String, MemoryPreferences> settings = new HashMap<>();
            Context.settings = name -> settings.computeIfAbsent(name, ignored -> new MemoryPreferences());
            try { pages = Math.max(pages, open()); }
            catch (Throwable error) { error.printStackTrace(); System.exit(1); }
        }
        for (Map.Entry<String, LinkedHashSet<String>> fault : FAULTS.entrySet()) System.out.println(fault.getKey() + "  [" + String.join(" ", fault.getValue()) + "]");
        System.out.println(pages + " pages");
        System.exit(0);
    }

    /** Lets everything run that the app put off or gave to another thread. */
    private static void settle() throws Exception {
        // Some of it puts itself off again and again, like a clock.
        for (int quiet = 0, ran = 0; quiet < 15 && ran < 60; ) {
            if (Handler.next()) { quiet = 0; ran++; }
            else { quiet++; Thread.sleep(2); }
        }
    }

    private static int open() throws Exception {
        activity = new MainActivity();
        activity.onCreate(null);
        for (int wait = 0; wait < 400 && field("model") == null; wait++) settle();
        if (field("model") == null) throw new AssertionError("no model was opened: " + Toast.last);
        settle();
        Dialog.OPENED.clear();
        LinkedHashMap<String, Runnable> pages = new LinkedHashMap<>();
        for (Method method : MainActivity.class.getDeclaredMethods())
            if (method.getName().matches("show[A-Z]\\w*") && method.getParameterCount() == 0 && !method.getName().equals("showEmptyPlate")) pages.put(method.getName(), () -> call(method.getName(), new Class<?>[0]));
        // Pages that belong to something.
        for (int step = 0; step < 3; step++) { final int at = step; pages.put("showFirstRunOnboarding " + step, () -> call("showFirstRunOnboarding", new Class<?>[]{int.class}, at)); }
        for (RecipeSection section : RecipeSection.values()) pages.put("showRecipe " + section.name(), () -> call("showRecipe", new Class<?>[]{RecipeSection.class}, section));
        pages.put("showPart", () -> call("showPart", new Class<?>[]{int.class}, 0));
        pages.put("showPartTransform", () -> call("showPartTransform", new Class<?>[]{int.class}, 0));
        for (ModelWorkbench.Primitive primitive : ModelWorkbench.Primitive.values())
            pages.put("showPrimitiveDimensions " + primitive.name(), () -> call("showPrimitiveDimensions", new Class<?>[]{ModelWorkbench.Primitive.class}, primitive));
        pages.put("showImportFailure", () -> call("showImportFailure", new Class<?>[]{Throwable.class}, new java.io.IOException(ModelFormats.NO_STEP)));
        pages.put("showSliceProgressLoader", () -> call("showSliceProgressLoader", new Class<?>[]{int.class, String.class}, 40, "Drawing the walls of layer 40"));
        pages.put("explainUnsupported", () -> call("explainUnsupported", new Class<?>[]{String.class}, "Tree supports"));
        LearningCatalog guide = LearningCatalog.load(activity.getAssets());
        for (String kind : new String[]{"start", "cheatsheet", "faq"}) pages.put("showLearnArticles " + kind, () -> call("showLearnArticles", new Class<?>[]{java.util.List.class, String.class}, guide.ofKind(kind), "Questions"));
        pages.put("showTroubleshooting", () -> call("showTroubleshooting", new Class<?>[]{LearningCatalog.class}, guide));
        pages.put("showInventoryItem", () -> call("showInventoryItem", new Class<?>[]{InventoryStore.Item.class}, ((InventoryStore) field("inventoryStore")).items().get(9)));
        for (PrinterCapabilityCatalog.Printer printer : PrinterCapabilityCatalog.load(activity.getAssets()).printers) pages.put("what fits the " + printer.name, () -> everyRow(printer));
        int opened = 0;
        for (int round = 0; round < 2; round++) {
            for (Map.Entry<String, Runnable> each : pages.entrySet()) {
                page = each.getKey() + (round == 0 ? "" : " after slicing");
                int before = Dialog.OPENED.size();
                each.getValue().run();
                settle();
                for (Dialog dialog : new ArrayList<>(Dialog.OPENED.subList(before, Dialog.OPENED.size()))) { look(dialog); opened++; }
                for (Dialog dialog : new ArrayList<>(Dialog.OPENED)) dialog.dismiss();
                Dialog.OPENED.clear();
            }
            page = "main screen" + (round == 0 ? "" : " after slicing");
            fill(activity.content, dp(Resources.widthDp), dp(Resources.heightDp - 48));
            opened++;
            if (round > 0) {
                opened += questions();
                page = "empty plate";
                call("showEmptyPlate", new Class<?>[0]);
                fill(activity.content, dp(Resources.widthDp), dp(Resources.heightDp - 48));
                break;
            }
            Slicer.Config recipe = (Slicer.Config) field("config");
            set("slice", new LegacyOfflineEngine().slice((MeshModel) field("model"), recipe, null));
            call("refreshActions", new Class<?>[0]);
        }
        return opened;
    }

    /** Questions that come only when there is something to lose: words, and below them something to choose. */
    private static int questions() throws Exception {
        call("layCurrentModelFlat", new Class<?>[0]);
        for (int wait = 0; wait < 400 && (Boolean) field("modeling"); wait++) settle();
        InventoryStore stock = (InventoryStore) field("inventoryStore");
        java.io.ByteArrayOutputStream saved = new java.io.ByteArrayOutputStream();
        ProjectArchive.write(saved, 0, ((PlateStore) field("plateStore")).plates(), (Slicer.Config) field("config"), uri -> new java.io.FileInputStream(uri.getPath()), stock.snapshot(), null,
                new ArrayList<>(), (ProfileCatalog.Profile) field("profile"));
        stock.addCustom("Belt", "Spare", "each", 3, 0, 30, "");
        call("putProjectAway", new Class<?>[]{boolean.class}, false);
        ProjectArchive.ImportedProject other = ProjectArchive.read(new java.io.ByteArrayInputStream(saved.toByteArray()), activity.getFilesDir());
        LinkedHashMap<String, Runnable> questions = new LinkedHashMap<>();
        questions.put("open a project", () -> call("offerImportedProject", new Class<?>[]{ProjectArchive.ImportedProject.class, String.class, android.net.Uri.class}, other, "Lamp for the long hallway, second try.alloy.zip", null));
        // A recipe of one's own, on a plate that no other material has a temperature for.
        Slicer.Config mine = (Slicer.Config) field("config");
        BuildPlate.change(mine.nativeSettings, BuildPlate.DEFAULT, 60f, 60f, "Textured Cool Plate");
        mine.nozzleTemperature = 231f;
        ProfileCatalog.Profile petg = ProfileCatalog.loadMaterialProfiles(activity.getAssets(), "bambu.a1-mini").get(2);
        RecipeChange change = new RecipeChange((ProfileCatalog.Profile) field("profile"), mine, petg, null);
        questions.put("recipe after another material", () -> call("recipeForm", new Class<?>[]{RecipeSection.class, RecipeChange.class}, RecipeSection.MATERIAL, change));
        questions.put("another material", () -> { call("showMaterialRecipePicker", new Class<?>[0]); StartCheck.find("PETG HF").performClick(); });
        questions.put("how warm is the plate", () -> call("applyBundledProfile", new Class<?>[]{RecipeChange.class}, change));
        questions.put("a preset over a recipe of one's own", () -> call("offerImportedRecipe", new Class<?>[]{int.class, ProfileCatalog.Imported.class}, 0, preset()));
        questions.put("a plate the filament is not made for", () -> {
            Slicer.Config cold = mine.copy();
            BuildPlate.use(cold, "Cool Plate");
            call("applyBundledProfile", new Class<?>[]{RecipeChange.class}, new RecipeChange((ProfileCatalog.Profile) field("profile"), cold, pick("PETG Basic"), null));
        });
        // More than one plate.
        questions.put("a full plate", () -> {
            try { call("addToPlate", new Class<?>[]{MeshModel.class, String.class, boolean.class, String.class}, ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "plate", 150, 150, 10), "Mounting plate for the lamp, third try.stl", true, "It was not added"); }
            catch (java.io.IOException error) { throw new AssertionError(error); }
        });
        PlateStore plates = (PlateStore) field("plateStore");
        PlateStore.Plate first = plates.plates().get(0);
        for (int plate = 1; plate < 3; plate++) {
            plates.save(new PlateStore.Plate(plate, "Plate " + (plate + 1) + "  ·  Gasket for the lid, second try.stl", first.uris, first.names, 1f, 0f, -1, new ArrayList<>()));
            plates.saveRecipe(plate, new PlateRecipes.Recipe(mine, pick(plate == 1 ? "PVA" : "PETG Basic")));
        }
        questions.put("the plates", () -> call("showPlates", new Class<?>[0]));
        BatchSliceJobController.BatchResult sliced = BatchSliceJobController.run(activity.getContentResolver(), activity.getFilesDir(), plates.plates(), new Slicer.Config(), new LegacyOfflineEngine(), null, null);
        questions.put("all plates are sliced", () -> call("showBatchSummary", new Class<?>[]{BatchSliceJobController.BatchResult.class}, sliced));
        questions.put("a batch with a hole", () -> {
            try { set("lastBatch", sliced); } catch (Exception error) { throw new AssertionError(error); }
            call("exportBatchArchive", new Class<?>[0]);
        });
        questions.put("several without room", () -> {
            try {
                ArrayList<MeshModel> bodies = new ArrayList<>();
                ArrayList<Integer> left = new ArrayList<>();
                for (int index = 0; index < 9; index++) { bodies.add(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "Mounting plate for the lamp, number " + index + ".stl", 50, 50, 10)); if (index > 1) left.add(index); }
                call("sayNoRoom", new Class<?>[]{java.util.List.class, java.util.List.class, String.class, java.util.function.Consumer.class}, bodies, left, " It fits only turned, on a plate of its own.", null);
            } catch (java.io.IOException error) { throw new AssertionError(error); }
        });
        questions.put("more plates are needed", () -> call("offerNewPlates", new Class<?>[]{java.util.List.class}, java.util.Arrays.asList(java.util.Arrays.asList(0, 1, 2, 3, 4, 5, 6), java.util.Arrays.asList(7, 8), java.util.Arrays.asList(9))));
        questions.put("more plates than there are", () -> {
            ArrayList<java.util.List<Integer>> many = new ArrayList<>();
            for (int plate = 0; plate < 9; plate++) many.add(java.util.Arrays.asList(plate));
            call("offerNewPlates", new Class<?>[]{java.util.List.class}, many);
        });
        questions.put("parts that no plate is left for", () -> {
            try {
                ArrayList<MeshModel> bodies = new ArrayList<>();
                for (int index = 0; index < 9; index++) bodies.add(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "Mounting plate for the lamp, number " + index + ".stl", 50, 50, 10));
                set("partsOver", MeshModel.combine("kit", bodies));
                call("sayPartsOver", new Class<?>[0]);
            } catch (Exception error) { throw new AssertionError(error); }
        });
        questions.put("two long parts and one that fits no way", () -> {
            try {
                ArrayList<MeshModel> bodies = new ArrayList<>();
                for (String side : new String[]{"left", "right", "back"}) bodies.add(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "Mounting plate for the lamp, " + side + " side.stl", 195, side.equals("back") ? 150 : 16, 10));
                bodies.add(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "Foot of the lamp.stl", 50, 50, 10));
                call("sayTooLarge", new Class<?>[]{PlateRoom.class}, PlateRoom.of(MeshModel.combine("kit", bodies), new Slicer.Config(), "A1 mini", new ArrayList<>(), 7));
            } catch (Exception error) { throw new AssertionError(error); }
        });
        for (float length : new float[]{195f, 200f}) questions.put("a part of " + length + " mm in a kit", () -> {
            try {
                ArrayList<MeshModel> bodies = new ArrayList<>();
                bodies.add(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "Foot of the lamp, right side.stl", 50, 50, 10));
                bodies.add(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "Mounting plate for the lamp, long side.stl", length, length == 195f ? 16 : 150, 10));
                call("sayTooLarge", new Class<?>[]{PlateRoom.class}, PlateRoom.of(MeshModel.combine("kit", bodies), new Slicer.Config(), "A1 mini", ProfileCatalog.loadInitial(activity.getAssets()), 7));
            } catch (Exception error) { throw new AssertionError(error); }
        });
        questions.put("a plate that a step leaves", () -> call("sayStillThere", new Class<?>[]{java.util.List.class}, java.util.Arrays.asList(1, 2, 6)));
        questions.put("the other plates too", () -> {
            try {
                ProfileCatalog.Profile p1s = ProfileCatalog.loadInitialByPrinterId(activity.getAssets(), "bambu.p1s");
                set("profile", p1s);
                call("offerPrinterToOtherPlates", new Class<?>[]{ProfileCatalog.Profile.class}, p1s);
            } catch (Exception error) { throw new AssertionError(error); }
        });
        questions.put("a material beside one from a file", () -> {
            try { set("profile", preset().profile); } catch (Exception error) { throw new AssertionError(error); }
            call("showMaterialRecipePicker", new Class<?>[0]);
            StartCheck.find("PETG HF").performClick();
        });
        for (Map.Entry<String, Runnable> each : questions.entrySet()) {
            page = each.getKey();
            Dialog.OPENED.clear();
            each.getValue().run();
            settle();
            if (Dialog.OPENED.isEmpty()) fault(null, "asks nothing");
            for (Dialog dialog : new ArrayList<>(Dialog.OPENED)) { look(dialog); dialog.dismiss(); }
        }
        Dialog.OPENED.clear();
        return questions.size();
    }

    /** A print preset and a filament, over whatever is in use. */
    static ProfileCatalog.Imported preset() {
        String process = "{\"type\":\"process\",\"name\":\"0.20mm Strong for brackets\",\"inherits\":\"0.20mm Standard @BBL A1M\",\"wall_loops\":\"4\"}";
        try { return ProfileCatalog.importPresets(pick("PLA Basic"), new byte[][]{process.getBytes(java.nio.charset.StandardCharsets.UTF_8)}, BundledPresets.load(activity.getAssets())); }
        catch (java.io.IOException error) { throw new AssertionError(error); }
    }

    private static ProfileCatalog.Profile pick(String material) {
        try {
            for (ProfileCatalog.Profile profile : ProfileCatalog.loadMaterialProfiles(activity.getAssets(), "bambu.a1-mini")) if (MaterialWords.name(profile.filamentName).equals(material)) return profile;
        } catch (java.io.IOException error) { throw new AssertionError(error); }
        throw new AssertionError("there is no " + material);
    }

    /** What Bambu Lab says about each material, feeder and spool opens from the row that says it in short. */
    private static void everyRow(PrinterCapabilityCatalog.Printer printer) {
        android.widget.LinearLayout page = new Column(activity, new Look(activity));
        new WhatFits(activity, new Look(activity), page, address -> { }).add(printer, printer.buildVolume, true);
        for (int index = 0; index < page.getChildCount(); index++) page.getChildAt(index).performClick();
    }

    private static Object field(String name) {
        try {
            java.lang.reflect.Field field = MainActivity.class.getDeclaredField(name);
            field.setAccessible(true);
            return field.get(activity);
        } catch (ReflectiveOperationException error) { throw new IllegalStateException(error); }
    }

    private static void set(String name, Object value) throws Exception {
        java.lang.reflect.Field field = MainActivity.class.getDeclaredField(name);
        field.setAccessible(true);
        field.set(activity, value);
    }

    private static void call(String name, Class<?>[] types, Object... values) {
        try {
            Method method = MainActivity.class.getDeclaredMethod(name, types);
            method.setAccessible(true);
            method.invoke(activity, values);
        } catch (InvocationTargetException error) {
            java.io.StringWriter trace = new java.io.StringWriter();
            error.getCause().printStackTrace(new java.io.PrintWriter(trace));
            fault(null, "does not open: " + error.getCause() + trace.toString().split("\n")[1].trim());
        } catch (ReflectiveOperationException error) { throw new IllegalStateException(error); }
    }

    private static int dp(float value) { return Math.round(value * Resources.density); }

    private static void look(Dialog dialog) {
        if (dialog.content() == null) return;
        if (dialog.getWindow().full) { fill(dialog.content(), dp(Resources.widthDp), dp(Resources.heightDp - 48)); return; }
        boolean upright = Resources.widthDp < Resources.heightDp;
        int width = dp(Resources.widthDp * (upright ? 0.95f : 0.65f) - 32), height = dp(Resources.heightDp - (upright ? 48 : 24) - 32);
        View bar = dialog instanceof AlertDialog ? ((AlertDialog) dialog).bar : null;
        int below = 0;
        if (bar != null) {
            bar.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), 0);
            bar.layout(0, 0, width, below = bar.getMeasuredHeight());
            walk(bar, false, false);
        }
        dialog.content().measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(height - below, View.MeasureSpec.AT_MOST));
        dialog.content().layout(0, 0, width, dialog.content().getMeasuredHeight());
        walk(dialog.content(), false, false);
    }

    private static void fill(View view, int width, int height) {
        // The main screen looks at its size once and then arranges itself.
        for (int round = 0; round < 5; round++) {
            view.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY));
            view.layout(0, 0, width, height);
            for (int ran = 0; ran < 60 && Handler.next(); ran++) { }
        }
        walk(view, false, false);
    }

    private static void fault(View view, String what) {
        String name = view == null ? "" : " · " + named(view);
        String where = page + name + ": " + what;
        // The same after slicing is said once.
        if (FAULTS.containsKey(where.replace(" after slicing", ""))) where = where.replace(" after slicing", "");
        FAULTS.computeIfAbsent(where, ignored -> new LinkedHashSet<>()).add(screen);
    }

    private static String named(View view) {
        return view instanceof TextView && ((TextView) view).getText().length() > 0
                ? "“" + ((TextView) view).getText().toString().replace('\n', '/').replaceAll("^(.{40}).+", "$1…") + "”"
                : view.getClass().getSimpleName() + (view.getContentDescription() == null ? "" : " (" + view.getContentDescription() + ")");
    }

    /** @param aside whether what is too wide can be reached by scrolling; {@code down} the same for what is too high. */
    private static void walk(View view, boolean aside, boolean down) {
        if (view.getVisibility() != View.VISIBLE) return;
        if (view instanceof TextView && ((TextView) view).fault != null) fault(view, ((TextView) view).fault.replaceAll("\\d+", "#"));
        if (view.hasOnClickListeners() && (view.getWidth() < dp(44) || view.getHeight() < dp(44)))
            fault(view, "is too small to tap, " + (view.getWidth() < dp(44) ? "across" : "in height"));
        if (view instanceof ViewportView && view.getMeasuredHeight() < dp(110)) fault(view, "the 3D view is too low");
        if (!(view instanceof ViewGroup) || view instanceof ViewportView) return;
        if (view instanceof ArcNavigationBar) {
            // Its places lie over each other's corners, because the curves do.
            for (int index = 0; index < ((ViewGroup) view).getChildCount(); index++) walk(((ViewGroup) view).getChildAt(index), aside, down);
            return;
        }
        ViewGroup group = (ViewGroup) view;
        boolean sideways = group instanceof HorizontalScrollView, scrolls = group instanceof ScrollView || group instanceof ListView;
        for (int index = 0; index < group.getChildCount(); index++) {
            View child = group.getChildAt(index);
            if (child.getVisibility() != View.VISIBLE) continue;
            if (!sideways && (child.left < -1 || child.left + child.getMeasuredWidth() > group.getMeasuredWidth() + 1)) fault(child, "goes over the side");
            if (!scrolls && (child.top < -1 || child.top + child.getMeasuredHeight() > group.getMeasuredHeight() + 1)) fault(child, "goes over the lower edge");
            walk(child, aside || sideways, down || scrolls);
        }
        // What stands on a stage does not cover anything else there.
        if (group instanceof FrameLayout && !sideways && !scrolls) for (int index = 0; index < group.getChildCount(); index++) for (int other = 0; other < index; other++) {
            View one = group.getChildAt(index), under = group.getChildAt(other);
            if (one.getVisibility() != View.VISIBLE || under.getVisibility() != View.VISIBLE) continue;
            // The ground of the whole stage.
            if (under.getMeasuredWidth() >= group.getMeasuredWidth() && under.getMeasuredHeight() >= group.getMeasuredHeight()) continue;
            if (one.left < under.left + under.getMeasuredWidth() - 1 && under.left < one.left + one.getMeasuredWidth() - 1
                    && one.top < under.top + under.getMeasuredHeight() - 1 && under.top < one.top + one.getMeasuredHeight() - 1) fault(one, "covers " + named(under));
        }
    }
}
