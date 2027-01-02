package com.mbaliga.alloy;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.PowerManager;

import java.io.File;
import java.lang.reflect.Field;
import java.util.HashMap;
import java.util.UUID;

/** Runs the services that slice and that watch a print, and gives them commands in awkward orders. parity/test_screens.py runs it. */
public final class ServicesCheck {
    public static void main(String[] args) throws Exception {
        Context.folder = new File(args[0]);
        android.os.Build.VERSION.SDK_INT = 35;
        HashMap<String, MemoryPreferences> settings = new HashMap<>();
        Context.settings = name -> { synchronized (settings) { return settings.computeIfAbsent(name, ignored -> new MemoryPreferences()); } };
        try {
            lateCancel();
            cancelAtOnce();
            sixHours();
            silentEngine();
            watchedPrint();
            endOfAnUpload();
            failureOfAPrint();
            printerOutOfReach();
        } catch (Throwable error) {
            // Threads of the services would keep this program alive.
            error.printStackTrace();
            System.exit(1);
        }
        System.out.println("ok");
        System.exit(0);
    }

    private static void require(boolean condition, String message) { if (!condition) throw new AssertionError(message); }

    private static void settle(int millis) throws Exception {
        for (long end = System.currentTimeMillis() + millis; System.currentTimeMillis() < end; Thread.sleep(1)) for (int ran = 0; ran < 5 && Handler.next(); ran++) { }
    }

    private static void tell(Service service, String action, String jobId) {
        service.newest++;
        service.onStartCommand(new Intent().setAction(action).putExtra("job_id", jobId), 0, service.newest);
    }

    private static Object get(Object from, String name) throws Exception {
        Field field = from.getClass().getDeclaredField(name);
        field.setAccessible(true);
        return field.get(from);
    }

    private static void set(Object in, String name, Object value) throws Exception {
        Field field = in.getClass().getDeclaredField(name);
        field.setAccessible(true);
        field.set(in, value);
    }

    // ---- slicing

    /** An engine that takes as long as the check wants. */
    private static class Slow implements SlicerEngine {
        volatile boolean begun, cancelled;
        @Override public Slicer.Result slice(MeshModel model, Slicer.Config config, Slicer.ProgressListener progress) {
            begun = true;
            while (!cancelled) {
                progress.onProgress(10, "Drawing walls");
                try { Thread.sleep(5); } catch (InterruptedException stopped) { Thread.currentThread().interrupt(); }
            }
            throw new java.util.concurrent.CancellationException();
        }
        @Override public void cancel() { cancelled = true; }
    }

    private static SliceJobStore jobs() { return new SliceJobStore(Context.settings.apply("alloy_slice_job")); }

    private static String newSlice() throws Exception {
        String jobId = UUID.randomUUID().toString();
        MeshModel model = ModelWorkbench.createExtrudedPolygon("Block", new float[][]{{0, 0}, {20, 0}, {20, 20}, {0, 20}}, 10);
        String hash = SliceRequestStore.write(new Context().getFilesDir(), jobId, model, new Slicer.Config(), "Block");
        jobs().clear();
        jobs().begin(jobId, "Block", hash);
        return jobId;
    }

    private static SliceJobService service(Slow engine) throws Exception {
        SliceJobService service = new SliceJobService();
        service.onCreate();
        set(service, "engine", engine);
        return service;
    }

    private static void until(java.util.concurrent.Callable<Boolean> done, String what) throws Exception {
        for (int wait = 0; wait < 400 && !done.call(); wait++) settle(10);
        require(done.call(), what);
    }

    /** A cancel for a slice that has ended must not end the next one, nor the service under it. */
    private static void lateCancel() throws Exception {
        Slow engine = new Slow();
        SliceJobService service = service(engine);
        String jobId = newSlice();
        tell(service, SliceJobService.ACTION_START, jobId);
        until(() -> engine.begun, "the slice began");
        tell(service, SliceJobService.ACTION_CANCEL, UUID.randomUUID().toString());
        tell(service, "nonsense", jobId);
        settle(60);
        require(!engine.cancelled && SliceJobService.ownsJob(jobId) && jobs().load().state == SliceJobStore.State.RUNNING, "a late cancel ended another slice");
        require(!service.stopped && service.shown, "a late cancel ended the service under a slice");
        require(PowerManager.held == 1, "the phone may fall asleep under a slice: " + PowerManager.held);
        tell(service, SliceJobService.ACTION_CANCEL, jobId);
        until(() -> service.stopped, "its own cancel ends it");
        require(jobs().load().state == SliceJobStore.State.CANCELLED && !service.shown, "cancelled: " + jobs().load().state);
        require(PowerManager.held == 0, "a slice that is over keeps the phone awake");
        service.onDestroy();
    }

