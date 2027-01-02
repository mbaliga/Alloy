package com.mbaliga.alloy;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/** What can be done about a model that goes past the plate the way it stands. It is judged by the part that is too large, not by the row the parts lie in. */
final class PlateRoom {
    /** Lay the parts out, use more plates, turn what is too long, take a printer it fits, leave it out, or size a model whose file is in another unit. */
    enum Way { NONE, ARRANGE, SPREAD, TURN, PRINTER, LEAVE_OUT, MEASURE }

    /** The best way on, and another one. */
    final Way way, other;
    /** What is the matter, or null where everything fits the way it stands. */
    final String words;
    /** The numbers for each plate the parts take, where each of them fits on one. */
    final List<List<Integer>> plates;
    /** For TURN by how many degrees, and the part, or -1 for the whole model. */
    final float turn;
    final int turned;
    /** For LEAVE_OUT the parts that stay, and what goes. */
    final List<Integer> rest;
    final List<String> left;

    private PlateRoom(Way way, Way other, String words, List<List<Integer>> plates, float turn, int turned, List<Integer> rest, List<String> left) {
        this.way = way; this.other = other; this.words = words; this.plates = plates; this.turn = turn; this.turned = turned; this.rest = rest; this.left = left;
    }

    private static PlateRoom of(Way way, Way other, String words) { return new PlateRoom(way, other, words, null, 0f, -1, null, null); }

    /**
     * @param printer what it is called, or null
     * @param printers those somebody could choose instead
     */
    static PlateRoom of(MeshModel mesh, Slicer.Config config, String printer, List<ProfileCatalog.Profile> printers) {
        float[] all = {mesh.maxX - mesh.minX, mesh.maxY - mesh.minY, mesh.maxZ - mesh.minZ};
        boolean past = all[0] > config.bedX || all[1] > config.bedY || all[2] > config.bedZ;
        String sizes = String.format(Locale.US, "%.1f × %.1f × %.1f mm, and the printer has room for %.1f × %.1f × %.1f mm. ", all[0], all[1], all[2], config.bedX, config.bedY, config.bedZ);
        int[] bodies = PartBodies.of(mesh);
        // One solid in several colours has no parts to lay beside each other.
        if (bodies.length < 2 || PartBodies.pieces(bodies, 0) == bodies.length) {
            if (!past) return of(Way.NONE, Way.NONE, null);
            float turn = turnThatFits(mesh, bodies, 0, config);
            List<String> others = holding(printers, Collections.singletonList(all));
            Way next = others.isEmpty() ? Way.MEASURE : Way.PRINTER;
            return new PlateRoom(turn > 0f ? Way.TURN : next, turn > 0f && next == Way.PRINTER ? next : Way.NONE,
                    "The model is " + sizes + waysOut(turn, others, true, largest(all) > inAnotherUnit(config) ? "Its file may be in another unit, such as microns. “Size by a measure” gives it the right size." : null),
                    null, turn, -1, null, null);
        }
        ArrayList<Integer> tooLarge = new ArrayList<>(), rest = new ArrayList<>();
        ArrayList<float[]> their = new ArrayList<>();
        ArrayList<String> names = new ArrayList<>(), quoted = new ArrayList<>();
        boolean farTooLarge = true;
        for (int body = 0; body < bodies.length; body++) {
            if (bodies[body] != body) { if (!tooLarge.contains(bodies[body])) rest.add(body); continue; }
            float[] size = PartPlacement.size(mesh, bodies, body);
            farTooLarge &= largest(size) > inAnotherUnit(config);
            if (holds(config.bedX, config.bedY, config.bedZ, size)) { rest.add(body); continue; }
            tooLarge.add(body);
            their.add(size);
            names.add(mesh.parts[body].name);
            quoted.add("“" + mesh.parts[body].name + "”");
        }
        if (farTooLarge) return of(Way.MEASURE, Way.NONE, "Side by side the parts take " + sizes + "The file may be in another unit, such as microns. “Size by a measure” gives it the right size.");
        if (tooLarge.isEmpty()) {
            String row = past ? "Side by side the parts take " + sizes : null;
            try {
                List<List<Integer>> plates = plates(mesh, config);
                boolean one = plates.size() == 1;
                return new PlateRoom(one ? Way.ARRANGE : Way.SPREAD, Way.NONE, past ? row + (one ? "Arranged, they fit." : spreadWords(plates)) : null, plates, 0f, -1, null, null);
            } catch (IOException tooMany) {
                if (!past) return of(Way.NONE, Way.NONE, null);
                List<String> others = holding(printers, Collections.singletonList(all));
                return of(others.isEmpty() ? Way.NONE : Way.PRINTER, Way.NONE, row + JobFailure.sentence(tooMany) + (others.isEmpty() ? "" : " On " + MeshModel.leftOutText(others) + " they fit as they are."));
            }
        }
        boolean one = names.size() == 1;
        float turn = one && tooLarge.get(0) < PlateStore.MAX_PART_TRANSFORMS ? turnThatFits(mesh, bodies, tooLarge.get(0), config) : 0f;
        List<String> others = holding(printers, their);
        float[] first = their.get(0);
        String words = (one ? String.format(Locale.US, "%s is %.1f × %.1f × %.1f mm and does not fit ", quoted.get(0), first[0], first[1], first[2]) : MeshModel.leftOutText(quoted) + " do not fit ")
                + (printer == null ? "this printer" : "the " + printer) + ". " + waysOut(turn, others, one, one && largest(first) > inAnotherUnit(config) ? "Its file may be in another unit, such as microns." : null);
        Way more = rest.isEmpty() ? Way.NONE : Way.LEAVE_OUT;
        if (more == Way.LEAVE_OUT) words += " " + restWords(mesh, rest, one, config);
        Way way = turn > 0f ? Way.TURN : !others.isEmpty() ? Way.PRINTER : more;
        return new PlateRoom(way, way == more ? Way.NONE : more, words, null, turn, turn > 0f ? tooLarge.get(0) : -1, rest, names);
    }

