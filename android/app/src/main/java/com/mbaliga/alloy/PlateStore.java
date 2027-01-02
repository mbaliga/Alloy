package com.mbaliga.alloy;

import android.content.SharedPreferences;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;

/** Bounded local snapshots for independent print plates in one phone project. */
public final class PlateStore {
    public static final int MAX_PLATES = 8;
    /** Models on one plate. Everything that opens, combines, keeps or passes on a plate has this limit. */
    public static final int MAX_MODELS = 64;
    /** Parts that can be placed one by one. Every store of a plate has this limit, so ask before changing anything. */
    public static final int MAX_PART_TRANSFORMS = MAX_MODELS;
    /** In what is saved of a plate: whether its parts have the numbers they have since solids that run into or hang in each other are one. Without it they have the earlier ones. */
    static final String PIECES_JOINED = "pieces_joined";
    private static final int MAX_URI_LENGTH = 4096;
    private static final int MAX_NAME_LENGTH = 64;
    private static final String PLATES = "plates";
    private static final String ACTIVE = "active_plate";
    private static final String RECIPE = "plate_recipe_";

    private final SharedPreferences preferences;

    public PlateStore(SharedPreferences preferences) {
        if (preferences == null) throw new IllegalArgumentException("plate preferences are required");
        this.preferences = preferences;
    }

    public ArrayList<Plate> plates() {
        ArrayList<Plate> result = new ArrayList<>();
        String encoded = preferences.getString(PLATES, null);
        if (encoded == null || encoded.length() > MAX_PLATES * 32_768) return result;
        try {
            JSONArray values = new JSONArray(encoded);
            if (values.length() > MAX_PLATES) return new ArrayList<>();
            HashSet<Integer> seen = new HashSet<>();
            for (int index = 0; index < values.length(); index++) {
                JSONObject value = values.optJSONObject(index);
                if (value == null) return new ArrayList<>();
                Plate plate = parse(value);
                if (plate == null || !seen.add(plate.index)) return new ArrayList<>();
                result.add(plate);
            }
            Collections.sort(result, (left, right) -> Integer.compare(left.index, right.index));
        } catch (Exception ignored) {
            return new ArrayList<>();
        }
        return result;
    }

    public Plate activePlate() {
        return plateAt(activeIndex());
    }

    public Plate plateAt(int index) {
        if (index < 0 || index >= MAX_PLATES) throw new IllegalArgumentException("plate index is invalid");
        for (Plate plate : plates()) if (plate.index == index) return plate;
        return Plate.empty(index);
    }

    public int activeIndex() {
        int value = preferences.getInt(ACTIVE, 0);
        return value < 0 || value >= MAX_PLATES ? 0 : value;
    }

    public void setActiveIndex(int index) {
        if (index < 0 || index >= MAX_PLATES) throw new IllegalArgumentException("plate index is invalid");
        preferences.edit().putInt(ACTIVE, index).apply();
    }

    public Plate createNext() {
        ArrayList<Plate> existing = plates();
        for (int index = 0; index < MAX_PLATES; index++) {
            boolean used = false;
            for (Plate plate : existing) if (plate.index == index) { used = true; break; }
            if (!used) {
                Plate created = Plate.empty(index);
                save(created);
                setActiveIndex(index);
                return created;
            }
        }
        throw new IllegalStateException("A project may contain at most " + MAX_PLATES + " plates");
    }

    /** Takes a plate out of the project; the others keep their numbers. */
    public void remove(int index) {
        ArrayList<Plate> left = plates();
        left.removeIf(plate -> plate.index == index);
        write(left);
        preferences.edit().remove(RECIPE + index).apply();
    }

    /** Keeps the recipe of one plate. */
    void saveRecipe(int index, PlateRecipes.Recipe recipe) {
        if (index < 0 || index >= MAX_PLATES) throw new IllegalArgumentException("plate index is invalid");
        try {
            preferences.edit().putString(RECIPE + index, recipe.encode().toString()).apply();
        } catch (Exception error) {
            throw new IllegalArgumentException("plate recipe could not be encoded", error);
        }
    }

