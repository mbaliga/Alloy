package com.mbaliga.alloy;

import android.util.Xml;

import org.xmlpull.v1.XmlPullParser;

import java.io.ByteArrayOutputStream;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** Small, dependency-free STL, OBJ and 3MF mesh reader; STEP is tessellated natively before this boundary. */
public final class MeshModel {
    /** Bounds for the uniform plate-level scale of STL and OBJ files, which name no unit: metres need 1,000 times, and a statue is made small. */
    public static final float MIN_MODEL_SCALE = 0.001f;
    public static final float MAX_MODEL_SCALE = 10_000f;
    static final String SCALE_RANGE = "0.1% to 1,000,000%";
    private static final long MAX_INPUT_BYTES = 256L * 1024L * 1024L;
    private static final long MAX_3MF_ENTRY_BYTES = 128L * 1024L * 1024L;
    private static final int MAX_VERTICES = 6_000_000;
    static final int MAX_TRIANGLES = 2_000_000;
    private static final String DEFAULT_3MF_MODEL = "3D/3dmodel.model";
    private static final String BAMBU_MODEL_CONFIG = "Metadata/model_settings.config";
    private static final int MAX_3MF_MODEL_ENTRIES = 64;
    private static final int MAX_3MF_ENTRIES = 4096;
    private static final int MAX_3MF_RELATIONSHIPS_BYTES = 4 * 1024 * 1024;
    private static final int MAX_3MF_MODEL_CONFIG_BYTES = 16 * 1024 * 1024;
    private static final int MAX_3MF_VOLUME_RANGES = 4096;
    private static final int MAX_STL_LINE_CHARS = 1 * 1024 * 1024;
    private static final int MAX_OBJ_LINE_CHARS = 1 * 1024 * 1024;
    private static final int MAX_OBJ_FACE_VERTICES = 100_000;
    private static final int MAX_PROJECT_MODELS = PlateStore.MAX_MODELS;
    /** Corners of an ordinary part that are closer than this are one corner. */
    private static final float SAME_CORNER_MM = 0.001f;

    public final float[] vertices;
    public final int[] triangles;
    /** Optional renderer-only normals supplied by a trusted visual asset. */
    public final float[] displayNormals;
    public final String displayName;
    public final Part[] parts;
    public final float minX, maxX, minY, maxY, minZ, maxZ;
    private volatile GeometryReport cachedGeometryReport;
    /** What the file holds that is not part of the print, by name; set when the file is read. */
    List<String> leftOut = Collections.emptyList();
    /** What is painted on the surface of the file for another program, in words. It is not used here. */
    List<String> painted = Collections.emptyList();

    private MeshModel(float[] vertices, int[] triangles, String displayName, Part[] parts) {
        this(vertices, triangles, displayName, parts, null);
    }

    private MeshModel(float[] vertices, int[] triangles, String displayName, Part[] parts,
                      float[] displayNormals) {
        this.vertices = vertices;
        this.triangles = triangles;
        this.displayNormals = displayNormals;
        this.displayName = displayName;
        this.parts = parts;
        float x0 = Float.POSITIVE_INFINITY, x1 = Float.NEGATIVE_INFINITY;
        float y0 = Float.POSITIVE_INFINITY, y1 = Float.NEGATIVE_INFINITY;
        float z0 = Float.POSITIVE_INFINITY, z1 = Float.NEGATIVE_INFINITY;
        for (int i = 0; i < vertices.length; i += 3) {
            x0 = Math.min(x0, vertices[i]); x1 = Math.max(x1, vertices[i]);
            y0 = Math.min(y0, vertices[i + 1]); y1 = Math.max(y1, vertices[i + 1]);
            z0 = Math.min(z0, vertices[i + 2]); z1 = Math.max(z1, vertices[i + 2]);
        }
        minX = x0; maxX = x1; minY = y0; maxY = y1; minZ = z0; maxZ = z1;
    }

    /** The same model with some of its triangles, one entry for each, facing the other way. */
    MeshModel turned(boolean[] which) {
        int[] faces = triangles.clone();
        for (int triangle = 0; triangle < which.length; triangle++) if (which[triangle]) {
            faces[triangle * 3 + 1] = triangles[triangle * 3 + 2];
            faces[triangle * 3 + 2] = triangles[triangle * 3 + 1];
        }
        return new MeshModel(vertices, faces, displayName, parts);
    }

    public static MeshModel read(String name, InputStream source) throws IOException { return read(name, source, false); }

    /** @param piecesApart whether solids that run into or hang in each other stay parts of their own, with the numbers they had before they were joined */
    static MeshModel read(String name, InputStream source, boolean piecesApart) throws IOException {
        if (name == null || name.trim().length() == 0) throw new IOException("Model name is missing");
        if (source == null) throw new IOException("Model source is missing");
        try {
            return parse(name, readAll(source), piecesApart);
        } catch (OutOfMemoryError error) {
            throw new IOException(tooLarge(0), error);
        }
    }

    /** About how many triangles fit: reading and placing a model takes some 400 bytes of memory for each. */
    static int triangleLimit(long heapBytes) {
        return (int) Math.min(MAX_TRIANGLES, heapBytes / 400L);
    }

    static String tooLarge(long triangles) {
        return String.format(Locale.US, "This model is too large for this phone%s. It can open about %,d triangles. Export the model with fewer and try again.",
                triangles > 0 ? String.format(Locale.US, ": %,d triangles", triangles) : "", triangleLimit(Runtime.getRuntime().maxMemory()));
    }

    private static MeshModel parse(String name, byte[] data, boolean piecesApart) throws IOException {
        String lower = name.trim().toLowerCase(Locale.US);
        if (lower.endsWith(".3mf")) return read3mf(name, data, piecesApart);
        if (lower.endsWith(".stl")) return readStl(name, data, piecesApart);
        if (lower.endsWith(".obj")) return readObj(name, data, piecesApart);

        // Document providers may omit DISPLAY_NAME or return a generic name
        // such as "download". A bounded signature fallback keeps a lawful
        // community model openable from the phone without renaming it first.
        // ZIP data is sent to the 3MF reader; everything else is attempted as
        // STL and fails closed if it contains no complete mesh.
        if (isZip(data)) return read3mf(name + ".3mf", data, piecesApart);
        if (isLikelyObj(data)) return readObj(name + ".obj", data, piecesApart);
        return readStl(name + ".stl", data, piecesApart);
    }

    private static boolean isZip(byte[] data) {
        return data != null && data.length >= 4
                && data[0] == 'P' && data[1] == 'K'
                && ((data[2] == 3 && data[3] == 4)
                || (data[2] == 5 && data[3] == 6)
                || (data[2] == 7 && data[3] == 8));
    }

    private static boolean isLikelyObj(byte[] data) {
        if (data == null || data.length == 0 || ModelStore.isBinaryStl(data, Math.min(data.length, 64 * 1024), data.length, false)) return false;
        int length = Math.min(data.length, 64 * 1024);
        String sample = new String(data, 0, length, StandardCharsets.UTF_8);
        boolean vertex = false;
        boolean face = false;
        for (String line : sample.split("\\r?\\n")) {
            String value = line.trim();
            if (value.startsWith("v ") || value.startsWith("v\t")) vertex = true;
            if (value.startsWith("f ") || value.startsWith("f\t")) face = true;
            if (vertex && face) return true;
        }
        return false;
    }

    /** Combine separately imported meshes into one lightly packed plate model while retaining part ranges. */
    public static MeshModel combine(String name, ArrayList<MeshModel> sources) throws IOException {
        return combine(name, sources, null, 180f);
    }

    /** Combine meshes with optional per-source labels for inspectable arrays and assemblies. */
    public static MeshModel combine(String name, ArrayList<MeshModel> sources,
                                    String[] sourceLabels) throws IOException {
        return combine(name, sources, sourceLabels, 180f);
    }

    /**
     * Combine meshes with a profile-specific row width.  Geometry remains
     * validated by the selected slicer envelope; this width only determines
     * deterministic plate packing, so A1/P1S selections do not inherit the
     * legacy 180 mm A1 Mini row break.
     */
    public static MeshModel combine(String name, ArrayList<MeshModel> sources,
                                    String[] sourceLabels, float packingWidthMm) throws IOException {
        if (sources == null || sources.isEmpty()) throw new IOException("No models were selected");
        if (sources.size() > MAX_PROJECT_MODELS) throw new IOException("A plate holds up to " + MAX_PROJECT_MODELS + " models, and these are " + sources.size());
        if (sourceLabels != null && sourceLabels.length != sources.size())
            throw new IOException("Combined source labels do not match the model count");
        if (!finite(packingWidthMm) || packingWidthMm < 1f || packingWidthMm > 5_000f)
            throw new IOException("Combined build width is invalid");
        Floats vertices = new Floats();
        Ints triangles = new Ints();
        ArrayList<Part> parts = new ArrayList<>();
        ArrayList<String> leftOut = new ArrayList<>(), painted = new ArrayList<>();
        float cursorX = 0f, cursorY = 0f, rowDepth = 0f;
        for (int sourceIndex = 0; sourceIndex < sources.size(); sourceIndex++) {
            MeshModel source = sources.get(sourceIndex);
            if (source == null || source.vertices.length == 0 || source.triangles.length == 0)
                throw new IOException("One selected model is empty");
            if (vertices.size() / 3 > MAX_VERTICES - source.vertices.length / 3)
                throw new IOException("Combined project exceeds the supported vertex count");
            if (triangles.size() > MAX_TRIANGLES * 3 - source.triangles.length)
                throw new IOException("Combined project exceeds the supported triangle count");
            int vertexBase = vertices.size() / 3;
            int triangleBase = triangles.size() / 3;
            float width = source.maxX - source.minX;
            float depth = source.maxY - source.minY;
            if (cursorX > 0f && cursorX + width > packingWidthMm) {
                cursorX = 0f;
                cursorY += rowDepth + 5f;
                rowDepth = 0f;
            }
            float offsetX = cursorX - source.minX;
            float offsetY = cursorY - source.minY;
            for (int index = 0; index < source.vertices.length; index += 3) {
                vertices.add(source.vertices[index] + offsetX);
                vertices.add(source.vertices[index + 1] + offsetY);
                // Side by side, every model stands on the bed itself, wherever its file had it.
                vertices.add(source.vertices[index + 2] - source.minZ);
            }
            for (int index : source.triangles) triangles.add(vertexBase + index);
            String sourceLabel = sourceLabels == null ? source.displayName : sourceLabels[sourceIndex];
            if (sourceLabel == null || sourceLabel.trim().length() == 0)
                throw new IOException("Combined source label is empty");
            for (Part part : source.parts) {
                String partName = source.parts.length == 1 || sourceLabel.equals(part.name)
                        ? sourceLabel : sourceLabel + " · " + part.name;
                parts.add(new Part(partName, triangleBase + part.triangleStart, part.triangleCount));
            }
            for (String item : source.leftOut) if (!leftOut.contains(item)) leftOut.add(item);
            for (String item : source.painted) if (!painted.contains(item)) painted.add(item);
            cursorX += width + 5f;
            rowDepth = Math.max(rowDepth, depth);
        }
        MeshModel combined = create(name, vertices.toArray(), triangles.toArray(), parts, null);
        combined.leftOut = leftOut;
        combined.painted = painted;
        return combined;
    }

