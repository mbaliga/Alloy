package com.mbaliga.alloy;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Locale;

/**
 * Small, deterministic, phone-friendly parametric modeling kernel.
 *
 * This is deliberately an additive workbench rather than a claim of full CAD:
 * it creates printable primitives and assemblies, then hands them to the
 * normal Alloy mesh, repair, project and slicer gates. All dimensions and
 * tessellation counts are bounded before allocation.
 */
public final class ModelWorkbench {
    public enum Primitive {
        BOX("Box"), CHAMFERED_BOX("Chamfered box"), HOLLOW_BOX("Open-top enclosure"),
        CYLINDER("Cylinder"), SPHERE("Sphere"), WEDGE("Wedge"), TUBE("Tube");

        public final String label;
        Primitive(String label) { this.label = label; }

        public static Primitive parse(String value) {
            if (value == null) throw new IllegalArgumentException("Primitive is missing");
            String normalized = value.trim().toLowerCase(Locale.US);
            for (Primitive primitive : values())
                if (primitive.name().toLowerCase(Locale.US).equals(normalized)
                        || primitive.label.toLowerCase(Locale.US).equals(normalized)) return primitive;
            throw new IllegalArgumentException("Unknown primitive: " + value);
        }
    }

    private static final float MIN_MM = 0.5f;
    /**
     * The parametric kernel must be able to represent every currently
     * disclosed planning profile.  The active printer envelope is enforced by
     * the caller (and again by the slicer); the compatibility overload below
     * deliberately retains the A1 Mini default.
     */
    /** The largest printer that a profile may describe. How large something may get is up to the printer in use. */
    static final float MAX_SUPPORTED_MM = 5_000f;
    private static final float DEFAULT_BED_MM = 180f;
    private static final int RING_SEGMENTS = 32;
    private static final int SPHERE_RINGS = 16;
    private static final int MAX_TRIANGLES = 10_000;

    private ModelWorkbench() { }

    public static MeshModel create(Primitive primitive, String name,
                                   float width, float depth, float height) throws IOException {
        if (primitive == null) throw new IOException("Primitive is missing");
        checkDimension(width, "width");
        checkDimension(depth, "depth");
        checkDimension(height, "height");
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        switch (primitive) {
            case BOX: addBox(vertices, triangles, width, depth, height); break;
            case CHAMFERED_BOX:
                addChamferedBoxAt(vertices, triangles, width, depth, height,
                        defaultBevel(width, depth), 0f, 0f, 0f);
                break;
            case HOLLOW_BOX:
                addHollowBox(vertices, triangles, width, depth, height,
                        defaultWall(width, depth), defaultBottom(height));
                break;
            case CYLINDER: addCylinder(vertices, triangles, width / 2f, depth / 2f, height, RING_SEGMENTS); break;
            case SPHERE: addSphere(vertices, triangles, width / 2f, depth / 2f, height / 2f, RING_SEGMENTS, SPHERE_RINGS); break;
            case WEDGE: addWedge(vertices, triangles, width, depth, height); break;
            case TUBE:
                float outerX = width / 2f, outerY = depth / 2f;
                float inner = Math.min(outerX, outerY) * 0.55f;
                addTube(vertices, triangles, outerX, outerY, inner, height, RING_SEGMENTS);
                break;
            default: throw new IOException("Primitive is unsupported");
        }
        if (triangles.size() / 3 > MAX_TRIANGLES) throw new IOException("The shape is too detailed");
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        parts.add(new MeshModel.Part(FileNames.forPart(name, primitive.label), 0, triangles.size() / 3));
        return MeshModel.generated(FileNames.forPart(name, primitive.label), vertices, triangles, parts);
    }

    /**
     * Create a printable chamfered enclosure with an explicit corner bevel.
     * The bevel is bounded so the ring cannot self-overlap or collapse.
     */
    public static MeshModel createChamferedBox(String name, float width, float depth,
                                               float height, float bevel) throws IOException {
        checkDimension(width, "width");
        checkDimension(depth, "depth");
        checkDimension(height, "height");
        checkBevel(bevel, width, depth);
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        addChamferedBoxAt(vertices, triangles, width, depth, height, bevel, 0f, 0f, 0f);
        if (triangles.size() / 3 > MAX_TRIANGLES) throw new IOException("The shape is too detailed");
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        parts.add(new MeshModel.Part(FileNames.forPart(name, Primitive.CHAMFERED_BOX.label), 0, triangles.size() / 3));
        return MeshModel.generated(FileNames.forPart(name, Primitive.CHAMFERED_BOX.label), vertices, triangles, parts);
    }

