package com.mbaliga.alloy;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;

import java.io.File;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Runs an immutable multi-plate slice independently of the foreground Activity. */
public final class BatchSliceJobService extends Service {
    public static final String ACTION_START = "com.mbaliga.alloy.action.BATCH_SLICE_START";
    public static final String ACTION_CANCEL = "com.mbaliga.alloy.action.BATCH_SLICE_CANCEL";
    public static final String ACTION_STATUS = "com.mbaliga.alloy.action.BATCH_SLICE_STATUS";
    public static final String EXTRA_JOB_ID = "batch_job_id";
    public static final String EXTRA_STATE = "batch_state";
    public static final String EXTRA_DETAIL = "batch_detail";
    public static final String EXTRA_PROGRESS = "batch_progress";
    public static final String EXTRA_PHASE = "batch_phase";

    private static final String CHANNEL_ID = "batch_slice_jobs";
    private static final int NOTIFICATION_ID = 703;
    /** One for both kinds of slice, so that the newest result takes the place of an older one. */
    private static final int RESULT_NOTIFICATION_ID = SliceJobService.RESULT_NOTIFICATION_ID;
    private static final String RESULT_CHANNEL_ID = "slice_results";
    private static volatile String activeJobId;

    private BatchSliceJobStore store;
    private ExecutorService executor;
    private volatile Thread worker;
    /** The newest command, so that a service with another one on its way is not stopped under it. */
    private volatile int lastStartId;
    private volatile SlicerEngine engine;
    private volatile boolean cancelRequested;
    private volatile boolean watchdogTriggered;
    /** On the clock that stands still while the phone sleeps and that nobody can set. */
    private volatile long lastProgressAt;
    private StayAwake awake;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable watchdog = this::watchdogTick;

    public static boolean ownsJob(String jobId) { return jobId != null && jobId.equals(activeJobId); }
    public static boolean ownsAnyJob() { return activeJobId != null; }
    /** Null when nothing is being sliced. */
    static String runningJob() { return activeJobId; }
    static boolean hasStalled(long now, long lastProgress) {
        return SliceJobService.hasStalled(now, lastProgress);
    }

    public static void start(Context context, String jobId) { dispatch(context, ACTION_START, jobId); }
    public static void cancel(Context context, String jobId) { dispatch(context, ACTION_CANCEL, jobId); }

