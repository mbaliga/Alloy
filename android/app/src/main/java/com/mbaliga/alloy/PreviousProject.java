package com.mbaliga.alloy;

import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;

/** The project that was open before the last one replaced it: plates, undo steps, recipe, and the inventory if that was replaced too. */
public final class PreviousProject {
    private static final String NAME = "previous_name";
    private static final String RECIPE = "previous_recipe";
    private static final String PROFILE = "previous_profile";
    private static final String INVENTORY = "previous_inventory";

    /** The model a first start shows. Until it is changed there is nothing of anyone's to lose. */
    static final String STARTER = "Alloy showcase";
    /** What earlier versions called theirs. */
    private static final String EARLIER_STARTER = "Alloy showcase box";

    private final SharedPreferences preferences;
    private final PlateStore plates;
    private final ModelHistoryStore history;

    public PreviousProject(SharedPreferences preferences) {
        this.preferences = preferences;
        plates = new PlateStore(preferences);
        history = new ModelHistoryStore(preferences);
    }

    /** Whether replacing this plate would take something away. */
    static boolean isWork(PlateStore.Plate plate, ModelHistoryStore history) {
        if (plate == null) return false;
        boolean steps = history != null && history.canUndo(plate.index);
        if (!plate.uris.isEmpty()) return steps || !isStarter(plate);
        // A plate that was cleared has its models in its steps.
        if (!steps) return false;
        int filled = 0;
        for (PlateStore.Plate step : history.steps(plate.index)) if (!step.uris.isEmpty()) {
            if (!isStarter(step)) return true;
            filled++;
        }
        return filled > 1;
    }

    private static boolean isStarter(PlateStore.Plate plate) {
        return plate.names.size() == 1 && (STARTER.equals(plate.names.get(0)) || EARLIER_STARTER.equals(plate.names.get(0)));
    }

    /** Keeps what is open now, in place of what was kept before. */
    void keep(String name, PlateStore current, ModelHistoryStore currentHistory, PlateRecipes recipes, JSONArray inventory) throws Exception {
        PlateRecipes.Recipe open = recipes.of(current.activeIndex());
        String recipe = BatchSliceRequestStore.encodeConfig(open.config).toString();
        if (!preferences.edit().clear().putString(NAME, name == null ? "Project" : name).putString(RECIPE, recipe)
                .putString(PROFILE, open.profile == null ? null : ProfileCatalog.encode(open.profile).toString())
                .putString(INVENTORY, inventory == null ? null : inventory.toString()).commit())
            throw new IllegalStateException("the open project could not be kept");
        for (PlateStore.Plate plate : current.plates()) {
            plates.save(plate);
            plates.saveRecipe(plate.index, recipes.of(plate.index));
        }
        plates.setActiveIndex(current.activeIndex());
        history.importTimelines(currentHistory.exportTimelines());
    }

    public boolean exists() { return !plates.plates().isEmpty(); }

    public String name() { return preferences.getString(NAME, "Project"); }

    /** In the shape of an opened project file, so both come back the same way. */
    public ProjectArchive.ImportedProject load() throws Exception {
        String inventory = preferences.getString(INVENTORY, null);
        String profile = preferences.getString(PROFILE, null);
        PlateRecipes.Recipe open = new PlateRecipes.Recipe(BatchSliceRequestStore.parseConfig(new JSONObject(preferences.getString(RECIPE, ""))),
                profile == null ? null : ProfileCatalog.decodeForeign(new JSONObject(profile)));
        return new ProjectArchive.ImportedProject(plates.plates(), plates.activeIndex(), plates.recipes(open),
                inventory == null ? null : new JSONArray(inventory), null, history.exportTimelines());
    }

    /** Every plate whose model files must stay on the phone for this project to come back. */
    public ArrayList<PlateStore.Plate> referencedPlates() {
        ArrayList<PlateStore.Plate> result = plates.plates();
        result.addAll(history.referencedPlates());
        return result;
    }
}
