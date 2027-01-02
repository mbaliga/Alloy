package com.mbaliga.alloy;

import android.content.ContentResolver;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;

/** Durable per-plate results for a foreground batch slice transaction. */
public final class BatchSliceResultStore {
    private static final String RESULTS = "results";
    private static final String MANIFEST = "manifest.json";
    private static final int MAX_MANIFEST_BYTES = 256 * 1024;

    private BatchSliceResultStore() { }

    /** Persist one already-staged plate before the service advances its checkpoint. */
    public static synchronized void record(File filesDir, File batchDir,
                                            BatchSliceJobController.PlateResult result) throws IOException {
        if (filesDir == null || batchDir == null || result == null || result.plate == null
                || result.slice == null || result.artifact == null)
            throw new IOException("Batch result inputs are invalid");
        if (PrinterTransport.isSymbolicLink(filesDir) || PrinterTransport.isSymbolicLink(batchDir)
                || !batchDir.isDirectory()) throw new IOException("Batch result directory is invalid");
        verifyArtifact(filesDir, result.artifact);
        File root = new File(batchDir, RESULTS);
        if (PrinterTransport.isSymbolicLink(root) || (!root.exists() && !root.mkdirs()) || !root.isDirectory())
            throw new IOException("Batch results directory is invalid");
        File plateDir = plateDirectory(root, result.plate.index);
        if (!plateDir.exists() && !plateDir.mkdirs()) throw new IOException("Could not create plate result directory");
        if (!plateDir.isDirectory()) throw new IOException("Plate result directory is invalid");
        SliceResultStore.write(plateDir, result.slice);

        HashMap<Integer, JSONObject> entries = readEntries(batchDir);
        try {
            entries.put(result.plate.index, encode(result));
        } catch (Exception error) {
            throw new IOException("Batch result manifest could not be encoded", error);
        }
        writeManifest(batchDir, entries);
    }

    /**
     * What a completed batch came to, after checking every plate against its files; partial results are never exposed. The plates are read
     * one after the other and only their numbers are kept.
     */
    public static BatchSliceJobController.BatchResult read(File filesDir, ContentResolver resolver,
                                                            BatchSliceRequestStore.Request request,
                                                            File batchDir) throws Exception {
        return read(filesDir, resolver, request, batchDir, (done, name) -> { });
    }

    /** @param before is told how many plates are done and which one comes next */
    static BatchSliceJobController.BatchResult read(File filesDir, ContentResolver resolver, BatchSliceRequestStore.Request request,
                                                    File batchDir, Slicer.ProgressListener before) throws Exception {
        ArrayList<Integer> all = new ArrayList<>();
        if (request != null) for (PlateStore.Plate plate : request.plates) if (plate != null) all.add(plate.index);
        return read(filesDir, resolver, request, batchDir, all, before);
    }

    /** As above for those plates of the batch that have not changed since. One whose files are gone is left out, and fails the whole only when it was the last. */
    static BatchSliceJobController.BatchResult readKept(File filesDir, ContentResolver resolver, BatchSliceRequestStore.Request request,
                                                        File batchDir, java.util.Collection<Integer> wanted) throws Exception {
        ArrayList<BatchSliceJobController.PlateResult> readable = new ArrayList<>();
        Exception last = null;
        for (int plate : wanted) {
            try { readable.addAll(read(filesDir, resolver, request, batchDir, java.util.Collections.singleton(plate), (done, name) -> { }).plates); }
            catch (java.util.concurrent.CancellationException stopped) { throw stopped; }
            catch (Exception unreadable) { last = unreadable; }
        }
        if (readable.isEmpty() && last != null) throw last;
        return new BatchSliceJobController.BatchResult(readable);
    }