    /**
     * Create a watertight open-top enclosure with explicit wall and floor
     * thickness. The inner cavity, top rim, outer walls and floor are all
     * represented in one indexed solid so it remains printable and editable.
     */
    public static MeshModel createHollowBox(String name, float width, float depth,
                                             float height, float wall, float bottom) throws IOException {
        checkDimension(width, "width");
        checkDimension(depth, "depth");
        checkDimension(height, "height");
        checkWallAndBottom(wall, bottom, width, depth, height);
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        addHollowBox(vertices, triangles, width, depth, height, wall, bottom);
        if (triangles.size() / 3 > MAX_TRIANGLES) throw new IOException("The shape is too detailed");
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        parts.add(new MeshModel.Part(FileNames.forPart(name, Primitive.HOLLOW_BOX.label), 0, triangles.size() / 3));
        return MeshModel.generated(FileNames.forPart(name, Primitive.HOLLOW_BOX.label), vertices, triangles, parts);
    }

    /**
     * Make a bounded shelf-packed duplicate array from the current model.
     * The source geometry is not mutated; each duplicate remains a named part
     * in the resulting assembly and is checked against the selected build
     * envelope. The compatibility overload retains the A1 Mini envelope.
     */
    public static MeshModel createArray(String name, MeshModel source, int copies) throws IOException {
        return createArray(name, source, copies, DEFAULT_BED_MM, DEFAULT_BED_MM, DEFAULT_BED_MM);
    }

    /**
     * Make a bounded shelf-packed duplicate array for an explicit printer
     * envelope. Keeping this dimension-aware rather than widening the A1 Mini
     * default prevents profile selection from being silently ignored.
     */
    public static MeshModel createArray(String name, MeshModel source, int copies,
                                        float bedX, float bedY, float bedZ) throws IOException {
        return createArray(name, source, copies, bedX, bedY, bedZ, NoPrintArea.NONE);
    }

    /** As above, and clear of the part of the plate that the printer keeps free. */
    static MeshModel createArray(String name, MeshModel source, int copies,
                                 float bedX, float bedY, float bedZ, NoPrintArea noPrint) throws IOException {
        if (source == null || source.vertices.length == 0 || source.triangles.length == 0)
            throw new IOException("The model is empty");
        if (copies < 2 || copies > 32) throw new IOException("Choose 2 to 32 copies");
        checkEnvelope(bedX, bedY, bedZ);
        if (source.maxX - source.minX > bedX + 0.001f || source.maxY - source.minY > bedY + 0.001f
                || source.maxZ - source.minZ > bedZ + 0.001f)
            throw new IOException("The model alone is larger than the plate");
        MeshModel result = inRows(name, source, copies, bedX, bedY, noPrint);
        if (result != null) return result;
        // As many as stand in rows as they are laid out, each taken as the box around it.
        MeshModel box = boxAround(source);
        int room = copies - 1;
        while (room > 1 && inRows(name, box, room, bedX, bedY, noPrint) == null) room--;
        throw new IOException(room < 2 ? "There is no room for a second one on the plate" : "The plate has room for " + room + ". Make " + room + " or fewer");
    }

    /** So many copies in rows 5 mm apart, or null where the plate has no room for them. */
    private static MeshModel inRows(String name, MeshModel source, int copies, float bedX, float bedY, NoPrintArea noPrint) throws IOException {
        ArrayList<MeshModel> sources = new ArrayList<>();
        String[] labels = new String[copies];
        for (int index = 0; index < copies; index++) {
            sources.add(source);
            labels[index] = FileNames.forPart(name, "Array") + " copy " + (index + 1);
        }
        MeshModel result = MeshModel.combine(FileNames.forPart(name, "Array"), sources, labels, bedX);
        if (result.maxX - result.minX > bedX + 0.001f || result.maxY - result.minY > bedY + 0.001f) return null;
        // The last row may be short, and seen from another side the gap is where the printer wants it.
        for (int seen = 0; seen < 4; seen++) {
            MeshModel rows = seen == 0 ? result : seenFrom(result, source.vertices.length, (seen & 1) != 0, (seen & 2) != 0);
            float[] shift = Slicer.shift(rows, bedX, bedY, noPrint);
            if (!noPrint.isEmpty() && noPrint.reachedBy(rows.vertices, rows.triangles, shift[0], shift[1]) != null) continue;
            numberCopies(source, rows);
            return rows;
        }
        return null;
    }

