package com.mbaliga.alloy;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.TreeMap;

/** What can be done about a model that goes past the plate the way it stands. It is judged by the parts that are too large, not by the row the parts lie in. */
final class PlateRoom {
    /** Lay the parts out, use more plates, turn what is too long or too tall, take a printer it fits, leave it out, or size a model whose file is in another unit. */
    enum Way { NONE, ARRANGE, SPREAD, TURN, PRINTER, LEAVE_OUT, MEASURE }

    /** How a solid stands on the plate after one more turn: laid on another side first, and then turned. */
    static final class Pose {
        final float turn, tiltX, tiltY;
        Pose(float turn, float tiltX, float tiltY) { this.turn = turn; this.tiltX = tiltX; this.tiltY = tiltY; }

        boolean lying() { return tiltX != 0f || tiltY != 0f; }

        String words() { return (lying() ? "Laid down" + (turn == 0f ? "" : " and turned") : "Turned") + (turn == 0f ? "" : " by " + FieldValues.text(turn, 0) + "°"); }

        /** What a part that stands like this is set to then. */
        MeshModel.PartTransform after(MeshModel.PartTransform now) {
            float[] angles = PartPlacement.then(new float[]{now.rotationDegrees, now.tiltXDegrees, now.tiltYDegrees}, this);
            return new MeshModel.PartTransform(now.scale, angles[0], angles[1], angles[2], now.offsetX, now.offsetY);
        }
    }

    /** The best way on, and another one. */
    final Way way, other;
    /** What is the matter, or null where everything fits the way it stands. */
    final String words;
    /** The numbers for each plate the parts take, where each of them fits on one. */
    final List<List<Integer>> plates;
    /** How each part that is too large fits all the same, by its number; 0 for the whole model. */
    final TreeMap<Integer, Pose> poses;
    /** For LEAVE_OUT the parts that stay, and what goes. Null where there are no parts to choose from. */
    final List<Integer> rest;
    final List<String> left;

    private PlateRoom(Way way, Way other, String words, List<List<Integer>> plates, TreeMap<Integer, Pose> poses, List<Integer> rest, List<String> left) {
        this.way = way; this.other = other; this.words = words; this.plates = plates; this.poses = poses; this.rest = rest; this.left = left;
    }

    private static PlateRoom of(Way way, Way other, String words) { return new PlateRoom(way, other, words, null, new TreeMap<>(), null, null); }