    /** The recipe of one plate, or null where it has none that can be read. */
    PlateRecipes.Recipe recipe(int index) {
        String encoded = preferences.getString(RECIPE + index, null);
        if (encoded == null) return null;
        try { return PlateRecipes.Recipe.decode(new JSONObject(encoded)); }
        catch (Exception unreadable) { return null; }
    }

    /** The recipes of all plates, with this one for those that have none. */
    PlateRecipes recipes(PlateRecipes.Recipe common) {
        PlateRecipes all = new PlateRecipes(common);
        for (Plate plate : plates()) all.put(plate.index, recipe(plate.index));
        return all;
    }

    /** Plates from before each had a recipe of its own were all for this one; call this before it changes. */
    void fillRecipes(PlateRecipes.Recipe common) {
        for (Plate plate : plates()) if (recipe(plate.index) == null) saveRecipe(plate.index, common);
    }

    public void save(Plate plate) {
        validate(plate);
        ArrayList<Plate> values = plates();
        boolean replaced = false;
        for (int index = 0; index < values.size(); index++) {
            if (values.get(index).index == plate.index) {
                values.set(index, plate);
                replaced = true;
                break;
            }
        }
        if (!replaced) values.add(plate);
        write(values);
    }

    private void write(ArrayList<Plate> values) {
        JSONArray encoded = new JSONArray();
        try {
            for (Plate value : values) encoded.put(encode(value));
        } catch (Exception error) {
            throw new IllegalArgumentException("plate snapshot could not be encoded", error);
        }
        preferences.edit().putString(PLATES, encoded.toString()).apply();
    }

    /** Plates from before the width was kept were laid out for the printer that is chosen now; call this before that changes. */
    public void fillPackingWidth(float width) {
        ArrayList<Plate> values = plates();
        for (Plate plate : values) if (plate.lacksPackingWidth()) save(plate.packedFor(width));
    }

    /** Which files are kept at another address than the one a plate had for them. Empty unless each has exactly one. */
    static java.util.Map<String, Uri> moved(ArrayList<Uri> had, ArrayList<Uri> have) {
        java.util.HashMap<String, Uri> result = new java.util.HashMap<>();
        if (had == null || have == null || had.size() != have.size()) return result;
        for (int index = 0; index < had.size(); index++) {
            if (had.get(index) == null || have.get(index) == null) return new java.util.HashMap<>();
            Uri earlier = result.put(had.get(index).toString(), have.get(index));
            if (earlier != null && !earlier.equals(have.get(index))) return new java.util.HashMap<>();
        }
        for (Uri uri : had) if (uri.equals(result.get(uri.toString()))) result.remove(uri.toString());
        return result;
    }

    /** Files that were moved are the same files, so every plate with one of them follows. */
    public void readdress(java.util.Map<String, Uri> moved) {
        for (Plate plate : plates()) {
            Plate followed = plate.readdressed(moved);
            if (followed != plate) save(followed);
        }
    }

    /** The width several files are laid out in on a printer with this recipe. */
    static float packingWidth(Slicer.Config config) {
        float width = config == null ? 180f : config.bedX;
        return finite(width) ? Math.max(1f, Math.min(ModelWorkbench.MAX_SUPPORTED_MM, width)) : 180f;
    }

    /** What it was for plates without a width of their own: then no printer counted as wider than 256 mm. */
    static float packingWidthBefore(Slicer.Config config) { return Math.min(256f, packingWidth(config)); }

    public void clear() {
        SharedPreferences.Editor edit = preferences.edit().remove(PLATES).remove(ACTIVE);
        for (int index = 0; index < MAX_PLATES; index++) edit.remove(RECIPE + index);
        edit.apply();
    }