    /** The same rows begun at another corner; each copy stays as it is turned. */
    private static MeshModel seenFrom(MeshModel rows, int each, boolean fromTheRight, boolean fromBehind) throws IOException {
        float[] corners = rows.vertices.clone();
        for (int first = 0; first < corners.length; first += each) for (int axis = 0; axis < 2; axis++) {
            if (!(axis == 0 ? fromTheRight : fromBehind)) continue;
            float low = Float.POSITIVE_INFINITY, high = Float.NEGATIVE_INFINITY;
            for (int at = first + axis; at < first + each; at += 3) { low = Math.min(low, corners[at]); high = Math.max(high, corners[at]); }
            float across = (axis == 0 ? rows.minX + rows.maxX : rows.minY + rows.maxY) - low - high;
            for (int at = first + axis; at < first + each; at += 3) corners[at] += across;
        }
        return rows.moved(rows.displayName, corners);
    }

    private static MeshModel boxAround(MeshModel model) throws IOException {
        float[] corners = new float[24];
        for (int corner = 0; corner < 8; corner++) {
            corners[corner * 3] = (corner & 1) == 0 ? model.minX : model.maxX;
            corners[corner * 3 + 1] = (corner & 2) == 0 ? model.minY : model.maxY;
            corners[corner * 3 + 2] = (corner & 4) == 0 ? model.minZ : model.maxZ;
        }
        return MeshModel.generated("box", corners, new int[]{0, 2, 3, 0, 3, 1, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 6, 7, 2, 7, 3, 0, 4, 6, 0, 6, 2, 1, 3, 7, 1, 7, 5}, new ArrayList<>());
    }

    /** Counts the copies of each part through, also when what is copied are copies already. */
    private static void numberCopies(MeshModel source, MeshModel result) {
        java.util.HashMap<String, Integer> counted = new java.util.HashMap<>();
        for (int index = 0; index < result.parts.length; index++) {
            MeshModel.Part part = result.parts[index];
            String own = (source.parts.length == 1 ? result.displayName : source.parts[index % source.parts.length].name).replaceFirst("( copy \\d+)+$", "");
            result.parts[index] = new MeshModel.Part(own + " copy " + counted.merge(own, 1, Integer::sum), part.triangleStart, part.triangleCount);
        }
    }

    /**
     * Mirror a printable mesh across the centre of its X or Y footprint.
     * Reflection reverses triangle winding so the resulting solid keeps its
     * outward-facing normals and remains suitable for the normal repair and
     * native-slicing boundaries. The operation preserves named part ranges.
     */
    public static MeshModel mirror(String name, MeshModel source, boolean xAxis) throws IOException {
        if (source == null || source.vertices.length == 0 || source.triangles.length == 0)
            throw new IOException("The model is empty");
        float centre = xAxis ? (source.minX + source.maxX) / 2f : (source.minY + source.maxY) / 2f;
        int axis = xAxis ? 0 : 1;
        float[] vertices = source.vertices.clone();
        for (int index = axis; index < vertices.length; index += 3) vertices[index] = 2f * centre - vertices[index];
        int[] triangles = source.triangles.clone();
        for (int index = 0; index < triangles.length; index += 3) {
            triangles[index + 1] = source.triangles[index + 2];
            triangles[index + 2] = source.triangles[index + 1];
        }
        return MeshModel.generated(FileNames.forPart(name, "Mirrored model"), vertices, triangles, new ArrayList<>(java.util.Arrays.asList(source.parts)));
    }

