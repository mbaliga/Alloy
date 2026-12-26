package com.mbaliga.alloy;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.CancellationException;

/** The review before slicing, for every plate of a batch at once. */
final class BatchReview {
    interface Loader { MeshModel load(PlateStore.Plate plate) throws Exception; }

    private BatchReview() { }

    static PreparationValidator.Report check(ArrayList<PlateStore.Plate> plates, Slicer.Config config,
                                             ProfileCatalog.Profile profile, Loader loader) {
        LinkedHashMap<String, ArrayList<Integer>> errors = new LinkedHashMap<>(), warnings = new LinkedHashMap<>(), notes = new LinkedHashMap<>();
        int checked = 0;
        for (PlateStore.Plate plate : plates) {
            if (plate == null || plate.uris.isEmpty()) continue;
            if (Thread.currentThread().isInterrupted()) throw new CancellationException("Batch slice cancelled");
            checked++;
            int number = plate.index + 1;
            try {
                PreparationValidator.Report report = PreparationValidator.validate(loader.load(plate), config, profile);
                for (String message : report.errors) note(errors, message, number);
                for (String message : report.warnings) note(warnings, message, number);
                for (String message : report.notes) note(notes, message, number);
            } catch (CancellationException cancelled) {
                throw cancelled;
            } catch (Exception error) {
                note(errors, "The model could not be opened: " + error.getMessage(), number);
            }
        }
        return new PreparationValidator.Report(lines(errors, checked), lines(warnings, checked), lines(notes, checked));
    }

    private static void note(LinkedHashMap<String, ArrayList<Integer>> messages, String message, int plate) {
        messages.computeIfAbsent(message, ignored -> new ArrayList<>()).add(plate);
    }

    /** What holds for every plate is said once; the rest names its plates. */
    private static ArrayList<String> lines(LinkedHashMap<String, ArrayList<Integer>> messages, int checked) {
        ArrayList<String> lines = new ArrayList<>();
        for (Map.Entry<String, ArrayList<Integer>> message : messages.entrySet()) {
            ArrayList<Integer> plates = message.getValue();
            if (plates.size() == checked && checked > 1) { lines.add(message.getKey()); continue; }
            StringBuilder names = new StringBuilder(plates.size() == 1 ? "Plate " : "Plates ");
            for (int index = 0; index < plates.size(); index++) names.append(index == 0 ? "" : ", ").append(plates.get(index));
            lines.add(names + ": " + message.getKey());
        }
        return lines;
    }
}