    private static BatchSliceJobController.BatchResult read(File filesDir, ContentResolver resolver,
                                                            BatchSliceRequestStore.Request request,
                                                            File batchDir, java.util.Collection<Integer> wanted, Slicer.ProgressListener before) throws Exception {
        if (filesDir == null || resolver == null || request == null || batchDir == null
                || PrinterTransport.isSymbolicLink(batchDir) || !batchDir.isDirectory())
            throw new IOException("Batch result directory is invalid");
        HashMap<Integer, JSONObject> entries = readEntries(batchDir);
        if (entries.size() != request.plates.size()) throw new IOException("Batch result manifest is incomplete");
        HashSet<Integer> expected = new HashSet<>();
        ArrayList<BatchSliceJobController.PlateResult> results = new ArrayList<>();
        for (PlateStore.Plate plate : request.plates) {
            if (Thread.currentThread().isInterrupted()) throw new java.util.concurrent.CancellationException("Batch check cancelled");
            if (plate == null || !expected.add(plate.index)) throw new IOException("Batch request plates are invalid");
            if (!wanted.contains(plate.index)) continue;
            before.onProgress(results.size(), plate.name);
            results.add(numbers(filesDir, resolver, request, batchDir, entries, plate));
        }
        if (!expected.equals(entries.keySet())) throw new IOException("Batch result contains an unexpected plate");
        return new BatchSliceJobController.BatchResult(results);
    }

    /** A method of its own, so that nothing of one plate is still held while the next one is read. */
    private static BatchSliceJobController.PlateResult numbers(File filesDir, ContentResolver resolver, BatchSliceRequestStore.Request request,
                                                               File batchDir, HashMap<Integer, JSONObject> entries,
                                                               PlateStore.Plate plate) throws Exception {
        Slicer.Config recipe = request.recipes.config(plate.index);
        Slicer.validate(BatchSliceJobController.loadPlate(resolver, filesDir, plate, recipe), recipe);
        SliceRestore.Found found = read(filesDir, request, batchDir, entries, plate);
        return new BatchSliceJobController.PlateResult(plate, null, found.slice, found.artifact).madeFrom(recipe, request.identity(plate.index)).numbers();
    }

    /** The plates that have a result in this batch, each with the name of its file. */
    static java.util.Map<Integer, String> files(File batchDir) throws IOException {
        java.util.TreeMap<Integer, String> files = new java.util.TreeMap<>();
        for (java.util.Map.Entry<Integer, JSONObject> entry : readEntries(batchDir).entrySet()) files.put(entry.getKey(), entry.getValue().optString("artifact_name"));
        return files;
    }

    /** Brings the results along that an earlier batch has of plates which are the same in this one. One that cannot be read is left out, and so is sliced again. */
    static synchronized void takeOver(File filesDir, String from, String to) throws IOException {
        BatchSliceRequestStore.Request earlier = BatchSliceRequestStore.read(filesDir, from), request = BatchSliceRequestStore.read(filesDir, to);
        File there = BatchSliceRequestStore.jobDirectory(filesDir, from), here = BatchSliceRequestStore.jobDirectory(filesDir, to);
        HashMap<Integer, JSONObject> had = readEntries(there), have = readEntries(here);
        for (PlateStore.Plate plate : request.plates) {
            if (Thread.currentThread().isInterrupted()) throw new java.util.concurrent.CancellationException("Batch check cancelled");
            if (!had.containsKey(plate.index) || have.containsKey(plate.index) || !request.identity(plate.index).equals(earlier.identity(plate.index))) continue;
            try {
                read(filesDir, request, there, had, plate);
                copy(plateDirectory(new File(there, RESULTS), plate.index), plateDirectory(new File(here, RESULTS), plate.index));
                have.put(plate.index, had.get(plate.index));
            } catch (Exception unreadable) {
                // It is made again, as it would be without the earlier batch.
            }
        }
        if (!have.isEmpty()) writeManifest(here, have);
    }