    /** Start and cancel may arrive together, before the slice has a thread. */
    private static void cancelAtOnce() throws Exception {
        for (int round = 0; round < 20; round++) {
            Slow engine = new Slow();
            SliceJobService service = service(engine);
            String jobId = newSlice();
            tell(service, SliceJobService.ACTION_START, jobId);
            tell(service, SliceJobService.ACTION_CANCEL, jobId);
            until(() -> service.stopped, "a slice cancelled at once goes on");
            require(!SliceJobService.ownsAnyJob() && jobs().load().state == SliceJobStore.State.CANCELLED, "cancelled at once: " + jobs().load().state);
            require(PowerManager.held == 0, "a slice cancelled at once keeps the phone awake");
            service.onDestroy();
        }
    }

    /** What Android 15 does with a slice that has run in the background for six hours. */
    private static void sixHours() throws Exception {
        Slow engine = new Slow();
        SliceJobService service = service(engine);
        String jobId = newSlice();
        tell(service, SliceJobService.ACTION_START, jobId);
        until(() -> engine.begun, "the slice began");
        service.onTimeout(service.newest, 1);
        require(service.stopped && !service.shown && engine.cancelled, "the service has to be gone within seconds");
        require(PowerManager.held == 0, "out of time, and the phone stays awake");
        settle(60);
        require(jobs().load().state == SliceJobStore.State.RECOVERY_REQUIRED, "out of time: " + jobs().load().state);
        service.onDestroy();
    }

    /** An engine that says nothing and does not listen is given up after three minutes of work, not of sleep. */
    private static void silentEngine() throws Exception {
        java.util.concurrent.CountDownLatch end = new java.util.concurrent.CountDownLatch(1);
        Slow engine = new Slow() {
            @Override public Slicer.Result slice(MeshModel model, Slicer.Config config, Slicer.ProgressListener progress) {
                begun = true;
                while (true) try { end.await(); throw new java.util.concurrent.CancellationException(); } catch (InterruptedException deaf) { }
            }
        };
        SliceJobService service = service(engine);
        String jobId = newSlice();
        tell(service, SliceJobService.ACTION_START, jobId);
        until(() -> engine.begun, "the slice began");
        java.lang.reflect.Method look = SliceJobService.class.getDeclaredMethod("watchdogTick");
        look.setAccessible(true);
        look.invoke(service);
        require(jobs().load().state == SliceJobStore.State.RUNNING && PowerManager.held == 1, "a slice that has just begun was given up");
        android.os.SystemClock.ahead += 181_000L;
        look.invoke(service);
        require(engine.cancelled && jobs().load().state == SliceJobStore.State.RECOVERY_REQUIRED, "three silent minutes: " + jobs().load().state);
        require(PowerManager.held == 0, "an engine that does not listen keeps the phone awake");
        end.countDown();
        until(() -> !SliceJobService.ownsAnyJob(), "the slice never ended");
        service.onDestroy();
    }

    // ---- printing

    private static PrinterJobStore prints() { return new PrinterJobStore(Context.settings.apply("alloy_printer_job")); }

    private static String newPrint(PrinterTransport.State... states) {
        PrinterJobStore store = prints();
        store.clear();
        String jobId = store.begin(new PrinterTransport.PrinterTarget("A1 mini", "192.168.1.20", "01S00TEST"),
                new PrinterTransport.Artifact(null, "box.gcode.3mf", 10L, String.join("", java.util.Collections.nCopies(64, "a"))));
        for (PrinterTransport.State state : states) store.update(state, "", "/box.gcode.3mf");
        return jobId;
    }

    private static PrinterJobService watching(String jobId) throws Exception {
        PrinterJobService service = new PrinterJobService();
        service.onCreate();
        String lease = prints().claim(jobId);
        require(lease != null, "the job is free");
        for (String[] each : new String[][]{{"workerJobId", jobId}, {"workerId", lease}, {"activeJobId", jobId}, {"activeWorkerId", lease}}) set(service, each[0], each[1]);
        return service;
    }

    private static final PrinterTransport.State[] PRINTING = {PrinterTransport.State.UPLOADING, PrinterTransport.State.UPLOADED,
            PrinterTransport.State.START_REQUESTED, PrinterTransport.State.RUNNING};

    /** Nothing that is said about another job ends the service that watches a print. */
    private static void watchedPrint() throws Exception {
        String jobId = newPrint(PRINTING);
        PrinterJobService service = watching(jobId);
        for (String action : new String[]{PrinterJobService.ACTION_PAUSE, PrinterJobService.ACTION_CANCEL, PrinterJobService.ACTION_START, "nonsense"}) {
            tell(service, action, UUID.randomUUID().toString());
            settle(60);
            require(!service.stopped && service.shown && PrinterJobService.ownsJob(jobId) && prints().load().state == PrinterTransport.State.RUNNING, action + " for another job ended a print");
        }
        require(service.type == android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE, "a type that Android ends after six hours: " + service.type);
        service.onDestroy();
        require(prints().load().state == PrinterTransport.State.RECOVERY_REQUIRED, "a print nobody watches any more is for the user to look at");
    }

