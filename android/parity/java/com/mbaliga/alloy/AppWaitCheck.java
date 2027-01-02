package com.mbaliga.alloy;

import android.content.ContentResolver;
import android.net.Uri;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.concurrent.Callable;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Places that take their time or never answer, on a desktop Java; test_app_files.py runs these one by one. */
public final class AppWaitCheck {
    private static File folder;

    public static void main(String[] args) throws Exception {
        folder = new File(args[1]);
        AppFilesCheck.folder = folder;
        AppWaitCheck.class.getDeclaredMethod(args[0]).invoke(null);
        System.out.println("ok");
        System.exit(0);
    }

    private static void require(boolean condition, String message) { AppFilesCheck.require(condition, message); }

    /** A cloud drive that gives the start of a file and then nothing, whatever asks it to stop. */
    private static final class Stalled extends ContentResolver {
        final CountDownLatch reached = new CountDownLatch(1), open = new CountDownLatch(1);
        final boolean atTheStart;
        Stalled(boolean atTheStart) { this.atTheStart = atTheStart; }

        private void stall() {
            reached.countDown();
            for (;;) try { open.await(); return; } catch (InterruptedException ignored) { /* it does not listen */ }
        }

        @Override public InputStream openInputStream(Uri uri) {
            if (atTheStart) stall();
            return new InputStream() {
                private int given;
                @Override public int read() { if (given++ < 100) return 'a'; stall(); return -1; }
                @Override public int read(byte[] target, int offset, int length) { target[offset] = (byte) read(); return 1; }
            };
        }

        @Override public OutputStream openOutputStream(Uri uri, String mode) throws java.io.FileNotFoundException {
            if (atTheStart) stall();
            OutputStream file = super.openOutputStream(uri, mode);
            return new OutputStream() {
                @Override public void write(int value) throws IOException { stall(); file.write(value); }
                @Override public void write(byte[] data, int offset, int length) throws IOException { stall(); file.write(data, offset, length); }
                @Override public void close() throws IOException { file.close(); }
            };
        }
    }

    /** What a job on a thread of its own came to. */
    private static final class Job {
        final Thread thread;
        volatile Throwable failure;
        volatile boolean ended;
        Job(Callable<?> work) {
            thread = new Thread(() -> { try { work.call(); } catch (Throwable error) { failure = error; } ended = true; });
            thread.setDaemon(true);
            thread.start();
        }
        Job soon(String what) throws Exception { thread.join(10_000L); require(ended, what); return this; }
    }

    static void aStalledDriveHoldsNothingElseUp() throws Exception {
        File local = new File(folder, "box.stl");
        Files.write(local.toPath(), ModelWorkbench.toBinaryStl(AppFilesCheck.box20()));
        for (boolean atTheStart : new boolean[]{true, false}) {
            Stalled drive = new Stalled(atTheStart);
            Job slow = new Job(() -> ModelStore.materialize(folder, drive, Uri.parse("content://drive/model"), "model.stl"));
            require(drive.reached.await(10, TimeUnit.SECONDS), "the drive is asked");
            new Job(() -> { ModelStore.prune(folder, new ArrayList<>()); return null; }).soon("clearing the cache waits for the drive");
            Job other = new Job(() -> ModelStore.materialize(folder, new ContentResolver(), Uri.fromFile(local), "box.stl")).soon("another model waits for the drive");
            require(other.failure == null, "another model: " + other.failure);
            require(!slow.ended, "the slow one still waits");
            slow.thread.interrupt();
            slow.soon("cancelling waits for the drive");
            require(slow.failure instanceof CancellationException, "cancelled: " + slow.failure);
            for (File left : new File(folder, "models").listFiles()) require(!left.getName().endsWith(".part"), "half a file stays: " + left.getName());
            drive.open.countDown();
        }
    }

    static void aModelOnItsWayInIsNotClearedAway() throws Exception {
        CountDownLatch halfway = new CountDownLatch(1), go = new CountDownLatch(1);
        byte[] box = ModelWorkbench.toBinaryStl(AppFilesCheck.box20());
        ContentResolver drive = new ContentResolver() {
            @Override public InputStream openInputStream(Uri uri) {
                return new java.io.SequenceInputStream(new ByteArrayInputStream(box, 0, 200), new InputStream() {
                    private final InputStream rest = new ByteArrayInputStream(box, 200, box.length - 200);
                    @Override public int read() throws IOException {
                        halfway.countDown();
                        try { go.await(); } catch (InterruptedException stopped) { throw new IOException(stopped); }
                        return rest.read();
                    }
                });
            }
        };
        Job slow = new Job(() -> ModelStore.materialize(folder, drive, Uri.parse("content://drive/model"), "model.stl"));
        require(halfway.await(10, TimeUnit.SECONDS), "halfway");
        ModelStore.prune(folder, new ArrayList<>());
        go.countDown();
        require(slow.soon("the model arrives").failure == null, "it arrives whole: " + slow.failure);
    }