    /**
     * Puts a plate that was sliced by itself beside what an earlier batch has of the others, as a batch of its own that is complete.
     * @param from the earlier batch, or null for none
     * @param to an id that nothing has yet
     * @param plate as it was sliced, with its recipe
     */
    static synchronized BatchSliceJobController.PlateResult join(File filesDir, ContentResolver resolver, String from, String to, PlateStore.Plate plate,
                                                                Slicer.Config recipe, SliceRestore.Found found) throws IOException {
        BatchSliceRequestStore.write(filesDir, resolver, to, new ArrayList<>(java.util.Collections.singletonList(plate)), recipe, plate.name);
        File here = BatchSliceRequestStore.jobDirectory(filesDir, to);
        BatchSliceJobController.PlateResult result = new BatchSliceJobController.PlateResult(plate, null, found.slice, found.artifact)
                .madeFrom(recipe, BatchSliceRequestStore.identity(plate, recipe));
        record(filesDir, here, result);
        if (from != null) try {
            File there = BatchSliceRequestStore.jobDirectory(filesDir, from);
            HashMap<Integer, JSONObject> had = readEntries(there), have = readEntries(here);
            for (int other : had.keySet()) {
                if (have.containsKey(other)) continue;
                copy(plateDirectory(new File(there, RESULTS), other), plateDirectory(new File(here, RESULTS), other));
                have.put(other, had.get(other));
            }
            BatchSliceRequestStore.addFrom(filesDir, from, to);
            writeManifest(here, have);
        } catch (IOException unreadable) {
            // What is left of the earlier batch is of no use, so this plate starts a new one.
            BatchSliceRequestStore.write(filesDir, resolver, to, new ArrayList<>(java.util.Collections.singletonList(plate)), recipe, plate.name);
        }
        return result.numbers();
    }