    private static MeshModel readStl(String name, byte[] data, boolean piecesApart) throws IOException {
        if (data.length >= 84) {
            long count = Integer.toUnsignedLong(ByteBuffer.wrap(data, 80, 4)
                    .order(ByteOrder.LITTLE_ENDIAN).getInt());
            boolean whole = 84L + count * 50L <= data.length;
            // Text holds no zero byte, so with one the four bytes are a number, also when the file is cut off.
            if (count > 0 && !whole && data[83] == 0) throw new IOException(String.format(Locale.US,
                    "This STL file breaks off after %,d of %,d triangles. Save or download it again.", (data.length - 84) / 50, count));
            if (count > 0 && whole) {
                if (count > triangleLimit(Runtime.getRuntime().maxMemory())) throw new IOException(tooLarge(count));
                float[] vs = new float[(int) count * 9];
                ByteBuffer b = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN);
                for (int i = 0; i < count; i++)
                    for (int j = 0; j < 9; j++) vs[i * 9 + j] = b.getFloat(84 + i * 50 + 12 + j * 4);
                ArrayList<Part> stored = StoredParts.read(data, (int) count);
                return stored == null ? createStl(name, vs, countUp(vs.length / 3), piecesApart) : create(name, vs, countUp(vs.length / 3), stored, null);
            }
        }
        Floats vs = new Floats();
        int lineStart = 0;
        int lineNumber = 0;
        for (int index = 0; index <= data.length; index++) {
            // Lines end with \n, \r\n or, from an old Mac, \r alone.
            if (index < data.length && data[index] != '\n' && (data[index] != '\r' || index + 1 < data.length && data[index + 1] == '\n')) continue;
            int lineEnd = index;
            if (lineEnd > lineStart && data[lineEnd - 1] == '\r') lineEnd--;
            if (lineEnd - lineStart > MAX_STL_LINE_CHARS)
                throw new IOException("STL line " + (lineNumber + 1) + " exceeds the 1 MB limit");
            String s = new String(data, lineStart, lineEnd - lineStart, StandardCharsets.UTF_8).trim();
            lineNumber++;
            if (s.regionMatches(true, 0, "vertex", 0, 6)) {
                String[] p = s.split("\\s+");
                if (p.length >= 4 && p[0].length() == 6) {
                    try {
                        float x = Float.parseFloat(p[1]);
                        float y = Float.parseFloat(p[2]);
                        float z = Float.parseFloat(p[3]);
                        if (!finite(x) || !finite(y) || !finite(z)) throw new NumberFormatException("non-finite");
                        vs.add(x); vs.add(y); vs.add(z);
                    } catch (NumberFormatException error) {
                        for (int axis = 1; axis < 4; axis++) withoutCommas(p[axis], error);
                        throw new IOException("STL vertex is invalid at line " + lineNumber, error);
                    }
                    if (vs.size() > MAX_VERTICES * 3) throw new IOException("STL exceeds the supported mesh size");
                }
            }
            lineStart = index + 1;
        }
        if (vs.size() == 0) throw new IOException("There is no model in this file that Alloy can read. It opens " + ModelFormats.list(BuildConfig.NATIVE_ENGINE_ENABLED)
                + " files. If it is one of these, it is damaged or was not saved completely.");
        if (vs.size() % 9 != 0) throw new IOException("This STL file breaks off in the middle of a triangle. Save or download it again.");
        return createStl(name, vs.toArray(), countUp(vs.size() / 3), piecesApart);
    }

    private static MeshModel readObj(String name, byte[] data, boolean piecesApart) throws IOException {
        Floats vertices = new Floats();
        Ints triangles = new Ints();
        ArrayList<Part> parts = new ArrayList<>();
        String partName = name;
        String objectName = name;
        int partTriangleStart = 0;
        boolean namedPart = false;
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                new java.io.ByteArrayInputStream(data), StandardCharsets.UTF_8))) {
            String line;
            int lineNumber = 0;
            while ((line = reader.readLine()) != null) {
                lineNumber++;
                if (line.length() > MAX_OBJ_LINE_CHARS)
                    throw new IOException("OBJ line " + lineNumber + " exceeds the 1 MB limit");
                String value = line.trim();
                if (value.startsWith("\uFEFF")) value = value.substring(1).trim();
                if (value.length() == 0 || value.startsWith("#")) continue;
                if (value.startsWith("v") || value.startsWith("f")) {
                    // Numbers may go on in the next line after a \, and a comment may follow them. Names keep both.
                    value = withoutObjComment(value);
                    while (value.endsWith("\\")) {
                        String next = reader.readLine();
                        lineNumber++;
                        value = value.substring(0, value.length() - 1) + " " + (next == null ? "" : withoutObjComment(next));
                        if (next == null) break;
                        if (value.length() > MAX_OBJ_LINE_CHARS) throw new IOException("OBJ line " + lineNumber + " exceeds the 1 MB limit");
                    }
                    value = value.trim();
                }
                int separator = firstWhitespace(value);
                String directive = separator < 0 ? value : value.substring(0, separator);
                String arguments = separator < 0 ? "" : value.substring(separator).trim();
                if ("v".equals(directive)) {
                    String[] fields = arguments.split("\\s+");
                    if (fields.length < 3) throw new IOException("OBJ vertex is incomplete at line " + lineNumber);
                    float x = objFloat(fields[0], "vertex", lineNumber);
                    float y = objFloat(fields[1], "vertex", lineNumber);
                    float z = objFloat(fields[2], "vertex", lineNumber);
                    if (vertices.size() / 3 >= MAX_VERTICES)
                        throw new IOException("OBJ exceeds the supported vertex count");
                    vertices.add(x); vertices.add(y); vertices.add(z);
                } else if ("o".equals(directive) || "g".equals(directive)) {
                    if (triangles.size() / 3 > partTriangleStart)
                        parts.add(new Part(partName, partTriangleStart, triangles.size() / 3 - partTriangleStart));
                    objectName = objPartName(arguments, name, parts.size() + 1);
                    partName = objectName;
                    partTriangleStart = triangles.size() / 3;
                    namedPart = true;
                } else if ("usemtl".equals(directive)) {
                    // Material groups are useful presentation parts even
                    // when the provider supplies only the OBJ. Preserve the
                    // boundary without trying to dereference an external
                    // MTL/texture path (which would be unsafe and nonportable
                    // through Android document providers).
                    if (triangles.size() / 3 > partTriangleStart)
                        parts.add(new Part(partName, partTriangleStart, triangles.size() / 3 - partTriangleStart));
                    String material = objPartName(arguments, name, parts.size() + 1);
                    partName = objPartName(objectName + " · " + material, name, parts.size() + 1);
                    partTriangleStart = triangles.size() / 3;
                    namedPart = true;
                } else if ("f".equals(directive)) {
                    String[] fields = arguments.split("\\s+");
                    if (fields.length < 3) throw new IOException("OBJ face is incomplete at line " + lineNumber);
                    if (fields.length - 1 > MAX_OBJ_FACE_VERTICES)
                        throw new IOException("OBJ face has too many vertices");
                    int[] face = new int[fields.length];
                    for (int index = 0; index < fields.length; index++)
                        face[index] = objVertexIndex(fields[index], vertices.size() / 3, lineNumber);
                    if (triangles.size() / 3 + fields.length - 2 > MAX_TRIANGLES)
                        throw new IOException("OBJ exceeds the supported triangle count");
                    float[] outline = new float[face.length * 3];
                    for (int index = 0; index < outline.length; index++) outline[index] = vertices.get(face[index / 3] * 3 + index % 3);
                    FaceTriangles.cut(outline, (a, b, c) -> { triangles.add(face[a]); triangles.add(face[b]); triangles.add(face[c]); });
                }
            }
        } catch (IOException error) {
            throw error;
        } catch (RuntimeException error) {
            throw new IOException("Could not read OBJ model: " + error.getMessage(), error);
        }
        if (triangles.size() < 3) throw new IOException("This OBJ file holds points or lines, and no surfaces to print. Export it again as a mesh.");
        if (triangles.size() / 3 > partTriangleStart)
            parts.add(new Part(partName, partTriangleStart, triangles.size() / 3 - partTriangleStart));
        if (parts.isEmpty() || !namedPart) {
            parts.clear();
            parts.add(new Part(name, 0, triangles.size() / 3));
        }
        float[] corners = vertices.toArray();
        MeshModel model = create(name, corners, withoutStrayFacets(corners, triangles.toArray(), parts), parts, null);
        return piecesApart ? model : asTheyPrint(model, new int[model.parts.length], new String[]{name});
    }

    private static int firstWhitespace(String value) {
        for (int index = 0; index < value.length(); index++)
            if (Character.isWhitespace(value.charAt(index))) return index;
        return -1;
    }

    private static float objFloat(String value, String label, int lineNumber) throws IOException {
        try {
            float parsed = Float.parseFloat(value);
            if (!finite(parsed)) throw new NumberFormatException("non-finite");
            return parsed;
        } catch (NumberFormatException error) {
            withoutCommas(value, error);
            throw new IOException("OBJ " + label + " is invalid at line " + lineNumber, error);
        }
    }

    /** 10,500 could be ten and a half or ten thousand, so it is not guessed. */
    private static void withoutCommas(String value, Exception error) throws IOException {
        if (value.matches("[-+]?\\d+,\\d+")) throw new IOException("The numbers in this file are written with commas, like " + value + ". Export it again with decimal points.", error);
    }

    private static String withoutObjComment(String line) {
        int comment = line.indexOf('#');
        return (comment < 0 ? line : line.substring(0, comment)).trim();
    }

    private static int objVertexIndex(String value, int vertexCount, int lineNumber) throws IOException {
        int slash = value.indexOf('/');
        String indexValue = slash < 0 ? value : value.substring(0, slash);
        if (indexValue.length() == 0) throw new IOException("OBJ face has no vertex index at line " + lineNumber);
        try {
            int index = Integer.parseInt(indexValue);
            if (index == 0) throw new NumberFormatException("zero");
            int resolved = index > 0 ? index - 1 : vertexCount + index;
            if (resolved < 0 || resolved >= vertexCount)
                throw new IOException("OBJ face references a missing vertex at line " + lineNumber);
            return resolved;
        } catch (NumberFormatException error) {
            throw new IOException("OBJ face has an invalid vertex index at line " + lineNumber, error);
        }
    }

    private static String objPartName(String value, String fallback, int ordinal) {
        String label = value == null ? "" : value.trim();
        if (label.length() == 0) label = fallback + " · part " + ordinal;
        return label.length() > 120 ? label.substring(0, 120) : label;
    }

    /**
     * STL has no object table, but many exporters write several disconnected
     * watertight solids into one file. Keep the normal path cheap for large
     * files while identifying the small/medium assembly files users commonly
     * inspect on a phone.
     */
    private static MeshModel createStl(String name, float[] vertices, int[] triangles, boolean piecesApart) throws IOException {
        triangles = withoutStrayFacets(vertices, triangles, new ArrayList<>());
        ArrayList<Part> parts = inferStlParts(name, vertices, triangles, piecesApart);
        MeshModel solids = create(name, vertices, triangles, parts, null);
        if (!piecesApart) solids = asTheyPrint(solids, new int[parts.size()], new String[]{name});
        String lowerName = name == null ? "" : name.toLowerCase(Locale.US);
        int count = solids.parts.length;
        boolean boxAndLid = count == 2 && lowerName.contains("box") && lowerName.contains("lid");
        for (int index = 0; count > 1 && index < count; index++)
            solids.parts[index] = new Part(boxAndLid ? index == 0 ? "Box" : "Lid" : "Solid " + (index + 1), solids.parts[index].triangleStart, solids.parts[index].triangleCount);
        return solids;
    }

    /**
     * Solids of one object that run into each other print as one, like the limbs of a figure or letters that are sunk into a plate, and those that hang in
     * each other, like the links of a chain, cannot be put together once they are printed: here they become one part.
     * @param object for each part the object it came in
     * @param whole what each object is called, for where all of it is one
     */
    private static MeshModel asTheyPrint(MeshModel read, int[] object, String[] whole) throws IOException {
        int count = read.parts.length;
        if (count < 2 || count > ShellNesting.MAX_SHELLS) return read;
        PartBounds[] bounds = new PartBounds[count];
        int[] inObject = new int[whole.length];
        for (int part = 0; part < count; part++) { bounds[part] = read.partBounds(part); inObject[object[part]]++; }
        DisjointSet sets = new DisjointSet(count);
        int[] pieces = PartBodies.of(read);
        boolean any = false;
        for (int left = 0; left < count; left++) for (int right = left + 1; right < count; right++)
            if (object[left] == object[right] && sets.find(left) != sets.find(right)
                    && (Overlap.of(read, left, right, bounds) || pieces[left] != pieces[right] && Overlap.hang(read, left, right, bounds))) { sets.union(left, right); any = true; }
        if (!any) return read;
        LinkedHashMap<Integer, ArrayList<Integer>> bodies = new LinkedHashMap<>();
        for (int part = 0; part < count; part++) bodies.computeIfAbsent(sets.find(part), ignored -> new ArrayList<>()).add(part);
        int[] triangles = new int[read.triangles.length];
        ArrayList<Part> parts = new ArrayList<>();
        ArrayList<Integer> objects = new ArrayList<>();
        int filled = 0;
        for (ArrayList<Integer> body : bodies.values()) {
            int start = filled / 3, first = body.get(0);
            for (int part : body) {
                int length = read.parts[part].triangleCount * 3;
                System.arraycopy(read.triangles, read.parts[part].triangleStart * 3, triangles, filled, length);
                filled += length;
            }
            String name = body.size() == inObject[object[first]] && whole[object[first]] != null ? whole[object[first]] : read.parts[first].name;
            parts.add(new Part(name, start, filled / 3 - start));
            objects.add(object[first]);
        }
        int[] left = new int[objects.size()];
        for (int part = 0; part < left.length; part++) left[part] = objects.get(part);
        // Two that became one may reach another that neither was seen to.
        return asTheyPrint(create(read.displayName, read.vertices, triangles, parts, null), left, whole);
    }

    /**
     * Without the facets that have no area and lie outside everything that has: some programs leave one behind at the origin, and it
     * would count as the lowest point of the model although nothing is printed there. Those within the model are left for the repair.
     */
    private static int[] withoutStrayFacets(float[] vertices, int[] triangles, ArrayList<Part> parts) {
        float[] box = null;
        ArrayList<Integer> empty = new ArrayList<>();
        for (int first = 0; first < triangles.length; first += 3) {
            int a = triangles[first] * 3, b = triangles[first + 1] * 3, c = triangles[first + 2] * 3;
            if (zeroArea(vertices, a, b, c)) { empty.add(first); continue; }
            if (box == null) box = new float[]{vertices[a], vertices[a + 1], vertices[a + 2], vertices[a], vertices[a + 1], vertices[a + 2]};
            for (int corner : new int[]{a, b, c}) for (int axis = 0; axis < 3; axis++) {
                box[axis] = Math.min(box[axis], vertices[corner + axis]);
                box[axis + 3] = Math.max(box[axis + 3], vertices[corner + axis]);
            }
        }
        if (box == null || empty.isEmpty()) return triangles;
        boolean[] stray = new boolean[triangles.length / 3];
        int count = 0;
        for (int first : empty) {
            boolean outside = false;
            for (int corner = first; corner < first + 3; corner++) for (int axis = 0; axis < 3; axis++) {
                float at = vertices[triangles[corner] * 3 + axis];
                outside |= !(at >= box[axis] && at <= box[axis + 3]) && finite(at);
            }
            if (outside) { stray[first / 3] = true; count++; }
        }
        if (count == 0) return triangles;
        int[] kept = new int[triangles.length - count * 3];
        int[] before = new int[stray.length + 1];
        for (int triangle = 0; triangle < stray.length; triangle++) {
            before[triangle + 1] = before[triangle] + (stray[triangle] ? 0 : 1);
            if (!stray[triangle]) System.arraycopy(triangles, triangle * 3, kept, before[triangle] * 3, 3);
        }
        ArrayList<Part> left = new ArrayList<>();
        for (Part part : parts) {
            int start = before[part.triangleStart], end = before[part.triangleStart + part.triangleCount];
            if (end > start) left.add(new Part(part.name, start, end - start));
        }
        parts.clear();
        parts.addAll(left);
        return kept;
    }

    private static int[] countUp(int length) {
        int[] values = new int[length];
        for (int index = 0; index < length; index++) values[index] = index;
        return values;
    }

    /** Puts the triangles of each solid together, in place. */
    private static ArrayList<Part> inferStlParts(String name, float[] vertices, int[] triangles, boolean piecesApart) {
        ArrayList<Part> one = new ArrayList<>();
        one.add(new Part(name, 0, triangles.length / 3));
        int triangleCount = triangles.length / 3;
        if (triangleCount <= 1 || triangleCount > 250_000) return one;

        DisjointSet sets = new DisjointSet(triangleCount);
        HashMap<VertexKey, Integer> owners = new HashMap<>();
        for (int triangle = 0; triangle < triangleCount; triangle++) {
            for (int corner = 0; corner < 3; corner++) {
                int offset = triangles[triangle * 3 + corner] * 3;
                VertexKey key = new VertexKey(vertices[offset], vertices[offset + 1], vertices[offset + 2]);
                Integer owner = owners.putIfAbsent(key, triangle);
                if (owner != null) sets.union(owner, triangle);
            }
        }

        if (!piecesApart) joinNearCorners(sets, owners, sameCorner(vertices));
        LinkedHashMap<Integer, ArrayList<Integer>> byRoot = new LinkedHashMap<>();
        for (int triangle = 0; triangle < triangleCount; triangle++)
            byRoot.computeIfAbsent(sets.find(triangle), ignored -> new ArrayList<>()).add(triangle);
        ArrayList<ArrayList<Integer>> groups = withTheirVoids(new ArrayList<>(byRoot.values()), vertices, triangles);
        // With so many pieces the file is a scan or a texture, and not an assembly.
        if (groups.size() <= 1 || groups.size() > ShellNesting.MAX_SHELLS && !piecesApart) return one;

        int[] reordered = new int[triangles.length];
        int filled = 0;
        ArrayList<Part> result = new ArrayList<>();
        for (ArrayList<Integer> group : groups) {
            int triangleStart = filled / 3;
            for (int triangle : group)
                for (int corner = 0; corner < 3; corner++) reordered[filled++] = triangles[triangle * 3 + corner];
            result.add(new Part(name, triangleStart, group.size()));
        }
        System.arraycopy(reordered, 0, triangles, 0, triangles.length);
        return result;
    }

    /** Some programs write the same corner a hair off from one face to the next. */
    private static void joinNearCorners(DisjointSet sets, HashMap<VertexKey, Integer> owners, float apart) {
        if (apart <= 0f) return;
        HashMap<RepairVertexKey, ArrayList<Map.Entry<VertexKey, Integer>>> cells = new HashMap<>();
        int first = -1;
        boolean several = false;
        for (int owner : owners.values()) { if (first < 0) first = sets.find(owner); several |= sets.find(owner) != first; }
        if (!several) return;
        for (Map.Entry<VertexKey, Integer> corner : owners.entrySet()) {
            VertexKey at = corner.getKey();
            float x = (float) (at.x / 100_000d), y = (float) (at.y / 100_000d), z = (float) (at.z / 100_000d);
            for (int beside = 0; beside < 8; beside++) {
                ArrayList<Map.Entry<VertexKey, Integer>> near = cells.get(new RepairVertexKey(x, y, z, apart, beside));
                if (near != null) for (Map.Entry<VertexKey, Integer> other : near) {
                    double dx = at.x - other.getKey().x, dy = at.y - other.getKey().y, dz = at.z - other.getKey().z;
                    if (dx * dx + dy * dy + dz * dz <= (double) apart * apart * 1e10d) sets.union(corner.getValue(), other.getValue());
                }
            }
            cells.computeIfAbsent(new RepairVertexKey(x, y, z, apart, 0), ignored -> new ArrayList<>(1)).add(corner);
        }
    }

    /** A closed shell that is turned inside out within another one is the hollow of that solid, not a part of its own. */
    private static ArrayList<ArrayList<Integer>> withTheirVoids(ArrayList<ArrayList<Integer>> groups, float[] vertices, int[] triangles) {
        if (groups.size() < 2) return groups;
        int[][] shells = new int[groups.size()][];
        for (int index = 0; index < shells.length; index++) {
            ArrayList<Integer> group = groups.get(index);
            shells[index] = new int[group.size()];
            for (int item = 0; item < group.size(); item++) shells[index][item] = group.get(item);
        }
        ShellNesting nesting = new ShellNesting(vertices, triangles, shells);
        ArrayList<ArrayList<Integer>> kept = new ArrayList<>();
        for (int index = 0; index < shells.length; index++) if (!nesting.isVoid(index)) kept.add(groups.get(index));
        for (int index = 0; index < shells.length; index++) if (nesting.isVoid(index)) groups.get(nesting.around(index)).addAll(groups.get(index));
        return kept;
    }

    private static final class DisjointSet {
        private final int[] parent;
        private final byte[] rank;

        DisjointSet(int size) {
            parent = new int[size];
            rank = new byte[size];
            for (int index = 0; index < size; index++) parent[index] = index;
        }

        int find(int value) {
            int root = value;
            while (parent[root] != root) root = parent[root];
            while (parent[value] != value) {
                int next = parent[value];
                parent[value] = root;
                value = next;
            }
            return root;
        }

        void union(int first, int second) {
            int a = find(first), b = find(second);
            if (a == b) return;
            if (rank[a] < rank[b]) parent[a] = b;
            else {
                parent[b] = a;
                if (rank[a] == rank[b]) rank[a]++;
            }
        }
    }

    static final class VertexKey {
        final long x, y, z;

        VertexKey(float x, float y, float z) {
            this.x = Math.round(x * 100_000d);
            this.y = Math.round(y * 100_000d);
            this.z = Math.round(z * 100_000d);
        }

        @Override public boolean equals(Object other) {
            if (!(other instanceof VertexKey)) return false;
            VertexKey key = (VertexKey) other;
            return x == key.x && y == key.y && z == key.z;
        }

        @Override public int hashCode() {
            long value = x * 31L + y * 17L + z;
            return (int) (value ^ (value >>> 32));
        }
    }

    /** The files of one 3MF package that matter here; everything else in it is left alone. */
    private static final class Package3mf {
        final Map<String, byte[]> files = new HashMap<>();
        /** The names of those files, as they are and by what counts when a path inside the package is compared. */
        final Set<String> exact = new HashSet<>();
        final Map<String, String> entries = new HashMap<>();
        /** Object ids are only unique inside one model file, so each file keeps its own. */
        final Map<String, Map<Integer, RawObject>> models = new HashMap<>();
        final ArrayList<BuildItem> buildItems = new ArrayList<>();
        Map<Integer, ArrayList<VolumeRange>> volumeRanges = new HashMap<>();
        /** For each object of the root file, the parts of it that only steer a slicer, by object number. */
        Map<Integer, Map<Integer, String>> helpers = new HashMap<>();
        /** For each object of the root file, what the settings beside it call it, and under "object/part" each of its parts. */
        final Map<String, String> names = new HashMap<>();
        final LinkedHashSet<String> leftOut = new LinkedHashSet<>(), painted = new LinkedHashSet<>();
        String root;
        /** Whether it holds G-code, and so may hold no model. */
        boolean sliced;

        /** A path inside the package, as its ZIP entry is called. Capitals do not count, and a space may be written as %20. */
        String entry(String path) throws IOException {
            String value = path.trim();
            while (value.startsWith("/")) value = value.substring(1);
            if (!safeZipEntryName(value)) throw new IOException("3MF names an unsafe path");
            String found = exact.contains(value) ? null : entries.get(comparable(value));
            return found == null ? value : found;
        }

        static String comparable(String path) {
            if (path.indexOf('%') >= 0) try {
                path = java.net.URLDecoder.decode(path.replace("+", "%2B"), "UTF-8");
            } catch (IllegalArgumentException | java.io.UnsupportedEncodingException asItStands) {
                // A % that is only a % stays one.
            }
            return path.toLowerCase(Locale.ROOT);
        }

        /** The objects of one model file, read the first time something in it is asked for. */
        Map<Integer, RawObject> objects(String path) throws IOException {
            Map<Integer, RawObject> known = models.get(path);
            if (known != null) return known;
            byte[] data = files.remove(path);
            if (data == null) throw new IOException("3MF model file is missing: " + path);
            if (models.size() >= MAX_3MF_MODEL_ENTRIES) throw new IOException("3MF contains too many model entries");
            Map<Integer, RawObject> objects = new LinkedHashMap<>();
            models.put(path, objects);
            parseModelEntry(data, path, path.equals(root), objects, this);
            return objects;
        }
    }

    private static MeshModel read3mf(String name, byte[] data, boolean piecesApart) throws IOException {
        Floats vs = new Floats();
        Ints ts = new Ints();
        ArrayList<Part> parts = new ArrayList<>();
        ArrayList<Integer> objectOf = new ArrayList<>();
        ArrayList<String> calledAll = new ArrayList<>();
        Package3mf contents;
        try {
            contents = readPackage(data);
        } catch (Exception e) {
            String message = e.getMessage();
            if (message != null && message.toLowerCase(Locale.US).contains("zip entry path"))
                throw new IOException("Could not read 3MF model: 3MF contains an unsafe ZIP entry", e);
            throw new IOException("Could not read 3MF model: " + e.getMessage(), e);
        }
        contents.root = rootModel(contents);
        byte[] modelConfig = contents.files.get("Metadata/Slic3r_PE_model.config");
        if (modelConfig != null) contents.volumeRanges = readVolumeRanges(modelConfig, contents.names);
        byte[] partConfig = contents.files.get(BAMBU_MODEL_CONFIG);
        if (partConfig != null) contents.helpers = readHelpers(partConfig, contents.names);
        Map<Integer, RawObject> objects = contents.objects(contents.root);
        if (contents.buildItems.isEmpty()) {
            // Without a build list, take what the root file holds, but not twice: a part of an assembly comes with the assembly.
            Set<Integer> used = new HashSet<>();
            for (RawObject object : objects.values())
                for (ComponentRef component : object.components)
                    if (component.path.equals(contents.root)) used.add(component.objectId);
            for (RawObject object : objects.values()) if (!used.contains(object.id)) {
                String called = named(contents, contents.root, object);
                appendObject(contents.root, object.id, identity(), contents, vs, ts, parts, called, new HashSet<String>());
                while (objectOf.size() < parts.size()) objectOf.add(calledAll.size());
                calledAll.add(called);
            }
        } else {
            int place = 0;
            for (BuildItem item : contents.buildItems) {
                place++;
                String called = named(contents, item.path, contents.objects(item.path).get(item.objectId));
                if (!item.printable) { contents.leftOut.add((called == null ? "Part " + place : called) + " (marked not to print)"); continue; }
                appendObject(item.path, item.objectId, item.transform, contents, vs, ts, parts, called, new HashSet<String>());
                while (objectOf.size() < parts.size()) objectOf.add(calledAll.size());
                calledAll.add(called);
            }
        }
        if (ts.size() < 3 && !contents.leftOut.isEmpty())
            throw new IOException("Nothing in this file is meant to be printed. It holds " + leftOutText(contents.leftOut) + ".");
        if (ts.size() < 3) throw new IOException(contents.sliced ? ModelFormats.SLICED : "3MF contains no mesh objects");
        float[] corners = vs.toArray();
        int[] object = new int[parts.size()];
        for (int part = 0; part < object.length; part++) object[part] = objectOf.get(part);
        int[] faces = withoutStrayFacets(corners, ts.toArray(), parts);
        MeshModel model = create(name, corners, faces, parts, null);
        // A part that was nothing but stray facets is gone, and then the objects cannot be told by number.
        if (object.length == model.parts.length && !piecesApart) model = asTheyPrint(model, object, calledAll.toArray(new String[0]));
        tellApart(model.parts);
        model.leftOut = new ArrayList<>(contents.leftOut);
        model.painted = new ArrayList<>(contents.painted);
        return model;
    }

    /** The names of what was left out, the first few of them when there are many. */
    static String leftOutText(java.util.Collection<String> items) {
        StringBuilder text = new StringBuilder();
        int shown = 0;
        for (String item : items) {
            if (shown == 6 && items.size() > 7) { text.append(" and ").append(items.size() - shown).append(" more"); break; }
            text.append(shown == 0 ? "" : shown == items.size() - 1 ? " and " : ", ").append(item);
            shown++;
        }
        return text.toString();
    }

    /** What to call a part that steers a slicer instead of being printed; null for one that is printed. */
    private static String helperKind(String type) {
        switch (type == null ? "" : type.trim().toLowerCase(Locale.US)) {
            case "negative_part": case "negativevolume": return "a part that cuts a hole";
            case "modifier_part": case "parametermodifier": return "a settings modifier";
            case "support_blocker": case "supportblocker": return "a support blocker";
            case "support_enforcer": case "supportenforcer": return "a support enforcer";
            default: return null;
        }
    }

    /** Bambu Studio and OrcaSlicer list the parts of each object here, with what each is for. */
    private static Map<Integer, Map<Integer, String>> readHelpers(byte[] data, Map<String, String> names) throws IOException {
        Map<Integer, Map<Integer, String>> result = new HashMap<>();
        XmlPullParser parser = Xml.newPullParser();
        int object = -1, part = -1;
        try {
            give(parser, data);
            int event;
            while ((event = parser.next()) != XmlPullParser.END_DOCUMENT) {
                String tag = event == XmlPullParser.START_TAG || event == XmlPullParser.END_TAG ? localName(parser) : "";
                if (event == XmlPullParser.END_TAG) {
                    if ("part".equals(tag)) part = -1;
                    else if ("object".equals(tag)) object = -1;
                } else if ("object".equals(tag)) {
                    object = integerAttribute(parser, "id", "model settings object");
                } else if ("part".equals(tag) && object >= 0) {
                    String kind = helperKind(parser.getAttributeValue(null, "subtype"));
                    part = integerAttribute(parser, "id", "model settings part");
                    if (kind != null) result.computeIfAbsent(object, ignored -> new HashMap<>()).put(part, kind);
                } else if ("metadata".equals(tag) && object >= 0 && "name".equals(parser.getAttributeValue(null, "key"))) {
                    String value = parser.getAttributeValue(null, "value");
                    if (value == null || value.trim().length() == 0) continue;
                    Map<Integer, String> helpers = result.get(object);
                    String kind = helpers == null ? null : helpers.get(part);
                    if (kind == null) names.putIfAbsent(part < 0 ? "" + object : object + "/" + part, value.trim());
                    else if (!kind.contains("(")) helpers.put(part, value.trim() + " (" + kind + ")");
                }
            }
        } catch (IOException error) {
            throw error;
        } catch (Exception error) {
            throw new IOException("Could not read 3MF model settings: " + error.getMessage(), error);
        }
        return result;
    }

    /** Unpacks the model files and the few others that say how they belong together, within the size limits. */
    private static Package3mf readPackage(byte[] data) throws IOException {
        Package3mf contents = new Package3mf();
        long[] totalModelBytes = new long[]{0L};
        java.io.File packageFile = java.io.File.createTempFile("alloy-3mf-", ".zip");
        try {
            try (java.io.FileOutputStream output = new java.io.FileOutputStream(packageFile)) {
                output.write(data);
            }
            try (java.util.zip.ZipFile zip = new java.util.zip.ZipFile(packageFile, ZipNames.lenient())) {
                java.util.Enumeration<? extends java.util.zip.ZipEntry> entries = zip.entries();
                int entryCount = 0;
                while (entries.hasMoreElements()) {
                    java.util.zip.ZipEntry entry = entries.nextElement();
                    if (++entryCount > MAX_3MF_ENTRIES)
                        throw new IOException("3MF contains too many ZIP entries");
                    String entryName = entry.getName();
                    contents.sliced |= ModelBundleExtractor.isSliced(entryName);
                    boolean folder = entryName != null && entryName.endsWith("/");
                    if (!safeZipEntryName(folder ? entryName.substring(0, entryName.length() - 1) : entryName))
                        throw new IOException("3MF contains an unsafe ZIP entry");
                    // Pictures, notes and folders are not opened, so nothing in them can go wrong here.
                    if (folder || !needed3mfEntry(entryName)) continue;
                    if (contents.files.containsKey(entryName))
                        throw new IOException("3MF contains a duplicate ZIP entry: " + entryName);
                    int limit = entryName.endsWith(".rels") ? MAX_3MF_RELATIONSHIPS_BYTES
                            : entryName.endsWith(".config") ? MAX_3MF_MODEL_CONFIG_BYTES : (int) MAX_3MF_ENTRY_BYTES;
                    try (InputStream entryInput = new CountingInputStream(
                            zip.getInputStream(entry), MAX_3MF_ENTRY_BYTES, totalModelBytes)) {
                        contents.files.put(entryName, readEntryBytes(entryInput, limit));
                        contents.exact.add(entryName);
                        contents.entries.putIfAbsent(Package3mf.comparable(entryName), entryName);
                    }
                }
            }
        } finally {
            if (packageFile.exists() && !packageFile.delete()) packageFile.deleteOnExit();
        }
        return contents;
    }

    private static boolean needed3mfEntry(String name) {
        return "_rels/.rels".equalsIgnoreCase(name) || isModelFile(name) || "Metadata/Slic3r_PE_model.config".equals(name)
                || BAMBU_MODEL_CONFIG.equals(name);
    }

    private static boolean isModelFile(String name) { return name.toLowerCase(Locale.ROOT).endsWith(".model"); }

    /** The model file the package names as its own; exporters are free to call it something else than 3D/3dmodel.model. */
    private static String rootModel(Package3mf contents) throws IOException {
        Map<String, byte[]> files = contents.files;
        byte[] relationships = files.get(contents.entry("_rels/.rels"));
        String target = relationships == null ? null : rootRelationship(relationships, contents);
        if (target != null) {
            if (!files.containsKey(target))
                throw contents.sliced && files.keySet().stream().noneMatch(MeshModel::isModelFile) ? new IOException(ModelFormats.SLICED)
                        : new IOException("3MF root relationships name a model that is not in the file: " + target);
            return target;
        }
        String usual = contents.entry(DEFAULT_3MF_MODEL);
        if (files.containsKey(usual)) return usual;
        String only = null;
        for (String file : files.keySet()) {
            if (!isModelFile(file)) continue;
            if (only != null) throw new IOException("3MF root relationships do not say which model to open");
            only = file;
        }
        if (only == null) throw new IOException(contents.sliced ? ModelFormats.SLICED : "3MF contains no model file");
        return only;
    }

    private static String rootRelationship(byte[] data, Package3mf contents) throws IOException {
        XmlPullParser parser = Xml.newPullParser();
        try {
            give(parser, data);
            int event;
            while ((event = parser.next()) != XmlPullParser.END_DOCUMENT) {
                if (event != XmlPullParser.START_TAG || !"Relationship".equals(localName(parser))) continue;
                String type = parser.getAttributeValue(null, "Type");
                String target = parser.getAttributeValue(null, "Target");
                if (target == null || type != null && !type.endsWith("/3dmodel")) continue;
                if (type == null && !isModelFile(target)) continue;
                return contents.entry(target);
            }
        } catch (IOException error) {
            throw error;
        } catch (Exception error) {
            throw new IOException("Could not read 3MF root relationships: " + error.getMessage(), error);
        }
        return null;
    }

    /** The production extension's p:path: the model file an object is in, or null for the same file. */
    private static String pathAttribute(XmlPullParser parser, Package3mf contents) throws IOException {
        for (int index = 0; index < parser.getAttributeCount(); index++) {
            String attribute = parser.getAttributeName(index);
            if (attribute != null && (attribute.equals("path") || attribute.endsWith(":path")))
                return contents.entry(parser.getAttributeValue(index));
        }
        return null;
    }

    /**
     * The package standard allows UTF-8 and UTF-16. Which one it is, the first bytes tell: a file can say UTF-16 of itself in UTF-8, when a
     * program kept its text one way and saved it another.
     */
    private static void give(XmlPullParser parser, byte[] xml) throws Exception {
        int first = xml.length < 2 ? 0 : (xml[0] & 255) << 8 | xml[1] & 255;
        boolean mark = xml.length > 2 && first == 0xEFBB && (xml[2] & 255) == 0xBF;
        int skipped = mark ? 3 : first == 0xFEFF || first == 0xFFFE ? 2 : 0;
        String encoding = first == 0xFEFF || first == '<' ? "UTF-16BE" : first == 0xFFFE || first == '<' << 8 ? "UTF-16LE" : "UTF-8";
        parser.setInput(new java.io.ByteArrayInputStream(xml, skipped, xml.length - skipped), encoding);
    }

    /** Parse one 3MF model document into its own object table. */
    private static void parseModelEntry(byte[] data, String path, boolean collectBuildItems,
                                        Map<Integer, RawObject> objects,
                                        Package3mf contents) throws IOException {
        if (data == null || data.length == 0) throw new IOException("3MF model entry is empty");
        XmlPullParser parser = Xml.newPullParser();
        RawObject current = null;
        float unitScale = 1f;
        try {
            give(parser, data);
            int event;
            while ((event = parser.next()) != XmlPullParser.END_DOCUMENT) {
                if (event == XmlPullParser.START_TAG) {
                    String tag = localName(parser);
                    if ("model".equals(tag)) {
                        unitScale = unitScale(parser.getAttributeValue(null, "unit"));
                    } else if ("object".equals(tag)) {
                        int id = integerAttribute(parser, "id", "object");
                        if (objects.containsKey(id)) throw new IOException("3MF contains duplicate object id " + id);
                        current = new RawObject(id);
                        String objectName = parser.getAttributeValue(null, "name");
                        if (objectName != null && objectName.trim().length() > 0) current.name = objectName.trim();
                        String type = parser.getAttributeValue(null, "type");
                        current.printed = !"other".equals(type) && !"support".equals(type) && !"surface".equals(type);
                        objects.put(id, current);
                    } else if ("vertex".equals(tag) && current != null) {
                        current.vertices.add(Float.parseFloat(parser.getAttributeValue(null, "x")) * unitScale);
                        current.vertices.add(Float.parseFloat(parser.getAttributeValue(null, "y")) * unitScale);
                        current.vertices.add(Float.parseFloat(parser.getAttributeValue(null, "z")) * unitScale);
                        if (current.vertices.size() > MAX_VERTICES * 3) throw new IOException("3MF exceeds the supported mesh size");
                    } else if ("triangle".equals(tag) && current != null) {
                        current.triangles.add(Integer.parseInt(parser.getAttributeValue(null, "v1")));
                        current.triangles.add(Integer.parseInt(parser.getAttributeValue(null, "v2")));
                        current.triangles.add(Integer.parseInt(parser.getAttributeValue(null, "v3")));
                        if (current.triangles.size() / 3 > MAX_TRIANGLES) throw new IOException("3MF exceeds the supported triangle count");
                        for (int index = 0, count = parser.getAttributeCount(); count > 3 && index < count; index++) {
                            String kind = paintKind(parser.getAttributeName(index));
                            if (kind != null && !current.painted.contains(kind) && !parser.getAttributeValue(index).trim().isEmpty()) current.painted.add(kind);
                        }
                    } else if ("component".equals(tag) && current != null) {
                        int id = integerAttribute(parser, "objectid", "component");
                        String file = pathAttribute(parser, contents);
                        current.components.add(new ComponentRef(file == null ? path : file, id,
                                transform(parser.getAttributeValue(null, "transform"), unitScale)));
                    } else if (collectBuildItems && "item".equals(tag)) {
                        int id = integerAttribute(parser, "objectid", "build item");
                        String file = pathAttribute(parser, contents);
                        String printable = parser.getAttributeValue(null, "printable");
                        contents.buildItems.add(new BuildItem(file == null ? path : file, id,
                                transform(parser.getAttributeValue(null, "transform"), unitScale),
                                !"0".equals(printable) && !"false".equalsIgnoreCase(printable)));
                    }
                } else if (event == XmlPullParser.END_TAG && "object".equals(localName(parser))) {
                    current = null;
                }
            }
        } catch (IOException error) {
            throw error;
        } catch (Exception error) {
            throw new IOException("Could not read 3MF model entry: " + error.getMessage(), error);
        }
    }

    /**
     * SliceBeam/Prusa-style 3MF exports keep one mesh object but record the
     * original volume boundaries in Metadata/Slic3r_PE_model.config. Reading
     * those ranges is what lets a STEP assembly remain an inspectable set of
     * named parts after the native tessellation round trip.
     */
    private static Map<Integer, ArrayList<VolumeRange>> readVolumeRanges(byte[] data, Map<String, String> names) throws IOException {
        Map<Integer, ArrayList<VolumeRange>> result = new HashMap<>();
        XmlPullParser parser = Xml.newPullParser();
        int currentObject = -1;
        VolumeRange currentVolume = null;
        try {
            give(parser, data);
            int event;
            while ((event = parser.next()) != XmlPullParser.END_DOCUMENT) {
                if (event == XmlPullParser.START_TAG) {
                    String tag = localName(parser);
                    if ("object".equals(tag)) {
                        if (currentObject != -1) throw new IOException("3MF model config contains nested objects");
                        currentObject = integerAttribute(parser, "id", "model config object");
                        if (currentObject < 0 || result.containsKey(currentObject))
                            throw new IOException("3MF model config contains a duplicate or invalid object id");
                        result.put(currentObject, new ArrayList<VolumeRange>());
                    } else if ("volume".equals(tag)) {
                        if (currentObject < 0) throw new IOException("3MF model config volume has no object");
                        int first = integerAttribute(parser, "firstid", "model config volume");
                        int last = integerAttribute(parser, "lastid", "model config volume");
                        if (first < 0 || last < first)
                            throw new IOException("3MF model config contains an invalid volume range");
                        ArrayList<VolumeRange> ranges = result.get(currentObject);
                        if (ranges == null || ranges.size() >= MAX_3MF_VOLUME_RANGES)
                            throw new IOException("3MF model config contains too many volume ranges");
                        currentVolume = new VolumeRange(first, last);
                        ranges.add(currentVolume);
                    } else if ("metadata".equals(tag) && currentVolume == null && currentObject >= 0 && "name".equals(parser.getAttributeValue(null, "key"))) {
                        String value = parser.getAttributeValue(null, "value");
                        if (value != null && value.trim().length() > 0) names.putIfAbsent("" + currentObject, value.trim());
                    } else if ("metadata".equals(tag) && currentVolume != null
                            && "volume".equals(parser.getAttributeValue(null, "type"))
                            && "name".equals(parser.getAttributeValue(null, "key"))) {
                        String value = parser.getAttributeValue(null, "value");
                        if (value != null && value.trim().length() > 0) currentVolume.name = value.trim();
                    } else if ("metadata".equals(tag) && currentVolume != null
                            && "volume".equals(parser.getAttributeValue(null, "type"))) {
                        String key = parser.getAttributeValue(null, "key"), value = parser.getAttributeValue(null, "value");
                        // Older files only say whether a volume is a modifier.
                        if ("volume_type".equals(key)) currentVolume.helper = helperKind(value);
                        else if ("modifier".equals(key) && "1".equals(value) && currentVolume.helper == null)
                            currentVolume.helper = helperKind("ParameterModifier");
                    }
                } else if (event == XmlPullParser.END_TAG) {
                    if ("volume".equals(localName(parser))) currentVolume = null;
                    else if ("object".equals(localName(parser))) currentObject = -1;
                }
            }
        } catch (IOException error) {
            throw error;
        } catch (Exception error) {
            throw new IOException("Could not read 3MF model config: " + error.getMessage(), error);
        }
        return result;
    }

    private static int integerAttribute(XmlPullParser parser, String name, String label) throws IOException {
        String value = parser.getAttributeValue(null, name);
        if (value == null) throw new IOException("3MF " + label + " is missing " + name);
        try { return Integer.parseInt(value); } catch (NumberFormatException error) { throw new IOException("3MF " + label + " has an invalid " + name, error); }
    }

    /** XmlPullParser implementations differ on whether a qualified element name is returned. */
    private static String localName(XmlPullParser parser) {
        String name = parser.getName();
        if (name == null) return "";
        int separator = name.indexOf(':');
        return separator >= 0 ? name.substring(separator + 1) : name;
    }

    private static float[] transform(String value, float unitScale) throws IOException {
        float[] out = identity();
        if (value == null || value.trim().length() == 0) return out;
        String[] parts = value.trim().split("\\s+");
        if (parts.length != 12) throw new IOException("3MF transform must contain 12 values");
        try {
            // 3MF stores the affine matrix as four columns of three values:
            // m00 m10 m20 m01 m11 m21 m02 m12 m22 m03 m13 m23.
            // Alloy keeps the same matrix in row-major 3x4 form.
            float[] source = new float[12];
            for (int i = 0; i < 12; i++) source[i] = Float.parseFloat(parts[i]);
            out[0] = source[0]; out[1] = source[3]; out[2] = source[6]; out[3] = source[9] * unitScale;
            out[4] = source[1]; out[5] = source[4]; out[6] = source[7]; out[7] = source[10] * unitScale;
            out[8] = source[2]; out[9] = source[5]; out[10] = source[8]; out[11] = source[11] * unitScale;
        } catch (NumberFormatException error) {
            throw new IOException("3MF transform contains a non-numeric value", error);
        }
        for (float valuePart : out) if (!finite(valuePart)) throw new IOException("3MF transform contains a non-finite value");
        return out;
    }

    private static float[] identity() {
        return new float[]{1f, 0f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 0f, 1f, 0f};
    }

    private static float[] multiply(float[] a, float[] b) {
        return new float[]{
                a[0] * b[0] + a[1] * b[4] + a[2] * b[8],
                a[0] * b[1] + a[1] * b[5] + a[2] * b[9],
                a[0] * b[2] + a[1] * b[6] + a[2] * b[10],
                a[0] * b[3] + a[1] * b[7] + a[2] * b[11] + a[3],
                a[4] * b[0] + a[5] * b[4] + a[6] * b[8],
                a[4] * b[1] + a[5] * b[5] + a[6] * b[9],
                a[4] * b[2] + a[5] * b[6] + a[6] * b[10],
                a[4] * b[3] + a[5] * b[7] + a[6] * b[11] + a[7],
                a[8] * b[0] + a[9] * b[4] + a[10] * b[8],
                a[8] * b[1] + a[9] * b[5] + a[10] * b[9],
                a[8] * b[2] + a[9] * b[6] + a[10] * b[10],
                a[8] * b[3] + a[9] * b[7] + a[10] * b[11] + a[11]
        };
    }

    private static void appendObject(String path, int id, float[] parent, Package3mf contents,
                                     Floats vertices, Ints triangles, ArrayList<Part> parts,
                                     String called, Set<String> stack) throws IOException {
        RawObject object = contents.objects(path).get(id);
        if (object == null) throw new IOException("3MF references missing object " + id);
        if (!stack.add(path + "#" + id)) throw new IOException("3MF component graph contains a cycle at object " + id);
        if (vertices.size() / 3 > MAX_VERTICES - object.vertices.size() / 3)
            throw new IOException("3MF exceeds the supported combined vertex count");
        if (triangles.size() > MAX_TRIANGLES * 3 - object.triangles.size())
            throw new IOException("3MF exceeds the supported combined triangle count");
        if (!object.printed) {
            String own = named(contents, path, object);
            contents.leftOut.add((own == null ? "A part" : own) + " (not a printable part)");
            stack.remove(path + "#" + id);
            return;
        }
        int base = vertices.size() / 3;
        for (int i = 0; i < object.vertices.size(); i += 3) {
            float x = object.vertices.get(i), y = object.vertices.get(i + 1), z = object.vertices.get(i + 2);
            vertices.add(parent[0] * x + parent[1] * y + parent[2] * z + parent[3]);
            vertices.add(parent[4] * x + parent[5] * y + parent[6] * z + parent[7]);
            vertices.add(parent[8] * x + parent[9] * y + parent[10] * z + parent[11]);
        }
        for (String kind : object.painted) contents.painted.add(kind + (called == null ? "" : " on “" + called + "”"));
        Map<Integer, String> helpers = path.equals(contents.root) ? contents.helpers.get(id) : null;
        int pieces = object.triangles.isEmpty() ? 0 : 1, piece = pieces;
        for (ComponentRef component : object.components) if (helpers == null || !helpers.containsKey(component.objectId)) pieces++;
        if (!object.triangles.isEmpty()) {
            String label = called == null ? "Part " + (parts.size() + 1) : called;
            ArrayList<VolumeRange> ranges = path.equals(contents.root) ? contents.volumeRanges.get(id) : null;
            if (ranges == null || ranges.isEmpty()) {
                addTriangles(object, 0, object.triangles.size() / 3, parent, base, label, triangles, parts);
            } else {
                int triangleCount = object.triangles.size() / 3;
                int previousLast = -1;
                for (int index = 0; index < ranges.size(); index++) {
                    VolumeRange range = ranges.get(index);
                    if (range.firstTriangleId < 0 || range.lastTriangleId >= triangleCount
                            || range.firstTriangleId <= previousLast)
                        throw new IOException("3MF model config volume range does not match object " + id);
                    String volumeName = range.name == null || range.name.length() == 0 ? "Part " + (index + 1) : range.name;
                    // Triangles that no volume claims are still part of the object.
                    if (range.firstTriangleId > previousLast + 1)
                        addTriangles(object, previousLast + 1, range.firstTriangleId, parent, base, label, triangles, parts);
                    if (range.helper != null) contents.leftOut.add(volumeName + " (" + range.helper + ")");
                    else addTriangles(object, range.firstTriangleId, range.lastTriangleId + 1, parent, base, ranges.size() == 1 || volumeName.equals(label) ? label : label + " · " + volumeName, triangles, parts);
                    previousLast = range.lastTriangleId;
                }
                if (previousLast + 1 < triangleCount)
                    addTriangles(object, previousLast + 1, triangleCount, parent, base, label, triangles, parts);
            }
        }
        for (ComponentRef component : object.components) {
            String helper = helpers == null ? null : helpers.get(component.objectId);
            if (helper != null) { contents.leftOut.add(helper); continue; }
            piece++;
            String own = path.equals(contents.root) ? contents.names.get(id + "/" + component.objectId) : null;
            if (own == null) own = named(contents, component.path, contents.objects(component.path).get(component.objectId));
            // An object of one piece is that piece, and a piece that is called like its object needs no second name.
            String all = called == null ? own : pieces == 1 || called.equals(own) ? called : called + " · " + (own == null ? "Part " + piece : own);
            appendObject(component.path, component.objectId, multiply(parent, component.transform), contents, vertices, triangles, parts, all, stack);
        }
        stack.remove(path + "#" + id);
    }

    /** What somebody called an object, or null when it only has a number. */
    private static String named(Package3mf contents, String path, RawObject object) {
        return object == null ? null : object.name != null ? object.name : path.equals(contents.root) ? contents.names.get("" + object.id) : null;
    }

    /** Two parts of one name get a number, so that what is said of them can be followed. */
    private static void tellApart(Part[] parts) {
        Set<String> used = new HashSet<>();
        for (Part part : parts) used.add(part.name);
        if (used.size() == parts.length) return;
        Map<String, Integer> numbers = new HashMap<>();
        for (int index = 0; index < parts.length; index++) {
            Part part = parts[index];
            int number = numbers.merge(part.name, 1, Integer::sum);
            if (number == 1) continue;
            while (!used.add(part.name + " " + number)) number++;
            numbers.put(part.name, number);
            parts[index] = new Part(part.name + " " + number, part.triangleStart, part.triangleCount);
        }
    }

    /** What a program painted on single triangles, by the name of the attribute; null for one that is no paint. */
    private static String paintKind(String attribute) {
        if (attribute == null) return null;
        if (attribute.endsWith("paint_supports") || attribute.endsWith("custom_supports")) return "painted supports";
        if (attribute.endsWith("paint_seam") || attribute.endsWith("custom_seam")) return "a painted seam";
        if (attribute.endsWith("paint_color") || attribute.endsWith("mmu_segmentation")) return "painted colours";
        if (attribute.endsWith("paint_fuzzy_skin") || attribute.endsWith("fuzzy_skin")) return "painted fuzzy skin";
        return null;
    }

    private static void addTriangles(RawObject object, int from, int to, float[] placed, int base, String label,
                                     Ints triangles, ArrayList<Part> parts) throws IOException {
        // A mirrored copy turns inside out unless its corners go the other way round.
        boolean mirrored = placed[0] * (placed[5] * placed[10] - placed[6] * placed[9]) - placed[1] * (placed[4] * placed[10] - placed[6] * placed[8])
                + placed[2] * (placed[4] * placed[9] - placed[5] * placed[8]) < 0f;
        int start = triangles.size() / 3;
        for (int corner = from * 3; corner < to * 3; corner++) {
            int index = object.triangles.get(mirrored && corner % 3 != 0 ? corner + (corner % 3 == 1 ? 1 : -1) : corner);
            if (index < 0 || index * 3 + 2 >= object.vertices.size())
                throw new IOException("3MF object " + object.id + " contains an invalid triangle index");
            triangles.add(base + index);
        }
        parts.add(new Part(label, start, to - from));
    }

    private static final class RawObject {
        final int id;
        /** What the model file itself calls it, or null. */
        String name;
        boolean printed = true;
        final Floats vertices = new Floats();
        final Ints triangles = new Ints();
        final ArrayList<ComponentRef> components = new ArrayList<>();
        /** The kinds of paint on its triangles. */
        final ArrayList<String> painted = new ArrayList<>(0);

        RawObject(int id) { this.id = id; }
    }

    private static final class ComponentRef {
        final String path;
        final int objectId;
        final float[] transform;
        ComponentRef(String path, int objectId, float[] transform) { this.path = path; this.objectId = objectId; this.transform = transform; }
    }

    private static final class BuildItem {
        final String path;
        final int objectId;
        final float[] transform;
        final boolean printable;
        BuildItem(String path, int objectId, float[] transform, boolean printable) {
            this.path = path; this.objectId = objectId; this.transform = transform; this.printable = printable;
        }
    }

    private static final class VolumeRange {
        final int firstTriangleId;
        final int lastTriangleId;
        String name;
        /** What it is for when it is not printed. */
        String helper;

        VolumeRange(int firstTriangleId, int lastTriangleId) {
            this.firstTriangleId = firstTriangleId;
            this.lastTriangleId = lastTriangleId;
        }
    }

    private static float unitScale(String unit) throws IOException {
        if (unit == null || unit.length() == 0 || "millimeter".equalsIgnoreCase(unit)) return 1f;
        if ("micron".equalsIgnoreCase(unit)) return 0.001f;
        if ("centimeter".equalsIgnoreCase(unit)) return 10f;
        if ("meter".equalsIgnoreCase(unit)) return 1000f;
        if ("inch".equalsIgnoreCase(unit)) return 25.4f;
        if ("foot".equalsIgnoreCase(unit)) return 304.8f;
        throw new IOException("Unsupported 3MF unit: " + unit);
    }

    private static boolean safeZipEntryName(String name) {
        if (name == null || name.length() == 0 || name.length() > 512
                || name.startsWith("/") || name.indexOf('\\') >= 0)
            return false;
        if (hasControlCharacter(name)) return false;
        String[] components = name.split("/", -1);
        for (String component : components) if (component.length() == 0 || ".".equals(component) || "..".equals(component)) return false;
        return true;
    }

    private static boolean hasControlCharacter(String value) {
        for (int index = 0; index < value.length(); index++) {
            char character = value.charAt(index);
            if (character < 0x20 || character == 0x7f) return true;
        }
        return false;
    }

    private static byte[] readEntryBytes(InputStream input, int limit) throws IOException {
        ByteArrayOutputStream output = new ByteArrayOutputStream(Math.min(limit, 32 * 1024));
        byte[] buffer = new byte[32 * 1024];
        int read;
        while ((read = input.read(buffer)) != -1) {
            if (output.size() > limit - read) throw new IOException("3MF metadata exceeds its size limit");
            output.write(buffer, 0, read);
        }
        return output.toByteArray();
    }

    private static boolean finite(float value) {
        return !Float.isNaN(value) && !Float.isInfinite(value);
    }

    private static final class CountingInputStream extends java.io.FilterInputStream {
        private final long limit;
        private final long[] total;
        private long count;

        CountingInputStream(InputStream input, long limit, long[] total) {
            super(input);
            this.limit = limit;
            this.total = total;
        }

        @Override public int read() throws IOException {
            int value = super.read();
            if (value != -1) check(1);
            return value;
        }

        @Override public int read(byte[] buffer, int offset, int length) throws IOException {
            int read = super.read(buffer, offset, length);
            if (read > 0) check(read);
            return read;
        }

        @Override public long skip(long length) throws IOException {
            long skipped = super.skip(length);
            if (skipped > 0) check(skipped);
            return skipped;
        }

        private void check(long read) throws IOException {
            count += read;
            total[0] += read;
            if (count > limit) throw new IOException("3MF model entry exceeds the 128 MB limit");
            if (total[0] > MAX_INPUT_BYTES) throw new IOException("3MF decompressed model data exceeds the 256 MB limit");
        }
    }

    /** Nine numbers for each triangle, kept in their order; without part ranges it is one part. */
    static MeshModel separateTriangles(String name, float[] vertices, ArrayList<Part> partRanges) throws IOException {
        if (vertices.length == 0 || vertices.length % 9 != 0) throw new IOException("Mesh contains incomplete geometry");
        for (float value : vertices) if (!finite(value)) throw new IOException("Mesh contains a non-finite coordinate");
        int[] triangles = new int[vertices.length / 3];
        for (int index = 0; index < triangles.length; index++) triangles[index] = index;
        if (partRanges.isEmpty()) partRanges.add(new Part(name, 0, triangles.length / 3));
        Part[] parts = partRanges.toArray(new Part[0]);
        requireRanges(parts, triangles.length / 3);
        return new MeshModel(vertices, triangles, name, parts, null);
    }

    private static void requireRanges(Part[] parts, int triangles) throws IOException {
        for (Part part : parts) {
            if (part.triangleStart < 0 || part.triangleCount <= 0 || part.triangleStart > triangles - part.triangleCount)
                throw new IOException("Mesh contains an invalid part range");
        }
    }

    private static MeshModel create(String name, ArrayList<Float> vs, ArrayList<Integer> ts) throws IOException {
        ArrayList<Part> parts = new ArrayList<>();
        parts.add(new Part(name, 0, ts.size() / 3));
        return create(name, vs, ts, parts);
    }

    /**
     * Package-private construction boundary for Alloy's bounded parametric
     * workbench. Generated geometry still goes through the same validation as
     * imported files; callers cannot bypass index, finite-coordinate or part
     * range checks by using this helper.
     */
    static MeshModel generated(String name, ArrayList<Float> vs, ArrayList<Integer> ts,
                               ArrayList<Part> partRanges) throws IOException {
        return create(name, vs, ts, partRanges);
    }

    /** The same from arrays, which it takes over. */
    static MeshModel generated(String name, float[] vertices, int[] triangles, ArrayList<Part> partRanges) throws IOException {
        return create(name, vertices, triangles, partRanges, null);
    }

    /** Package-private visual import boundary for a precomputed normal stream. */
    static MeshModel generated(String name, ArrayList<Float> vs, ArrayList<Integer> ts,
                               ArrayList<Part> partRanges, float[] displayNormals) throws IOException {
        return create(name, vs, ts, partRanges, displayNormals);
    }

    private static MeshModel create(String name, ArrayList<Float> vs, ArrayList<Integer> ts,
                                    ArrayList<Part> partRanges) throws IOException {
        return create(name, vs, ts, partRanges, null);
    }

    private static MeshModel create(String name, ArrayList<Float> vs, ArrayList<Integer> ts,
                                    ArrayList<Part> partRanges, float[] displayNormals) throws IOException {
        float[] vertices = new float[vs.size()];
        int[] triangles = new int[ts.size()];
        for (int i = 0; i < vertices.length; i++) vertices[i] = vs.get(i);
        for (int i = 0; i < triangles.length; i++) triangles[i] = ts.get(i);
        return create(name, vertices, triangles, partRanges, displayNormals);
    }

    /** Takes the arrays over; the caller does not change them afterwards. */
    private static MeshModel create(String name, float[] vertices, int[] triangles,
                                    ArrayList<Part> partRanges, float[] displayNormals) throws IOException {
        if (vertices.length == 0 || vertices.length % 3 != 0 || triangles.length == 0 || triangles.length % 3 != 0)
            throw new IOException("Mesh contains incomplete geometry");
        if (vertices.length / 3 > MAX_VERTICES) throw new IOException("Mesh exceeds the supported vertex count");
        for (int triangle : triangles)
            if (triangle < 0 || triangle * 3 + 2 >= vertices.length)
                throw new IOException("Mesh contains an invalid triangle index");
        for (float vertex : vertices) {
            if (Float.isNaN(vertex) || Float.isInfinite(vertex)) throw new IOException("Mesh contains a non-finite coordinate");
        }
        if (displayNormals != null && displayNormals.length != vertices.length)
            throw new IOException("Mesh display normals do not match the vertex count");
        if (displayNormals != null) {
            for (float normal : displayNormals) {
                if (Float.isNaN(normal) || Float.isInfinite(normal))
                    throw new IOException("Mesh contains a non-finite display normal");
            }
        }
        if (partRanges == null || partRanges.isEmpty()) {
            partRanges = new ArrayList<>();
            partRanges.add(new Part(name, 0, triangles.length / 3));
        }
        Part[] parts = partRanges.toArray(new Part[0]);
        requireRanges(parts, triangles.length / 3);
        // A point that no triangle uses is not part of the model: it may lie anywhere, and the size and the lowest point go by all of them.
        int[] places = placesOfUsedPoints(vertices.length / 3, triangles);
        if (places != null) {
            triangles = triangles.clone();
            for (int corner = 0; corner < triangles.length; corner++) triangles[corner] = places[triangles[corner]];
            vertices = onlyUsed(vertices, places);
            if (displayNormals != null) displayNormals = onlyUsed(displayNormals, places);
        }
        return new MeshModel(vertices, triangles, name, parts, displayNormals);
    }

    /** Where each point goes once those that no triangle uses are gone, -1 for these; null when all are used. */
    private static int[] placesOfUsedPoints(int points, int[] triangles) {
        boolean[] used = new boolean[points];
        int count = 0;
        for (int point : triangles) if (!used[point]) { used[point] = true; count++; }
        if (count == points) return null;
        int[] places = new int[points];
        int next = 0;
        for (int point = 0; point < points; point++) places[point] = used[point] ? next++ : -1;
        return places;
    }

    private static float[] onlyUsed(float[] values, int[] places) {
        int count = 0;
        for (int place : places) if (place >= 0) count++;
        float[] kept = new float[count * 3];
        for (int point = 0; point < places.length; point++) if (places[point] >= 0) System.arraycopy(values, point * 3, kept, places[point] * 3, 3);
        return kept;
    }

    /** The same triangles and parts with their corners somewhere else. */
    MeshModel moved(String name, float[] corners) throws IOException {
        return create(name, corners, triangles, new ArrayList<>(Arrays.asList(parts)), null);
    }

    private static void dropToBed(float[] corners) {
        float lowest = Float.POSITIVE_INFINITY;
        for (int index = 2; index < corners.length; index += 3) lowest = Math.min(lowest, corners[index]);
        for (int index = 2; index < corners.length; index += 3) corners[index] -= lowest;
    }

    /** Lists of numbers without an object for each: a model can have millions. */
    private static final class Floats {
        private float[] values = new float[1_024];
        private int size;
        void add(float value) { if (size == values.length) values = Arrays.copyOf(values, size * 2); values[size++] = value; }
        float get(int index) { return values[index]; }
        int size() { return size; }
        float[] toArray() { return size == values.length ? values : Arrays.copyOf(values, size); }
    }

    private static final class Ints {
        private int[] values = new int[1_024];
        private int size;
        void add(int value) { if (size == values.length) values = Arrays.copyOf(values, size * 2); values[size++] = value; }
        int get(int index) { return values[index]; }
        int size() { return size; }
        boolean isEmpty() { return size == 0; }
        int[] toArray() { return size == values.length ? values : Arrays.copyOf(values, size); }
    }

    /** Return a scaled and oriented copy with its lowest point on the bed. */
    public MeshModel transformed(String name, float scale, float rotationDegrees) throws IOException {
        return transformed(name, scale, rotationDegrees, 0f, 0f);
    }

    /** Apply bounded X/Y tilt followed by Z rotation around the model centre. */
    public MeshModel transformed(String name, float scale, float rotationDegrees,
                                 float tiltXDegrees, float tiltYDegrees) throws IOException {
        if (!finite(scale) || scale < MIN_MODEL_SCALE || scale > MAX_MODEL_SCALE)
            throw new IOException("Model scale is invalid");
        if (!finite(rotationDegrees) || !finite(tiltXDegrees) || !finite(tiltYDegrees)
                || Math.abs(tiltXDegrees) > 360f || Math.abs(tiltYDegrees) > 360f)
            throw new IOException("Model orientation is invalid");
        float centerX = (minX + maxX) / 2f, centerY = (minY + maxY) / 2f, centerZ = (minZ + maxZ) / 2f;
        double xRadians = Math.toRadians(tiltXDegrees), yRadians = Math.toRadians(tiltYDegrees), zRadians = Math.toRadians(rotationDegrees);
        float cosX = (float) Math.cos(xRadians), sinX = (float) Math.sin(xRadians);
        float cosY = (float) Math.cos(yRadians), sinY = (float) Math.sin(yRadians);
        float cosZ = (float) Math.cos(zRadians), sinZ = (float) Math.sin(zRadians);
        float[] transformed = new float[vertices.length];
        for (int i = 0; i < vertices.length; i += 3) {
            float x = (vertices[i] - centerX) * scale;
            float y = (vertices[i + 1] - centerY) * scale;
            float z = (vertices[i + 2] - centerZ) * scale;
            float yX = y * cosX - z * sinX;
            float zX = y * sinX + z * cosX;
            float xY = x * cosY + zX * sinY;
            float zY = -x * sinY + zX * cosY;
            float xZ = xY * cosZ - yX * sinZ;
            float yZ = xY * sinZ + yX * cosZ;
            transformed[i] = centerX + xZ;
            transformed[i + 1] = centerY + yZ;
            transformed[i + 2] = zY;
        }
        dropToBed(transformed);
        MeshModel result = moved(name, transformed);
        // Neither size nor turn changed, so what is known about the surface still holds and is not worked out again.
        if (scale == 1f && rotationDegrees == 0f && tiltXDegrees == 0f && tiltYDegrees == 0f) result.cachedGeometryReport = cachedGeometryReport;
        return result;
    }

    /** Apply an independent X/Y rotation and scale to one logical part. */
    public MeshModel transformedPart(String name, int partIndex, float scale, float rotationDegrees,
                                     float offsetX, float offsetY) throws IOException {
        return transformedPart(name, partIndex, scale, rotationDegrees, 0f, 0f, offsetX, offsetY);
    }

    /** Apply independent X/Y tilt, Z rotation, scale and XY placement to one logical part. */
    public MeshModel transformedPart(String name, int partIndex, float scale, float rotationDegrees,
                                     float tiltXDegrees, float tiltYDegrees,
                                     float offsetX, float offsetY) throws IOException {
        PartBounds own = partBounds(partIndex);
        return transformedPart(name, partIndex, new float[]{(own.minX + own.maxX) / 2f, (own.minY + own.maxY) / 2f, (own.minZ + own.maxZ) / 2f},
                scale, rotationDegrees, tiltXDegrees, tiltYDegrees, offsetX, offsetY);
    }

    /** The same around a point of choice: { x, y, z }. */
    MeshModel transformedPart(String name, int partIndex, float[] centre, float scale, float rotationDegrees,
                              float tiltXDegrees, float tiltYDegrees, float offsetX, float offsetY) throws IOException {
        if (partIndex < 0 || partIndex >= parts.length) throw new IOException("Part index is invalid");
        if (!finite(scale) || scale <= 0f || scale > 10f) throw new IOException("Part scale is invalid");
        if (!finite(rotationDegrees) || !finite(tiltXDegrees) || !finite(tiltYDegrees)
                || Math.abs(tiltXDegrees) > 360f || Math.abs(tiltYDegrees) > 360f
                || !finite(offsetX) || !finite(offsetY))
            throw new IOException("Part transform is invalid");
        Part part = parts[partIndex];
        // Duplicate vertices shared with another part before editing indices;
        // a part transform must never move a neighboring logical part.
        int vertexCount = vertices.length / 3, from = part.triangleStart * 3, to = from + part.triangleCount * 3;
        boolean[] selected = new boolean[vertexCount], shared = new boolean[vertexCount];
        for (int corner = from; corner < to; corner++) selected[triangles[corner]] = true;
        int copies = 0;
        for (int corner = 0; corner < triangles.length; corner++) {
            int vertex = triangles[corner];
            if (corner >= from && corner < to || !selected[vertex] || shared[vertex]) continue;
            shared[vertex] = true;
            copies++;
        }
        float[] transformed = Arrays.copyOf(vertices, vertices.length + copies * 3);
        int[] indices = triangles;
        int[] remapped = null;
        if (copies > 0) {
            indices = triangles.clone();
            remapped = new int[vertexCount];
            int next = vertexCount;
            for (int vertex = 0; vertex < vertexCount; vertex++) remapped[vertex] = shared[vertex] ? next++ : vertex;
            for (int corner = from; corner < to; corner++) indices[corner] = remapped[triangles[corner]];
        }

        double xRadians = Math.toRadians(tiltXDegrees), yRadians = Math.toRadians(tiltYDegrees), zRadians = Math.toRadians(rotationDegrees);
        float cosX = (float) Math.cos(xRadians), sinX = (float) Math.sin(xRadians);
        float cosY = (float) Math.cos(yRadians), sinY = (float) Math.sin(yRadians);
        float cos = (float) Math.cos(zRadians), sin = (float) Math.sin(zRadians);
        float centerX = centre[0], centerY = centre[1], centerZ = centre[2];
        for (int vertex = 0; vertex < vertexCount; vertex++) {
            if (!selected[vertex]) continue;
            int targetVertex = remapped == null ? vertex : remapped[vertex];
            int sourceOffset = vertex * 3;
            int targetOffset = targetVertex * 3;
            float x = (vertices[sourceOffset] - centerX) * scale;
            float y = (vertices[sourceOffset + 1] - centerY) * scale;
            float z = (vertices[sourceOffset + 2] - centerZ) * scale;
            float yX = y * cosX - z * sinX;
            float zX = y * sinX + z * cosX;
            float xY = x * cosY + zX * sinY;
            float zY = -x * sinY + zX * cosY;
            transformed[targetOffset] = centerX + xY * cos - yX * sin + offsetX;
            transformed[targetOffset + 1] = centerY + xY * sin + yX * cos + offsetY;
            transformed[targetOffset + 2] = centerZ + zY;
        }
        return create(name, transformed, indices, new ArrayList<>(Arrays.asList(parts)), null);
    }

    /** Return a copy translated vertically so its lowest vertex rests on Z=0. */
    public MeshModel leveledOnBed(String name) throws IOException {
        if (!finite(minZ)) throw new IOException("Model has no finite height");
        float[] leveled = vertices.clone();
        dropToBed(leveled);
        return moved(name, leveled);
    }

    /**
     * Turns the model onto the largest flat face that it can stand on without falling over, and puts that face on the bed. A flat side
     * made of many triangles counts as one face, and so do several feet that touch the bed together. This is a preparation aid, not an
     * orientation optimizer: supports and material stay with the normal review.
     */
    public MeshModel layFlat(String name) throws IOException {
        double[] down = RestingFace.find(vertices, triangles);
        if (down == null) throw new IOException("Model contains no usable face to lay flat");
        double nx = down[0], ny = down[1], nz = down[2];
        // Rodrigues rotation from the selected normal to the downward bed normal.
        double kx = -ny, ky = nx, sine = Math.hypot(kx, ky), cosine = -nz;
        if (sine > 1.0e-10d) { kx /= sine; ky /= sine; }
        else { kx = 1d; ky = 0d; sine = 0d; cosine = nz > 0d ? -1d : 1d; }
        float centerX = (minX + maxX) / 2f, centerY = (minY + maxY) / 2f, centerZ = (minZ + maxZ) / 2f;
        float[] rotated = new float[vertices.length];
        for (int index = 0; index < vertices.length; index += 3) {
            double px = vertices[index] - centerX, py = vertices[index + 1] - centerY, pz = vertices[index + 2] - centerZ;
            double dot = (kx * px + ky * py) * (1d - cosine);
            rotated[index] = (float) (centerX + px * cosine + ky * pz * sine + kx * dot);
            rotated[index + 1] = (float) (centerY + py * cosine - kx * pz * sine + ky * dot);
            rotated[index + 2] = (float) (pz * cosine + (kx * py - ky * px) * sine);
        }
        dropToBed(rotated);
        return moved(name, rotated);
    }

    /**
     * Choose the best of a bounded set of axis-aligned print orientations.
     * This evaluates the six principal-axis poses plus XY quarter-turns,
     * preferring lower print height and then a larger bed footprint.
     */
    public MeshModel autoOrient(String name) throws IOException {
        if (vertices.length == 0 || triangles.length < 3)
            throw new IOException("Model has no printable geometry");
        float[][] candidates = new float[][]{
                {0f, 0f, 0f}, {0f, 90f, 0f}, {0f, -90f, 0f},
                {90f, 0f, 0f}, {-90f, 0f, 0f}, {0f, 0f, 90f},
                {0f, 0f, 180f}, {0f, 0f, 270f}
        };
        MeshModel best = null;
        for (float[] pose : candidates) {
            MeshModel candidate = transformed(name, 1f, pose[2], pose[0], pose[1]);
            if (best == null || betterAutoOrientation(candidate, best)) best = candidate;
        }
        return best;
    }

    private static boolean betterAutoOrientation(MeshModel candidate, MeshModel current) {
        final float epsilon = 0.0001f;
        float candidateHeight = candidate.maxZ - candidate.minZ;
        float currentHeight = current.maxZ - current.minZ;
        if (candidateHeight < currentHeight - epsilon) return true;
        if (candidateHeight > currentHeight + epsilon) return false;
        float candidateFootprint = (candidate.maxX - candidate.minX)
                * (candidate.maxY - candidate.minY);
        float currentFootprint = (current.maxX - current.minX)
                * (current.maxY - current.minY);
        return candidateFootprint > currentFootprint + epsilon;
    }

    /** The same direction as an angle that can be saved: less than a full turn either way. */
    static float withinOneTurn(float degrees) { return degrees % 360f; }

    public static final class PartTransform {
        public final float scale;
        public final float rotationDegrees;
        public final float tiltXDegrees;
        public final float tiltYDegrees;
        public final float offsetX;
        public final float offsetY;

        public PartTransform(float scale, float rotationDegrees, float offsetX, float offsetY) {
            this(scale, rotationDegrees, 0f, 0f, offsetX, offsetY);
        }

        public PartTransform(float scale, float rotationDegrees, float tiltXDegrees, float tiltYDegrees,
                             float offsetX, float offsetY) {
            this.scale = scale;
            this.rotationDegrees = rotationDegrees;
            this.tiltXDegrees = tiltXDegrees;
            this.tiltYDegrees = tiltYDegrees;
            this.offsetX = offsetX;
            this.offsetY = offsetY;
        }

        public static PartTransform identity() { return new PartTransform(1f, 0f, 0f, 0f); }

        boolean sameAs(PartTransform other) {
            return scale == other.scale && rotationDegrees == other.rotationDegrees && tiltXDegrees == other.tiltXDegrees
                    && tiltYDegrees == other.tiltYDegrees && offsetX == other.offsetX && offsetY == other.offsetY;
        }
    }

    /** Return the axis-aligned dimensions of one logical assembly part. */
    public PartBounds partBounds(int partIndex) {
        if (parts == null || partIndex < 0 || partIndex >= parts.length)
            throw new IllegalArgumentException("Part index is invalid");
        Part part = parts[partIndex];
        float x0 = Float.POSITIVE_INFINITY, x1 = Float.NEGATIVE_INFINITY;
        float y0 = Float.POSITIVE_INFINITY, y1 = Float.NEGATIVE_INFINITY;
        float z0 = Float.POSITIVE_INFINITY, z1 = Float.NEGATIVE_INFINITY;
        for (int triangle = part.triangleStart; triangle < part.triangleStart + part.triangleCount; triangle++) {
            int offset = triangle * 3;
            for (int corner = 0; corner < 3; corner++) {
                int vertex = triangles[offset + corner] * 3;
                x0 = Math.min(x0, vertices[vertex]); x1 = Math.max(x1, vertices[vertex]);
                y0 = Math.min(y0, vertices[vertex + 1]); y1 = Math.max(y1, vertices[vertex + 1]);
                z0 = Math.min(z0, vertices[vertex + 2]); z1 = Math.max(z1, vertices[vertex + 2]);
            }
        }
        return new PartBounds(x0, x1, y0, y1, z0, z1, part.triangleCount);
    }

    /**
     * Compute bounded mesh-health information lazily for the inspector. Large
     * community meshes still receive a finite-facet check, while edge topology
     * is intentionally skipped when the map would be too expensive on a phone.
     */
    public GeometryReport geometryReport() {
        GeometryReport existing = cachedGeometryReport;
        if (existing != null) return existing;
        int triangleCount = triangles.length / 3;
        int degenerate = 0;
        for (int triangle = 0; triangle < triangleCount; triangle++) {
            int offset = triangle * 3;
            int a = triangles[offset] * 3, b = triangles[offset + 1] * 3, c = triangles[offset + 2] * 3;
            if (triangles[offset] == triangles[offset + 1] || triangles[offset] == triangles[offset + 2]
                    || triangles[offset + 1] == triangles[offset + 2] || zeroArea(a, b, c)) degenerate++;
        }
        if (triangleCount > 100_000) {
            GeometryReport report = new GeometryReport(triangleCount, degenerate, -1, -1, false);
            cachedGeometryReport = report;
            return report;
        }
        HashMap<VertexKey, Integer> vertexIds = new HashMap<>();
        HashMap<Long, Integer> edgeCounts = new HashMap<>();
        int nextVertexId = 0;
        for (int triangle = 0; triangle < triangleCount; triangle++) {
            int offset = triangle * 3;
            int[] ids = new int[3];
            for (int corner = 0; corner < 3; corner++) {
                int vertex = triangles[offset + corner] * 3;
                VertexKey key = new VertexKey(vertices[vertex], vertices[vertex + 1], vertices[vertex + 2]);
                Integer id = vertexIds.get(key);
                if (id == null) {
                    id = nextVertexId++;
                    vertexIds.put(key, id);
                }
                ids[corner] = id;
            }
            addEdge(edgeCounts, ids[0], ids[1]);
            addEdge(edgeCounts, ids[1], ids[2]);
            addEdge(edgeCounts, ids[2], ids[0]);
        }
        int boundary = 0, nonManifold = 0;
        for (Integer count : edgeCounts.values()) {
            if (count == 1) boundary++;
            else if (count > 2) nonManifold++;
        }
        GeometryReport report = new GeometryReport(triangleCount, degenerate, boundary, nonManifold, true);
        cachedGeometryReport = report;
        return report;
    }

    /**
     * Return a cleaned copy suitable for another inspection or slice attempt.
     *
     * This is deliberately conservative: it removes only facets that are
     * provably degenerate or duplicated, welds vertices within a very small
     * tolerance, closes only bounded planar convex boundary loops, and fixes
     * winding for closed connected components. Ambiguous/non-planar/open
     * boundary topology is left untouched and remains visible to the caller.
     */
    public RepairResult repair(String name) throws IOException {
        float same = sameCorner(vertices);
        if (same <= 0f) return repair(name, SAME_CORNER_MM);
        // Joining corners that are further apart closes wide seams, and eats small triangles that were right: no wider than it takes.
        RepairResult best = null;
        for (float apart : new float[]{same * 0.1f, same * 0.3f, same}) {
            RepairResult next = repair(name, apart);
            if (best == null || next.mesh.geometryReport().openOrDouble() < best.mesh.geometryReport().openOrDouble()) best = next;
            if (!best.mesh.geometryReport().topologyChecked || best.mesh.geometryReport().openOrDouble() == 0) break;
        }
        return best;
    }

    /** How close two corners are that were meant as one: SAME_CORNER_MM, and less in a small model, whose file may be in metres or inches. */
    private static float sameCorner(float[] vertices) {
        float size = 0f;
        for (int axis = 0; axis < 3; axis++) {
            float low = Float.POSITIVE_INFINITY, high = Float.NEGATIVE_INFINITY;
            for (int at = axis; at < vertices.length; at += 3) { low = Math.min(low, vertices[at]); high = Math.max(high, vertices[at]); }
            size = Math.max(size, high - low);
        }
        return finite(size) ? Math.min(SAME_CORNER_MM, size * 0.000025f) : 0f;
    }

    /** Apply bounded near-duplicate welding with a caller-selected tolerance. */
    public RepairResult repair(String name, float epsilonMm) throws IOException {
        if (!finite(epsilonMm) || epsilonMm <= 0f || epsilonMm > 0.1f)
            throw new IOException("Mesh repair tolerance is invalid");
        int sourceTriangleCount = triangles.length / 3;
        if (sourceTriangleCount == 0) throw new IOException("There are no triangles to repair");

        ArrayList<Float> repairedVertices = new ArrayList<>();
        ArrayList<Integer> repairedTriangles = new ArrayList<>();
        ArrayList<Part> repairedParts = new ArrayList<>();
        int[] bodies = PartBodies.of(this);
        int removedDegenerate = 0;
        int removedDuplicate = 0;
        int weldedVertices = 0;
        int filledPlanarHoles = 0;
        int flippedTriangles = 0;

        for (int index = 0; index < parts.length; index++) {
            Part part = parts[index];
            int triangleStart = repairedTriangles.size() / 3;
            HashMap<RepairVertexKey, ArrayList<Integer>> buckets = new HashMap<>();
            HashMap<Integer, Integer> remapped = new HashMap<>();
            HashSet<RepairTriangleKey> seenTriangles = new HashSet<>();

            for (int triangle = part.triangleStart;
                 triangle < part.triangleStart + part.triangleCount; triangle++) {
                int offset = triangle * 3;
                int originalA = triangles[offset];
                int originalB = triangles[offset + 1];
                int originalC = triangles[offset + 2];
                if (originalA == originalB || originalA == originalC || originalB == originalC
                        || zeroAreaByVertexIndex(vertices, originalA, originalB, originalC)) {
                    removedDegenerate++;
                    continue;
                }
                int a = repairVertexFromSource(originalA, epsilonMm, buckets, remapped, repairedVertices, vertices);
                int b = repairVertexFromSource(originalB, epsilonMm, buckets, remapped, repairedVertices, vertices);
                int c = repairVertexFromSource(originalC, epsilonMm, buckets, remapped, repairedVertices, vertices);
                if (a == b || a == c || b == c || zeroArea(repairedVertices, a, b, c)) {
                    removedDegenerate++;
                    continue;
                }
                if (!seenTriangles.add(new RepairTriangleKey(a, b, c))) {
                    removedDuplicate++;
                    continue;
                }
                repairedTriangles.add(a);
                repairedTriangles.add(b);
                repairedTriangles.add(c);
            }

            int own = repairedTriangles.size() / 3 - triangleStart;
            if (own == 0) continue;
            for (Map.Entry<Integer, Integer> corner : remapped.entrySet())
                for (int axis = 0; axis < 3; axis++) if (vertices[corner.getKey() * 3 + axis] != repairedVertices.get(corner.getValue() * 3 + axis)) { weldedVertices++; break; }
            // Where a solid goes on as another part, its piece is meant to be open.
            if (PartBodies.pieces(bodies, index) == 1)
                filledPlanarHoles += fillPlanarConvexBoundaryLoops(repairedVertices, repairedTriangles, triangleStart, own, epsilonMm);
            int count = repairedTriangles.size() / 3 - triangleStart;
            repairedParts.add(new Part(part.name, triangleStart, count));
            flippedTriangles += normalizeClosedWinding(repairedVertices, repairedTriangles, triangleStart, count, own);
        }
        if (repairedTriangles.isEmpty()) throw new IOException("Nothing would be left after the repair");
        if (repairedParts.size() != parts.length)
            throw new IOException("Nothing would be left of one part after the repair");

        MeshModel repaired = create(name, repairedVertices, repairedTriangles, repairedParts);
        RepairReport report = new RepairReport(sourceTriangleCount, repairedTriangles.size() / 3,
                removedDegenerate, removedDuplicate, weldedVertices, flippedTriangles,
                filledPlanarHoles, epsilonMm);
        return new RepairResult(repaired, report);
    }

    /**
     * Close only simple convex planar loops, and say how many there were. This
     * intentionally does not try to infer arbitrary CAD topology: a loop must
     * have two boundary neighbors at every vertex, be planar within the repair
     * tolerance, and be convex in its dominant plane projection.
     */
    private static int fillPlanarConvexBoundaryLoops(ArrayList<Float> vertices,
                                                            ArrayList<Integer> triangles,
                                                            int triangleStart,
                                                            int triangleCount,
                                                            float epsilonMm) {
        if (triangleCount < 4) return 0;
        HashMap<Long, ArrayList<RepairEdge>> edges = new HashMap<>();
        HashMap<Integer, ArrayList<Integer>> neighbors = new HashMap<>();
        for (int local = 0; local < triangleCount; local++) {
            int offset = (triangleStart + local) * 3;
            addRepairEdge(edges, local, triangles.get(offset), triangles.get(offset + 1));
            addRepairEdge(edges, local, triangles.get(offset + 1), triangles.get(offset + 2));
            addRepairEdge(edges, local, triangles.get(offset + 2), triangles.get(offset));
        }
        for (ArrayList<RepairEdge> uses : edges.values()) {
            if (uses.size() != 1) continue;
            RepairEdge edge = uses.get(0);
            addNeighbor(neighbors, edge.from, edge.to);
            addNeighbor(neighbors, edge.to, edge.from);
        }
        HashSet<Long> visited = new HashSet<>();
        DisjointSet joined = null;
        int holes = 0;
        for (ArrayList<RepairEdge> uses : edges.values()) {
            if (uses.size() != 1) continue;
            RepairEdge seed = uses.get(0);
            long seedKey = edgeKey(seed.from, seed.to);
            if (visited.contains(seedKey)) continue;
            ArrayList<Integer> loop = boundaryLoop(seed.from, seed.to, neighbors, visited);
            if (loop == null || loop.size() < 3 || loop.size() > 128
                    || !isConvexPlanarLoop(loop, vertices, epsilonMm)) continue;
            if (joined == null) {
                joined = new DisjointSet(vertices.size() / 3);
                for (int corner = triangleStart * 3; corner < (triangleStart + triangleCount) * 3; corner++) joined.union(triangles.get(corner), triangles.get(corner - corner % 3));
            }
            // A flat sheet has an edge, not a hole: a second face on it would hold nothing.
            if (isFlat(loop, vertices, triangles, triangleStart, triangleCount, joined, epsilonMm)) continue;
            int center = vertices.size() / 3;
            float cx = 0f, cy = 0f, cz = 0f;
            for (int vertex : loop) {
                int offset = vertex * 3;
                cx += vertices.get(offset); cy += vertices.get(offset + 1); cz += vertices.get(offset + 2);
            }
            float inverse = 1f / loop.size();
            vertices.add(cx * inverse); vertices.add(cy * inverse); vertices.add(cz * inverse);
            int before = triangles.size();
            for (int index = 0; index < loop.size(); index++) {
                // The loop runs the way the faces beside it do, and a face shares each edge the other way round.
                int b = loop.get(index), a = loop.get((index + 1) % loop.size());
                if (!zeroArea(vertices, a, b, center)) {
                    triangles.add(a); triangles.add(b); triangles.add(center);
                }
            }
            int appended = (triangles.size() - before) / 3;
            if (appended == loop.size()) {
                holes++;
            } else {
                while (triangles.size() > before) triangles.remove(triangles.size() - 1);
                vertices.subList(vertices.size() - 3, vertices.size()).clear();
            }
        }
        return holes;
    }

    /** Whether everything that hangs together with a loop lies in its plane. */
    private static boolean isFlat(ArrayList<Integer> loop, ArrayList<Float> vertices, ArrayList<Integer> triangles, int triangleStart, int triangleCount,
                                  DisjointSet joined, float epsilonMm) {
        float[] plane = plane(loop, vertices);
        int body = joined.find(loop.get(0));
        for (int corner = triangleStart * 3; corner < (triangleStart + triangleCount) * 3; corner++) {
            int vertex = triangles.get(corner);
            if (joined.find(vertex) == body && offPlane(plane, vertices, vertex) > flatness(epsilonMm)) return false;
        }
        return true;
    }

    /** How far the corners of a flat loop may lie off its plane. */
    private static float flatness(float epsilonMm) { return epsilonMm * 10f; }

    private static float offPlane(float[] plane, ArrayList<Float> vertices, int vertex) {
        return Math.abs((vertices.get(vertex * 3) - plane[3]) * plane[0] + (vertices.get(vertex * 3 + 1) - plane[4]) * plane[1] + (vertices.get(vertex * 3 + 2) - plane[5]) * plane[2]);
    }

    /** The direction a loop faces, from the largest triangle at its first corner, and that corner; null when the loop has no area. */
    private static float[] plane(ArrayList<Integer> loop, ArrayList<Float> vertices) {
        int first = loop.get(0) * 3;
        float nx = 0f, ny = 0f, nz = 0f, most = 0f;
        for (int index = 1; index + 1 < loop.size(); index++) {
            int b = loop.get(index) * 3, c = loop.get(index + 1) * 3;
            float ux = vertices.get(b) - vertices.get(first), uy = vertices.get(b + 1) - vertices.get(first + 1), uz = vertices.get(b + 2) - vertices.get(first + 2);
            float vx = vertices.get(c) - vertices.get(first), vy = vertices.get(c + 1) - vertices.get(first + 1), vz = vertices.get(c + 2) - vertices.get(first + 2);
            float x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, size = (float) Math.sqrt(x * x + y * y + z * z);
            if (size > most) { most = size; nx = x; ny = y; nz = z; }
        }
        if (!finite(most) || most <= 0f) return null;
        return new float[]{nx / most, ny / most, nz / most, vertices.get(first), vertices.get(first + 1), vertices.get(first + 2)};
    }

    private static void addNeighbor(HashMap<Integer, ArrayList<Integer>> neighbors, int from, int to) {
        ArrayList<Integer> values = neighbors.get(from);
        if (values == null) { values = new ArrayList<>(); neighbors.put(from, values); }
        if (!values.contains(to)) values.add(to);
    }

    private static ArrayList<Integer> boundaryLoop(int start, int next,
                                                    HashMap<Integer, ArrayList<Integer>> neighbors,
                                                    HashSet<Long> visited) {
        ArrayList<Integer> loop = new ArrayList<>();
        int previous = start, current = next;
        loop.add(start);
        for (int step = 0; step < 130; step++) {
            long key = edgeKey(previous, current);
            if (!visited.add(key)) return current == start ? loop : null;
            if (current == start) return loop;
            if (loop.contains(current)) return null;
            loop.add(current);
            ArrayList<Integer> options = neighbors.get(current);
            if (options == null || options.size() != 2) return null;
            int candidate = options.get(0) == previous ? options.get(1) : options.get(0);
            previous = current;
            current = candidate;
        }
        return null;
    }

    private static boolean isConvexPlanarLoop(ArrayList<Integer> loop, ArrayList<Float> vertices,
                                              float epsilonMm) {
        float[] plane = plane(loop, vertices);
        if (plane == null) return false;
        for (int vertex : loop) if (offPlane(plane, vertices, vertex) > flatness(epsilonMm)) return false;
        float nx = plane[0], ny = plane[1], nz = plane[2];
        int axis = Math.abs(nx) >= Math.abs(ny) && Math.abs(nx) >= Math.abs(nz) ? 0
                : (Math.abs(ny) >= Math.abs(nz) ? 1 : 2);
        int sign = 0;
        for (int index = 0; index < loop.size(); index++) {
            int a = loop.get(index) * 3, b = loop.get((index + 1) % loop.size()) * 3,
                    c = loop.get((index + 2) % loop.size()) * 3;
            float ax, ay, bx, by;
            if (axis == 0) { ax = vertices.get(a + 1); ay = vertices.get(a + 2); bx = vertices.get(b + 1); by = vertices.get(b + 2); }
            else if (axis == 1) { ax = vertices.get(a); ay = vertices.get(a + 2); bx = vertices.get(b); by = vertices.get(b + 2); }
            else { ax = vertices.get(a); ay = vertices.get(a + 1); bx = vertices.get(b); by = vertices.get(b + 1); }
            float cx, cy;
            if (axis == 0) { cx = vertices.get(c + 1); cy = vertices.get(c + 2); }
            else if (axis == 1) { cx = vertices.get(c); cy = vertices.get(c + 2); }
            else { cx = vertices.get(c); cy = vertices.get(c + 1); }
            float cross = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
            // A corner in the middle of a straight side turns nowhere.
            if (Math.abs(cross) <= (Math.hypot(bx - ax, by - ay) * Math.hypot(cx - bx, cy - by)) * 0.0001d) continue;
            int current = cross > 0f ? 1 : -1;
            if (sign == 0) sign = current;
            else if (sign != current) return false;
        }
        return sign != 0;
    }

    private static int repairVertexFromSource(int originalIndex, float epsilonMm,
                                              HashMap<RepairVertexKey, ArrayList<Integer>> buckets,
                                              HashMap<Integer, Integer> remapped,
                                              ArrayList<Float> output, float[] source) {
        Integer cached = remapped.get(originalIndex);
        if (cached != null) return cached;
        int offset = originalIndex * 3;
        float x = source[offset], y = source[offset + 1], z = source[offset + 2];
        float epsilonSquared = epsilonMm * epsilonMm;
        // A cell is twice as wide as the distance, so what is near lies in this one or in the one beside it that is nearer.
        for (int beside = 0; beside < 8; beside++) {
            ArrayList<Integer> candidates = buckets.get(new RepairVertexKey(x, y, z, epsilonMm, beside));
            if (candidates != null) for (int candidate : candidates) {
                int candidateOffset = candidate * 3;
                float dx = output.get(candidateOffset) - x;
                float dy = output.get(candidateOffset + 1) - y;
                float dz = output.get(candidateOffset + 2) - z;
                if (dx * dx + dy * dy + dz * dz <= epsilonSquared) {
                    remapped.put(originalIndex, candidate);
                    return candidate;
                }
            }
        }
        int next = output.size() / 3;
        output.add(x); output.add(y); output.add(z);
        buckets.computeIfAbsent(new RepairVertexKey(x, y, z, epsilonMm, 0), ignored -> new ArrayList<>()).add(next);
        remapped.put(originalIndex, next);
        return next;
    }

    /**
     * No area to speak of, whatever unit the file is in: a millionth of what a triangle with sides this long can have. nx, ny, nz is the
     * product of the two sides.
     */
    private static boolean thin(float nx, float ny, float nz, float ux, float uy, float uz, float vx, float vy, float vz) {
        double longest = Math.max((double) ux * ux + (double) uy * uy + (double) uz * uz, (double) vx * vx + (double) vy * vy + (double) vz * vz);
        double wx = (double) ux - vx, wy = (double) uy - vy, wz = (double) uz - vz;
        longest = Math.max(longest, wx * wx + wy * wy + wz * wz);
        return (double) nx * nx + (double) ny * ny + (double) nz * nz <= longest * longest * 1e-12d;
    }

    private static boolean zeroAreaByVertexIndex(float[] coordinates, int first, int second, int third) {
        return zeroArea(coordinates, first * 3, second * 3, third * 3);
    }

    private static boolean zeroArea(float[] coordinates, int a, int b, int c) {
        float ux = coordinates[b] - coordinates[a], uy = coordinates[b + 1] - coordinates[a + 1], uz = coordinates[b + 2] - coordinates[a + 2];
        float vx = coordinates[c] - coordinates[a], vy = coordinates[c + 1] - coordinates[a + 1], vz = coordinates[c + 2] - coordinates[a + 2];
        float nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        return !finite(nx) || !finite(ny) || !finite(nz) || thin(nx, ny, nz, ux, uy, uz, vx, vy, vz);
    }

    private static boolean zeroArea(ArrayList<Float> coordinates, int first, int second, int third) {
        int a = first * 3, b = second * 3, c = third * 3;
        float ux = coordinates.get(b) - coordinates.get(a);
        float uy = coordinates.get(b + 1) - coordinates.get(a + 1);
        float uz = coordinates.get(b + 2) - coordinates.get(a + 2);
        float vx = coordinates.get(c) - coordinates.get(a);
        float vy = coordinates.get(c + 1) - coordinates.get(a + 1);
        float vz = coordinates.get(c + 2) - coordinates.get(a + 2);
        float nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        return !finite(nx) || !finite(ny) || !finite(nz) || thin(nx, ny, nz, ux, uy, uz, vx, vy, vz);
    }

    /** @param own how many of the triangles the part had: what was added to it is turned as well, and not counted */
    private static int normalizeClosedWinding(ArrayList<Float> vertices, ArrayList<Integer> triangles,
                                              int triangleStart, int triangleCount, int own) {
        if (triangleCount < 2) return 0;
        HashMap<Long, ArrayList<RepairEdge>> edges = new HashMap<>();
        for (int local = 0; local < triangleCount; local++) {
            int offset = (triangleStart + local) * 3;
            addRepairEdge(edges, local, triangles.get(offset), triangles.get(offset + 1));
            addRepairEdge(edges, local, triangles.get(offset + 1), triangles.get(offset + 2));
            addRepairEdge(edges, local, triangles.get(offset + 2), triangles.get(offset));
        }
        boolean[] visited = new boolean[triangleCount];
        boolean[] flip = new boolean[triangleCount];
        ArrayList<ArrayList<Integer>> components = new ArrayList<>();
        int flipped = 0;
        for (int root = 0; root < triangleCount; root++) {
            if (visited[root]) continue;
            ArrayDeque<Integer> pending = new ArrayDeque<>();
            ArrayList<Integer> component = new ArrayList<>();
            visited[root] = true;
            pending.add(root);
            while (!pending.isEmpty()) {
                int local = pending.removeFirst();
                component.add(local);
                int offset = (triangleStart + local) * 3;
                int[] original = new int[]{triangles.get(offset), triangles.get(offset + 1), triangles.get(offset + 2)};
                for (int edgeIndex = 0; edgeIndex < 3; edgeIndex++) {
                    int from = original[edgeIndex];
                    int to = original[(edgeIndex + 1) % 3];
                    if (flip[local]) {
                        int swap = from; from = to; to = swap;
                    }
                    ArrayList<RepairEdge> uses = edges.get(edgeKey(from, to));
                    if (uses == null || uses.size() != 2) continue;
                    for (RepairEdge use : uses) {
                        if (use.triangle == local) continue;
                        boolean shouldFlip = use.from == from && use.to == to;
                        if (!visited[use.triangle]) {
                            visited[use.triangle] = true;
                            flip[use.triangle] = shouldFlip;
                            pending.add(use.triangle);
                        }
                    }
                }
            }

            int componentConsistencyFlips = 0;
            for (int local : component) {
                if (!flip[local]) continue;
                int offset = (triangleStart + local) * 3;
                int swap = triangles.get(offset + 1);
                triangles.set(offset + 1, triangles.get(offset + 2));
                triangles.set(offset + 2, swap);
                if (local < own) componentConsistencyFlips++;
            }
            flipped += componentConsistencyFlips;

            components.add(component);
        }
        return flipped + faceOutwards(vertices, triangles, triangleStart, components, own);
    }

    /** Turns closed shells so that they face away from the solid: outwards, or inwards for the hollow in another shell. */
    private static int faceOutwards(ArrayList<Float> vertices, ArrayList<Integer> triangles, int triangleStart,
                                    ArrayList<ArrayList<Integer>> components, int own) {
        float[] corners = new float[vertices.size()];
        for (int index = 0; index < corners.length; index++) corners[index] = vertices.get(index);
        int[] faces = new int[triangles.size()];
        for (int index = 0; index < faces.length; index++) faces[index] = triangles.get(index);
        int[][] shells = new int[components.size()][];
        for (int shell = 0; shell < shells.length; shell++) {
            ArrayList<Integer> component = components.get(shell);
            shells[shell] = new int[component.size()];
            for (int index = 0; index < component.size(); index++) shells[shell][index] = triangleStart + component.get(index);
        }
        ShellNesting nesting = new ShellNesting(corners, faces, shells);
        int flipped = 0;
        for (int shell = 0; shell < shells.length; shell++) {
            if (!nesting.isClosed(shell) || nesting.insideOut(shell) == nesting.isVoid(shell)) continue;
            for (int triangle : shells[shell]) {
                int offset = triangle * 3;
                int swap = triangles.get(offset + 1);
                triangles.set(offset + 1, triangles.get(offset + 2));
                triangles.set(offset + 2, swap);
                if (triangle < triangleStart + own) flipped++;
            }
        }
        return flipped;
    }

    private static void addRepairEdge(HashMap<Long, ArrayList<RepairEdge>> edges,
                                      int triangle, int from, int to) {
        if (from == to) return;
        long key = edgeKey(from, to);
        ArrayList<RepairEdge> uses = edges.get(key);
        if (uses == null) {
            uses = new ArrayList<>();
            edges.put(key, uses);
        }
        uses.add(new RepairEdge(triangle, from, to));
    }

    private static long edgeKey(int first, int second) {
        int low = Math.min(first, second), high = Math.max(first, second);
        return ((long) low << 32) | (high & 0xffffffffL);
    }

    private static final class RepairEdge {
        final int triangle;
        final int from;
        final int to;

        RepairEdge(int triangle, int from, int to) {
            this.triangle = triangle;
            this.from = from;
            this.to = to;
        }
    }

    private static final class RepairVertexKey {
        final long x, y, z;

        /** @param beside which of the eight cells nearest to the spot; 0 is the one it lies in */
        RepairVertexKey(float x, float y, float z, float epsilon, int beside) {
            this.x = cell(x, epsilon, beside & 1);
            this.y = cell(y, epsilon, beside & 2);
            this.z = cell(z, epsilon, beside & 4);
        }

        private static long cell(float value, float epsilon, int beside) {
            double at = value / (2d * epsilon);
            long cell = (long) Math.floor(at);
            return beside == 0 ? cell : at - cell < 0.5d ? cell - 1 : cell + 1;
        }

        @Override public boolean equals(Object other) {
            if (!(other instanceof RepairVertexKey)) return false;
            RepairVertexKey key = (RepairVertexKey) other;
            return x == key.x && y == key.y && z == key.z;
        }

        @Override public int hashCode() {
            long value = x * 31L + y * 17L + z;
            return (int) (value ^ (value >>> 32));
        }
    }

    private static final class RepairTriangleKey {
        final int a, b, c;

        RepairTriangleKey(int first, int second, int third) {
            int low = Math.min(first, Math.min(second, third));
            int high = Math.max(first, Math.max(second, third));
            int middle = first + second + third - low - high;
            a = low; b = middle; c = high;
        }

        @Override public boolean equals(Object other) {
            if (!(other instanceof RepairTriangleKey)) return false;
            RepairTriangleKey key = (RepairTriangleKey) other;
            return a == key.a && b == key.b && c == key.c;
        }

        @Override public int hashCode() { return (a * 31 + b) * 31 + c; }
    }

    public static final class RepairResult {
        public final MeshModel mesh;
        public final RepairReport report;

        RepairResult(MeshModel mesh, RepairReport report) {
            this.mesh = mesh;
            this.report = report;
        }
    }

    public static final class RepairReport {
        public final int sourceTriangleCount;
        public final int outputTriangleCount;
        public final int removedDegenerateTriangles;
        public final int removedDuplicateTriangles;
        public final int weldedVertices;
        public final int flippedTriangles;
        public final int filledPlanarHoles;
        public final float epsilonMm;

        RepairReport(int sourceTriangleCount, int outputTriangleCount,
                     int removedDegenerateTriangles, int removedDuplicateTriangles,
                     int weldedVertices, int flippedTriangles, int filledPlanarHoles,
                     float epsilonMm) {
            this.sourceTriangleCount = sourceTriangleCount;
            this.outputTriangleCount = outputTriangleCount;
            this.removedDegenerateTriangles = removedDegenerateTriangles;
            this.removedDuplicateTriangles = removedDuplicateTriangles;
            this.weldedVertices = weldedVertices;
            this.flippedTriangles = flippedTriangles;
            this.filledPlanarHoles = filledPlanarHoles;
            this.epsilonMm = epsilonMm;
        }

        public boolean changed() {
            return removedDegenerateTriangles > 0 || removedDuplicateTriangles > 0
                    || weldedVertices > 0 || flippedTriangles > 0 || filledPlanarHoles > 0;
        }

        /** Whether something was wrong. Joining corners that were a hair apart is only a repair where it closed something. */
        boolean repaired(GeometryReport before, GeometryReport after) {
            return removedDegenerateTriangles > 0 || removedDuplicateTriangles > 0 || flippedTriangles > 0 || filledPlanarHoles > 0
                    || before.hasFaults() && (after.boundaryEdges != before.boundaryEdges || after.nonManifoldEdges != before.nonManifoldEdges);
        }

        static final String NOTHING = "Nothing to repair";
        private static final String ELSEWHERE = " Repair the model in your CAD program.";

        /** What was done, and what is still wrong with the model after it. */
        String said(GeometryReport before, GeometryReport after) {
            boolean repaired = repaired(before, after);
            if (after.isWatertight() || !after.topologyChecked) return repaired ? summary() : NOTHING;
            ArrayList<String> left = new ArrayList<>();
            if (after.boundaryEdges > 0) left.add(counted(after.boundaryEdges, "open edge"));
            if (after.nonManifoldEdges > 0) left.add(counted(after.nonManifoldEdges, "edge") + " where more than two surfaces meet");
            if (left.isEmpty()) return repaired ? summary() : NOTHING;
            boolean one = after.boundaryEdges + after.nonManifoldEdges == 1;
            return repaired ? summary() + ". " + join(left, " and ") + (one ? " is" : " are") + " left, which Alloy cannot close." + ELSEWHERE
                    : "Alloy cannot close the " + join(left, " and the ") + "." + ELSEWHERE;
        }

        public String summary() {
            if (!changed()) return NOTHING;
            ArrayList<String> changes = new ArrayList<>();
            if (removedDegenerateTriangles > 0) changes.add(counted(removedDegenerateTriangles, "empty triangle") + " removed");
            if (removedDuplicateTriangles > 0) changes.add(counted(removedDuplicateTriangles, "double triangle") + " removed");
            if (flippedTriangles > 0) changes.add(counted(flippedTriangles, "triangle") + " turned the right way");
            if (filledPlanarHoles > 0) changes.add(counted(filledPlanarHoles, "hole") + " closed");
            if (changes.isEmpty()) changes.add(counted(weldedVertices, "loose corner") + " joined");
            return "Repaired: " + join(changes, ", ");
        }

        private static String counted(int count, String one) { return count + " " + one + (count == 1 ? "" : "s"); }

        private static String join(ArrayList<String> values, String separator) {
            StringBuilder output = new StringBuilder();
            for (String value : values) {
                if (output.length() > 0) output.append(separator);
                output.append(value);
            }
            return output.toString();
        }
    }

    private boolean zeroArea(int a, int b, int c) {
        float ux = vertices[b] - vertices[a], uy = vertices[b + 1] - vertices[a + 1], uz = vertices[b + 2] - vertices[a + 2];
        float vx = vertices[c] - vertices[a], vy = vertices[c + 1] - vertices[a + 1], vz = vertices[c + 2] - vertices[a + 2];
        float nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        return !finite(nx) || !finite(ny) || !finite(nz) || thin(nx, ny, nz, ux, uy, uz, vx, vy, vz);
    }

    private static void addEdge(HashMap<Long, Integer> edgeCounts, int first, int second) {
        if (first == second) return;
        int low = Math.min(first, second), high = Math.max(first, second);
        long key = ((long) low << 32) | (high & 0xffffffffL);
        Integer count = edgeCounts.get(key);
        edgeCounts.put(key, count == null ? 1 : count + 1);
    }

    public static final class GeometryReport {
        /** Said on its own where nothing else is wrong. */
        static final String NOT_CHECKED = "This model is too detailed to check for holes.";
        public final int triangleCount;
        public final int degenerateTriangles;
        public final int boundaryEdges;
        public final int nonManifoldEdges;
        public final boolean topologyChecked;

        GeometryReport(int triangleCount, int degenerateTriangles, int boundaryEdges, int nonManifoldEdges, boolean topologyChecked) {
            this.triangleCount = triangleCount;
            this.degenerateTriangles = degenerateTriangles;
            this.boundaryEdges = boundaryEdges;
            this.nonManifoldEdges = nonManifoldEdges;
            this.topologyChecked = topologyChecked;
        }

        int openOrDouble() { return boundaryEdges + nonManifoldEdges; }

        /** Whether something was found, which is not the same as not having looked. */
        public boolean hasFaults() {
            return degenerateTriangles > 0 || topologyChecked && (boundaryEdges > 0 || nonManifoldEdges > 0);
        }

        private static String count(int number, String what) { return number + " " + what + (number == 1 ? "" : "s"); }

        public boolean isWatertight() {
            return topologyChecked && degenerateTriangles == 0 && boundaryEdges == 0 && nonManifoldEdges == 0;
        }

        public String summary() {
            if (isWatertight()) return "no holes";
            if (degenerateTriangles > 0) return count(degenerateTriangles, "triangle") + " without an area";
            if (!topologyChecked) return "too detailed to check for holes";
            if (nonManifoldEdges > 0) return count(nonManifoldEdges, "edge") + " where more than two surfaces meet";
            return count(boundaryEdges, "open edge");
        }
    }

    public static final class PartBounds {
        public final float minX, maxX, minY, maxY, minZ, maxZ;
        public final int triangleCount;

        PartBounds(float minX, float maxX, float minY, float maxY, float minZ, float maxZ, int triangleCount) {
            this.minX = minX; this.maxX = maxX;
            this.minY = minY; this.maxY = maxY;
            this.minZ = minZ; this.maxZ = maxZ;
            this.triangleCount = triangleCount;
        }

        public float width() { return maxX - minX; }
        public float depth() { return maxY - minY; }
        public float height() { return maxZ - minZ; }

        /**
         * Conservative 3D broad-phase collision test for preparation review.
         * This is intentionally an AABB test: a positive result is a warning
         * that needs inspection, never proof of a true solid intersection.
         */
        public boolean intersects(PartBounds other, float clearanceMm) {
            if (other == null || Float.isNaN(clearanceMm) || Float.isInfinite(clearanceMm)
                    || clearanceMm < 0f) return false;
            return overlap(minX, maxX, other.minX, other.maxX, clearanceMm)
                    && overlap(minY, maxY, other.minY, other.maxY, clearanceMm)
                    && overlap(minZ, maxZ, other.minZ, other.maxZ, clearanceMm);
        }

        private static boolean overlap(float leftMin, float leftMax,
                                       float rightMin, float rightMax, float clearanceMm) {
            return Math.min(leftMax, rightMax) - Math.max(leftMin, rightMin) > clearanceMm;
        }
    }

    public static final class Part {
        public final String name;
        public final int triangleStart;
        public final int triangleCount;

        Part(String name, int triangleStart, int triangleCount) {
            String trimmed = name == null || name.trim().length() == 0 ? "Part" : name.trim();
            this.name = trimmed.length() > 120 ? trimmed.substring(0, 117) + "..." : trimmed;
            this.triangleStart = triangleStart;
            this.triangleCount = triangleCount;
        }
    }

    /** The whole file, collected in pieces: one buffer that doubles would need up to three times its size at the end. */
    private static byte[] readAll(InputStream input) throws IOException {
        ArrayList<byte[]> pieces = new ArrayList<>();
        byte[] piece = new byte[1024 * 1024];
        int filled = 0, n;
        long total = 0;
        while ((n = input.read(piece, filled, piece.length - filled)) != -1) {
            total += n;
            filled += n;
            if (total > MAX_INPUT_BYTES) throw new IOException("Model file exceeds the 256 MB import limit");
            if (filled < piece.length) continue;
            pieces.add(piece);
            piece = new byte[1024 * 1024];
            filled = 0;
        }
        byte[] all = new byte[(int) total];
        int at = 0;
        for (int index = 0; index < pieces.size(); index++) {
            byte[] full = pieces.set(index, null);
            System.arraycopy(full, 0, all, at, full.length);
            at += full.length;
        }
        System.arraycopy(piece, 0, all, at, filled);
        return all;
    }
}
