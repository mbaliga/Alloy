package com.mbaliga.alloy;

import android.app.AlertDialog;
import android.app.Dialog;
import android.content.Context;
import android.content.res.Resources;
import android.net.Uri;
import android.os.Handler;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.TextView;

import java.io.File;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;

/** Uses the app the way a person does, and looks at what is on the plate and on screen. parity/test_screens.py runs it: UseCheck folder assets res. */
public final class UseCheck {
    private static MainActivity activity;
    private static File folder;

    public static void main(String[] args) throws Exception {
        Context.assets = new File(args[1]);
        Resources.res = new File(args[2]);
        Resources.widthDp = 411;
        Resources.heightDp = 891;
        try {
            theNextStepIsInSight(start(new File(args[0], "next")));
            thePlaceReturnsHome();
            partsComeAndGo(start(new File(args[0], "parts")));
            aPlateComesBack(start(new File(args[0], "plates")));
            backEndsNoWork(start(new File(args[0], "back")));
            notesAreReadOnce(start(new File(args[0], "notes")));
            theRecipeOffersWhatWorks(start(new File(args[0], "recipe")));
            theThemeIsChosen(start(new File(args[0], "theme")));
            whatWentWrongStays();
        } catch (Throwable error) {
            error.printStackTrace();
            System.exit(1);
        }
        System.out.println("ok");
        System.exit(0);
    }

    private static MainActivity start(File place) throws Exception {
        folder = place;
        folder.mkdirs();
        Context.folder = new File(folder, "app");
        HashMap<String, MemoryPreferences> settings = new HashMap<>();
        Context.settings = name -> { synchronized (settings) { return settings.computeIfAbsent(name, ignored -> new MemoryPreferences()); } };
        Dialog.OPENED.clear();
        activity = new MainActivity();
        activity.onCreate(null);
        settle();
        for (Dialog dialog : new ArrayList<>(Dialog.OPENED)) dialog.dismiss();
        Dialog.OPENED.clear();
        return activity;
    }

    private static void theNextStepIsInSight(MainActivity app) throws Exception {
        ArcNavigationBar bar = (ArcNavigationBar) get("arcNavigation");
        same("Slice", bar.displayedContextLabel(), "a model that is not sliced yet");
        call("createPlate");
        settle();
        same("Add a model", bar.displayedContextLabel(), "an empty plate");
        put("block.stl", 20);
        same("Slice", bar.displayedContextLabel(), "a model on it");
        set("slice", new LegacyOfflineEngine().slice((MeshModel) get("model"), new Slicer.Config(), null));
        call("refreshActions");
        same("Export", bar.displayedContextLabel(), "a sliced model");
        set("slicing", true);
        call("refreshActions");
        same("Slicing…", bar.displayedContextLabel(), "while it slices");
        same(true, StartCheck.find(bar, "Slicing…, working") != null, "what a screen reader says of it");
        set("slicing", false);
        call("refreshActions");
    }

    private static void thePlaceReturnsHome() throws Exception {
        ArcNavigationBar bar = (ArcNavigationBar) get("arcNavigation");
        for (String place : new String[]{"Library", "Prepare", "History", "More"}) {
            View target = StartCheck.find(bar, place);
            target.performClick();
            same(true, target.isSelected(), place + " while it is open");
            settle();
            bar.onWindowFocusChanged(true);
            same("Home, selected", selected(bar), place + " after it was closed");
            for (Dialog dialog : new ArrayList<>(Dialog.OPENED)) dialog.dismiss();
        }
    }

    private static String selected(ViewGroup bar) {
        StringBuilder all = new StringBuilder();
        for (int index = 0; index < bar.getChildCount(); index++) if (bar.getChildAt(index).isSelected()) all.append(bar.getChildAt(index).getContentDescription());
        return all.toString();
    }

    private static void partsComeAndGo(MainActivity app) throws Exception {
        put("block.stl", 20);
        same(1, parts(), "a model of one part");
        call("addUris", new ArrayList<>(Arrays.asList(file("cube.stl", 10))), null);
        settle();
        same(2, parts(), "one more beside it");
        MeshModel both = (MeshModel) get("model");
        same(true, apart(both), "they do not stand in each other");
        press("Undo");
        same(1, parts(), "undone");
        press("Redo");
        same(2, parts(), "and done again");
        call("removePart", 0);
        settle();
        same(1, parts(), "one taken away");
        MeshModel left = (MeshModel) get("model");
        same(10f, left.maxX - left.minX, "the right one is left");
        call("clearPlate");
        settle();
        same(null, get("model"), "an empty plate");
        press("Undo");
        same(1, parts(), "the last part is back");
        ModelHistoryStore steps = (ModelHistoryStore) get("modelHistoryStore");
        int last = steps.labels(0).size() - 1;
        call("goToStep", 0);
        settle();
        same(0, steps.current(0), "straight to the first step");
        call("goToStep", last);
        settle();
        same(last, steps.current(0), "and to the last");
        same(null, get("model"), "which was the empty plate");
        for (String label : steps.labels(0)) if (!label.matches("[A-Z].*")) throw new AssertionError("a step is called “" + label + "”");
    }

