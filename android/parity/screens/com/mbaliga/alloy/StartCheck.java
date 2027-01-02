package com.mbaliga.alloy;

import android.app.AlertDialog;
import android.app.Dialog;
import android.content.Context;
import android.content.Intent;
import android.content.res.Resources;
import android.net.Uri;
import android.os.Handler;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;

import java.io.File;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.UUID;

/** Closes the app and opens it again, on its own and with a file from another app. parity/test_screens.py runs it: StartCheck folder assets res. */
public final class StartCheck {
    private static MainActivity activity;
    private static File folder;
    private static final HashMap<String, MemoryPreferences> settings = new HashMap<>();

    public static void main(String[] args) throws Exception {
        Context.assets = new File(args[1]);
        Resources.res = new File(args[2]);
        Resources.widthDp = 411;
        Resources.heightDp = 891;
        try {
            anEmptyPlateStaysEmpty(new File(args[0], "empty"));
            anEmptiedProjectStaysEmpty(new File(args[0], "emptied"));
            aSharedFileCanTakeANewPlate(new File(args[0], "shared"));
            aSketchTakesOneMorePoint(new File(args[0], "sketch"));
            movedPiecesStayWhereAnEarlierVersionSavedThem(new File(args[0], "pieces"));
            aSharedFileWaitsForTheSlice(new File(args[0], "slicing"));
        } catch (Throwable error) {
            error.printStackTrace();
            System.exit(1);
        }
        System.out.println("ok");
        System.exit(0);
    }

    private static void phone(File place) {
        folder = place;
        folder.mkdirs();
        Context.folder = new File(folder, "app");
        synchronized (settings) { settings.clear(); }
        Context.settings = name -> { synchronized (settings) { return settings.computeIfAbsent(name, ignored -> new MemoryPreferences()); } };
    }

    private static void start(Intent with) throws Exception {
        Dialog.OPENED.clear();
        activity = new MainActivity();
        if (with != null) activity.setIntent(with);
        activity.onCreate(null);
        settle();
    }

    private static Uri file(String name, float side) throws Exception {
        MeshModel model = ModelWorkbench.createExtrudedPolygon(name, new float[][]{{0, 0}, {side, 0}, {side, side}, {0, side}}, 10);
        File file = new File(folder, name);
        Files.write(file.toPath(), ModelWorkbench.toStoredStl(model));
        return Uri.fromFile(file);
    }

    private static void put(String name, float side) throws Exception {
        call("importUris", new ArrayList<>(Arrays.asList(file(name, side))), null, null);
        settle();
    }

    private static void anEmptyPlateStaysEmpty(File place) throws Exception {
        phone(place);
        start(null);
        same(1, plates().size(), "a first start shows a model");
        put("block.stl", 20);
        call("createPlate");
        settle();
        same("[block.stl][]", names(), "a new plate");
        for (int again = 0; again < 2; again++) {
            start(null);
            same("[block.stl][]", names(), "an empty plate after the app was closed");
            same(null, get("model"), "nothing lies on it");
            same(1, get("activePlateIndex"), "it is still the open one");
        }
        put("cube.stl", 10);
        same("[block.stl][cube.stl]", names(), "a model still goes on it");
    }

    /** The model of the first start is for the first start. */
    private static void anEmptiedProjectStaysEmpty(File place) throws Exception {
        for (String way : new String[]{"clearPlate", "resetProject"}) {
            phone(new File(place, way));
            start(null);
            put("block.stl", 20);
            call(way);
            settle();
            if (find("New project") != null) press("New project");
            settle();
            for (int again = 0; again < 2; again++) {
                start(null);
                same("[]", names(), way + ", after the app was closed");
                same(null, get("model"), "nothing lies on it");
            }
            if (!way.equals("clearPlate")) continue;
            call("undoModel");
            settle();
            same("[block.stl]", names(), "Undo still leads back to what was cleared");
        }
    }

