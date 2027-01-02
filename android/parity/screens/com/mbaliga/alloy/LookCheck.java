package com.mbaliga.alloy;

import android.app.AlertDialog;
import android.app.Dialog;
import android.content.Context;
import android.content.res.Resources;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.os.Handler;
import android.view.View;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.io.File;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.TreeSet;

/**
 * Draws the pages of the app in the light and in the dark theme and says what cannot be read, what has no name for a screen reader, what
 * does not change colour with the theme and what nothing was drawn for. parity/test_screens.py runs it.
 * Usage: LookCheck folder assets res [folder for the pictures]
 */
public final class LookCheck {
    private static final TreeSet<String> FAULTS = new TreeSet<>();
    private static MainActivity activity;
    private static String page;
    private static File pictures;

    public static void main(String[] args) throws Exception {
        Context.assets = new File(args[1]);
        Resources.res = new File(args[2]);
        if (args.length > 3) { pictures = new File(args[3]); pictures.mkdirs(); BitmapFactory.pictures = true; }
        int pages = 0;
        String[] sizes = pictures == null ? new String[]{"360,740,1"} : System.getProperty("sizes", "360,740,1").split(" ");
        for (boolean night : new boolean[]{false, true}) for (String each : sizes) {
            String[] size = each.split(",");
            Resources.night = night;
            Resources.widthDp = Integer.parseInt(size[0]);
            Resources.heightDp = Integer.parseInt(size[1]);
            Resources.fontScale = Float.parseFloat(size[2]);
            Context.folder = new File(args[0], (night ? "dark" : "light") + each);
            HashMap<String, MemoryPreferences> settings = new HashMap<>();
            Context.settings = name -> settings.computeIfAbsent(name, ignored -> new MemoryPreferences());
            try { pages += open((night ? "dark" : "light") + (sizes.length > 1 ? "-" + each.replace(',', 'x') : "")); }
            catch (Throwable error) { error.printStackTrace(); System.exit(1); }
        }
        for (String fault : FAULTS) System.out.println(fault);
        System.out.println(pages + " pages");
        System.exit(0);
    }

    private static void settle() throws Exception {
        for (int quiet = 0, ran = 0; quiet < 20 && ran < 80; ) {
            if (Handler.next()) { quiet = 0; ran++; }
            else { quiet++; Thread.sleep(2); }
        }
    }