    private static boolean apart(MeshModel both) throws Exception {
        MeshModel one = PlateParts.without("one", both, 1), other = PlateParts.without("other", both, 0);
        return one.maxX <= other.minX || other.maxX <= one.minX || one.maxY <= other.minY || other.maxY <= one.minY;
    }

    private static void aPlateComesBack(MainActivity app) throws Exception {
        put("block.stl", 20);
        call("createPlate");
        settle();
        put("cube.stl", 10);
        same("[block.stl][cube.stl]", names(), "two plates");
        call("deletePlate");
        settle();
        same("[block.stl]", names(), "one deleted");
        same(0, get("activePlateIndex"), "the other one is open");
        call("showPlates");
        press("Bring back plate 2");
        same("[block.stl][cube.stl]", names(), "and back");
        same(1, get("activePlateIndex"), "open again");
        same(10f, ((MeshModel) get("model")).maxX - ((MeshModel) get("model")).minX, "with its model");
    }

    private static void backEndsNoWork(MainActivity app) throws Exception {
        for (String work : new String[]{"batchSlicing", "slicing", "projectTransferring", "batchTransferring", "printerBusy"}) {
            set(work, true);
            call("refreshActions");
            int before = app.aside;
            app.onBackPressed();
            settle();
            same(before + 1, app.aside, "Back during " + work + " steps aside");
            same(true, get(work), work + " goes on");
            same(false, app.left, "the app stays open");
            set(work, false);
        }
        set("batchSlicing", true);
        call("refreshActions");
        call("showMoreActions");
        press("Stop it");
        same(true, get("batchSlicing"), "a question comes first");
        press("Keep going");
        same(true, get("batchSlicing"), "and no is a no");
        call("showMoreActions");
        press("Stop it");
        press("Stop");
        same(false, get("batchSlicing"), "a clear answer stops it");
    }

    private static void notesAreReadOnce(MainActivity app) throws Exception {
        PreparationValidator.Report first = report(new String[0], "The profile is for planning.");
        same(true, call("rememberNotes", first), "a new note");
        same(false, call("rememberNotes", first), "the same one again");
        same(true, call("rememberNotes", report(new String[0], "The profile is for planning.", "Supports are drawn and not sliced.")), "one more");
        // A warning about the model itself is asked every time.
        PreparationValidator.Report model = report(new String[]{"The model has holes."});
        for (int time = 0; time < 2; time++) {
            Dialog.OPENED.clear();
            call("reviewBeforeSlicing", model);
            same(true, button("Slice anyway") != null, "a warning stops, time " + time);
            same(false, get("slicing"), "nothing slices before the answer");
            press("Cancel");
        }
    }

    private static PreparationValidator.Report report(String[] warnings, String... notes) {
        return new PreparationValidator.Report(new ArrayList<>(), new ArrayList<>(Arrays.asList(warnings)), new ArrayList<>(Arrays.asList(notes)));
    }

    private static void theRecipeOffersWhatWorks(MainActivity app) throws Exception {
        for (RecipeSection section : RecipeSection.values()) {
            Dialog.OPENED.clear();
            call("showRecipe", section);
            settle();
            String page = words(Dialog.OPENED.get(0).content());
            for (String wanted : new String[]{"Layer height (mm)", "Infill (%)", "Walls", "All settings"})
                if (!page.contains(wanted)) throw new AssertionError("the recipe has no " + wanted);
            for (String unknown : new String[]{"Seam", "Iron the top", "Bridge speed (mm/s)", "Acceleration (mm/s²)", "Pattern at the top", "Branch angle (degrees)", "Fan at least (%)"})
                if (page.contains(unknown + "\n")) throw new AssertionError("the engine in this version does not follow " + unknown);
            for (Dialog dialog : new ArrayList<>(Dialog.OPENED)) dialog.dismiss();
        }
    }