    /**
     * The model of a fresh install: a stand for a phone and a clip for its cable, lying side by side as they are printed. Both have the
     * same outline all the way up. So nothing hangs over, nothing needs support, no flat place lies below the top, and it goes through the
     * same checks as a file from outside without a word.
     */
    public static MeshModel createShowcase() throws IOException {
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        // From the side: the foot, the rest that leans back, and the edge that keeps the phone from sliding off.
        addPrism(vertices, triangles, parts, "Phone stand", 30f, new float[][]{{0f, 0f}, {80f, 0f}, {80f, 5f}, {23.8f, 5f}, {45.8f, 70f}, {40f, 70f},
                {18f, 5f}, {5f, 5f}, {5f, 14f}, {0f, 14f}});
        // A ring with a gap that a cable goes in through.
        float[][] ring = new float[50][];
        for (int step = 0; step < 25; step++) {
            double angle = Math.toRadians(35 + 290d * step / 24);
            ring[step] = new float[]{99f + 9f * (float) Math.cos(angle), 9f + 9f * (float) Math.sin(angle)};
            ring[49 - step] = new float[]{99f + 5.5f * (float) Math.cos(angle), 9f + 5.5f * (float) Math.sin(angle)};
        }
        addPrism(vertices, triangles, parts, "Cable clip", 30f, ring);
        return MeshModel.generated("Alloy showcase", vertices, triangles, parts);
    }

    /** The outline, which goes round to the left and may turn inwards, pulled up from the bed. */
    private static void addPrism(ArrayList<Float> v, ArrayList<Integer> t, ArrayList<MeshModel.Part> parts, String name, float height, float[][] outline) {
        int start = t.size() / 3, count = outline.length;
        int[] bottom = new int[count], top = new int[count];
        float[] face = new float[count * 3];
        for (int corner = 0; corner < count; corner++) {
            face[corner * 3] = outline[corner][0];
            face[corner * 3 + 1] = outline[corner][1];
            bottom[corner] = vertex(v, outline[corner][0], outline[corner][1], 0f);
            top[corner] = vertex(v, outline[corner][0], outline[corner][1], height);
        }
        FaceTriangles.cut(face, (a, b, c) -> {
            triangle(t, bottom[a], bottom[c], bottom[b]);
            triangle(t, top[a], top[b], top[c]);
        });
        for (int corner = 0; corner < count; corner++) {
            int next = (corner + 1) % count;
            quad(t, bottom[corner], bottom[next], top[next], top[corner]);
        }
        parts.add(new MeshModel.Part(name, start, t.size() / 3 - start));
    }

    /**
     * Create a watertight prism from a bounded convex XY sketch. The Android
     * workbench intentionally starts with convex profiles so triangulation is
     * deterministic and cannot silently fill a concavity incorrectly.
     */
    public static MeshModel createExtrudedPolygon(String name, float[][] points, float height) throws IOException {
        if (points == null || points.length < 3 || points.length > 16)
            throw new IOException("Use 3 to 16 corners");
        checkDimension(height, "height");
        float minX = Float.POSITIVE_INFINITY, minY = Float.POSITIVE_INFINITY;
        float maxX = Float.NEGATIVE_INFINITY, maxY = Float.NEGATIVE_INFINITY;
        double area = 0d;
        for (int i = 0; i < points.length; i++) {
            float[] point = points[i];
            if (point == null || point.length < 2 || Float.isNaN(point[0]) || Float.isInfinite(point[0])
                    || Float.isNaN(point[1]) || Float.isInfinite(point[1]))
                throw new IOException("Each corner has to be two numbers, like 20,15");
            if (Math.abs(point[0]) > MAX_SUPPORTED_MM / 2f || Math.abs(point[1]) > MAX_SUPPORTED_MM / 2f)
                throw new IOException("A corner lies too far out for any printer");
            float[] next = points[(i + 1) % points.length];
            if (next == null || next.length < 2 || Math.hypot(point[0] - next[0], point[1] - next[1]) < 0.001d)
                throw new IOException("Two corners in a row are the same. Take one out");
            area += (double) point[0] * next[1] - (double) next[0] * point[1];
            minX = Math.min(minX, point[0]); maxX = Math.max(maxX, point[0]);
            minY = Math.min(minY, point[1]); maxY = Math.max(maxY, point[1]);
        }
        if (maxX - minX < MIN_MM || maxY - minY < MIN_MM || Math.abs(area) < 0.001d)
            throw new IOException("The shape crosses itself, is thinner than " + MIN_MM + " mm, or its corners lie on one line");
        float winding = area > 0d ? 1f : -1f;
        for (int i = 0; i < points.length; i++) {
            float[] a = points[i], b = points[(i + 1) % points.length], c = points[(i + 2) % points.length];
            float cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
            if (cross * winding <= 0.0001f)
                throw new IOException("The shape has a dent, crosses itself, or has a corner in the middle of a straight side. Put the corners in order around it");
        }
        ArrayList<Float> vertices = new ArrayList<>();
        ArrayList<Integer> triangles = new ArrayList<>();
        int[] bottom = new int[points.length], top = new int[points.length];
        for (int i = 0; i < points.length; i++) {
            bottom[i] = vertex(vertices, points[i][0], points[i][1], 0f);
            top[i] = vertex(vertices, points[i][0], points[i][1], height);
        }
        for (int i = 1; i < points.length - 1; i++) {
            if (winding > 0f) {
                triangle(triangles, bottom[0], bottom[i + 1], bottom[i]);
                triangle(triangles, top[0], top[i], top[i + 1]);
            } else {
                triangle(triangles, bottom[0], bottom[i], bottom[i + 1]);
                triangle(triangles, top[0], top[i + 1], top[i]);
            }
        }
        for (int i = 0; i < points.length; i++) {
            int next = (i + 1) % points.length;
            if (winding > 0f) quad(triangles, bottom[i], bottom[next], top[next], top[i]);
            else quad(triangles, bottom[next], bottom[i], top[i], top[next]);
        }
        if (triangles.size() / 3 > MAX_TRIANGLES) throw new IOException("The shape is too detailed");
        ArrayList<MeshModel.Part> parts = new ArrayList<>();
        parts.add(new MeshModel.Part(FileNames.forPart(name, "Sketch extrusion"), 0, triangles.size() / 3));
        return MeshModel.generated(FileNames.forPart(name, "Sketch extrusion"), vertices, triangles, parts);
    }

