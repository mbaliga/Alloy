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

/** Runs one immutable slice request independently of the foreground Activity. */
public final class SliceJobService extends Service {
    public static final String ACTION_START = "com.mbaliga.alloy.action.SLICE_START";
    public static final String ACTION_CANCEL = "com.mbaliga.alloy.action.SLICE_CANCEL";
    public static final String ACTION_STATUS = "com.mbaliga.alloy.action.SLICE_STATUS";
    public static final String EXTRA_JOB_ID = "job_id";
    public static final String EXTRA_STATE = "state";
    public static final String EXTRA_DETAIL = "detail";
    public static final String EXTRA_PROGRESS = "progress";
    public static final String EXTRA_PHASE = "phase";

    private static final String CHANNEL_ID = "slice_jobs";
    private static final int NOTIFICATION_ID = 702;
    /** One for both kinds of slice, so that the newest result takes the place of an older one. */
    static final int RESULT_NOTIFICATION_ID = 712;
    private static final String RESULT_CHANNEL_ID = "slice_results";
    /** A silent native engine must not trap the phone-only workflow forever. */
    private static final long STALL_TIMEOUT_MS = 180_000L;
    private static final long WATCHDOG_INTERVAL_MS = 30_000L;
    private static volatile String activeJobId;

    private SliceJobStore store;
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
        return now >= lastProgress && now - lastProgress >= STALL_TIMEOUT_MS;
    }

    public static void start(Context context, String jobId) {
        dispatch(context, ACTION_START, jobId);
    }

    public static void cancel(Context context, String jobId) {
        dispatch(context, ACTION_CANCEL, jobId);
    }

    private static void dispatch(Context context, String action, String jobId) {
        if (context == null || action == null || jobId == null || !jobId.matches("[0-9a-fA-F-]{36}"))
            throw new IllegalArgumentException("slice service inputs are invalid");
        Intent intent = new Intent(context, SliceJobService.class).setAction(action).putExtra(EXTRA_JOB_ID, jobId);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent);
        else context.startService(intent);
    }

    @Override public void onCreate() {
        super.onCreate();
        awake = new StayAwake(this, "slice");
        store = new SliceJobStore(getSharedPreferences("alloy_slice_job", MODE_PRIVATE));
        engine = BuildConfig.NATIVE_ENGINE_ENABLED
                ? new NativeSlicerEngine(getCacheDir(), BuildConfig.NATIVE_ENGINE_VERIFIED)
                : new LegacyOfflineEngine();
        executor = Executors.newSingleThreadExecutor(runnable -> {
            Thread thread = new Thread(runnable, "alloy-slice-service");
            thread.setPriority(Thread.NORM_PRIORITY);
            return thread;
        });
        createNotificationChannel();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        lastStartId = startId;
        startForegroundCompat("Slicing", "Getting ready");
        if (intent == null) { stopWhenIdle(null); return START_NOT_STICKY; }
        String action = intent.getAction();
        String jobId = intent.getStringExtra(EXTRA_JOB_ID);
        if ((!ACTION_START.equals(action) && !ACTION_CANCEL.equals(action))
                || jobId == null || !jobId.matches("[0-9a-fA-F-]{36}")) {
            publish(jobId, SliceJobStore.State.FAILED, "This slice cannot be started. Slice again.", -1, "");
            stopWhenIdle(null);
            return START_NOT_STICKY;
        }
        if (ACTION_CANCEL.equals(action)) {
            // One that comes late, for a job that has ended, leaves the one that runs by then alone.
            if (ownsJob(jobId)) {
                stopEngine();
                return START_NOT_STICKY;
            }
            SliceJobStore.Job checkpoint = store.load();
            if (checkpoint != null && jobId.equals(checkpoint.jobId)
                    && (checkpoint.state == SliceJobStore.State.QUEUED || checkpoint.state == SliceJobStore.State.RUNNING)) {
                store.cancel(jobId, "Slice cancelled");
                publish(jobId, SliceJobStore.State.CANCELLED, "Slice cancelled", checkpoint.progress, "Cancelled");
            }
            stopWhenIdle(null);
            return START_NOT_STICKY;
        }
        if (ownsJob(jobId)) return START_NOT_STICKY;
        if (activeJobId != null) {
            publish(jobId, SliceJobStore.State.FAILED, "Another slice is still running.", -1, "");
            return START_NOT_STICKY;
        }
        SliceJobStore.Job checkpoint = store.load();
        if (checkpoint == null || !jobId.equals(checkpoint.jobId)) {
            publish(jobId, SliceJobStore.State.FAILED, "The model for this slice is gone. Slice again.", -1, "");
            stopWhenIdle(null);
            return START_NOT_STICKY;
        }
        if (checkpoint.state != SliceJobStore.State.QUEUED) {
            publish(jobId, checkpoint.state, checkpoint.detail, checkpoint.progress, checkpoint.phase);
            stopWhenIdle(null);
            return START_NOT_STICKY;
        }
        try {
            store.markRunning(jobId);
        } catch (Exception error) {
            store.fail(jobId, "Could not start slice: " + JobFailure.reason(error));
            publish(jobId, SliceJobStore.State.FAILED, "Could not start slice", -1, "");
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
        handler.postDelayed(watchdog, WATCHDOG_INTERVAL_MS);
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
        SliceJobStore.Job recovered = store.recoverAfterRestart(false);
        String detail = "Slicing stopped without an answer. Slice again.";
        if (recovered != null && recovered.state == SliceJobStore.State.RECOVERY_REQUIRED)
            detail = recovered.detail;
        publish(jobId, SliceJobStore.State.RECOVERY_REQUIRED, detail,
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
            SliceRequestStore.Request request = SliceRequestStore.read(filesDir, jobId);
            handler.removeCallbacks(watchdog);
            handler.postDelayed(watchdog, WATCHDOG_INTERVAL_MS);
            publish(jobId, SliceJobStore.State.RUNNING, "Slicing", 1, "Preparing the model");
            Slicer.ProgressListener tell = (percent, phase) -> {
                if (cancelRequested || Thread.currentThread().isInterrupted()) throw new CancellationException("Slice cancelled");
                lastProgressAt = SystemClock.uptimeMillis();
                store.progress(jobId, percent, phase);
                publish(jobId, SliceJobStore.State.RUNNING, phase, percent, phase);
            };
            Slicer.Result result = engine.slice(request.model, request.config, (percent, phase) -> tell.onProgress(SliceSteps.layers(percent), phase));
            tell.onProgress(SliceSteps.layers(100), "Writing the file");
            SliceResultStore.write(SliceRequestStore.jobDirectory(filesDir, jobId), result);
            PrinterTransport.Artifact artifact = ArtifactStore.stage(filesDir, request.model, result, request.config,
                    request.displayName + "-foreground", null, filesOfPlates(filesDir), SliceSteps.file(tell));
            store.complete(jobId, artifact, "Slice complete");
            publish(jobId, SliceJobStore.State.COMPLETED, "Slice complete", 100, "Complete");
        } catch (CancellationException ignored) {
            if (watchdogTriggered) {
                SliceJobStore.Job recovered = store.load();
                if (recovered == null || recovered.state != SliceJobStore.State.RECOVERY_REQUIRED)
                    recovered = store.recoverAfterRestart(false);
                publish(jobId, SliceJobStore.State.RECOVERY_REQUIRED,
                        recovered == null ? "Slicing stopped without an answer. Slice again." : recovered.detail,
                        recovered == null ? -1 : recovered.progress, "Recovery review");
            } else {
                store.cancel(jobId, "Slice cancelled");
                publish(jobId, SliceJobStore.State.CANCELLED, "Slice cancelled", -1, "Cancelled");
            }
        } catch (Exception | OutOfMemoryError error) {
            store.fail(jobId, "Slice failed: " + JobFailure.reason(error));
            publish(jobId, SliceJobStore.State.FAILED, "Slice failed: " + JobFailure.reason(error), -1, "Failed");
        } finally {
            handler.removeCallbacks(watchdog);
            worker = null;
            if (jobId.equals(activeJobId)) activeJobId = null;
            awake.letGo();
            stopWhenIdle(jobId);
        }
    }

    /** The files of the plates that are sliced already, which have to stay beside the new one. */
    private java.util.Set<String> filesOfPlates(File filesDir) {
        try {
            String kept = new BatchSliceJobStore(getSharedPreferences("alloy_batch_slice_job", MODE_PRIVATE)).kept();
            return kept == null ? java.util.Collections.emptySet() : new java.util.HashSet<>(BatchSliceResultStore.files(BatchSliceRequestStore.jobDirectory(filesDir, kept)).values());
        } catch (Exception unreadable) {
            return java.util.Collections.emptySet();
        }
    }

    private void publish(String jobId, SliceJobStore.State state, String detail, int progress, String phase) {
        updateNotification(JobNotice.slicing(state == null ? "" : state.name(), false),
                detail == null ? "" : detail);
        Intent event = new Intent(ACTION_STATUS).setPackage(getPackageName())
                .putExtra(EXTRA_JOB_ID, jobId == null ? "" : jobId)
                .putExtra(EXTRA_STATE, state == null ? SliceJobStore.State.FAILED.name() : state.name())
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
        SliceJobStore.Job job = store.load();
        JobNotice notice = job == null || !jobId.equals(job.jobId) ? null : JobNotice.of(job.state.name(), job.detail, false);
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
        manager.createNotificationChannel(new NotificationChannel(CHANNEL_ID, "Slicing", NotificationManager.IMPORTANCE_LOW));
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
}