    private static String restWords(MeshModel mesh, List<Integer> rest, boolean one, Slicer.Config config) {
        String without = "Without " + (one ? "it" : "them") + " ";
        try {
            MeshModel others = PlateParts.only(mesh.displayName, mesh, rest);
            int plates = PartBodies.pieces(PartBodies.of(others), 0) == others.parts.length ? 1 : plates(others, config).size();
            return without + "the rest " + (plates == 1 ? "fits on this plate." : "takes " + plates + " plates.");
        } catch (IOException tooMany) {
            return without + "the rest is still too much: " + JobFailure.sentence(tooMany);
        }
    }

    private static String waysOut(float turn, List<String> others, boolean one, String unit) {
        StringBuilder words = new StringBuilder();
        if (turn > 0f) words.append("Turned by ").append(FieldValues.text(turn, 0)).append("° it fits. ");
        if (!others.isEmpty()) words.append(turn > 0f ? "As it is it fits " : one ? "It fits " : "They fit ").append(MeshModel.leftOutText(others)).append(". ");
        if (words.length() == 0) words.append(unit != null ? unit : "Make " + (one ? "it" : "them") + " smaller, or split " + (one ? "it" : "them") + " in your CAD program.");
        return words.toString().trim();
    }

    static List<List<Integer>> plates(MeshModel mesh, Slicer.Config config) throws IOException {
        return PartPlacement.plates(mesh, config.bedX, config.bedY, PreparationValidator.arrangeMargin(config), Slicer.noPrintArea(config));
    }