    private static void aSharedFileCanTakeANewPlate(File place) throws Exception {
        phone(place);
        start(null);
        put("block.stl", 20);
        start(new Intent(Intent.ACTION_VIEW, file("cube.stl", 10)));
        press("Put it on a new plate");
        same("[block.stl][cube.stl]", names(), "a new plate for a shared file");
    }

    private static void aSketchTakesOneMorePoint(File place) throws Exception {
        phone(place);
        start(null);
        call("createPlate");
        settle();
        call("showSketchExtrusion");
        EditText sketch = fields().get(0);
        sketch.type("\n-30,0");
        press("Create");
        MeshModel made = (MeshModel) get("model");
        same(50f, made == null ? null : made.maxX - made.minX, "a sketch with a fifth point on a line of its own");
    }

    /** What the earlier version, which did not say how it numbers the parts, would have kept. */
    private static void asSavedEarlier() {
        int found = 0;
        for (MemoryPreferences kept : settings.values()) {
            kept.values.remove("pieces_joined");
            for (java.util.Map.Entry<String, Object> value : kept.values.entrySet()) if (value.getValue() instanceof String && ((String) value.getValue()).contains("\"pieces_joined\"")) {
                value.setValue(((String) value.getValue()).replaceAll(",\"pieces_joined\":(true|false)|\"pieces_joined\":(true|false),", ""));
                found++;
            }
        }
        same(2, found, "the plates and their steps");
    }

    /** How many parts there are, and how much further back each stands than the first. */
    private static String stand() throws Exception {
        MeshModel model = (MeshModel) get("model");
        StringBuilder text = new StringBuilder();
        for (int part = 0; part < model.parts.length; part++) text.append(part == 0 ? "" : " ").append(Math.round(model.partBounds(part).minY - model.partBounds(0).minY));
        return text.toString();
    }

    private static void moveBack(int part, String mm) throws Exception {
        call("showPartTransform", part);
        fields().get(5).setText(mm);
        press("Apply");
    }

    private static void movedPiecesStayWhereAnEarlierVersionSavedThem(File place) throws Exception {
        phone(place);
        start(null);
        // A body, an arm in it, and a block beside them.
        ArrayList<Float> corners = new ArrayList<>();
        ArrayList<Integer> faces = new ArrayList<>();
        for (float[] at : new float[][]{{0, 0, 0, 10, 10, 20}, {5, 3, 10, 20, 4, 4}, {60, 0, 0, 10, 10, 5}}) {
            MeshModel box = ModelWorkbench.create(ModelWorkbench.Primitive.BOX, "box", at[3], at[4], at[5]);
            for (int corner : box.triangles) faces.add(corners.size() / 3 + corner);
            for (int value = 0; value < box.vertices.length; value++) corners.add(box.vertices[value] + at[value % 3] - new float[]{box.minX, box.minY, box.minZ}[value % 3]);
        }
        File figure = new File(folder, "figure.stl");
        Files.write(figure.toPath(), ModelWorkbench.toBinaryStl(MeshModel.generated("figure", corners, faces, null)));
        call("importUris", new ArrayList<>(Arrays.asList(Uri.fromFile(figure))), null, null);
        settle();
        if (find("Replace what is there") != null) press("Replace what is there");
        same("0 0", stand(), "the arm is in the body");
        moveBack(1, "40");
        same("0 40", stand(), "the block was moved");
        for (int again = 0; again < 2; again++) {
            start(null);
            same("0 40", stand(), "after a restart");
        }
        asSavedEarlier();
        for (int again = 0; again < 2; again++) {
            start(null);
            same("0 43 0", stand(), "to an earlier version the second part was the arm");
        }
        call("undoModel");
        settle();
        same("0 0", stand(), "before anything was moved it is the model as it opens now");
        call("redoModel");
        settle();
        same("0 43 0", stand(), "and forth again");
        moveBack(2, "-25");
        same("0 43 -25", stand(), "the block is a part of its own");
        start(null);
        same("0 43 -25", stand(), "and stays where it was put");
        call("undoModel");
        settle();
        same("0 43 0", stand(), "a step back after a restart");
        put("block.stl", 20);
        if (find("Replace what is there") != null) press("Replace what is there");
        same(false, plates().get(0).piecesApart, "another model is read as any other");
    }