    private static JSONObject encode(Plate plate) throws org.json.JSONException {
        JSONObject value = new JSONObject();
        value.put("index", plate.index);
        value.put("name", plate.name);
        JSONArray uris = new JSONArray();
        JSONArray names = new JSONArray();
        for (int index = 0; index < plate.uris.size(); index++) {
            uris.put(plate.uris.get(index).toString());
            names.put(plate.names.get(index));
        }
        value.put("uris", uris);
        value.put("names", names);
        value.put("scale", plate.scale);
        value.put("rotation", plate.rotationDegrees);
        value.put("tilt_x", plate.tiltXDegrees);
        value.put("tilt_y", plate.tiltYDegrees);
        value.put("selected_part", plate.selectedPart);
        value.put("geometry_repair", plate.geometryRepairEnabled);
        if (plate.packingWidth > 0f) value.put("packing_width", plate.packingWidth);
        JSONArray transforms = new JSONArray();
        for (MeshModel.PartTransform transform : plate.partTransforms) {
            transforms.put(new JSONObject()
                    .put("scale", transform.scale)
                    .put("rotation", transform.rotationDegrees)
                    .put("tilt_x", transform.tiltXDegrees)
                    .put("tilt_y", transform.tiltYDegrees)
                    .put("offset_x", transform.offsetX)
                    .put("offset_y", transform.offsetY));
        }
        value.put("part_transforms", transforms);
        value.put(PIECES_JOINED, !plate.piecesApart);
        return value;
    }

    /** Package-private bridge used by the bounded modeling history store. */
    static JSONObject encodeSnapshot(Plate plate) throws org.json.JSONException {
        validate(plate);
        return encode(plate);
    }

    /** Package-private bridge used by the bounded modeling history store. */
    static Plate decodeSnapshot(JSONObject value) {
        Plate plate = parse(value);
        if (plate == null) return null;
        try {
            validate(plate);
            return plate;
        } catch (RuntimeException invalid) {
            return null;
        }
    }

    private static Plate parse(JSONObject value) {
        int index = value.optInt("index", -1);
        if (index < 0 || index >= MAX_PLATES) return null;
        String name = normalizeName(value.optString("name", "Plate " + (index + 1)));
        JSONArray urisValue = value.optJSONArray("uris");
        JSONArray namesValue = value.optJSONArray("names");
        ArrayList<Uri> uris = new ArrayList<>();
        ArrayList<String> names = new ArrayList<>();
        if (urisValue != null) {
            if (urisValue.length() > MAX_MODELS || (namesValue != null && namesValue.length() > MAX_MODELS)) return null;
            for (int item = 0; item < urisValue.length(); item++) {
                String uriValue = urisValue.optString(item, "");
                if (!validUri(uriValue)) return null;
                uris.add(Uri.parse(uriValue));
                names.add(normalizeName(namesValue == null ? "model.stl" : namesValue.optString(item, "model.stl")));
            }
        }
        float scale = boundedFloat(value, "scale", 1f, MeshModel.MIN_MODEL_SCALE, MeshModel.MAX_MODEL_SCALE);
        float rotation = boundedFloat(value, "rotation", 0f, -360f, 360f);
        float tiltX = boundedFloat(value, "tilt_x", 0f, -360f, 360f);
        float tiltY = boundedFloat(value, "tilt_y", 0f, -360f, 360f);
        int selected = value.optInt("selected_part", -1);
        if (selected < -1 || selected >= 1_000_000) selected = -1;
        Object repairValue = value.opt("geometry_repair");
        if (repairValue != null && repairValue != org.json.JSONObject.NULL && !(repairValue instanceof Boolean)) return null;
        boolean geometryRepair = repairValue instanceof Boolean && (Boolean) repairValue;
        ArrayList<MeshModel.PartTransform> transforms = new ArrayList<>();
        JSONArray transformValues = value.optJSONArray("part_transforms");
        if (transformValues != null) {
            if (transformValues.length() > MAX_PART_TRANSFORMS) return null;
            for (int item = 0; item < transformValues.length(); item++) {
                JSONObject transform = transformValues.optJSONObject(item);
                if (transform == null) return null;
                transforms.add(new MeshModel.PartTransform(
                        boundedFloat(transform, "scale", 1f, 0.1f, 10f),
                        boundedFloat(transform, "rotation", 0f, -360f, 360f),
                        boundedFloat(transform, "tilt_x", 0f, -360f, 360f),
                        boundedFloat(transform, "tilt_y", 0f, -360f, 360f),
                        boundedFloat(transform, "offset_x", 0f, -1_000f, 1_000f),
                        boundedFloat(transform, "offset_y", 0f, -1_000f, 1_000f)));
            }
        }
        return numbered(value, new Plate(index, name, uris, names, scale, rotation, tiltX, tiltY, selected, transforms, geometryRepair,
                boundedFloat(value, "packing_width", 0f, 1f, 5_000f)));
    }