    private static void theThemeIsChosen(MainActivity app) throws Exception {
        call("showThemeChoice");
        press("Dark");
        same(true, app.recreated, "the page is drawn again");
        same(ThemeChoice.DARK, ThemeChoice.of(app), "what was chosen is kept");
    }

    private static void whatWentWrongStays() {
        same("The file could not be read|No room left.", String.join("|", Say.split("The file could not be read: no room left")), "a title and a reason");
        same(null, Say.split("Nothing was saved.")[0], "one sentence has no title");
        same("The file could not be read.", Say.split("The file could not be read: null")[1], "no reason is known");
        same(false, Say.passes("A text that is longer than the two lines a phone shows for a moment", 1f), "a long text");
        same(false, Say.passes("Saved on this phone, in Downloads", 2f), "large letters take more room");
        same(true, Say.passes("Saved", 1f), "a word");
        same("Add a|model", String.join("|", ArcNavigationBar.inTwo("Add a model")), "a step in two lines");
        same("Stop|it", String.join("|", ArcNavigationBar.inTwo("Stop it")), "a short one");
    }

    // ---- help

    private static Uri file(String name, float side) throws Exception {
        MeshModel model = ModelWorkbench.createExtrudedPolygon(name, new float[][]{{0, 0}, {side, 0}, {side, side}, {0, side}}, 10);
        File file = new File(folder, name);
        Files.write(file.toPath(), ModelWorkbench.toStoredStl(model));
        return Uri.fromFile(file);
    }

    private static void put(String name, float side) throws Exception {
        call("importUris", new ArrayList<>(Arrays.asList(file(name, side))), null, null);
        settle();
        if (StartCheck.find("Replace what is there") != null) press("Replace what is there");
    }

    private static int parts() throws Exception { return ((MeshModel) get("model")).parts.length; }

    private static String names() throws Exception {
        StringBuilder text = new StringBuilder();
        for (PlateStore.Plate plate : ((PlateStore) get("plateStore")).plates()) text.append(plate.names);
        return text.toString();
    }

    private static Button button(String text) {
        for (Dialog dialog : Dialog.OPENED) if (dialog instanceof AlertDialog && dialog.isShowing()) for (int which = -3; which < 0; which++) {
            Button button = ((AlertDialog) dialog).getButton(which);
            if (button != null && button.getText().toString().equals(text)) return button;
        }
        return null;
    }

    private static void press(String text) throws Exception {
        View found = StartCheck.find(text);
        if (found == null) found = StartCheck.find(activity.content, text);
        if (found == null) throw new AssertionError("there is no " + text);
        if (!found.isEnabled()) throw new AssertionError(text + " cannot be pressed");
        found.performClick();
        settle();
    }

    private static String words(View view) {
        StringBuilder all = new StringBuilder();
        if (view instanceof TextView) all.append(((TextView) view).getText()).append('\n').append(((TextView) view).getHint()).append('\n');
        if (view instanceof ViewGroup) for (int index = 0; index < ((ViewGroup) view).getChildCount(); index++) all.append(words(((ViewGroup) view).getChildAt(index)));
        return all.toString();
    }

    private static void same(Object wanted, Object found, String what) {
        if (!java.util.Objects.equals(wanted, found)) throw new AssertionError(what + ": " + found + ", not " + wanted);
    }

    private static Object get(String name) throws Exception {
        Field field = MainActivity.class.getDeclaredField(name);
        field.setAccessible(true);
        return field.get(activity);
    }

    private static void set(String name, Object value) throws Exception {
        Field field = MainActivity.class.getDeclaredField(name);
        field.setAccessible(true);
        field.set(activity, value);
    }

    private static Object call(String name, Object... values) throws Exception {
        for (Method method : MainActivity.class.getDeclaredMethods()) if (method.getName().equals(name) && method.getParameterCount() == values.length && !method.isSynthetic()) {
            method.setAccessible(true);
            try { return method.invoke(activity, values); }
            catch (InvocationTargetException error) { throw new AssertionError(name, error.getCause()); }
        }
        throw new NoSuchMethodException(name);
    }

    /** Lets everything run that the app put off or gave to another thread. Some of it puts itself off again and again, like a clock. */
    private static void settle() throws Exception {
        for (int round = 0; round < 400; round++) {
            for (int quiet = 0, ran = 0; quiet < 15 && ran < 60; ) {
                if (Handler.next()) { quiet = 0; ran++; }
                else { quiet++; Thread.sleep(1); }
            }
            if (!(Boolean) get("importing") && !(Boolean) get("modeling") && !((ShownSlice) get("shownSlice")).isReading()) return;
        }
        throw new AssertionError("the app never came to rest");
    }
}