    static void whatFitsIsTheNewest() throws Exception {
        ArrayList<ModelStore.Materialized> all = new ArrayList<>();
        for (int index = 0; index <= ModelStore.MAX_MODELS; index++) {
            ModelStore.Materialized made = ModelStore.materializeGenerated(folder, ("solid " + index + "\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 "
                    + index + "\nendloop\nendfacet\nendsolid\n").getBytes("UTF-8"));
            require(made.file.setLastModified(1_000_000_000L + index * 10_000L), "dated");
            all.add(made);
        }
        ModelStore.prune(folder, new ArrayList<>());
        require(!all.get(0).file.exists(), "the oldest goes");
        require(all.get(ModelStore.MAX_MODELS).file.exists(), "the one that was just made stays");
    }

    static void theWholeFileArrivesAsItIs() throws Exception {
        byte[] data = new byte[3_000_000];
        new java.util.Random(4).nextBytes(data);
        ContentResolver drive = new ContentResolver() {
            @Override public InputStream openInputStream(Uri uri) { return new ByteArrayInputStream(data); }
        };
        try (InputStream input = OtherApps.open(drive, Uri.parse("content://drive/large"))) {
            require(java.util.Arrays.equals(data, input.readAllBytes()), "the same bytes");
            require(input.read() == -1, "then its end");
        }
        ContentResolver broken = new ContentResolver() {
            @Override public InputStream openInputStream(Uri uri) {
                return new java.io.SequenceInputStream(new ByteArrayInputStream(data), new InputStream() {
                    @Override public int read() throws IOException { throw new IOException("The connection was lost"); }
                });
            }
        };
        try (InputStream input = OtherApps.open(broken, Uri.parse("content://drive/large"))) {
            input.readAllBytes();
            throw new AssertionError("a lost connection is not the end of the file");
        } catch (IOException lost) {
            require(lost.getMessage().contains("connection was lost"), lost.getMessage());
        }
        ContentResolver refusing = new ContentResolver() {
            @Override public InputStream openInputStream(Uri uri) { throw new SecurityException("no permission"); }
        };
        try { OtherApps.open(refusing, Uri.parse("content://drive/large")); throw new AssertionError("refused"); }
        catch (SecurityException expected) { /* the app explains this one itself */ }
    }

    static void savingToAStalledDriveCanBeGivenUp() throws Exception {
        File built = new File(folder, "built"), chosen = new File(folder, "chosen");
        Files.write(built.toPath(), "a whole project".getBytes("UTF-8"));
        Files.write(chosen.toPath(), "an older and much longer project".getBytes("UTF-8"));
        for (boolean atTheStart : new boolean[]{true, false}) {
            Stalled drive = new Stalled(atTheStart);
            Uri document = Uri.fromFile(chosen);
            Job save = new Job(() -> { OtherApps.save(drive, document, built); return null; });
            require(drive.reached.await(10, TimeUnit.SECONDS), "the drive is asked");
            save.thread.interrupt();
            save.soon("cancelling waits for the drive");
            require(save.failure instanceof CancellationException, "cancelled: " + save.failure);
            OtherApps.tidy(drive, document);
            Thread.sleep(200L);
            require(chosen.exists(), "a save that is under way is waited for before the document is judged");
            drive.open.countDown();
            for (int wait = 0; wait < 100 && !"a whole project".equals(Files.readString(chosen.toPath())); wait++) Thread.sleep(50L);
            Thread.sleep(200L);
            require("a whole project".equals(Files.readString(chosen.toPath())), "what was begun is finished, and nothing of the older file is left");
        }
    }

    static void anEmptyDocumentGoesAgain() throws Exception {
        File chosen = new File(folder, "chosen"), other = new File(folder, "other");
        require(chosen.createNewFile(), "made by the picker");
        Files.write(other.toPath(), new byte[]{1});
        try {
            OtherApps.save(new ContentResolver(), Uri.fromFile(chosen), output -> { throw new IOException("The slice changed"); });
            throw new AssertionError("the failure is passed on");
        } catch (IOException failed) {
            require("The slice changed".equals(failed.getMessage()), failed.getMessage());
        }
        OtherApps.tidy(new ContentResolver(), Uri.fromFile(chosen));
        OtherApps.tidy(new ContentResolver(), Uri.fromFile(other));
        for (int wait = 0; wait < 100 && chosen.exists(); wait++) Thread.sleep(50L);
        require(!chosen.exists() && other.exists(), "only the empty one goes");
    }

    static void aQuestionHasAnEnd() throws Exception {
        CountDownLatch never = new CountDownLatch(1);
        long started = System.nanoTime();
        require("model.stl".equals(OtherApps.askFor(200L, "model.stl", () -> { never.await(); return "late"; })), "the other answer");
        require(System.nanoTime() - started < 5_000_000_000L, "in time");
        require("box".equals(OtherApps.askFor(5_000L, "model.stl", () -> "box")), "an answer");
        require("model.stl".equals(OtherApps.askFor(5_000L, "model.stl", () -> { throw new SecurityException(); })), "a refusal");
    }
}