    /**
     * @param printer what it is called, or null
     * @param printers those somebody could choose instead
     * @param free how many plates the project can have beside those it has
     */
    static PlateRoom of(MeshModel mesh, Slicer.Config config, String printer, List<ProfileCatalog.Profile> printers, int free) {
        float[] all = {mesh.maxX - mesh.minX, mesh.maxY - mesh.minY, mesh.maxZ - mesh.minZ};
        boolean past = all[0] > config.bedX || all[1] > config.bedY || all[2] > config.bedZ;
        String sizes = String.format(Locale.US, "%.1f × %.1f × %.1f mm, and the printer has room for %.1f × %.1f × %.1f mm. ", all[0], all[1], all[2], config.bedX, config.bedY, config.bedZ);
        int[] bodies = PartBodies.of(mesh);
        TreeMap<Integer, Pose> poses = new TreeMap<>();
        // One solid in several colours has no parts to lay beside each other.
        if (bodies.length < 2 || PartBodies.pieces(bodies, 0) == bodies.length) {
            if (!past) return of(Way.NONE, Way.NONE, null);
            Pose pose = poseThatFits(mesh, config);
            if (pose != null) poses.put(0, pose);
            List<String> others = holding(printers, Collections.singletonList(all));
            Way next = others.isEmpty() ? Way.MEASURE : Way.PRINTER;
            return new PlateRoom(pose != null ? Way.TURN : next, pose != null && next == Way.PRINTER ? next : Way.NONE, "The model is " + sizes
                    + waysOut(pose == null ? null : pose.words() + " it fits. ", others, true, pose != null ? null
                            : largest(all) > inAnotherUnit(config) ? "Its file may be in another unit, such as microns. “Size by a measure” gives it the right size." : smaller("it", true)),
                    null, poses, null, null);
        }
        ArrayList<Integer> tooLarge = new ArrayList<>(), rest = new ArrayList<>();
        ArrayList<float[]> their = new ArrayList<>();
        boolean farTooLarge = true;
        for (int body = 0; body < bodies.length; body++) {
            if (bodies[body] != body) continue;
            float[] size = PartPlacement.size(mesh, bodies, body);
            farTooLarge &= largest(size) > inAnotherUnit(config);
            if (holds(config.bedX, config.bedY, config.bedZ, size)) continue;
            tooLarge.add(body);
            their.add(size);
        }
        if (farTooLarge) return of(Way.MEASURE, Way.NONE, "Side by side the parts take " + sizes + "The file may be in another unit, such as microns. “Size by a measure” gives it the right size.");
        if (tooLarge.isEmpty()) {
            String row = past ? "Side by side the parts take " + sizes : null;
            try {
                List<List<Integer>> plates = plates(mesh, config);
                boolean one = plates.size() == 1;
                return new PlateRoom(one ? Way.ARRANGE : free > 0 ? Way.SPREAD : Way.NONE, Way.NONE, past ? row + (one ? "Arranged, they fit." : spreadWords(plates, free)) : null, plates, poses, null, null);
            } catch (IOException tooMany) {
                if (!past) return of(Way.NONE, Way.NONE, null);
                List<String> others = holding(printers, Collections.singletonList(all));
                return of(others.isEmpty() ? Way.NONE : Way.PRINTER, Way.NONE, row + JobFailure.sentence(tooMany) + (others.isEmpty() ? "" : " On " + MeshModel.leftOutText(others) + " they fit as they are."));
            }
        }
        // Each of them by itself: long parts come in pairs.
        for (int body : tooLarge) {
            Pose pose = lastPiece(bodies, body) < PlateStore.MAX_PART_TRANSFORMS ? poseOf(mesh, bodies, body, config) : null;
            if (pose != null) poses.put(body, pose);
        }
        boolean turnAll = poses.size() == tooLarge.size(), some = !turnAll && !poses.isEmpty(), one = tooLarge.size() == 1;
        ArrayList<Integer> goes = new ArrayList<>(tooLarge);
        if (some) goes.removeAll(poses.keySet());
        for (int part = 0; part < bodies.length; part++) if (!goes.contains(bodies[part])) rest.add(part);
        boolean oneGoes = goes.size() == 1;
        String them = some ? quoted(mesh, goes) : one ? "it" : "them", unit = null;
        List<String> others = holding(printers, their);
        float[] first = their.get(0);
        if (oneGoes && largest(their.get(tooLarge.indexOf(goes.get(0)))) > inAnotherUnit(config)) unit = (some ? "The file of " + them : "Its file") + " may be in another unit, such as microns.";
        String words = (one ? String.format(Locale.US, "%s is %.1f × %.1f × %.1f mm and does not fit ", quoted(mesh, tooLarge), first[0], first[1], first[2]) : quoted(mesh, tooLarge) + " do not fit ")
                + (printer == null ? "this printer" : "the " + printer) + ". "
                + waysOut(poses.isEmpty() ? null : poseWords(poses.values()) + (some ? " " + quoted(mesh, poses.keySet()) : one ? " it" : " they") + (poses.size() == 1 ? " fits. " : " fit. "),
                        others, one, turnAll ? null : unit != null ? unit : smaller(them, oneGoes));
        Way more = rest.isEmpty() ? Way.NONE : Way.LEAVE_OUT;
        Way way = turnAll ? Way.TURN : !others.isEmpty() ? Way.PRINTER : more;
        if (more == Way.LEAVE_OUT) words += " Without " + them + " " + restWords(mesh, poses, rest, config, free);
        return new PlateRoom(way, way == more ? Way.NONE : more, words, null, poses, rest, names(mesh, goes));
    }

    private static List<String> names(MeshModel mesh, Collection<Integer> parts) {
        ArrayList<String> names = new ArrayList<>();
        for (int part : parts) names.add(mesh.parts[part].name);
        return names;
    }

    private static String quoted(MeshModel mesh, Collection<Integer> parts) {
        ArrayList<String> names = new ArrayList<>();
        for (String name : names(mesh, parts)) names.add("“" + name + "”");
        return MeshModel.leftOutText(names);
    }

    private static String restWords(MeshModel mesh, TreeMap<Integer, Pose> poses, List<Integer> rest, Slicer.Config config, int free) {
        try {
            MeshModel others = staying(mesh, poses, rest);
            List<List<Integer>> plates = PartBodies.pieces(PartBodies.of(others), 0) == others.parts.length ? Collections.singletonList(rest) : plates(others, config);
            int over = over(plates, free);
            return "the rest " + (plates.size() == 1 ? "fits on this plate." : "takes " + plates.size() + " plates" + (over == 0 ? "." : ", and " + roomWords(free) + "."));
        } catch (IOException tooMany) {
            return "the rest is still too much: " + JobFailure.sentence(tooMany);
        }
    }

    /** The parts with these numbers, those among them turned that fit only that way. */
    static MeshModel staying(MeshModel mesh, TreeMap<Integer, Pose> poses, List<Integer> rest) throws IOException {
        boolean any = false;
        for (int part : rest) any |= poses.containsKey(part);
        return PlateParts.only(mesh.displayName, any ? PartPlacement.place(mesh, mesh.displayName, 1f, 0f, 0f, 0f, turned(mesh, poses, new ArrayList<>())) : mesh, rest);
    }