    private static void copy(File from, File to) throws IOException {
        File[] files = from.listFiles();
        if (files == null || !to.isDirectory() && !to.mkdirs()) throw new IOException("Could not copy a plate result");
        for (File file : files) {
            if (PrinterTransport.isSymbolicLink(file) || !file.isFile()) throw new IOException("Plate result directory is invalid");
            java.nio.file.Files.copy(file.toPath(), new File(to, file.getName()).toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        }
    }

    /** Everything of one plate, for the moment it is on screen; null when the batch has no such plate. */
    static SliceRestore.Found readPlate(File filesDir, BatchSliceRequestStore.Request request, File batchDir, int index) throws Exception {
        for (PlateStore.Plate plate : request.plates)
            if (plate.index == index) return read(filesDir, request, batchDir, readEntries(batchDir), plate);
        return null;
    }

    private static SliceRestore.Found read(File filesDir, BatchSliceRequestStore.Request request, File batchDir,
                                           HashMap<Integer, JSONObject> entries, PlateStore.Plate plate) throws Exception {
        JSONObject encoded = entries.get(plate.index);
        if (encoded == null) throw new IOException("Batch result is missing a plate");
        int index = encoded.getInt("index");
        if (index != plate.index || !plate.name.equals(encoded.getString("name")))
            throw new IOException("Batch result plate identity does not match its request");
        PrinterTransport.Artifact artifact = ArtifactStore.recover(filesDir, encoded.getString("artifact_name"), encoded.getLong("artifact_size"),
                encoded.getString("artifact_sha256"), request.recipes.config(index));
        Slicer.Result slice = SliceResultStore.read(plateDirectory(new File(batchDir, RESULTS), index), request.recipes.config(index));
        verifyMetrics(encoded, slice);
        return new SliceRestore.Found(slice, artifact);
    }

    private static HashMap<Integer, JSONObject> readEntries(File batchDir) throws IOException {
        File file = new File(batchDir, MANIFEST);
        if (PrinterTransport.isSymbolicLink(file) || !file.isFile() || file.length() <= 0L || file.length() > MAX_MANIFEST_BYTES)
            return new HashMap<>();
        try (FileInputStream input = new FileInputStream(file)) {
            byte[] bytes = new byte[(int) file.length()];
            int offset = 0, read;
            while (offset < bytes.length && (read = input.read(bytes, offset, bytes.length - offset)) != -1) offset += read;
            if (offset != bytes.length) throw new IOException("Batch result manifest is truncated");
            JSONObject root = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
            if (!"alloy-batch-result".equals(root.getString("format")) || root.getInt("version") != 1
                    || !batchDir.getName().equals(root.getString("job_id"))) throw new IOException("Batch result manifest identity is invalid");
            JSONArray values = root.getJSONArray("plates");
            if (values.length() > PlateStore.MAX_PLATES) throw new IOException("Batch result manifest is too large");
            HashMap<Integer, JSONObject> entries = new HashMap<>();
            for (int index = 0; index < values.length(); index++) {
                JSONObject value = values.getJSONObject(index);
                int plate = value.getInt("index");
                if (plate < 0 || plate >= PlateStore.MAX_PLATES || entries.put(plate, value) != null)
                    throw new IOException("Batch result manifest contains a duplicate plate");
            }
            return entries;
        } catch (IOException error) { throw error; }
        catch (Exception error) { throw new IOException("Batch result manifest is invalid", error); }
    }

    private static JSONObject encode(BatchSliceJobController.PlateResult result) throws Exception {
        PrinterTransport.Artifact artifact = result.artifact;
        return new JSONObject().put("index", result.plate.index).put("name", result.plate.name)
                .put("result_dir", "results/plate-" + String.format(Locale.US, "%02d", result.plate.index + 1))
                .put("artifact_name", artifact.displayName).put("artifact_size", artifact.sizeBytes)
                .put("artifact_sha256", artifact.sha256).put("layers", result.slice.layers.size())
                .put("filament_mm", result.slice.filamentMm).put("print_time_seconds", result.slice.printTimeSeconds)
                .put("print_time_source", result.slice.printTimeSource)
                .put("engine", result.slice.engineId).put("engine_verified", result.slice.engineVerified);
    }

    private static void verifyMetrics(JSONObject value, Slicer.Result slice) throws IOException, JSONException {
        if (value.getInt("layers") != slice.layers.size()
                || Math.abs((float) value.getDouble("filament_mm") - slice.filamentMm) > 0.01f
                || Math.abs((float) value.getDouble("print_time_seconds") - slice.printTimeSeconds) > 0.01f
                || !value.optString("print_time_source", slice.printTimeSource).equals(slice.printTimeSource)
                || !value.getString("engine").equals(slice.engineId)
                || value.getBoolean("engine_verified") != slice.engineVerified)
            throw new IOException("Batch result metrics do not match its durable slice");
    }

    private static void verifyArtifact(File filesDir, PrinterTransport.Artifact artifact) throws IOException {
        if (artifact.sourceFile == null || PrinterTransport.isSymbolicLink(artifact.sourceFile)
                || !artifact.sourceFile.isFile() || artifact.sourceFile.length() != artifact.sizeBytes
                || !ArtifactStore.sha256(artifact.sourceFile).equalsIgnoreCase(artifact.sha256))
            throw new IOException("A sliced file of this batch is no longer on this phone. Slice all plates again.");
        GcodePackageValidator.validate(artifact.sourceFile);
    }

    private static File plateDirectory(File root, int index) throws IOException {
        if (root == null || index < 0 || index >= PlateStore.MAX_PLATES) throw new IOException("Batch plate directory is invalid");
        File directory = new File(root, "plate-" + String.format(Locale.US, "%02d", index + 1));
        if (PrinterTransport.isSymbolicLink(directory)) throw new IOException("Batch plate directory must not be a symbolic link");
        return directory;
    }

    private static void writeManifest(File batchDir, HashMap<Integer, JSONObject> entries) throws IOException {
        JSONArray plates = new JSONArray();
        try {
            for (int index = 0; index < PlateStore.MAX_PLATES; index++) if (entries.containsKey(index)) plates.put(entries.get(index));
            JSONObject root = new JSONObject().put("format", "alloy-batch-result").put("version", 1)
                    .put("job_id", batchDir.getName()).put("plates", plates);
            byte[] bytes = root.toString().getBytes(StandardCharsets.UTF_8);
            if (bytes.length > MAX_MANIFEST_BYTES) throw new IOException("Batch result manifest is too large");
            File target = new File(batchDir, MANIFEST);
            File temporary = new File(batchDir, "." + MANIFEST + ".part");
            try (FileOutputStream output = new FileOutputStream(temporary)) { output.write(bytes); output.flush(); output.getFD().sync(); }
            try { java.nio.file.Files.move(temporary.toPath(), target.toPath(), java.nio.file.StandardCopyOption.ATOMIC_MOVE, java.nio.file.StandardCopyOption.REPLACE_EXISTING); }
            catch (java.nio.file.AtomicMoveNotSupportedException | java.nio.file.FileAlreadyExistsException unsupported) { java.nio.file.Files.move(temporary.toPath(), target.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING); }
            if (PrinterTransport.isSymbolicLink(target) || !target.isFile() || target.length() != bytes.length)
                throw new IOException("Batch result manifest write could not be verified");
        } catch (IOException error) { throw error; }
        catch (Exception error) { throw new IOException("Batch result manifest could not be written", error); }
    }
}
