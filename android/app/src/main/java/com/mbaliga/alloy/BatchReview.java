package com.mbaliga.alloy;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CancellationException;

/** The review before slicing, for every plate of a batch at once. */
final class BatchReview {
    interface Loader { MeshModel load(PlateStore.Plate plate) throws Exception; }

    private BatchReview() { }

    static PreparationValidator.Report check(ArrayList<PlateStore.Plate> plates, PlateRecipes recipes, Loader loader) {
        return check(plates, recipes, loader, java.util.Collections.emptyList());
    }

    static PreparationValidator.Report check(ArrayList<PlateStore.Plate> plates, PlateRecipes recipes, Loader loader, List<ProfileCatalog.Profile> printerChoices) {
        LinkedHashMap<String, ArrayList<Integer>> errors = new LinkedHashMap<>(), warnings = new LinkedHashMap<>(), notes = new LinkedHashMap<>();
        LinkedHashMap<String, ArrayList<Integer>> printers = new LinkedHashMap<>(), words = new LinkedHashMap<>();
        int checked = 0;
        for (PlateStore.Plate plate : plates) {
            if (plate == null || plate.uris.isEmpty()) continue;
            if (Thread.currentThread().isInterrupted()) throw new CancellationException("Batch slice cancelled");
            checked++;
            int number = plate.index + 1;
            PlateRecipes.Recipe recipe = recipes.of(plate.index);
            note(printers, recipe.printer(), number);
            note(words, PlateRecipes.words(recipe, false), number);
            try {
                PreparationValidator.Report report = PreparationValidator.validate(loader.load(plate), recipe.config, recipe.profile, printerChoices, PlateStore.MAX_PLATES - plates.size());
                for (String message : report.errors) note(errors, message, number);
                for (String message : report.warnings) note(warnings, message, number);
                for (String message : report.notes) note(notes, message, number);
            } catch (CancellationException cancelled) {
                throw cancelled;
            } catch (Exception error) {
                note(errors, "The model could not be opened: " + JobFailure.reason(error), number);
            }
        }
        if (printers.size() > 1) {
            ArrayList<String> each = new ArrayList<>();
            for (Map.Entry<String, ArrayList<Integer>> printer : printers.entrySet()) each.add(plates(printer.getValue()).toLowerCase(Locale.US) + " for the " + printer.getKey());
            warnings.put("The plates are for different printers: " + MeshModel.leftOutText(each) + ".", new ArrayList<>());
        }
        ArrayList<String> known = lines(notes, checked);
        // One that was changed on a single plate only is seen here and not first on the print.
        if (words.size() > 1) known.addAll(0, lines(words, checked));
        return new PreparationValidator.Report(lines(errors, checked), lines(warnings, checked), known);
    }

    private static void note(LinkedHashMap<String, ArrayList<Integer>> messages, String message, int plate) {
        messages.computeIfAbsent(message, ignored -> new ArrayList<>()).add(plate);
    }

    /** What holds for every plate is said once; the rest names its plates. */
    private static ArrayList<String> lines(LinkedHashMap<String, ArrayList<Integer>> messages, int checked) {
        ArrayList<String> lines = new ArrayList<>();
        for (Map.Entry<String, ArrayList<Integer>> message : messages.entrySet()) {
            ArrayList<Integer> plates = message.getValue();
            boolean all = plates.isEmpty() || plates.size() == checked && checked > 1;
            lines.add(all ? message.getKey() : plates(plates) + ": " + message.getKey());
        }
        return lines;
    }

    /** "Plate 2", or "Plates 1, 3". */
    static String plates(List<Integer> numbers) {
        StringBuilder names = new StringBuilder(numbers.size() == 1 ? "Plate " : "Plates ");
        for (int index = 0; index < numbers.size(); index++) names.append(index == 0 ? "" : ", ").append(numbers.get(index));
        return names.toString();
    }
}