    /** Export only the validated indexed mesh into a standard binary STL. */
    public static byte[] toBinaryStl(MeshModel model) throws IOException {
        return toBinaryStl(model, MeshModel.MAX_TRIANGLES);
    }

    /** The same with a lower limit, for the native boolean bridge. */
    public static byte[] toBinaryStl(MeshModel model, int maxTriangles) throws IOException {
        if (model == null || model.vertices.length == 0 || model.triangles.length == 0)
            throw new IOException("Generated model is empty");
        int triangleCount = model.triangles.length / 3;
        long length = 84L + triangleCount * 50L;
        if (triangleCount <= 0 || triangleCount > maxTriangles || length > ModelStore.MAX_MODEL_BYTES)
            throw new IOException(String.format(java.util.Locale.US, "The result has %,d triangles and the limit here is %,d. Use a model with fewer triangles.",
                    triangleCount, Math.min(maxTriangles, (ModelStore.MAX_MODEL_BYTES - 84L) / 50L)));
        ByteBuffer output = ByteBuffer.allocate((int) length).order(ByteOrder.LITTLE_ENDIAN);
        byte[] header = new byte[80];
        byte[] title = "Alloy parametric model".getBytes(StandardCharsets.US_ASCII);
        System.arraycopy(title, 0, header, 0, Math.min(header.length, title.length));
        output.put(header).putInt(triangleCount);
        for (int triangle = 0; triangle < triangleCount; triangle++) {
            int a = model.triangles[triangle * 3] * 3;
            int b = model.triangles[triangle * 3 + 1] * 3;
            int c = model.triangles[triangle * 3 + 2] * 3;
            float abx = model.vertices[b] - model.vertices[a];
            float aby = model.vertices[b + 1] - model.vertices[a + 1];
            float abz = model.vertices[b + 2] - model.vertices[a + 2];
            float acx = model.vertices[c] - model.vertices[a];
            float acy = model.vertices[c + 1] - model.vertices[a + 1];
            float acz = model.vertices[c + 2] - model.vertices[a + 2];
            float nx = aby * acz - abz * acy;
            float ny = abz * acx - abx * acz;
            float nz = abx * acy - aby * acx;
            float lengthNormal = (float) Math.sqrt(nx * nx + ny * ny + nz * nz);
            if (lengthNormal > 0f) { nx /= lengthNormal; ny /= lengthNormal; nz /= lengthNormal; }
            output.putFloat(nx).putFloat(ny).putFloat(nz);
            output.putFloat(model.vertices[a]).putFloat(model.vertices[a + 1]).putFloat(model.vertices[a + 2]);
            output.putFloat(model.vertices[b]).putFloat(model.vertices[b + 1]).putFloat(model.vertices[b + 2]);
            output.putFloat(model.vertices[c]).putFloat(model.vertices[c + 1]).putFloat(model.vertices[c + 2]);
            output.putShort((short) 0);
        }
        return output.array();
    }