    /** What the parts are set to once those that fit only that way are turned. */
    static ArrayList<MeshModel.PartTransform> turned(MeshModel mesh, TreeMap<Integer, Pose> poses, List<MeshModel.PartTransform> now) {
        int[] bodies = PartBodies.of(mesh);
        ArrayList<MeshModel.PartTransform> next = new ArrayList<>();
        for (int part = 0; part < Math.min(bodies.length, PlateStore.MAX_PART_TRANSFORMS); part++) {
            MeshModel.PartTransform own = part < now.size() && now.get(part) != null ? now.get(part) : MeshModel.PartTransform.identity();
            Pose pose = poses.get(bodies[part]);
            next.add(pose == null ? own : pose.after(own));
        }
        return next;
    }

    private static String waysOut(String turned, List<String> others, boolean one, String otherwise) {
        StringBuilder words = new StringBuilder(turned == null ? "" : turned);
        if (!others.isEmpty()) words.append(turned == null ? one ? "It fits " : "They fit " : one ? "As it is it fits " : "As they are they fit ").append(MeshModel.leftOutText(others)).append(". ");
        else if (otherwise != null) words.append(otherwise);
        return words.toString().trim();
    }

    private static String smaller(String them, boolean one) { return "Make " + them + " smaller, or split " + (one ? "it" : "them") + " in your CAD program."; }

    private static String poseWords(Collection<Pose> poses) {
        boolean allLie = true, noneLies = true;
        LinkedHashSet<String> words = new LinkedHashSet<>();
        for (Pose pose : poses) { words.add(pose.words()); allLie &= pose.lying(); noneLies &= !pose.lying(); }
        return words.size() == 1 ? words.iterator().next() : allLie ? "Laid down" : noneLies ? "Turned" : "Turned or laid down";
    }

    /** What the button for that says. */
    String turnWords() {
        LinkedHashSet<String> words = new LinkedHashSet<>();
        boolean allLie = true;
        for (Pose pose : poses.values()) { words.add(pose.words()); allLie &= pose.lying(); }
        String them = poses.size() == 1 ? "it" : "them";
        return allLie ? "Lay " + them + " down" : "Turn " + them + (words.size() == 1 ? " by " + FieldValues.text(poses.firstEntry().getValue().turn, 0) + "°" : "");
    }

    /** What a step that does it is called. */
    String stepWords() { return poseWords(poses.values()); }

    static List<List<Integer>> plates(MeshModel mesh, Slicer.Config config) throws IOException {
        return PartPlacement.plates(mesh, config.bedX, config.bedY, PreparationValidator.arrangeMargin(config), Slicer.noPrintArea(config));
    }

    /** How many parts go on this plate, how many more plates the others need, and what comes of it where the project has not as many. */
    static String spreadWords(List<List<Integer>> plates, int free) {
        int here = plates.get(0).size(), more = plates.size() - 1, all = here + over(plates, 0), over = over(plates, free);
        String words = here + " of the " + all + " parts fit" + (here == 1 ? "s" : "") + " on this plate. The " + (all - here == 1 ? "other one needs " : "others need ") + (more == 1 ? "another plate" : more + " more plates");
        if (over == 0) return words + ".";
        return words + ", and " + roomWords(free) + (free == 0 ? ". In a project of its own there is room for more of them." : ". That leaves " + over + (over == 1 ? " part" : " parts") + " over.");
    }

    private static String roomWords(int free) { return free == 0 ? "this project has all the " + PlateStore.MAX_PLATES + " it can have" : "this project has room for " + (free == 1 ? "one" : free); }