    private static int open(String theme) throws Exception {
        activity = new MainActivity();
        activity.onCreate(null);
        for (int wait = 0; wait < 400 && field("model") == null; wait++) settle();
        settle();
        for (Dialog dialog : new ArrayList<>(Dialog.OPENED)) dialog.dismiss();
        Dialog.OPENED.clear();
        int opened = 0;
        screen(theme, "main");
        opened++;
        for (int round = 0; round < 2; round++) {
            for (Method method : MainActivity.class.getDeclaredMethods()) {
                if (!method.getName().matches("show[A-Z]\\w*") || method.getName().matches("showEmptyPlate|showSliceProgressLoader")) continue;
                Object[] with = method.getParameterCount() == 0 ? new Object[0] : method.getName().matches("showRecipe") ? new Object[]{null}
                        : method.getName().matches("showPart|showPartTransform|showFirstRunOnboarding") ? new Object[]{0}
                        : method.getName().equals("showPrimitiveDimensions") ? new Object[]{ModelWorkbench.Primitive.HOLLOW_BOX} : null;
                if (with == null) continue;
                if (method.isSynthetic()) continue;
                method.setAccessible(true);
                Dialog.OPENED.clear();
                try { method.invoke(activity, with); }
                catch (InvocationTargetException error) { throw new AssertionError(method.getName(), error.getCause()); }
                settle();
                for (int index = 0; index < Dialog.OPENED.size(); index++) { dialog(Dialog.OPENED.get(index), theme, method.getName() + (index == 0 ? "" : index) + (round == 0 ? "" : "-sliced")); opened++; }
                for (Dialog dialog : new ArrayList<>(Dialog.OPENED)) dialog.dismiss();
                settle();
            }
            if (round == 1) break;
            set("slice", new LegacyOfflineEngine().slice((MeshModel) field("model"), (Slicer.Config) field("config"), null));
            Method refresh = MainActivity.class.getDeclaredMethod("refreshActions");
            refresh.setAccessible(true);
            refresh.invoke(activity);
            screen(theme, "main-sliced");
        }
        LearningCatalog guide = LearningCatalog.load(activity.getAssets());
        pressed("showLearnArticles", new Class<?>[]{java.util.List.class, String.class}, theme, "learn-start", guide.ofKind("start"), "Start here");
        pressed("showTroubleshooting", new Class<?>[]{LearningCatalog.class}, theme, "learn-trouble", guide);
        pressed("showInventoryItem", new Class<?>[]{InventoryStore.Item.class}, theme, "inventory-item", ((InventoryStore) field("inventoryStore")).items().get(9));
        pressed("forgetPrinter", new Class<?>[]{AlertDialog.class}, theme, "forget-printer", (Object) null);
        pressed("showFirstRunOnboarding", new Class<?>[]{int.class}, theme, "welcome-printer", 1);
        ProfileCatalog.Profile pla = ProfileCatalog.loadDefault(activity.getAssets()), petg = ProfileCatalog.loadMaterialProfiles(activity.getAssets(), "bambu.a1-mini").get(1);
        Slicer.Config mine = (Slicer.Config) field("config");
        pla.startIn(mine);
        mine.infill = 0.4f;
        mine.supports = true;
        String strong = "{\"type\":\"process\",\"name\":\"0.20mm Strong\",\"inherits\":\"0.20mm Standard @BBL A1M\",\"wall_loops\":\"4\"}";
        pressed("offerImportedRecipe", new Class<?>[]{int.class, ProfileCatalog.Imported.class}, theme, "import-asks", 0,
                ProfileCatalog.importPresets(pla.with(mine), new byte[][]{strong.getBytes(java.nio.charset.StandardCharsets.UTF_8)}, BundledPresets.load(activity.getAssets())));
        ImportReview kit = new ImportReview(pla, null, new ArrayList<>());
        kit.unopened.add("body.step");
        kit.unread.add("lid of the left drawer, second try.stl: This STL file breaks off after 10 of 12 triangles. Save or download it again.");
        pressed("reviewOpenedFile", new Class<?>[]{ImportReview.class, Runnable.class}, theme, "file-asks", kit, (Runnable) () -> { });
        pressed("reviewOpenedFile", new Class<?>[]{ImportReview.class, Runnable.class}, theme, "file-unread", kit.withoutProfile(), (Runnable) () -> { });
        Object plain = field("slice");
        MeshModel ledge = MeshModel.read("ledge.stl", new java.io.FileInputStream(new File(Context.assets, "models/overhang-support-fixture.stl")));
        set("slice", new LegacyOfflineEngine().slice(ledge, new Slicer.Config(), null));
        pressed("showPrintPlan", new Class<?>[0], theme, "plan-warned");
        pressed("showInspection", new Class<?>[0], theme, "layer-warned");
        set("slice", plain);
        MeshModel tiny = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "tiny", 1.2f, 0.9f, 0.6f);
        pressed("reviewBeforeSlicing", new Class<?>[]{PreparationValidator.Report.class}, theme, "slice-tiny", PreparationValidator.validate(tiny, new Slicer.Config(), pla));
        MeshModel wide = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "wide", 230f, 200f, 10f);
        pressed("reviewBeforeSlicing", new Class<?>[]{PreparationValidator.Report.class}, theme, "slice-wide", PreparationValidator.validate(wide, new Slicer.Config(), pla, ProfileCatalog.loadInitial(activity.getAssets()), 7));
        ArrayList<MeshModel> pieces = new ArrayList<>();
        for (int piece = 0; piece < 7; piece++) pieces.add(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "piece", 90f, 80f, 10f));
        pressed("reviewBeforeSlicing", new Class<?>[]{PreparationValidator.Report.class}, theme, "slice-kit", PreparationValidator.validate(MeshModel.combine("kit", pieces), new Slicer.Config(), pla));
        pieces.add(ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "base", 200f, 60f, 10f));
        pressed("reviewBeforeSlicing", new Class<?>[]{PreparationValidator.Report.class}, theme, "slice-kit-base", PreparationValidator.validate(MeshModel.combine("kit", pieces), new Slicer.Config(), pla, ProfileCatalog.loadInitial(activity.getAssets()), 7));
        MeshModel bar = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "bar", 195f, 16f, 10f);
        pressed("sayTooLarge", new Class<?>[]{PlateRoom.class}, theme, "slice-long", PlateRoom.of(bar, new Slicer.Config(), "A1 mini", ProfileCatalog.loadInitial(activity.getAssets()), 7));
        MeshModel rails = MeshModel.combine("rails", new ArrayList<>(java.util.Arrays.asList(bar, bar, ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "foot", 50f, 50f, 10f))));
        pressed("sayTooLarge", new Class<?>[]{PlateRoom.class}, theme, "slice-rails", PlateRoom.of(rails, new Slicer.Config(), "A1 mini", ProfileCatalog.loadInitial(activity.getAssets()), 7));
        set("partsOver", MeshModel.combine("kit", pieces));
        pressed("sayPartsOver", new Class<?>[0], theme, "parts-over");
        ArrayList<java.util.List<Integer>> many = new ArrayList<>();
        for (int plate = 0; plate < 11; plate++) many.add(java.util.Arrays.asList(4 * plate, 4 * plate + 1, 4 * plate + 2, 4 * plate + 3));
        pressed("offerNewPlates", new Class<?>[]{java.util.List.class}, theme, "parts-many", many);
        BuildPlate.use(mine, "Cool Plate");
        pressed("recipeForm", new Class<?>[]{RecipeSection.class, RecipeChange.class}, theme, "recipe-wrong-plate", RecipeSection.MATERIAL, new RecipeChange(pla, mine, petg, null));
        PlateStore plates = (PlateStore) field("plateStore");
        PlateStore.Plate first = plates.plates().get(0);
        plates.save(new PlateStore.Plate(1, "Plate 2  ·  Gasket.stl", first.uris, first.names, 1f, 0f, -1, new ArrayList<>()));
        plates.saveRecipe(1, new PlateRecipes.Recipe(mine, petg));
        pressed("showPlates", new Class<?>[0], theme, "plates-two");
        pressed("showBatchSummary", new Class<?>[]{BatchSliceJobController.BatchResult.class}, theme, "plates-sliced",
                BatchSliceJobController.run(activity.getContentResolver(), activity.getFilesDir(), plates.plates(), new Slicer.Config(), new LegacyOfflineEngine(), null, null));
        set("lastBatch", new BatchSliceJobController.BatchResult(new ArrayList<>()));
        pressed("exportBatchArchive", new Class<?>[0], theme, "plates-missing");
        set("lastBatch", null);
        pressed("addToPlate", new Class<?>[]{MeshModel.class, String.class, boolean.class, String.class}, theme, "plate-full",
                ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "plate", 150, 150, 10), "Mounting plate.stl", true, "It was not added");
        ProfileCatalog.Profile p1s = ProfileCatalog.loadInitialByPrinterId(activity.getAssets(), "bambu.p1s");
        set("profile", p1s);
        pressed("offerPrinterToOtherPlates", new Class<?>[]{ProfileCatalog.Profile.class}, theme, "plates-printer", p1s);
        set("profile", ProfileCatalog.importPresets(pla, new byte[][]{strong.getBytes(java.nio.charset.StandardCharsets.UTF_8)}, BundledPresets.load(activity.getAssets())).profile);
        pressed("showMaterialRecipePicker", new Class<?>[0], theme, "material-from-a-file");
        pressed("showBundledProfilePicker", new Class<?>[0], theme, "printer-from-a-file");
        pressed("showProfileReview", new Class<?>[0], theme, "profile-from-a-file");
        plates.remove(1);
        set("profile", pla);
        opened += 14;
        for (String id : new String[]{"materials", "supports", "layers", "orientation", "hard-stop", "connection", "model"}) {
            View diagram = new LearningIllustrationView(activity, new Look(activity), id, id);
            lay(diagram, dp(320), dp(144));
            page = theme + " diagram of " + id;
            draw(diagram, dp(320), dp(144), theme, "diagram-" + id, activity.getColor(R.color.look_ground));
            opened++;
        }
        // The phone changes its theme while the app is open.
        boolean night = Resources.night;
        Object before = field("model");
        Resources.night = !night;
        activity.onConfigurationChanged(activity.getResources().getConfiguration());
        settle();
        screen(theme, "main-after-the-theme-changed");
        if (field("model") != before || field("slice") == null) FAULTS.add("the theme changed, and the model or its slice is gone");
        Resources.night = night;
        activity.onConfigurationChanged(activity.getResources().getConfiguration());
        Method more = MainActivity.class.getDeclaredMethod("createPlate");
        more.setAccessible(true);
        more.invoke(activity);
        settle();
        screen(theme, "main-empty");
        // On a low stage the line above it says so alone.
        if (Resources.heightDp >= 740 && Resources.fontScale == 1 && !shown(activity.content, "Nothing on this plate")) FAULTS.add(page + ": an empty plate does not say what to do");
        return opened + 2;
    }

    private static void pressed(String method, Class<?>[] types, String theme, String name, Object... values) throws Exception {
        Method open = MainActivity.class.getDeclaredMethod(method, types);
        open.setAccessible(true);
        Dialog.OPENED.clear();
        open.invoke(activity, values);
        settle();
        for (Dialog dialog : new ArrayList<>(Dialog.OPENED)) { dialog(dialog, theme, name); dialog.dismiss(); }
    }

    private static void screen(String theme, String name) throws Exception {
        page = theme + " " + name;
        int width = dp(Resources.widthDp), height = dp(Resources.heightDp - 48);
        for (int round = 0; round < 5; round++) { lay(activity.content, width, height); settle(); }
        draw(activity.content, width, height, theme, name, activity.getColor(R.color.look_ground));
    }

    private static void dialog(Dialog dialog, String theme, String name) throws Exception {
        View content = dialog.content();
        if (content == null) return;
        page = theme + " " + name;
        if (dialog.getWindow().full) {
            int width = dp(Resources.widthDp), height = dp(Resources.heightDp - 48);
            for (int round = 0; round < 4; round++) { lay(content, width, height); settle(); }
            draw(content, width, height, theme, name, 0);
            return;
        }
        // The platform gives a window most of an upright screen and two thirds of one that lies on its side.
        int width = dp(Resources.widthDp * (Resources.widthDp < Resources.heightDp ? 0.95f : 0.65f) - 32), most = dp(Resources.heightDp - 48 - 32), below = 0;
        View bar = dialog instanceof AlertDialog ? ((AlertDialog) dialog).bar : null;
        if (bar != null) {
            bar.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), 0);
            bar.layout(0, 0, width, below = bar.getMeasuredHeight());
        }
        content.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(most - below, View.MeasureSpec.AT_MOST));
        content.layout(0, 0, width, content.getMeasuredHeight());
        LinearLayout window = new LinearLayout(activity);
        window.setOrientation(LinearLayout.VERTICAL);
        window.addView(new Shown(content), new LinearLayout.LayoutParams(-1, content.getMeasuredHeight()));
        if (bar != null) window.addView(new Shown(bar), new LinearLayout.LayoutParams(-1, below));
        lay(window, width, content.getMeasuredHeight() + below);
        draw(window, width, content.getMeasuredHeight() + below, theme, name, activity.getColor(R.color.look_panel));
        walk(content, activity.getColor(R.color.look_panel));
        if (bar != null) walk(bar, activity.getColor(R.color.look_panel));
    }

    /** Draws something that has its place in a window already. */
    private static final class Shown extends View {
        final View view;
        Shown(View view) { super(view.getContext()); this.view = view; }
        @Override protected void onDraw(Canvas c) { view.draw(c); }
    }

    private static void lay(View view, int width, int height) {
        view.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY));
        view.layout(0, 0, width, height);
    }

    private static void draw(View view, int width, int height, String theme, String name, int ground) throws Exception {
        java.awt.image.BufferedImage picture = new java.awt.image.BufferedImage(Math.max(1, width), Math.max(1, height), java.awt.image.BufferedImage.TYPE_INT_ARGB);
        Canvas canvas = new Canvas(picture);
        if (ground != 0) canvas.drawColor(ground);
        view.draw(canvas);
        walk(view, ground);
        int first = picture.getRGB(0, 0), other = 0;
        for (int y = 0; y < height; y += 3) for (int x = 0; x < width; x += 3) if (picture.getRGB(x, y) != first) other++;
        if (other < 40) FAULTS.add(page + ": nothing is drawn");
        if (pictures != null) javax.imageio.ImageIO.write(picture, "png", new File(pictures, theme + "-" + name + ".png"));
    }

    private static void walk(View view, int ground) {
        if (view.getVisibility() != View.VISIBLE) return;
        int own = view.getBackground() == null ? 0 : view.getBackground().ground();
        if (view.getBackground() != null) { view.getBackground().setState(view.getDrawableState()); own = view.getBackground().ground(); }
        int here = Color.alpha(own) == 255 ? own : Color.over(own, ground);
        if (view instanceof ViewportView) return;
        if (view instanceof android.widget.Switch) FAULTS.add(page + ": “" + words(view) + "” is a track with a knob, and everything else in Alloy is a disc");
        if (view.hasOnClickListeners() && words(view).isEmpty()) FAULTS.add(page + ": nothing says what " + view.getClass().getSimpleName() + " does");
        if (view instanceof TextView && ((TextView) view).getText().length() > 0 && view.isEnabled()) {
            int color = ((TextView) view).getCurrentTextColor();
            // Text of the platform's own rows and buttons, which takes its colour from the theme of the dialog.
            if (color != 0xff000000) {
                double contrast = contrast(Color.over(color, here), here);
                if (contrast < 4.5) FAULTS.add(String.format(java.util.Locale.US, "%s: “%s” has a contrast of %.2f", page, ((TextView) view).getText().toString().replace('\n', '/'), contrast));
            }
        }
        if (view instanceof EditText && ((EditText) view).getHint().length() > 0 && contrast(Color.over(((EditText) view).getCurrentHintTextColor(), here), here) < 4.5)
            FAULTS.add(page + ": the hint “" + ((EditText) view).getHint() + "” is too faint");
        if (view instanceof ViewGroup) for (int index = 0; index < ((ViewGroup) view).getChildCount(); index++) walk(((ViewGroup) view).getChildAt(index), here);
    }

    /** What a screen reader has to say about it: its own name, or the words in it. */
    private static String words(View view) {
        if (view.getContentDescription() != null) return view.getContentDescription().toString();
        StringBuilder all = new StringBuilder();
        if (view instanceof TextView) all.append(((TextView) view).getText()).append(((TextView) view).getHint());
        if (view instanceof ViewGroup) for (int index = 0; index < ((ViewGroup) view).getChildCount(); index++) all.append(words(((ViewGroup) view).getChildAt(index)));
        return all.toString();
    }

    private static boolean shown(View view, String text) {
        if (view.getVisibility() != View.VISIBLE) return false;
        if (view instanceof TextView && ((TextView) view).getText().toString().equals(text)) return true;
        if (view instanceof ViewGroup) for (int index = 0; index < ((ViewGroup) view).getChildCount(); index++) if (shown(((ViewGroup) view).getChildAt(index), text)) return true;
        return false;
    }

    private static double contrast(int one, int other) {
        double a = light(one), b = light(other);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    }

    private static double light(int color) {
        double sum = 0;
        int[] parts = {Color.red(color), Color.green(color), Color.blue(color)};
        double[] weights = {0.2126, 0.7152, 0.0722};
        for (int index = 0; index < 3; index++) {
            double part = parts[index] / 255.0;
            sum += weights[index] * (part <= 0.04045 ? part / 12.92 : Math.pow((part + 0.055) / 1.055, 2.4));
        }
        return sum;
    }

    private static Object field(String name) throws Exception {
        java.lang.reflect.Field field = MainActivity.class.getDeclaredField(name);
        field.setAccessible(true);
        return field.get(activity);
    }

    private static void set(String name, Object value) throws Exception {
        java.lang.reflect.Field field = MainActivity.class.getDeclaredField(name);
        field.setAccessible(true);
        field.set(activity, value);
    }

    private static int dp(float value) { return Math.round(value * Resources.density); }
}