    /**
     * A plate as it was read from what was saved of it. Places of parts go by their numbers, so where an earlier version saved some, the
     * model keeps its pieces apart. With nothing moved there is only the part that was looked at, and its number may be another one's now.
     */
    static Plate numbered(JSONObject saved, Plate plate) {
        if (saved.optBoolean(PIECES_JOINED, false)) return plate;
        return new Plate(plate.index, plate.name, plate.uris, plate.names, plate.scale, plate.rotationDegrees, plate.tiltXDegrees, plate.tiltYDegrees,
                plate.partTransforms.isEmpty() ? -1 : plate.selectedPart, plate.partTransforms, true, plate.geometryRepairEnabled, plate.packingWidth);
    }

    private static void validate(Plate plate) {
        if (plate == null || plate.index < 0 || plate.index >= MAX_PLATES
                || plate.uris == null || plate.names == null || plate.uris.size() != plate.names.size()
                || plate.uris.size() > MAX_MODELS || plate.partTransforms == null
                || plate.partTransforms.size() > MAX_PART_TRANSFORMS)
            throw new IllegalArgumentException("plate snapshot is invalid");
        if (!finite(plate.scale) || plate.scale < MeshModel.MIN_MODEL_SCALE || plate.scale > MeshModel.MAX_MODEL_SCALE || !finite(plate.rotationDegrees)
                || plate.rotationDegrees < -360f || plate.rotationDegrees > 360f
                || !finite(plate.tiltXDegrees) || plate.tiltXDegrees < -360f || plate.tiltXDegrees > 360f
                || !finite(plate.tiltYDegrees) || plate.tiltYDegrees < -360f || plate.tiltYDegrees > 360f)
            throw new IllegalArgumentException("plate transform is invalid");
        if (!finite(plate.packingWidth) || plate.packingWidth != 0f && (plate.packingWidth < 1f || plate.packingWidth > 5_000f))
            throw new IllegalArgumentException("plate packing width is invalid");
        for (int index = 0; index < plate.uris.size(); index++) {
            if (plate.uris.get(index) == null || !validUri(plate.uris.get(index).toString()))
                throw new IllegalArgumentException("plate source URI is invalid");
            normalizeName(plate.names.get(index));
        }
        for (MeshModel.PartTransform transform : plate.partTransforms) {
            if (transform == null || !finite(transform.scale) || transform.scale <= 0f || transform.scale > 10f
                || !finite(transform.rotationDegrees) || transform.rotationDegrees < -360f || transform.rotationDegrees > 360f
                    || !finite(transform.tiltXDegrees) || transform.tiltXDegrees < -360f || transform.tiltXDegrees > 360f
                    || !finite(transform.tiltYDegrees) || transform.tiltYDegrees < -360f || transform.tiltYDegrees > 360f
                    || !finite(transform.offsetX) || !finite(transform.offsetY)
                    || Math.abs(transform.offsetX) > 1_000f || Math.abs(transform.offsetY) > 1_000f)
                throw new IllegalArgumentException("plate part transform is invalid");
        }
        normalizeName(plate.name);
    }

    private static float boundedFloat(JSONObject object, String key, float fallback, float min, float max) {
        double value = object.optDouble(key, fallback);
        return Double.isNaN(value) || Double.isInfinite(value) || value < min || value > max ? fallback : (float) value;
    }

    private static boolean validUri(String value) {
        if (value == null || value.length() == 0 || value.length() > MAX_URI_LENGTH) return false;
        String scheme = Uri.parse(value).getScheme();
        return "content".equalsIgnoreCase(scheme) || "file".equalsIgnoreCase(scheme);
    }