    /** How much room a side of the printer in use gives; 180 mm when its recipe does not say. */
    static float room(float side) {
        return Float.isNaN(side) || Float.isInfinite(side) ? 180f : Math.max(MIN_MM, Math.min(MAX_SUPPORTED_MM, side));
    }

    /** As the app keeps a model it made itself: the STL, and after it which triangles belong to which part. */
    static byte[] toStoredStl(MeshModel model) throws IOException { return StoredParts.append(toBinaryStl(model), model); }

    private static void checkDimension(float value, String label) throws IOException {
        if (Float.isNaN(value) || Float.isInfinite(value) || value < MIN_MM || value > MAX_SUPPORTED_MM)
            throw new IOException("Primitive " + label + " must be between " + MIN_MM + " and " + MAX_SUPPORTED_MM + " mm");
    }

    private static void checkEnvelope(float bedX, float bedY, float bedZ) throws IOException {
        checkDimension(bedX, "build width");
        checkDimension(bedY, "build depth");
        checkDimension(bedZ, "build height");
    }

    private static float defaultBevel(float width, float depth) {
        return Math.max(0.5f, Math.min(width, depth) * 0.12f);
    }

    private static float defaultWall(float width, float depth) {
        return Math.min(2f, Math.min(width, depth) * 0.12f);
    }

    private static float defaultBottom(float height) {
        return Math.min(2f, height * 0.12f);
    }

    private static void checkBevel(float bevel, float width, float depth) throws IOException {
        float maximum = Math.min(width, depth) * 0.24f;
        if (Float.isNaN(bevel) || Float.isInfinite(bevel) || bevel < 0.5f || bevel > maximum)
            throw new IOException("Chamfer must be between 0.5 and " + String.format(Locale.US, "%.2f", maximum) + " mm");
    }

    private static void checkWallAndBottom(float wall, float bottom,
                                           float width, float depth, float height) throws IOException {
        float maximumWall = Math.min(width, depth) / 2f - MIN_MM;
        float maximumBottom = height - MIN_MM;
        if (Float.isNaN(wall) || Float.isInfinite(wall) || wall < MIN_MM || wall > maximumWall)
            throw new IOException("Wall thickness must be between " + MIN_MM + " and "
                    + String.format(Locale.US, "%.2f", maximumWall) + " mm");
        if (Float.isNaN(bottom) || Float.isInfinite(bottom) || bottom < MIN_MM || bottom > maximumBottom)
            throw new IOException("Floor thickness must be between " + MIN_MM + " and "
                    + String.format(Locale.US, "%.2f", maximumBottom) + " mm");
    }

    private static int vertex(ArrayList<Float> vertices, float x, float y, float z) {
        int index = vertices.size() / 3;
        vertices.add(x); vertices.add(y); vertices.add(z);
        return index;
    }

    private static void triangle(ArrayList<Integer> triangles, int a, int b, int c) {
        triangles.add(a); triangles.add(b); triangles.add(c);
    }

    private static void quad(ArrayList<Integer> triangles, int a, int b, int c, int d) {
        triangle(triangles, a, b, c); triangle(triangles, a, c, d);
    }

    private static void addBox(ArrayList<Float> v, ArrayList<Integer> t, float w, float d, float h) {
        int v0 = vertex(v, -w / 2f, -d / 2f, 0f);
        int v1 = vertex(v, w / 2f, -d / 2f, 0f);
        int v2 = vertex(v, w / 2f, d / 2f, 0f);
        int v3 = vertex(v, -w / 2f, d / 2f, 0f);
        int v4 = vertex(v, -w / 2f, -d / 2f, h);
        int v5 = vertex(v, w / 2f, -d / 2f, h);
        int v6 = vertex(v, w / 2f, d / 2f, h);
        int v7 = vertex(v, -w / 2f, d / 2f, h);
        quad(t, v0, v3, v2, v1); quad(t, v4, v5, v6, v7);
        quad(t, v0, v1, v5, v4); quad(t, v1, v2, v6, v5);
        quad(t, v2, v3, v7, v6); quad(t, v3, v0, v4, v7);
    }

