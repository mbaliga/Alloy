package com.mbaliga.alloy;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.Map;
import java.util.TreeMap;

/** The recipe of every plate of a project. A plate that has none of its own, as in projects from earlier versions, goes by the common one. */
final class PlateRecipes {
    /** A recipe and the printer profile it was made from, which is null where nobody knows it. */
    static final class Recipe {
        final Slicer.Config config;
        final ProfileCatalog.Profile profile;

        Recipe(Slicer.Config config, ProfileCatalog.Profile profile) {
            this.config = config.copy();
            this.profile = profile;
        }

        JSONObject encode() throws Exception {
            JSONObject value = new JSONObject().put("recipe", BatchSliceRequestStore.encodeConfig(config));
            return profile == null ? value : value.put("profile", ProfileCatalog.encode(profile));
        }

        static Recipe decode(JSONObject value) throws java.io.IOException, JSONException {
            JSONObject profile = value.optJSONObject("profile");
            return new Recipe(BatchSliceRequestStore.parseConfig(value.getJSONObject("recipe")), profile == null ? null : ProfileCatalog.parse(profile));
        }

        /** The printer it is for, in short. */
        String printer() { return MaterialWords.printer(profile == null ? config.printer : profile.name); }

        /** The same numbers from the same profile. */
        boolean same(Recipe other) {
            return SliceRestore.sameConfig(config, other.config) && (profile == null ? "" : profile.id).equals(other.profile == null ? "" : other.profile.id);
        }
    }

    private final Recipe common;
    private final Map<Integer, Recipe> own = new TreeMap<>();

    PlateRecipes(Recipe common) { this.common = common; }

    /** One recipe for all plates. */
    static PlateRecipes one(Slicer.Config config) { return new PlateRecipes(new Recipe(config, null)); }

    PlateRecipes put(int plate, Recipe recipe) {
        if (recipe != null) own.put(plate, recipe);
        return this;
    }

    Recipe common() { return common; }

    Recipe of(int plate) { return own.getOrDefault(plate, common); }

    Slicer.Config config(int plate) { return of(plate).config; }

    /** What the recipe of a plate comes to, in a few words.
     *  @param printer whether the printer has to be named, because other plates are for another one */
    static String words(Recipe recipe, boolean printer) {
        return (printer ? recipe.printer() + "  ·  " : "") + (recipe.profile == null ? recipe.config.filament : MaterialWords.name(recipe.profile.filamentName)) + "  ·  " + Math.round(recipe.config.infill * 100f) + " % infill  ·  "
                + (recipe.config.supports ? "supports" : "no supports");
    }
}