    private static String normalizeName(String value) {
        String normalized = value == null ? "" : value.replaceAll("[\\x00-\\x1f\\x7f-\\x9f]+", " ").trim();
        if (normalized.length() == 0) return "model.stl";
        return FileNames.shortened(normalized, MAX_NAME_LENGTH);
    }

    private static boolean finite(float value) {
        return !Float.isNaN(value) && !Float.isInfinite(value);
    }

    public static final class Plate {
        public final int index;
        public final String name;
        public final ArrayList<Uri> uris;
        public final ArrayList<String> names;
        public final float scale;
        public final float rotationDegrees;
        public final float tiltXDegrees;
        public final float tiltYDegrees;
        public final int selectedPart;
        public final ArrayList<MeshModel.PartTransform> partTransforms;
        /** Whether the places belong to a model whose solids are parts of their own even where they run into or hang in each other, as earlier versions read it. */
        public final boolean piecesApart;
        public final boolean geometryRepairEnabled;
        /** The width several files were laid out in; the parts' places count from there. 0 for a single file, and when an earlier version did not say. */
        public final float packingWidth;
        /** For a plate that a step made, the fingerprint of the recipe it got then; null for any other, and where an earlier version did not say. */
        final String madeWith;

        public Plate(int index, String name, ArrayList<Uri> uris, ArrayList<String> names,
                     float scale, float rotationDegrees, int selectedPart,
                     ArrayList<MeshModel.PartTransform> partTransforms) {
            this(index, name, uris, names, scale, rotationDegrees, 0f, 0f, selectedPart, partTransforms);
        }

        public Plate(int index, String name, ArrayList<Uri> uris, ArrayList<String> names,
                     float scale, float rotationDegrees, float tiltXDegrees, float tiltYDegrees,
                     int selectedPart, ArrayList<MeshModel.PartTransform> partTransforms) {
            this(index, name, uris, names, scale, rotationDegrees, tiltXDegrees, tiltYDegrees,
                    selectedPart, partTransforms, false);
        }

        public Plate(int index, String name, ArrayList<Uri> uris, ArrayList<String> names,
                     float scale, float rotationDegrees, float tiltXDegrees, float tiltYDegrees,
                     int selectedPart, ArrayList<MeshModel.PartTransform> partTransforms,
                     boolean geometryRepairEnabled) {
            this(index, name, uris, names, scale, rotationDegrees, tiltXDegrees, tiltYDegrees, selectedPart, partTransforms,
                    geometryRepairEnabled, 0f);
        }

        public Plate(int index, String name, ArrayList<Uri> uris, ArrayList<String> names,
                     float scale, float rotationDegrees, float tiltXDegrees, float tiltYDegrees,
                     int selectedPart, ArrayList<MeshModel.PartTransform> partTransforms,
                     boolean geometryRepairEnabled, float packingWidth) {
            this(index, name, uris, names, scale, rotationDegrees, tiltXDegrees, tiltYDegrees, selectedPart, partTransforms, false,
                    geometryRepairEnabled, packingWidth);
        }

        Plate(int index, String name, ArrayList<Uri> uris, ArrayList<String> names,
              float scale, float rotationDegrees, float tiltXDegrees, float tiltYDegrees,
              int selectedPart, ArrayList<MeshModel.PartTransform> partTransforms, boolean piecesApart,
              boolean geometryRepairEnabled, float packingWidth) {
            this(index, name, uris, names, scale, rotationDegrees, tiltXDegrees, tiltYDegrees, selectedPart, partTransforms, piecesApart, geometryRepairEnabled, packingWidth, null);
        }