    /** The fields of the dialog that was opened last. */
    private static List<EditText> fields() {
        ArrayList<EditText> found = new ArrayList<>();
        collect(Dialog.OPENED.get(Dialog.OPENED.size() - 1).content(), found);
        return found;
    }

    private static void collect(View view, List<EditText> into) {
        if (view instanceof EditText) into.add((EditText) view);
        if (view instanceof ViewGroup) for (int index = 0; index < ((ViewGroup) view).getChildCount(); index++) collect(((ViewGroup) view).getChildAt(index), into);
    }

    private static void aSharedFileWaitsForTheSlice(File place) throws Exception {
        phone(place);
        start(null);
        put("block.stl", 20);
        String jobId = UUID.randomUUID().toString();
        String hash = SliceRequestStore.write(new Context().getFilesDir(), jobId, (MeshModel) get("model"), new Slicer.Config(), "block.stl");
        SliceJobStore jobs = new SliceJobStore(Context.settings.apply("alloy_slice_job"));
        jobs.begin(jobId, "block.stl", hash);
        Field running = SliceJobService.class.getDeclaredField("activeJobId");
        running.setAccessible(true);
        running.set(null, jobId);
        try {
            start(new Intent(Intent.ACTION_VIEW, file("cube.stl", 10)));
            same(true, get("slicing"), "the slice goes on without its screen");
            View choice = find("Put it on a new plate");
            if (choice != null) choice.performClick();
            settle();
            same("[block.stl]", names(), "the plate that is being sliced");
        } finally {
            running.set(null, null);
        }
    }

    // ---- help

    private static void press(String text) throws Exception {
        View found = find(text);
        if (found == null) throw new AssertionError("nobody asked: " + text);
        found.performClick();
        settle();
    }

    /** A button or a row of an open window by its words, or null. */
    static View find(String text) {
        for (Dialog dialog : new ArrayList<>(Dialog.OPENED)) if (dialog.isShowing()) {
            for (int which = -3; which < 0 && dialog instanceof AlertDialog; which++) {
                Button button = ((AlertDialog) dialog).getButton(which);
                if (button != null && button.getText().toString().equals(text)) return button;
            }
            View found = find(dialog.content(), text);
            if (found != null) return found;
        }
        return null;
    }

    static View find(View view, String text) {
        if (view == null) return null;
        String said = view.getContentDescription() != null ? view.getContentDescription().toString() : view instanceof TextView ? ((TextView) view).getText().toString() : "";
        if (view.hasOnClickListeners() && (said.equals(text) || said.startsWith(text + "."))) return view;
        if (view instanceof ViewGroup) for (int index = 0; index < ((ViewGroup) view).getChildCount(); index++) {
            View found = find(((ViewGroup) view).getChildAt(index), text);
            if (found != null) return found;
        }
        return null;
    }

    private static List<PlateStore.Plate> plates() throws Exception { return ((PlateStore) get("plateStore")).plates(); }

    private static String names() throws Exception {
        StringBuilder text = new StringBuilder();
        for (PlateStore.Plate plate : plates()) text.append(plate.names);
        return text.toString();
    }

    private static void same(Object wanted, Object found, String what) {
        if (!java.util.Objects.equals(wanted, found)) throw new AssertionError(what + ": " + found + ", not " + wanted);
    }

    private static Object get(String name) throws Exception {
        Field field = MainActivity.class.getDeclaredField(name);
        field.setAccessible(true);
        return field.get(activity);
    }

    private static void call(String name, Object... values) throws Exception {
        for (Method method : MainActivity.class.getDeclaredMethods()) if (method.getName().equals(name) && method.getParameterCount() == values.length) {
            method.setAccessible(true);
            method.invoke(activity, values);
            return;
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