    /** How many parts go on this plate, and how many more plates the others need. */
    static String spreadWords(List<List<Integer>> plates) {
        int all = 0, here = plates.get(0).size(), more = plates.size() - 1;
        for (List<Integer> plate : plates) all += plate.size();
        return here + " of the " + all + " parts fit" + (here == 1 ? "s" : "") + " on this plate. The " + (all - here == 1 ? "other one needs" : "others need") + (more == 1 ? " another plate." : " " + more + " more plates.");
    }

    private static float largest(float[] size) { return Math.max(size[0], Math.max(size[1], size[2])); }

    /** Nobody draws a part this much larger than the printer; a file in microns is a thousand times as large. */
    private static float inAnotherUnit(Slicer.Config config) { return 4f * Math.max(config.bedX, Math.max(config.bedY, config.bedZ)); }

    /** As it stands, or turned by a quarter. */
    private static boolean holds(float bedX, float bedY, float bedZ, float[] size) {
        return size[2] <= bedZ && (size[0] <= bedX && size[1] <= bedY || size[1] <= bedX && size[0] <= bedY);
    }

    private static List<String> holding(List<ProfileCatalog.Profile> printers, List<float[]> sizes) {
        ArrayList<String> names = new ArrayList<>();
        for (ProfileCatalog.Profile printer : printers) {
            boolean all = true;
            for (float[] size : sizes) all &= holds(printer.bedX, printer.bedY, printer.buildZ, size);
            if (all) names.add("the " + MaterialWords.printer(printer.name));
        }
        return names;
    }

    /** By how many degrees a solid that is too long can be turned on the plate so that it fits, or 0. Halfway to the corners comes first. */
    private static float turnThatFits(MeshModel mesh, int[] bodies, int body, Slicer.Config config) {
        float[] size = PartPlacement.size(mesh, bodies, body);
        if (size[2] > config.bedZ || Math.max(size[0], size[1]) > Math.hypot(config.bedX, config.bedY)) return 0f;
        for (int step = 0; step < 18; step++) {
            int degrees = step == 17 ? 90 : 45 + (step % 2 == 0 ? -1 : 1) * 5 * ((step + 1) / 2);
            double cos = Math.cos(Math.toRadians(degrees)), sin = Math.sin(Math.toRadians(degrees));
            double left = Double.POSITIVE_INFINITY, right = Double.NEGATIVE_INFINITY, front = Double.POSITIVE_INFINITY, back = Double.NEGATIVE_INFINITY;
            for (int part = 0; part < bodies.length; part++) {
                if (bodies[part] != bodies[body]) continue;
                MeshModel.Part range = mesh.parts[part];
                for (int corner = range.triangleStart * 3; corner < (range.triangleStart + range.triangleCount) * 3; corner++) {
                    int at = mesh.triangles[corner] * 3;
                    double x = cos * mesh.vertices[at] - sin * mesh.vertices[at + 1], y = sin * mesh.vertices[at] + cos * mesh.vertices[at + 1];
                    left = Math.min(left, x); right = Math.max(right, x); front = Math.min(front, y); back = Math.max(back, y);
                }
            }
            if (right - left <= config.bedX && back - front <= config.bedY && clear(mesh, bodies, body, degrees, config)) return degrees;
        }
        return 0f;
    }

    /** Whether it then stays off the area that the printer keeps free. */
    private static boolean clear(MeshModel mesh, int[] bodies, int body, int degrees, Slicer.Config config) {
        if (Slicer.noPrintArea(config).isEmpty()) return true;
        try {
            ArrayList<Integer> parts = new ArrayList<>();
            for (int part = 0; part < bodies.length; part++) if (bodies[part] == bodies[body]) parts.add(part);
            MeshModel alone = PlateParts.only(mesh.displayName, mesh, parts).transformed(mesh.displayName, 1f, degrees, 0f, 0f);
            float[] shift = Slicer.shift(alone, config);
            return Slicer.noPrintArea(config).reachedBy(alone.vertices, alone.triangles, shift[0], shift[1]) == null;
        } catch (IOException cannotBeTurned) {
            return false;
        }
    }
}