    /** Add a single indexed open-top enclosure centered on XY and grounded at Z=0. */
    private static void addHollowBox(ArrayList<Float> v, ArrayList<Integer> t,
                                     float width, float depth, float height,
                                     float wall, float bottom) {
        float outerX = width / 2f, outerY = depth / 2f;
        float innerX = outerX - wall, innerY = outerY - wall;
        int[] outerBottom = new int[4], outerTop = new int[4];
        int[] innerFloor = new int[4], innerTop = new int[4];
        float[][] outer = {{-outerX, -outerY}, {outerX, -outerY},
                {outerX, outerY}, {-outerX, outerY}};
        float[][] inner = {{-innerX, -innerY}, {innerX, -innerY},
                {innerX, innerY}, {-innerX, innerY}};
        for (int i = 0; i < 4; i++) {
            outerBottom[i] = vertex(v, outer[i][0], outer[i][1], 0f);
            outerTop[i] = vertex(v, outer[i][0], outer[i][1], height);
            innerFloor[i] = vertex(v, inner[i][0], inner[i][1], bottom);
            innerTop[i] = vertex(v, inner[i][0], inner[i][1], height);
        }
        // Exterior bottom, outer walls, interior cavity walls, floor and rim.
        quad(t, outerBottom[0], outerBottom[3], outerBottom[2], outerBottom[1]);
        for (int i = 0; i < 4; i++) {
            int next = (i + 1) % 4;
            quad(t, outerBottom[i], outerBottom[next], outerTop[next], outerTop[i]);
            quad(t, innerFloor[next], innerFloor[i], innerTop[i], innerTop[next]);
            quad(t, outerTop[i], outerTop[next], innerTop[next], innerTop[i]);
        }
        quad(t, innerFloor[0], innerFloor[1], innerFloor[2], innerFloor[3]);
    }

    private static void addChamferedBox(ArrayList<Float> v, ArrayList<Integer> t,
                                        float width, float depth, float height, float bevel, float z) {
        addChamferedBoxAt(v, t, width, depth, height, bevel, z, width / 2f, depth / 2f);
    }

    private static void addChamferedBoxAt(ArrayList<Float> v, ArrayList<Integer> t,
                                          float width, float depth, float height,
                                          float bevel, float z) {
        addChamferedBoxAt(v, t, width, depth, height, bevel, z, width / 2f, depth / 2f);
    }

    private static void addChamferedBoxAt(ArrayList<Float> v, ArrayList<Integer> t,
                                          float width, float depth, float height,
                                          float bevel, float z, float offsetX, float offsetY) {
        float b = Math.max(0.5f, Math.min(bevel, Math.min(width, depth) * 0.24f));
        float x0 = -width / 2f, x1 = width / 2f, y0 = -depth / 2f, y1 = depth / 2f;
        float[][] ring = {
                {x0 + b, y0}, {x1 - b, y0}, {x1, y0 + b}, {x1, y1 - b},
                {x1 - b, y1}, {x0 + b, y1}, {x0, y1 - b}, {x0, y0 + b}
        };
        int[] bottom = new int[ring.length], top = new int[ring.length];
        for (int i = 0; i < ring.length; i++) {
            bottom[i] = vertex(v, ring[i][0] + offsetX, ring[i][1] + offsetY, z);
            top[i] = vertex(v, ring[i][0] + offsetX, ring[i][1] + offsetY, z + height);
        }
        for (int i = 1; i < ring.length - 1; i++) {
            triangle(t, bottom[0], bottom[i + 1], bottom[i]);
            triangle(t, top[0], top[i], top[i + 1]);
        }
        for (int i = 0; i < ring.length; i++) {
            int next = (i + 1) % ring.length;
            quad(t, bottom[i], bottom[next], top[next], top[i]);
        }
    }