    private static void dispatch(Context context, String action, String jobId) {
        if (context == null || action == null || jobId == null
                || !jobId.matches("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"))
            throw new IllegalArgumentException("batch slice service inputs are invalid");
        Intent intent = new Intent(context, BatchSliceJobService.class).setAction(action).putExtra(EXTRA_JOB_ID, jobId);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent);
        else context.startService(intent);
    }

    @Override public void onCreate() {
        super.onCreate();
        awake = new StayAwake(this, "plates");
        store = new BatchSliceJobStore(getSharedPreferences("alloy_batch_slice_job", MODE_PRIVATE));
        engine = BuildConfig.NATIVE_ENGINE_ENABLED
                ? new NativeSlicerEngine(getCacheDir(), BuildConfig.NATIVE_ENGINE_VERIFIED)
                : new LegacyOfflineEngine();
        executor = Executors.newSingleThreadExecutor(runnable -> {
            Thread thread = new Thread(runnable, "alloy-batch-slice-service");
            thread.setPriority(Thread.NORM_PRIORITY);
            return thread;
        });
        createNotificationChannel();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        lastStartId = startId;
        startForegroundCompat("Slicing all plates", "Getting ready");
        if (intent == null) { stopWhenIdle(null); return START_NOT_STICKY; }
        String action = intent.getAction();
        String jobId = intent.getStringExtra(EXTRA_JOB_ID);
        if ((!ACTION_START.equals(action) && !ACTION_CANCEL.equals(action)) || !validJobId(jobId)) {
            publish(jobId, BatchSliceJobStore.State.FAILED, "The plates cannot be sliced. Start again.", -1, "");
            stopWhenIdle(null);
            return START_NOT_STICKY;
        }
        if (ACTION_CANCEL.equals(action)) {
            // One that comes late, for a job that has ended, leaves the one that runs by then alone.
            if (ownsJob(jobId)) {
                stopEngine();
                return START_NOT_STICKY;
            }
            BatchSliceJobStore.Job checkpoint = store.load();
            if (checkpoint != null && jobId.equals(checkpoint.jobId)
                    && (checkpoint.state == BatchSliceJobStore.State.QUEUED || checkpoint.state == BatchSliceJobStore.State.RUNNING)) {
                store.cancel(jobId, "Batch slice cancelled");
                publish(jobId, BatchSliceJobStore.State.CANCELLED, "Batch slice cancelled", checkpoint.progress, "Cancelled");
            }
            stopWhenIdle(null);
            return START_NOT_STICKY;
        }
        if (ownsJob(jobId)) return START_NOT_STICKY;
        if (activeJobId != null) {
            publish(jobId, BatchSliceJobStore.State.FAILED, "The plates are being sliced already.", -1, "");
            return START_NOT_STICKY;
        }
        BatchSliceJobStore.Job checkpoint = store.load();
        if (checkpoint == null || !jobId.equals(checkpoint.jobId)) {
            publish(jobId, BatchSliceJobStore.State.FAILED, "The plates for this slice are gone. Start again.", -1, "");
            stopWhenIdle(null);
            return START_NOT_STICKY;
        }
        if (checkpoint.state != BatchSliceJobStore.State.QUEUED) {
            publish(jobId, checkpoint.state, checkpoint.detail, checkpoint.progress, checkpoint.phase);
            stopWhenIdle(null);
            return START_NOT_STICKY;
        }
        try {
            store.markRunning(jobId);
        } catch (Exception error) {
            store.fail(jobId, "Could not start batch slice: " + JobFailure.reason(error));
            publish(jobId, BatchSliceJobStore.State.FAILED, "Could not start batch slice", -1, "");
            stopWhenIdle(null);
            return START_NOT_STICKY;
        }
        activeJobId = jobId;
        cancelRequested = false;
        watchdogTriggered = false;
        lastProgressAt = SystemClock.uptimeMillis();
        awake.hold();
        executor.execute(() -> run(jobId));
        return START_NOT_STICKY;
    }

    private void watchdogTick() {
        String jobId = activeJobId;
        if (jobId == null || store == null) return;
        if (hasStalled(SystemClock.uptimeMillis(), lastProgressAt)) {
            giveUp(jobId);
            return;
        }
        handler.postDelayed(watchdog, 30_000L);
    }

    private void stopEngine() {
        cancelRequested = true;
        SlicerEngine currentEngine = engine;
        if (currentEngine != null) currentEngine.cancel();
        // Only a job that has begun can be interrupted. One that has not finds the request when it begins, and says how it ended.
        Thread current = worker;
        if (current != null) current.interrupt();
    }

    /** Ends a job that nobody cancelled, in a way that says so. */
    private void giveUp(String jobId) {
        watchdogTriggered = true;
        stopEngine();
        // An engine that does not listen must not keep the phone on as well.
        awake.letGo();
        BatchSliceJobStore.Job recovered = store.recoverAfterRestart(false);
        String detail = "Slicing stopped without an answer. Start again.";
        if (recovered != null && recovered.state == BatchSliceJobStore.State.RECOVERY_REQUIRED)
            detail = recovered.detail;
        publish(jobId, BatchSliceJobStore.State.RECOVERY_REQUIRED, detail,
                recovered == null ? -1 : recovered.progress, "Recovery review");
    }

    /** Android 15 lets work like this run for six hours a day while the app is out of sight, and closes the app if it goes on. */
    @Override public void onTimeout(int startId, int foregroundServiceType) {
        String jobId = activeJobId;
        if (jobId != null) giveUp(jobId);
        stopForeground(true);
        stopSelf();
    }

    /** Ends the service, but never under a job that runs or a command that is on its way. A job that has ended leaves word first. */
    private void stopWhenIdle(String ended) {
        handler.post(() -> {
            if (activeJobId == null) stopForeground(true);
            if (ended != null) leaveWord(ended);
            if (activeJobId == null) stopSelfResult(lastStartId);
        });
    }

    private void run(String jobId) {
        worker = Thread.currentThread();
        try {
            if (cancelRequested) throw new CancellationException("Cancelled");
            File filesDir = getFilesDir();
            BatchSliceRequestStore.Request request = BatchSliceRequestStore.read(filesDir, jobId);
            File batchDir = BatchSliceRequestStore.jobDirectory(filesDir, jobId);
            handler.removeCallbacks(watchdog);
            handler.postDelayed(watchdog, 30_000L);
            publish(jobId, BatchSliceJobStore.State.RUNNING, "Slicing plates", 1, "Preparing the plates");
            java.util.Map<Integer, String> there = BatchSliceResultStore.files(batchDir);
            if (!there.isEmpty()) store.progress(jobId, there.size(), SliceSteps.plates(there.size() * 100 / request.plates.size()), "Preparing the plates");
            Slicer.ProgressListener tell = (percent, phase) -> {
                if (cancelRequested || Thread.currentThread().isInterrupted()) throw new CancellationException("Batch slice cancelled");
                lastProgressAt = SystemClock.uptimeMillis();
                BatchSliceJobStore.Job checkpoint = store.load();
                store.progress(jobId, checkpoint == null ? 0 : checkpoint.completedPlates, percent, phase);
                publish(jobId, BatchSliceJobStore.State.RUNNING, phase, percent, phase);
            };
            BatchSliceJobController.BatchResult result = BatchSliceJobController.run(
                    getContentResolver(), filesDir, request.plates, request.recipes, there, engine,
                    (plate, completed, total) -> {
                        if (cancelRequested || Thread.currentThread().isInterrupted()) throw new CancellationException("Batch slice cancelled");
                        lastProgressAt = SystemClock.uptimeMillis();
                        BatchSliceResultStore.record(filesDir, batchDir, plate);
                        int progress = SliceSteps.plates(completed * 100 / Math.max(1, total));
                        store.progress(jobId, completed, progress, "Ready  ·  " + plate.plate.name);
                        publish(jobId, BatchSliceJobStore.State.RUNNING, "Ready  ·  " + plate.plate.name, progress, "Plate " + completed + " / " + total);
                    },
                    (percent, phase) -> tell.onProgress(SliceSteps.plates(percent), phase));
            BatchSliceJobController.BatchResult verified = BatchSliceResultStore.read(filesDir, getContentResolver(), request, batchDir,
                    (done, name) -> tell.onProgress(SliceSteps.readBack(done, request.plates.size()), name + "  ·  Checking the file"));
            if (verified.plates.size() != result.plates.size() + there.size()) throw new IllegalStateException("Batch result count changed during validation");
            String done = verified.plates.size() == 1 ? "The plate is ready" : "All " + verified.plates.size() + " plates are ready";
            store.complete(jobId, done);
            publish(jobId, BatchSliceJobStore.State.COMPLETED, done, 100, "Complete");
        } catch (CancellationException ignored) {
            if (watchdogTriggered) {
                BatchSliceJobStore.Job recovered = store.load();
                if (recovered == null || recovered.state != BatchSliceJobStore.State.RECOVERY_REQUIRED)
                    recovered = store.recoverAfterRestart(false);
                publish(jobId, BatchSliceJobStore.State.RECOVERY_REQUIRED,
                        recovered == null ? "Slicing stopped without an answer. Start again." : recovered.detail,
                        recovered == null ? -1 : recovered.progress, "Recovery review");
            } else {
                store.cancel(jobId, "Batch slice cancelled");
                publish(jobId, BatchSliceJobStore.State.CANCELLED, "Batch slice cancelled", -1, "Cancelled");
            }
        } catch (Exception | OutOfMemoryError error) {
            store.fail(jobId, "Batch slice failed: " + JobFailure.reason(error));
            publish(jobId, BatchSliceJobStore.State.FAILED, "Batch slice failed: " + JobFailure.reason(error), -1, "Failed");
        } finally {
            handler.removeCallbacks(watchdog);
            worker = null;
            if (jobId.equals(activeJobId)) activeJobId = null;
            awake.letGo();
            stopWhenIdle(jobId);
        }
    }

    private void publish(String jobId, BatchSliceJobStore.State state, String detail, int progress, String phase) {
        updateNotification(JobNotice.slicing(state == null ? "" : state.name(), true),
                detail == null ? "" : detail);
        Intent event = new Intent(ACTION_STATUS).setPackage(getPackageName())
                .putExtra(EXTRA_JOB_ID, jobId == null ? "" : jobId)
                .putExtra(EXTRA_STATE, state == null ? BatchSliceJobStore.State.FAILED.name() : state.name())
                .putExtra(EXTRA_DETAIL, detail == null ? "" : detail)
                .putExtra(EXTRA_PROGRESS, progress).putExtra(EXTRA_PHASE, phase == null ? "" : phase);
        sendBroadcast(event);
    }

    private void startForegroundCompat(String title, String detail) {
        Notification value = notification(title, detail);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q)
            startForeground(NOTIFICATION_ID, value, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(NOTIFICATION_ID, value);
    }

    private PendingIntent openAlloy() {
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(this, NOTIFICATION_ID, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private Notification notification(String title, String detail) {
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID) : new Notification.Builder(this);
        return builder.setSmallIcon(R.drawable.ic_slice).setContentTitle(title)
                .setContentText(detail).setContentIntent(openAlloy()).setOngoing(true).setOnlyAlertOnce(true).build();
    }

    /** Says how the job ended with a notification of its own: the one of the running service goes away with the service. */
    private void leaveWord(String jobId) {
        BatchSliceJobStore.Job job = store.load();
        JobNotice notice = job == null || !jobId.equals(job.jobId) ? null : JobNotice.of(job.state.name(), job.detail, true);
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (notice == null || manager == null || MainActivity.onScreen) return;
        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, RESULT_CHANNEL_ID) : new Notification.Builder(this);
        manager.notify(RESULT_NOTIFICATION_ID, builder.setSmallIcon(R.drawable.ic_slice).setContentTitle(notice.title)
                .setContentText(notice.text).setStyle(new Notification.BigTextStyle().bigText(notice.text))
                .setContentIntent(openAlloy()).setAutoCancel(true).build());
    }

    private void updateNotification(String title, String detail) {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager != null) manager.notify(NOTIFICATION_ID, notification(title, detail));
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null) return;
        manager.createNotificationChannel(new NotificationChannel(CHANNEL_ID, "Slicing all plates", NotificationManager.IMPORTANCE_LOW));
        manager.createNotificationChannel(new NotificationChannel(RESULT_CHANNEL_ID, "Finished slices", NotificationManager.IMPORTANCE_DEFAULT));
    }

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public void onDestroy() {
        handler.removeCallbacks(watchdog);
        SlicerEngine currentEngine = engine;
        if (activeJobId != null && store != null) {
            if (currentEngine != null) currentEngine.cancel();
            store.recoverAfterRestart(false);
            activeJobId = null;
        }
        if (executor != null) executor.shutdownNow();
        awake.letGo();
        super.onDestroy();
    }

    private static boolean validJobId(String value) {
        return value != null && value.matches("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");
    }
}