    /** How many parts are on no plate when the project can have only so many more. */
    static int over(List<List<Integer>> plates, int free) {
        int parts = 0;
        for (List<Integer> plate : plates.subList(Math.min(plates.size(), free + 1), plates.size())) parts += plate.size();
        return parts;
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

    private static int lastPiece(int[] bodies, int body) {
        int last = body;
        for (int part = body; part < bodies.length; part++) if (bodies[part] == body) last = part;
        return last;
    }

    private static Pose poseOf(MeshModel mesh, int[] bodies, int body, Slicer.Config config) {
        ArrayList<Integer> parts = new ArrayList<>();
        for (int part = 0; part < bodies.length; part++) if (bodies[part] == body) parts.add(part);
        try { return poseThatFits(PlateParts.only(mesh.displayName, mesh, parts), config); }
        catch (IOException cannotBeTurned) { return null; }
    }

    /** How a solid that is too long or too tall fits, or null. What is too long stays on its side, and what is too tall lies down on the one that gives it the most hold. */
    private static Pose poseThatFits(MeshModel solid, Slicer.Config config) {
        float[][] sides = solid.maxZ - solid.minZ > config.bedZ ? new float[][]{{90f, 0f}, {-90f, 0f}, {0f, 90f}, {0f, -90f}} : new float[][]{{0f, 0f}};
        Pose best = null;
        double hold = -1d;
        for (float[] side : sides) {
            try {
                MeshModel lying = sides.length == 1 ? solid : solid.transformed(solid.displayName, 1f, 0f, side[0], side[1]);
                int turn = turnThatFits(lying, config, sides.length > 1);
                if (turn < 0) continue;
                double area = areaOnTheBed(lying);
                if (area > hold) { hold = area; best = new Pose(turn, side[0], side[1]); }
            } catch (IOException cannotBeTurned) {
                // Another side may do.
            }
        }
        return best;
    }

    /** Whether the box around a solid fits on an empty plate once it is turned or laid down. Quick enough to ask while somebody waits. */
    static boolean fitsTurned(MeshModel solid, Slicer.Config config) {
        float x = solid.maxX - solid.minX, y = solid.maxY - solid.minY, z = solid.maxZ - solid.minZ;
        for (float[] box : z > config.bedZ ? new float[][]{{x, z, y}, {y, z, x}} : new float[][]{{x, y, z}}) for (int degrees = 0; degrees <= 90 && box[2] <= config.bedZ; degrees += 5) {
            double cos = Math.cos(Math.toRadians(degrees)), sin = Math.sin(Math.toRadians(degrees));
            if (cos * box[0] + sin * box[1] <= config.bedX && sin * box[0] + cos * box[1] <= config.bedY) return true;
        }
        return false;
    }

    private static double areaOnTheBed(MeshModel solid) {
        double area = 0d;
        float[] v = solid.vertices;
        for (int corner = 0; corner < solid.triangles.length; corner += 3) {
            int a = solid.triangles[corner] * 3, b = solid.triangles[corner + 1] * 3, c = solid.triangles[corner + 2] * 3;
            if (Math.max(v[a + 2], Math.max(v[b + 2], v[c + 2])) < solid.minZ + 0.1f) area += Math.abs((v[b] - v[a]) * (v[c + 1] - v[a + 1]) - (v[c] - v[a]) * (v[b + 1] - v[a + 1]));
        }
        return area;
    }

    /** By how many degrees a solid can be turned on the plate so that it fits, or -1. A quarter comes first, then halfway to the corners on either side. */
    private static int turnThatFits(MeshModel solid, Slicer.Config config, boolean lying) {
        if (solid.maxZ - solid.minZ > config.bedZ || Math.max(solid.maxX - solid.minX, solid.maxY - solid.minY) > Math.hypot(config.bedX, config.bedY)) return -1;
        if (lying && fits(solid, 0, config)) return 0;
        if (fits(solid, 90, config)) return 90;
        for (int step = 0; step < 17; step++) {
            int from45 = (step % 2 == 0 ? -1 : 1) * 5 * ((step + 1) / 2);
            for (int degrees : new int[]{45 + from45, 135 + from45}) if (fits(solid, degrees, config)) return degrees;
        }
        return -1;
    }

    /** Whether it is within the plate then, and off the area that the printer keeps free. */
    private static boolean fits(MeshModel solid, int degrees, Slicer.Config config) {
        double cos = Math.cos(Math.toRadians(degrees)), sin = Math.sin(Math.toRadians(degrees));
        double left = Double.POSITIVE_INFINITY, right = Double.NEGATIVE_INFINITY, front = Double.POSITIVE_INFINITY, back = Double.NEGATIVE_INFINITY;
        for (int at = 0; at < solid.vertices.length; at += 3) {
            double x = cos * solid.vertices[at] - sin * solid.vertices[at + 1], y = sin * solid.vertices[at] + cos * solid.vertices[at + 1];
            left = Math.min(left, x); right = Math.max(right, x); front = Math.min(front, y); back = Math.max(back, y);
        }
        if (right - left > config.bedX + 0.01d || back - front > config.bedY + 0.01d) return false;
        // As it will be, to the last digit.
        try {
            MeshModel there = solid.transformed(solid.displayName, 1f, degrees, 0f, 0f);
            if (there.maxX - there.minX > config.bedX || there.maxY - there.minY > config.bedY) return false;
            NoPrintArea noPrint = Slicer.noPrintArea(config);
            if (noPrint.isEmpty()) return true;
            float[] shift = Slicer.shift(there, config);
            return noPrint.reachedBy(there.vertices, there.triangles, shift[0], shift[1]) == null;
        } catch (IOException cannotBeTurned) {
            return false;
        }
    }
}