    private static void addWedge(ArrayList<Float> v, ArrayList<Integer> t, float w, float d, float h) {
        int v0 = vertex(v, -w / 2f, -d / 2f, 0f);
        int v1 = vertex(v, w / 2f, -d / 2f, 0f);
        int v2 = vertex(v, w / 2f, d / 2f, 0f);
        int v3 = vertex(v, -w / 2f, d / 2f, 0f);
        int v4 = vertex(v, -w / 2f, -d / 2f, h * 0.20f);
        int v5 = vertex(v, w / 2f, -d / 2f, h * 0.20f);
        int v6 = vertex(v, w / 2f, d / 2f, h);
        int v7 = vertex(v, -w / 2f, d / 2f, h);
        quad(t, v0, v3, v2, v1); quad(t, v4, v5, v6, v7);
        quad(t, v0, v1, v5, v4); quad(t, v1, v2, v6, v5);
        quad(t, v2, v3, v7, v6); quad(t, v3, v0, v4, v7);
    }

    private static void addCylinder(ArrayList<Float> v, ArrayList<Integer> t,
                                    float rx, float ry, float h, int segments) {
        int[] bottom = new int[segments], top = new int[segments];
        for (int i = 0; i < segments; i++) {
            double angle = Math.PI * 2d * i / segments;
            float x = (float) Math.cos(angle), y = (float) Math.sin(angle);
            bottom[i] = vertex(v, x * rx, y * ry, 0f);
            top[i] = vertex(v, x * rx, y * ry, h);
        }
        int bottomCenter = vertex(v, 0f, 0f, 0f), topCenter = vertex(v, 0f, 0f, h);
        for (int i = 0; i < segments; i++) {
            int next = (i + 1) % segments;
            quad(t, bottom[i], bottom[next], top[next], top[i]);
            triangle(t, bottomCenter, bottom[next], bottom[i]);
            triangle(t, topCenter, top[i], top[next]);
        }
    }

    private static void addTube(ArrayList<Float> v, ArrayList<Integer> t,
                                float outerX, float outerY, float innerRadius, float h, int segments) {
        int[] outerBottom = new int[segments], outerTop = new int[segments];
        int[] innerBottom = new int[segments], innerTop = new int[segments];
        for (int i = 0; i < segments; i++) {
            double angle = Math.PI * 2d * i / segments;
            float x = (float) Math.cos(angle), y = (float) Math.sin(angle);
            outerBottom[i] = vertex(v, x * outerX, y * outerY, 0f);
            outerTop[i] = vertex(v, x * outerX, y * outerY, h);
            innerBottom[i] = vertex(v, x * innerRadius, y * innerRadius, 0f);
            innerTop[i] = vertex(v, x * innerRadius, y * innerRadius, h);
        }
        for (int i = 0; i < segments; i++) {
            int next = (i + 1) % segments;
            quad(t, outerBottom[i], outerBottom[next], outerTop[next], outerTop[i]);
            quad(t, innerTop[i], innerTop[next], innerBottom[next], innerBottom[i]);
            quad(t, outerTop[i], outerTop[next], innerTop[next], innerTop[i]);
            quad(t, innerBottom[i], innerBottom[next], outerBottom[next], outerBottom[i]);
        }
    }

    private static void addSphere(ArrayList<Float> v, ArrayList<Integer> t,
                                  float rx, float ry, float rz, int segments, int rings) {
        // The poles are one point each: a ring of points in one place makes triangles without a surface.
        int bottom = vertex(v, 0f, 0f, 0f), top = vertex(v, 0f, 0f, 2f * rz);
        int[][] grid = new int[rings + 1][segments];
        for (int ring = 1; ring < rings; ring++) {
            double latitude = -Math.PI / 2d + Math.PI * ring / rings;
            float z = (float) Math.sin(latitude) * rz;
            float radius = (float) Math.cos(latitude);
            for (int segment = 0; segment < segments; segment++) {
                double longitude = Math.PI * 2d * segment / segments;
                grid[ring][segment] = vertex(v, (float) Math.cos(longitude) * radius * rx,
                        (float) Math.sin(longitude) * radius * ry, z + rz);
            }
        }
        for (int segment = 0; segment < segments; segment++) {
            int next = (segment + 1) % segments;
            triangle(t, bottom, grid[1][next], grid[1][segment]);
            for (int ring = 1; ring < rings - 1; ring++)
                quad(t, grid[ring][segment], grid[ring][next], grid[ring + 1][next], grid[ring + 1][segment]);
            triangle(t, grid[rings - 1][segment], grid[rings - 1][next], top);
        }
    }
}