    /** The end of an upload may come after the start that follows it, and must not take the job from it. */
    private static void endOfAnUpload() throws Exception {
        String jobId = newPrint(PrinterTransport.State.UPLOADING);
        PrinterJobService service = watching(jobId);
        String old = (String) get(service, "workerId");
        prints().update(PrinterTransport.State.UPLOADED, "", "/box.gcode.3mf");
        java.util.concurrent.CountDownLatch hold = new java.util.concurrent.CountDownLatch(1);
        ((java.util.concurrent.ExecutorService) get(service, "executor")).execute(() -> { try { hold.await(); } catch (InterruptedException ignored) { } });
        tell(service, PrinterJobService.ACTION_START, jobId);
        String lease = (String) get(service, "workerId");
        require(PrinterJobService.ownsJob(jobId) && lease != null && !lease.equals(old), "the start did not take the job over");
        java.lang.reflect.Method finish = PrinterJobService.class.getDeclaredMethod("finishWorker", String.class, String.class);
        finish.setAccessible(true);
        finish.invoke(service, jobId, old);
        settle(30);
        require(PrinterJobService.ownsJob(jobId) && !service.stopped, "the end of the upload took the job from the start");
        finish.invoke(service, jobId, lease);
        settle(30);
        require(!PrinterJobService.ownsJob(jobId) && service.stopped, "a job that is done lets the service go");
        hold.countDown();
        service.onDestroy();
    }

    /** What goes wrong here says nothing about a printer that was told to print, and nothing about a job that is over. */
    private static void failureOfAPrint() throws Exception {
        PrinterJobService service = new PrinterJobService();
        service.onCreate();
        java.lang.reflect.Method fail = PrinterJobService.class.getDeclaredMethod("recordFailure", String.class, String.class);
        fail.setAccessible(true);
        fail.invoke(service, newPrint(PRINTING), "no lease");
        require(prints().load().state == PrinterTransport.State.RECOVERY_REQUIRED, "a running print became " + prints().load().state);
        String done = newPrint(PRINTING);
        prints().update(PrinterTransport.State.COMPLETED, "", null);
        fail.invoke(service, done, "no lease");
        require(prints().load().state == PrinterTransport.State.COMPLETED, "a finished print became " + prints().load().state);
        fail.invoke(service, newPrint(PrinterTransport.State.UPLOADING), "no lease");
        require(prints().load().state == PrinterTransport.State.FAILED, "an upload became " + prints().load().state);
        service.onDestroy();
    }

    /** While a lost connection is looked for the print keeps its state, and what is tapped changes nothing. */
    private static void printerOutOfReach() throws Exception {
        String jobId = newPrint(PRINTING);
        PrinterJobService service = watching(jobId);
        PrinterJobStore.Job job = prints().load();
        PrinterTransport.PrinterTarget target = new PrinterTransport.PrinterTarget(job.printerName, job.host, job.serial);
        PrinterTransport.Artifact artifact = new PrinterTransport.Artifact(null, job.artifactName, job.artifactSize, job.artifactSha256);
        java.lang.reflect.Method heard = PrinterJobService.class.getDeclaredMethod("onTransportState", String.class, String.class, PrinterTransport.PrinterTarget.class,
                PrinterTransport.Artifact.class, PrinterTransport.State.class, String.class, String.class);
        heard.setAccessible(true);
        String lease = (String) get(service, "workerId"), lost = BambuLanTransport.RECONNECTING + " (try 1)";
        heard.invoke(service, jobId, lease, target, artifact, PrinterTransport.State.CONNECTING, lost, null);
        require(prints().load().state == PrinterTransport.State.RUNNING && prints().load().detail.equals(lost), "a lost connection makes the print " + prints().load().state);
        require(get(service, "shownTitle").equals("Printing") && get(service, "shownDetail").equals(lost), "the notification says " + get(service, "shownDetail"));

        BambuLanTransport transport = new BambuLanTransport(new PrinterCredentialStore.Credentials(job.printerName, job.host, job.serial, "12345678"),
                (javax.net.ssl.SSLSocketFactory) javax.net.ssl.SSLSocketFactory.getDefault(), 1, 1, false);
        set(transport, "outOfReach", target);
        set(service, "transport", transport);
        for (String action : new String[]{PrinterJobService.ACTION_CANCEL, PrinterJobService.ACTION_PAUSE}) {
            tell(service, action, jobId);
            for (int wait = 0; wait < 100 && !get(service, "shownDetail").equals(BambuLanTransport.OUT_OF_REACH); wait++) settle(10);
            require(get(service, "shownDetail").equals(BambuLanTransport.OUT_OF_REACH), action + " says " + get(service, "shownDetail"));
            require(prints().load().state == PrinterTransport.State.RUNNING && PrinterJobService.ownsJob(jobId) && !service.stopped, action + " ends the watch");
            heard.invoke(service, jobId, lease, target, artifact, PrinterTransport.State.CONNECTING, lost, null);
        }
        set(transport, "outOfReach", null);
        for (PrinterTransport.State next : new PrinterTransport.State[]{PrinterTransport.State.RUNNING, PrinterTransport.State.PAUSED, PrinterTransport.State.RUNNING}) {
            heard.invoke(service, jobId, lease, target, artifact, next, "at the printer", null);
            require(prints().load().state == next && prints().load().detail.equals("at the printer"), "a report of " + next + " leaves " + prints().load().state);
        }
        service.onDestroy();
    }
}