        private Plate(int index, String name, ArrayList<Uri> uris, ArrayList<String> names,
                      float scale, float rotationDegrees, float tiltXDegrees, float tiltYDegrees,
                      int selectedPart, ArrayList<MeshModel.PartTransform> partTransforms, boolean piecesApart,
                      boolean geometryRepairEnabled, float packingWidth, String madeWith) {
            this.madeWith = madeWith != null && madeWith.matches("[0-9a-f]{64}") ? madeWith : null;
            this.index = index;
            this.name = normalizeName(name == null ? "Plate " + (index + 1) : name);
            this.uris = uris == null ? new ArrayList<>() : new ArrayList<>(uris);
            // As they come back from the phone's store, so that a plate that was saved is the same as the one on screen.
            this.names = new ArrayList<>();
            if (names != null) for (String item : names) this.names.add(normalizeName(item));
            this.scale = scale;
            this.rotationDegrees = rotationDegrees;
            this.tiltXDegrees = tiltXDegrees;
            this.tiltYDegrees = tiltYDegrees;
            this.selectedPart = selectedPart;
            this.partTransforms = partTransforms == null ? new ArrayList<>() : new ArrayList<>(partTransforms);
            // With nothing moved no number counts, and the model is read as any other.
            this.piecesApart = piecesApart && !this.partTransforms.isEmpty();
            this.geometryRepairEnabled = geometryRepairEnabled;
            this.packingWidth = this.uris.size() > 1 ? packingWidth : 0f;
        }

        /** This plate, with the recipe that a step gave it. */
        Plate madeWith(String recipe) {
            return new Plate(index, name, uris, names, scale, rotationDegrees, tiltXDegrees, tiltYDegrees, selectedPart, partTransforms, piecesApart,
                    geometryRepairEnabled, packingWidth, recipe);
        }

        boolean lacksPackingWidth() { return uris.size() > 1 && packingWidth == 0f; }

        /** This plate, with a width where it has none. */
        Plate packedFor(float width) {
            if (!lacksPackingWidth()) return this;
            return new Plate(index, name, uris, names, scale, rotationDegrees, tiltXDegrees, tiltYDegrees, selectedPart, partTransforms, piecesApart,
                    geometryRepairEnabled, width, madeWith);
        }

        /** This plate in another place of the project. */
        Plate at(int place) {
            String own = "Plate " + (index + 1), there = "Plate " + (place + 1);
            return new Plate(place, name.equals(own) || name.startsWith(own + " ") ? there + name.substring(own.length()) : name, uris, names, scale, rotationDegrees,
                    tiltXDegrees, tiltYDegrees, selectedPart, partTransforms, piecesApart, geometryRepairEnabled, packingWidth, madeWith);
        }

        /** This plate, with the new addresses of files that were moved. */
        Plate readdressed(java.util.Map<String, Uri> moved) {
            ArrayList<Uri> now = new ArrayList<>();
            for (Uri uri : uris) now.add(moved.containsKey(uri.toString()) ? moved.get(uri.toString()) : uri);
            return now.equals(uris) ? this : new Plate(index, name, now, names, scale, rotationDegrees, tiltXDegrees, tiltYDegrees, selectedPart,
                    partTransforms, piecesApart, geometryRepairEnabled, packingWidth, madeWith);
        }

        /** Whether the same files stand there the same way, whatever the plates are called and whichever part is looked at. */
        boolean standsLike(Plate other) {
            if (!uris.equals(other.uris) || scale != other.scale || rotationDegrees != other.rotationDegrees || tiltXDegrees != other.tiltXDegrees || tiltYDegrees != other.tiltYDegrees
                    || geometryRepairEnabled != other.geometryRepairEnabled) return false;
            MeshModel.PartTransform still = MeshModel.PartTransform.identity();
            for (int part = 0; part < Math.max(partTransforms.size(), other.partTransforms.size()); part++)
                if (!(part < partTransforms.size() ? partTransforms.get(part) : still).sameAs(part < other.partTransforms.size() ? other.partTransforms.get(part) : still)) return false;
            return true;
        }

        public static Plate empty(int index) {
            return new Plate(index, "Plate " + (index + 1), new ArrayList<>(), new ArrayList<>(), 1f, 0f, -1, new ArrayList<>());
        }

        public String summary() {
            return uris.isEmpty() ? "Plate " + (index + 1) + "  ·  empty" : name;
        }
    }
}
