package com.mbaliga.alloy;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.content.ActivityNotFoundException;
import android.content.res.ColorStateList;
import android.content.BroadcastReceiver;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicLong;

/** Alloy v1 task-flow shell: Import → Prepare → Slice → Inspect → Export. */
public final class MainActivity extends Activity {
    private static final int REQUEST_OPEN = 41;
    private static final int REQUEST_EXPORT = 42;
    private static final int REQUEST_PROJECT_EXPORT = 43;
    private static final int REQUEST_PROJECT_OPEN = 44;
    private static final int REQUEST_BATCH_EXPORT = 45;
    private static final int REQUEST_NOTIFICATIONS = 46;
    private static final int REQUEST_PROFILE = 47;
    private static final int REQUEST_PROFILE_EXPORT = 48;
    private static final int REQUEST_VIEW_EXPORT = 49;
    private static final int REQUEST_VISUALIZATION_EXPORT = 50;
    private static final int REQUEST_ADD = 51;
    private static final String IMPORTED_PROFILE_FILE = "profiles/imported-bambu.json";
    private static final String BUNDLED_PROFILE_PRINTER_ID = "bundled_profile_printer_id";
    private static final String BUNDLED_PROFILE_ID = "bundled_profile_id";
    private static final String OPENING_SLICE = "Opening the slice…", READY = "Ready to slice";
    private static final String STATE_INCOMING_MODELS = "incoming_models";
    private static final String NOTES_READ = "slice_notes_read";
    private static final int HISTORY_RESET = 0;
    private static final int HISTORY_RESTORE = 1;
    private static final int HISTORY_MUTATION = 2;
    private static final String NOTIFICATION_PERMISSION_PROMPTED = "notification_permission_prompted";
    private static final String IMMERSIVE_INTRO_SHOWN = "immersive_intro_shown";
    // Keep a versioned marker so an install that already dismissed the early
    // prototype intro still receives the first polished supplied-model Hero
    // view once after this visual-review milestone.
    private static final String IMMERSIVE_INTRO_VERSION = "immersive_intro_version";
    private static final int CURRENT_IMMERSIVE_INTRO_VERSION = 2;
    private static final String FIRST_RUN_ONBOARDING_VERSION = "first_run_onboarding_version";
    private static final int CURRENT_FIRST_RUN_ONBOARDING_VERSION = 1;
    private final Say say = new Say(this);
    private Look look;
    private final Actions actions = new Actions();
    private LinearLayout root, layerInspector, topRows, lowerColumn, rows;
    private RowsView rowsView;
    private FrameLayout workspace;
    private HeaderBar headerView;
    private View inventoryView;
    private ScreenLayout screenLayout;
    private ArcNavigationBar arcNavigation;
    private SeekBar layerSeek;
    private TextView layerInspectorLabel;
    private TextView status, details, inventorySummary, inventoryStatusDot;
    private Pill printerMarker, materialMarker, qualityMarker, supportsMarker, plateMarker;
    private ViewportView viewport;
    private MeshModel model, sourceModel, unmodifiedSourceModel;
    private final ArrayList<MeshModel.PartTransform> partTransforms = new ArrayList<>();
    private final ArrayList<Uri> modelUris = new ArrayList<>();
    private final ArrayList<String> modelNames = new ArrayList<>();
    private float modelScale = 1f, modelRotationDegrees, modelTiltXDegrees, modelTiltYDegrees;
    private boolean geometryRepairEnabled;
    /** The width the files on this plate were laid out in; it stays when another printer is chosen, and so do the parts. */
    private float packingWidth = 180f;
    private boolean repairingGeometry;
    private Slicer.Result slice;
    private boolean slicing;
    private boolean batchSlicing;
    private BatchSliceJobController.BatchResult lastBatch;
    private String lastBatchJobId;
    private final Slicer.Config config = new Slicer.Config();
    private InventoryStore inventoryStore;
    private ImportedModelStore importedModelStore;
    private ProjectStore projectStore;
    private PreviousProject previousProject;
    private ProjectHistoryStore projectHistoryStore;
    private ModelHistoryStore modelHistoryStore;
    private PlateStore plateStore;
    private int activePlateIndex;
    private PrinterJobStore printerJobStore;
    private PrinterCredentialStore credentialStore;
    private VisualizationCredentialStore visualizationCredentialStore;
    private BambuLanTransport printerTransport;
    private BambuPrinterDiscovery.Scan activeDiscovery;
    private PrinterTransport.Artifact stagedArtifact;
    // Set only after an untouched bundled fixture finishes importing. User
    // imports, restored projects and all geometry mutations clear this proof.
    private String trustedPilotFixtureAssetPath;
    /**
     * A recovered artifact belongs to the interrupted printer transaction,
     * not to whichever model the user loads next. Keep it separate from the
     * current slice so model import/plate switching cannot accidentally erase
     * the evidence needed for explicit recovery review.
     */
    private PrinterTransport.Artifact recoveredArtifact;
    private PrinterTransport.PrinterTarget activePrinterTarget;
    private String activePrinterJobId;
    private boolean printActive;
    private boolean printerBusy;
    private BroadcastReceiver printerEventReceiver;
    private BroadcastReceiver sliceEventReceiver;
    private BroadcastReceiver batchSliceEventReceiver;
    private SliceJobStore sliceJobStore;
    private String activeSliceJobId;
    private Dialog sliceProgressDialog;
    private FilamentSweepLoader sliceProgressLoader;
    private BatchSliceJobStore batchSliceJobStore;
    private String activeBatchSliceJobId;
    private boolean batchRestoring;
    private boolean importing;
    private boolean projectTransferring;
    private boolean batchTransferring;
    private boolean profileImporting;
    private boolean visualizing;
    private boolean openingPrivateA1Study;
    private boolean modeling;
    private PlateChange plateChange;
    /** The plate that was deleted last, with its steps, until another one is or the app is closed. */
    private PlateStore.Plate deletedPlate;
    private ModelHistoryStore.Timeline deletedSteps;
    /** The question whether to stop what is running; it goes when that has ended by itself. */
    private AlertDialog stopQuestion;
    /** The showcase stands in for a saved plate that could not be read; that plate must not be written over by it. */
    private boolean showingRecoveryModel;
    /** A file another app handed over, until it is opened or turned down; kept when Android recreates the screen. */
    private ArrayList<Uri> incomingModels;
    /** What has to wait until the saved plate is back on screen. */
    private final ArrayList<Runnable> afterRestore = new ArrayList<>();
    private Future<?> activeSliceRequest;
    /** Reading, checking and hashing sliced files takes seconds, so it has a thread of its own beside the one for imports. */
    private final ExecutorService sliceFiles = Executors.newSingleThreadExecutor(r -> {
        Thread thread = new Thread(r, "alloy-slice-files");
        thread.setPriority(Thread.NORM_PRIORITY);
        return thread;
    });
    private final ShownSlice shownSlice = new ShownSlice();
    private Future<?> activeSliceReading;
    /** Counts up whenever a package on its way to a file, an app or a printer is no longer wanted. */
    private long packageTicket;
    private boolean packaging;
    /** The services leave no notification for someone who is looking at the result already. */
    static volatile boolean onScreen;
    private Future<?> activePackage;
    private android.content.Context dialogContext;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService importExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread thread = new Thread(r, "alloy-import");
        thread.setPriority(Thread.NORM_PRIORITY);
        return thread;
    });
    private final AtomicLong importIds = new AtomicLong();
    private Future<?> activeImport;
    private long activeImportId;
    /** Prevent a stalled document provider from trapping a phone-only session. */
    private Runnable importTimeoutRunnable;
    private final AtomicLong geometryRepairIds = new AtomicLong();
    private Future<?> activeGeometryRepair;
    private long activeGeometryRepairId;
    private final AtomicLong projectTransferIds = new AtomicLong();
    private Future<?> activeProjectTransfer;
    private long activeProjectTransferId;
    /** Where a project or the plates of a batch are being saved. */
    private Uri transferTo;
    private final AtomicLong batchTransferIds = new AtomicLong();
    private Future<?> activeBatchTransfer;
    private long activeBatchTransferId;
    private Future<?> activeVisualization;
    private final AtomicLong visualizationIds = new AtomicLong();
    private long activeVisualizationId;
    private byte[] pendingVisualizationPng;
    /** The rows of the inventory while it is open. */
    private LinearLayout inventoryRows;
    /** Where the package that is being made goes to; null when it is not being exported. */
    private Uri exportingTo;
    /** Counts what has been changed on the plate or in the recipe, so that an answer about how it was before is known to be old. */
    private int changes;
    private final OpenForms openForms = new OpenForms();
    private Future<?> activeCertificateInspection;
    private final AtomicLong certificateInspectionIds = new AtomicLong();
    private long activeCertificateInspectionId;
    private Future<?> activeModeling;
    private final AtomicLong modelingIds = new AtomicLong();
    private long activeModelingId;
    private Future<?> activeBatchSnapshot;
    private Runnable pendingNotificationAction;
    private SliceJobController sliceJobs;
    private BatchSliceJobController batchSliceJobs;
    private ProfileCatalog.Profile profile;
    private Future<?> activeProfileImport;
    private final AtomicLong profileImportIds = new AtomicLong();
    private long activeProfileImportId;
    private Runnable profileImportTimeoutRunnable;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        look = new Look(this);
        colourBars();
        inventoryStore = new InventoryStore(getSharedPreferences("alloy_inventory", MODE_PRIVATE));
        new InventoryReconciliationStore(getSharedPreferences("alloy_inventory_reconciliation", MODE_PRIVATE))
                .drain(inventoryStore);
        importedModelStore = new ImportedModelStore(getSharedPreferences("alloy_model_library", MODE_PRIVATE));
        projectStore = new ProjectStore(getPreferences(MODE_PRIVATE));
        projectHistoryStore = new ProjectHistoryStore(getSharedPreferences("alloy_project_history", MODE_PRIVATE));
        plateStore = new PlateStore(getSharedPreferences("alloy_plates", MODE_PRIVATE));
        modelHistoryStore = new ModelHistoryStore(getSharedPreferences("alloy_model_history", MODE_PRIVATE));
        plateChange = new PlateChange(plateStore, projectStore, modelHistoryStore);
        previousProject = new PreviousProject(getSharedPreferences("alloy_previous_project", MODE_PRIVATE));
        pruneProjectFiles();
        pruneModelCache();
        activePlateIndex = plateStore.activeIndex();
        printerJobStore = new PrinterJobStore(getSharedPreferences("alloy_printer_job", MODE_PRIVATE));
        PrinterJobStore.Job recoveredJob = printerJobStore.recoverAfterRestart(PrinterJobService.ownsAnyJob());
        if (recoveredJob != null && recoveredJob.state == PrinterTransport.State.COMPLETED
                && recoveredJob.filamentMm > 0f) {
            try {
                InventoryReconciliationStore reconciliation = new InventoryReconciliationStore(
                        getSharedPreferences("alloy_inventory_reconciliation", MODE_PRIVATE));
                reconciliation.enqueue(recoveredJob.jobId, recoveredJob.filament,
                        recoveredJob.filamentMm, recoveredJob.filamentDiameterMm);
                reconciliation.drain(inventoryStore);
            } catch (Exception ignored) {
                // The durable queue remains the source of truth for the next launch.
            }
        }
        if (recoveredJob != null && recoveredJob.state == PrinterTransport.State.RECOVERY_REQUIRED) {
            try {
                recoveredArtifact = recoverPrinterArtifact(recoveredJob);
            } catch (Exception ignored) {
                // A missing or evicted artifact never becomes a reason to
                // retry a printer job; the checkpoint remains fail-closed.
            }
        }
        credentialStore = new PrinterCredentialStore(getSharedPreferences("alloy_printer", MODE_PRIVATE));
        visualizationCredentialStore = new VisualizationCredentialStore(
                getSharedPreferences("alloy_visualization", MODE_PRIVATE));
        sliceJobStore = new SliceJobStore(getSharedPreferences("alloy_slice_job", MODE_PRIVATE));
        SliceJobStore.Job existingSlice = sliceJobStore.load();
        boolean liveSlice = existingSlice != null && SliceJobService.ownsJob(existingSlice.jobId);
        SliceJobStore.Job recoveredSlice = sliceJobStore.recoverAfterRestart(liveSlice);
        if (recoveredSlice != null && (recoveredSlice.state == SliceJobStore.State.QUEUED
                || recoveredSlice.state == SliceJobStore.State.RUNNING) && SliceJobService.ownsJob(recoveredSlice.jobId)) {
            activeSliceJobId = recoveredSlice.jobId;
            slicing = true;
        }
        batchSliceJobStore = new BatchSliceJobStore(getSharedPreferences("alloy_batch_slice_job", MODE_PRIVATE));
        BatchSliceJobStore.Job existingBatch = batchSliceJobStore.load();
        boolean liveBatch = existingBatch != null && BatchSliceJobService.ownsJob(existingBatch.jobId);
        BatchSliceJobStore.Job recoveredBatch = batchSliceJobStore.recoverAfterRestart(liveBatch);
        if (recoveredBatch != null && (recoveredBatch.state == BatchSliceJobStore.State.QUEUED
                || recoveredBatch.state == BatchSliceJobStore.State.RUNNING) && BatchSliceJobService.ownsJob(recoveredBatch.jobId)) {
            activeBatchSliceJobId = recoveredBatch.jobId;
            batchSlicing = true;
        }
        try {
            android.content.SharedPreferences profilePreferences = getPreferences(MODE_PRIVATE);
            String bundledPrinterId = profilePreferences.getString(BUNDLED_PROFILE_PRINTER_ID, "bambu.a1-mini");
            String bundledProfileId = profilePreferences.getString(BUNDLED_PROFILE_ID, "");
            profile = bundledProfileId.isEmpty()
                    ? ProfileCatalog.loadInitialByPrinterId(getAssets(), bundledPrinterId)
                    : ProfileCatalog.loadPlanningById(getAssets(), bundledProfileId);
            java.io.File importedProfileFile = new java.io.File(getFilesDir(), IMPORTED_PROFILE_FILE);
            if (importedProfileFile.isFile()) {
                try {
                    try (InputStream input = new java.io.FileInputStream(importedProfileFile)) {
                        profile = ProfileCatalog.load(input);
                    }
                } catch (Exception ignored) {
                    // A damaged private override must fall back to the
                    // packaged profile rather than leaving an un-applied
                    // recipe in memory.
                }
            }
            profile.applyTo(config);
        } catch (Exception ignored) {
            // Keep the conservative in-code defaults if the packaged profile is unavailable.
        }
        projectStore.restoreRecipe(config);
        try {
            plateStore.fillPackingWidth(PlateStore.packingWidthBefore(config));
            modelHistoryStore.fillPackingWidth(PlateStore.packingWidthBefore(config));
        } catch (RuntimeException full) {
            // No room for it on the phone: the plates open as they always did, and the next start tries again.
            android.util.Log.w("Alloy", "The layout of older plates could not be kept", full);
        }
        SlicerEngine engine = BuildConfig.NATIVE_ENGINE_ENABLED
                ? new NativeSlicerEngine(getCacheDir(), BuildConfig.NATIVE_ENGINE_VERIFIED)
                : new LegacyOfflineEngine();
        sliceJobs = new SliceJobController(engine);
        batchSliceJobs = new BatchSliceJobController(engine);
        buildUi();
        registerPrinterEvents();
        registerSliceEvents();
        registerBatchSliceEvents();
        refreshPrinterUi();
        refreshSliceUi();
        refreshBatchSliceUi();
        clearOldSliceFolders();
        // The intent stays with the screen for good, so its file is opened on a first start only: not when Android recreates the screen,
        // and not when an old task is picked from Recents.
        ArrayList<Uri> incoming = new ArrayList<>();
        if (state != null) {
            incoming = IncomingFiles.parse(state.getStringArrayList(STATE_INCOMING_MODELS));
        } else if (getIntent() != null && (getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) {
            incoming = modelUrisFromIntent(getIntent());
            for (Uri file : incoming) rememberUriPermission(file, getIntent().getFlags());
        }
        boolean restoring = restoreSavedPlate();
        if (!incoming.isEmpty()) openIncoming(incoming);
        else if (!restoring) {
            // Someone who left an empty plate open finds it empty; the first model is for an app that holds none yet.
            if (anyPlateHoldsAModel()) sayPlateIsEmpty();
            else openFirstModel();
        }
        if (incoming.isEmpty()) scheduleFirstRunOnboarding();
    }

    /** The theme that was chosen in the menu, where it is not the phone's own. */
    @Override protected void attachBaseContext(android.content.Context base) { super.attachBaseContext(ThemeChoice.applied(base)); }

    /** The phone went from light to dark, or back: everything is drawn anew, and whatever was open or under way stays as it is. */
    @Override public void onConfigurationChanged(android.content.res.Configuration next) {
        super.onConfigurationChanged(next);
        Look now = new Look(this);
        if (now.dark == look.dark) return;
        look = now;
        dialogContext = null;
        redrawScreen();
    }

    private void colourBars() {
        Window window = getWindow();
        window.setStatusBarColor(look.ground);
        window.setNavigationBarColor(look.ground);
        window.setBackgroundDrawable(new ColorDrawable(look.ground));
        window.getDecorView().setSystemUiVisibility(look.dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
    }

    private void redrawScreen() {
        final CharSequence said = status.getText(), known = details.getText();
        final String name = headerView.shown();
        final boolean paths = viewport.isToolpathOnly();
        final int layer = viewport.getSelectedLayer(), part = viewport.getSelectedPart();
        viewport.onHostPause();
        screenLayout = null;
        colourBars();
        buildUi();
        headerView.show(name);
        status.setText(said);
        details.setText(known);
        viewport.setModel(model);
        viewport.setResult(slice);
        viewport.setToolpathOnly(paths);
        viewport.setSelectedLayer(layer);
        viewport.setSelectedPart(part);
        if (onScreen) viewport.onHostResume();
        refreshActions();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (incomingModels != null) state.putStringArrayList(STATE_INCOMING_MODELS, IncomingFiles.texts(incomingModels));
    }

    /** Starts bringing back the plate that was open; false when there is none. */
    private boolean restoreSavedPlate() {
        PlateStore.Plate activePlate = plateStore.activePlate();
        if (!activePlate.uris.isEmpty()) {
            // Until the model is loaded the screen knows less than the saved plate, so it must not save over it.
            plateChange.begin(activePlate);
            loadUris(activePlate.uris, activePlate.names, true);
            return true;
        }
        ProjectStore.SavedProject saved = projectStore.savedProject();
        if (saved == null) return false;
        plateChange.begin(new PlateStore.Plate(activePlateIndex, "", new ArrayList<>(saved.uris), new ArrayList<>(saved.names),
                projectStore.savedScale(), projectStore.savedRotation(), projectStore.savedTiltX(), projectStore.savedTiltY(),
                projectStore.savedSelectedPart(), projectStore.savedPartTransforms(PlateStore.MAX_PART_TRANSFORMS), projectStore.savedGeometryRepair()));
        loadUris(saved.uris, saved.names, true);
        return true;
    }

    private boolean anyPlateHoldsAModel() {
        for (PlateStore.Plate plate : plateStore.plates()) if (!plate.uris.isEmpty()) return true;
        return false;
    }

    private void openIncoming(ArrayList<Uri> sources) {
        incomingModels = sources;
        whenRestored(() -> importUris(sources, null, null));
    }

    /** Runs now, or once the saved plate and its results are back: an answer from a file picker can arrive before they are. */
    private void whenRestored(Runnable action) {
        if (importing || batchRestoring) afterRestore.add(action);
        else action.run();
    }

    /** As above, and once the finished slice that belongs to the plate has been read too. */
    private void whenSliceIsBack(Runnable action) {
        if (importing || batchRestoring || shownSlice.isReading()) afterRestore.add(() -> whenSliceIsBack(action));
        else action.run();
    }

    private void runAfterRestore() {
        if (importing || batchRestoring || afterRestore.isEmpty()) return;
        ArrayList<Runnable> waiting = new ArrayList<>(afterRestore);
        afterRestore.clear();
        for (Runnable action : waiting) mainHandler.post(() -> { if (!isFinishing()) whenRestored(action); });
    }

    private void openFirstModel() {
        // Give a fresh install an immediately inspectable 3D model.
        // Owner visual-review builds add the supplied Redmagic
        // design through an optional catalog overlay; ordinary
        // builds retain the Alloy-authored showcase. Both paths
        // materialize through the same offline cache boundary.
        ModelCatalog.Entry ownerStartup = privateOwnerStartupModel();
        if (ownerStartup == null) loadShowcaseModel();
        else loadAssetModel(ownerStartup.assetPath, ownerStartup.name);
        openingPrivateA1Study = hasBundledA1Reference();
        // The supplied handoff is an immersive presentation first,
        // not merely a slicer canvas. Make that experience visible
        // once on a genuinely fresh install, or once after a
        // visual-review upgrade; subsequent launches return
        // directly to the project so this never becomes a
        // blocking welcome screen. The old boolean is retained
        // for backwards compatibility but the versioned marker
        // makes the upgrade path explicit.
        int introVersion = 0;
        try {
            introVersion = getPreferences(MODE_PRIVATE)
                    .getInt(IMMERSIVE_INTRO_VERSION, 0);
        } catch (ClassCastException ignored) {
            // A very early build used only IMMERSIVE_INTRO_SHOWN;
            // treat that legacy preference shape as version zero.
        }
        if (introVersion < CURRENT_IMMERSIVE_INTRO_VERSION && !firstRunOnboardingPending()) {
            getPreferences(MODE_PRIVATE).edit()
                    .putInt(IMMERSIVE_INTRO_VERSION, CURRENT_IMMERSIVE_INTRO_VERSION)
                    .putBoolean(IMMERSIVE_INTRO_SHOWN, true)
                    .apply();
            mainHandler.postDelayed(() -> {
                if (isFinishing() || model == null) return;
                // The private visual-review build is meant to
                // make the supplied A1 Mini study discoverable
                // immediately: land on the machine, receding
                // plates and scale props first. The supplied
                // Redmagic/box/parts catalog remains available
                // through the model workspace and atlas.
                if (hasBundledA1Reference()) {
                    openingPrivateA1Study = false;
                    showPrinterStudy();
                }
                else showImmersiveView();
            }, 350L);
        }
    }

    /**
     * Ask only when the user starts a background-capable job. Requesting this
     * on launch obscures the first-run 3D study and gives no context for why
     * Alloy needs notifications. The job still starts if the user declines.
     */
    private void requestNotificationPermissionIfNeeded(Runnable afterPermission) {
        if (afterPermission == null) return;
        if (Build.VERSION.SDK_INT < 33
                || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
                || getPreferences(MODE_PRIVATE).getBoolean(NOTIFICATION_PERMISSION_PROMPTED, false)) {
            afterPermission.run();
            return;
        }
        pendingNotificationAction = afterPermission;
        getPreferences(MODE_PRIVATE).edit().putBoolean(NOTIFICATION_PERMISSION_PROMPTED, true).apply();
        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQUEST_NOTIFICATIONS);
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_NOTIFICATIONS) {
            Runnable afterPermission = pendingNotificationAction;
            pendingNotificationAction = null;
            if (grantResults == null || grantResults.length == 0
                    || grantResults[0] != PackageManager.PERMISSION_GRANTED) {
                say.briefly("Notifications are off. Alloy shows the progress itself.");
            }
            if (afterPermission != null) mainHandler.post(afterPermission);
        }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        ArrayList<Uri> incoming = modelUrisFromIntent(intent);
        if (incoming.isEmpty()) return;
        for (Uri file : incoming) rememberUriPermission(file, intent.getFlags());
        openIncoming(incoming);
    }

    /** While a job runs its plate stays as it is, wherever a new model comes from; this says so. A job can outlive the screen that started it. */
    private boolean openingWaits() {
        if (!printerBusy && !slicing && !batchSlicing && !projectTransferring && !batchTransferring) return false;
        incomingModels = null;
        sayWait();
        return true;
    }

    /** Accept both normal file opens and Android share-sheet handoffs of one or several files. */
    @SuppressWarnings("deprecation")
    static ArrayList<Uri> modelUrisFromIntent(Intent intent) {
        if (intent == null) return new ArrayList<>();
        Object stream = Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction()) ? intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
                : intent.getParcelableExtra(Intent.EXTRA_STREAM);
        return IncomingFiles.of(intent.getData(), stream);
    }

    private void registerPrinterEvents() {
        printerEventReceiver = new BroadcastReceiver() {
            @Override public void onReceive(android.content.Context context, Intent intent) {
                handlePrinterEvent(intent);
            }
        };
        IntentFilter filter = new IntentFilter(PrinterJobService.ACTION_STATUS);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(printerEventReceiver, filter, RECEIVER_NOT_EXPORTED);
        else registerReceiver(printerEventReceiver, filter);
    }

    private void registerSliceEvents() {
        sliceEventReceiver = new BroadcastReceiver() {
            @Override public void onReceive(android.content.Context context, Intent intent) {
                handleSliceEvent(intent);
            }
        };
        IntentFilter filter = new IntentFilter(SliceJobService.ACTION_STATUS);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(sliceEventReceiver, filter, RECEIVER_NOT_EXPORTED);
        else registerReceiver(sliceEventReceiver, filter);
    }

    private void registerBatchSliceEvents() {
        batchSliceEventReceiver = new BroadcastReceiver() {
            @Override public void onReceive(android.content.Context context, Intent intent) {
                handleBatchSliceEvent(intent);
            }
        };
        IntentFilter filter = new IntentFilter(BatchSliceJobService.ACTION_STATUS);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(batchSliceEventReceiver, filter, RECEIVER_NOT_EXPORTED);
        else registerReceiver(batchSliceEventReceiver, filter);
    }

    private void handleBatchSliceEvent(Intent intent) {
        if (intent == null || batchSliceJobStore == null || status == null) return;
        String jobId = intent.getStringExtra(BatchSliceJobService.EXTRA_JOB_ID);
        BatchSliceJobStore.Job current = batchSliceJobStore.load();
        if (current == null || jobId == null || !jobId.equals(current.jobId)) return;
        BatchSliceJobStore.State state;
        try { state = BatchSliceJobStore.State.valueOf(intent.getStringExtra(BatchSliceJobService.EXTRA_STATE)); }
        catch (Exception ignored) { return; }
        int progress = intent.getIntExtra(BatchSliceJobService.EXTRA_PROGRESS, current.progress);
        String phase = intent.getStringExtra(BatchSliceJobService.EXTRA_PHASE);
        String detail = intent.getStringExtra(BatchSliceJobService.EXTRA_DETAIL);
        if (state == BatchSliceJobStore.State.QUEUED || state == BatchSliceJobStore.State.RUNNING) {
            activeBatchSliceJobId = jobId;
            batchSlicing = true;
            status.setText("All plates" + (progress < 0 ? "" : "  ·  " + progress + "%")
                    + "  ·  " + (phase == null || phase.length() == 0 ? "slicing" : phase));
        } else if (state == BatchSliceJobStore.State.COMPLETED) {
            activeBatchSliceJobId = null;
            batchSlicing = false;
            status.setText("Reading the sliced plates…");
            refreshActions();
            restoreForegroundBatchAsync(true);
            return;
        } else if (state == BatchSliceJobStore.State.CANCELLED) {
            activeBatchSliceJobId = null;
            batchSlicing = false;
            status.setText(model == null ? "Add a model to begin" : READY + "  ·  stopped");
        } else if (state == BatchSliceJobStore.State.RECOVERY_REQUIRED) {
            activeBatchSliceJobId = null;
            batchSlicing = false;
            status.setText(model == null ? "Add a model to begin" : READY + "  ·  slice the plates again");
        } else if (state == BatchSliceJobStore.State.FAILED) {
            activeBatchSliceJobId = null;
            batchSlicing = false;
            status.setText(model == null ? "Add a model to begin" : JobNotice.onScreen(detail, true));
        }
        refreshActions();
    }

    private void refreshBatchSliceUi() {
        if (batchSliceJobStore == null || status == null) return;
        BatchSliceJobStore.Job job = batchSliceJobStore.load();
        if (job == null) return;
        if ((job.state == BatchSliceJobStore.State.QUEUED || job.state == BatchSliceJobStore.State.RUNNING)
                && BatchSliceJobService.ownsJob(job.jobId)) {
            activeBatchSliceJobId = job.jobId;
            batchSlicing = true;
            status.setText("All plates  ·  " + (job.progress > 0 ? job.progress + "%  ·  " : "") + job.phase);
        } else if (job.state == BatchSliceJobStore.State.COMPLETED && model != null && lastBatch == null) {
            restoreForegroundBatchAsync(false);
        } else if (job.state == BatchSliceJobStore.State.FAILED && !batchSlicing && model != null && slice == null) {
            status.setText(JobNotice.onScreen(job.detail, true));
        } else if (job.state == BatchSliceJobStore.State.RECOVERY_REQUIRED && !batchSlicing) {
            status.setText(model == null ? "Add a model to begin" : READY + "  ·  slice the plates again");
        }
        refreshActions();
    }

    /** Rehydrate a completed durable batch only when its project fingerprint still matches. */
    private void restoreForegroundBatchAsync(boolean showSummary) {
        if (batchRestoring || batchSliceJobStore == null || model == null) return;
        BatchSliceJobStore.Job job = batchSliceJobStore.load();
        if (job == null || job.state != BatchSliceJobStore.State.COMPLETED) return;
        final String jobId = job.jobId;
        final ArrayList<PlateStore.Plate> currentPlates = plateStore.plates();
        final Slicer.Config currentConfig = config.copy();
        final String currentProjectHash;
        try { currentProjectHash = BatchSliceRequestStore.fingerprint(currentPlates, currentConfig); }
        catch (Exception error) { return; }
        batchRestoring = true;
        activeBatchSnapshot = importExecutor.submit(() -> {
            try {
                BatchSliceRequestStore.Request request = BatchSliceRequestStore.read(getFilesDir(), jobId);
                boolean same = request.projectSha256.equalsIgnoreCase(currentProjectHash) && SliceRestore.sameConfig(request.config, currentConfig);
                if (!same && !showSummary) {
                    // Edited since: nothing to restore, and nothing anyone has to know.
                    mainHandler.post(() -> {
                        batchRestoring = false;
                        activeBatchSnapshot = null;
                        runAfterRestore();
                    });
                    return;
                }
                if (!same)
                    throw new IOException("the plates or the recipe have changed since");
                BatchSliceJobController.BatchResult restored = BatchSliceResultStore.read(getFilesDir(), getContentResolver(), request,
                        BatchSliceRequestStore.jobDirectory(getFilesDir(), jobId));
                mainHandler.post(() -> {
                    batchRestoring = false;
                    activeBatchSnapshot = null;
                    runAfterRestore();
                    if (!jobId.equals(activeBatchJobIdOrEmpty()) || isFinishing()) return;
                    lastBatch = restored;
                    lastBatchJobId = jobId;
                    openFinishedSlice(true, false);
                    status.setText("Sliced  ·  " + restored.plates.size() + " plates ready");
                    details.setText(String.format(Locale.US, "%d plates  ·  %d layers  ·  %.0f mm of filament  ·  %s",
                            restored.plates.size(), restored.totalLayers(), restored.totalFilamentMm(),
                            restored.totalPrintTimeSeconds() > 0f ? formatDuration(restored.totalPrintTimeSeconds()) : "time pending"));
                    refreshActions();
                    if (showSummary) showBatchSummary(restored);
                });
            } catch (Exception | OutOfMemoryError error) {
                mainHandler.post(() -> {
                    batchRestoring = false;
                    activeBatchSnapshot = null;
                    runAfterRestore();
                    if (isFinishing()) return;
                    status.setText(READY + "  ·  slice the plates again");
                    refreshActions();
                    say.stays("The sliced plates cannot be used: " + JobFailure.reason(error));
                });
            }
        });
    }

    private String activeBatchJobIdOrEmpty() {
        BatchSliceJobStore.Job job = batchSliceJobStore == null ? null : batchSliceJobStore.load();
        return job == null ? "" : job.jobId;
    }

    private void handleSliceEvent(Intent intent) {
        if (intent == null || sliceJobStore == null) return;
        String jobId = intent.getStringExtra(SliceJobService.EXTRA_JOB_ID);
        SliceJobStore.Job current = sliceJobStore.load();
        if (current == null || jobId == null || !jobId.equals(current.jobId)) return;
        SliceJobStore.State state;
        try { state = SliceJobStore.State.valueOf(intent.getStringExtra(SliceJobService.EXTRA_STATE)); }
        catch (Exception ignored) { return; }
        int progress = intent.getIntExtra(SliceJobService.EXTRA_PROGRESS, current.progress);
        String phase = intent.getStringExtra(SliceJobService.EXTRA_PHASE);
        String detail = intent.getStringExtra(SliceJobService.EXTRA_DETAIL);
        if (state == SliceJobStore.State.QUEUED || state == SliceJobStore.State.RUNNING) {
            activeSliceJobId = jobId;
            slicing = true;
            status.setText("Slice  ·  " + (progress < 0 ? "working" : progress + "%")
                    + "  ·  " + (phase == null || phase.length() == 0 ? "processing" : phase));
            showSliceProgressLoader(progress, phase);
        } else if (state == SliceJobStore.State.COMPLETED) {
            activeSliceJobId = null;
            slicing = false;
            dismissSliceProgressLoader();
            status.setText(model == null ? "Add a model to begin" : OPENING_SLICE);
            openFinishedSlice(true, true);
        } else if (state == SliceJobStore.State.CANCELLED) {
            activeSliceJobId = null;
            slicing = false;
            dismissSliceProgressLoader();
            status.setText(model == null ? "Add a model to begin" : READY + "  ·  stopped");
        } else if (state == SliceJobStore.State.RECOVERY_REQUIRED) {
            activeSliceJobId = null;
            slicing = false;
            dismissSliceProgressLoader();
            status.setText(model == null ? "Add a model to begin" : READY + "  ·  slice again");
        } else if (state == SliceJobStore.State.FAILED) {
            activeSliceJobId = null;
            slicing = false;
            dismissSliceProgressLoader();
            status.setText(model == null ? "Add a model to begin" : JobNotice.onScreen(detail, false));
        }
        refreshActions();
    }

    private void refreshSliceUi() {
        if (sliceJobStore == null || status == null) return;
        SliceJobStore.Job job = sliceJobStore.load();
        if (job == null) return;
        if ((job.state == SliceJobStore.State.QUEUED || job.state == SliceJobStore.State.RUNNING)
                && SliceJobService.ownsJob(job.jobId)) {
            activeSliceJobId = job.jobId;
            slicing = true;
            status.setText("Slice  ·  " + (job.progress > 0 ? job.progress + "%  ·  " : "") + job.phase);
            showSliceProgressLoader(job.progress, job.phase);
        } else if (job.state == SliceJobStore.State.COMPLETED && model != null) {
            dismissSliceProgressLoader();
            openFinishedSlice(false, false);
        } else if (job.state == SliceJobStore.State.FAILED && model != null && slice == null) {
            dismissSliceProgressLoader();
            status.setText(JobNotice.onScreen(job.detail, false));
        }
        refreshActions();
    }

    /**
     * Slicing happens in a durable foreground service. This surface mirrors
     * its actual progress and offers a visible cancellation route; it never
     * manufactures completion just to make the animation look polished.
     */
    private void showSliceProgressLoader(int progress, String phase) {
        if (isFinishing()) return;
        if (sliceProgressDialog == null) {
            sliceProgressDialog = new Dialog(this);
            sliceProgressDialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
            sliceProgressDialog.setCancelable(false);
            FrameLayout page = new FrameLayout(this);
            page.setBackgroundColor(look.ground);
            sliceProgressLoader = new FilamentSweepLoader(this);
            page.addView(sliceProgressLoader, new FrameLayout.LayoutParams(-1, -1));
            // Back puts the app away; the slice goes on and says when it is done.
            sliceProgressDialog.setOnKeyListener((dialog, key, event) -> {
                if (key != android.view.KeyEvent.KEYCODE_BACK) return false;
                if (event.getAction() == android.view.KeyEvent.ACTION_UP) moveTaskToBack(true);
                return true;
            });
            Button stop = look.button("Stop slicing", v -> askToStop(this::cancelSlice));
            FrameLayout.LayoutParams stopPlace = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
            stopPlace.topMargin = dp(24);
            page.addView(stop, stopPlace);
            clearOfBars(page, false);
            sliceProgressDialog.setContentView(page);
            Window dialogWindow = sliceProgressDialog.getWindow();
            if (dialogWindow != null) {
                dialogWindow.setBackgroundDrawable(new ColorDrawable(look.ground));
                dialogWindow.setDimAmount(0f);
            }
        }
        sliceProgressLoader.setProgress(progress, phase);
        if (!sliceProgressDialog.isShowing()) {
            sliceProgressDialog.show();
            Window dialogWindow = sliceProgressDialog.getWindow();
            if (dialogWindow != null) dialogWindow.setLayout(-1, -1);
        }
    }

    private void dismissSliceProgressLoader() {
        if (sliceProgressDialog != null && sliceProgressDialog.isShowing()) sliceProgressDialog.dismiss();
        sliceProgressDialog = null;
        sliceProgressLoader = null;
    }

    /**
     * Shows the finished slice of what is on screen, if there is one and it was made from exactly this model and recipe. It is read and
     * checked away from the screen's thread, and dropped when the model, the recipe or the plate has changed by the time it is there.
     */
    private void openFinishedSlice(boolean asked, boolean sayWhenMissing) {
        if (model == null || slicing || batchSlicing) return;
        final MeshModel onScreen = model;
        final Slicer.Config recipe = config.copy();
        final int plate = activePlateIndex;
        boolean inBatch = false;
        if (lastBatch != null) for (BatchSliceJobController.PlateResult result : lastBatch.plates) inBatch |= result.plate.index == plate;
        final String batchJob = inBatch ? lastBatchJobId : null;
        final SliceJobStore.Job job = inBatch || sliceJobStore == null ? null : sliceJobStore.load();
        if (!inBatch && (job == null || job.state != SliceJobStore.State.COMPLETED)) return;
        final long ticket = shownSlice.begin(inBatch ? batchJob + "/" + plate : job.jobId, asked);
        if (ticket == 0L) return;
        if (activeSliceReading != null) activeSliceReading.cancel(true);
        activeSliceReading = sliceFiles.submit(() -> {
            SliceRestore.Found found = null;
            try {
                found = batchJob != null ? SliceRestore.plate(getFilesDir(), batchJob, plate)
                        : SliceRestore.single(getFilesDir(), job, onScreen, recipe);
            } catch (Exception | OutOfMemoryError error) {
                android.util.Log.w("Alloy", "The finished slice could not be read", error);
            }
            final SliceRestore.Found result = found;
            mainHandler.post(() -> {
                sliceRead(ticket, result, sayWhenMissing);
                runAfterRestore();
            });
        });
    }

    private void sliceRead(long ticket, SliceRestore.Found found, boolean sayWhenMissing) {
        if (isFinishing()) return;
        if (found == null) {
            if (!shownSlice.failed(ticket)) return;
            // The end of a slice may have announced a result that somebody else was already reading.
            if (!sayWhenMissing && !OPENING_SLICE.contentEquals(status.getText())) return;
            status.setText(READY + "  ·  slice again");
            refreshActions();
            say.stays("The sliced file cannot be read back, so it is not used. Slice again.");
            return;
        }
        if (!shownSlice.arrived(ticket)) return;
        slice = found.slice;
        stagedArtifact = found.artifact;
        viewport.setResult(slice);
        headerView.show(model.displayName);
        status.setText("Sliced  ·  " + slice.layers.size() + " layers");
        details.setText(String.format(Locale.US, resultMark(slice) + "%.0f mm of filament  ·  %s%s", slice.filamentMm,
                slice.printTimeSeconds < 0f ? "time not known" : formatDuration(slice.printTimeSeconds), slice.warnings == 0 ? "" : "  ·  " + slice.warnings + (slice.warnings == 1 ? " warning" : " warnings")));
        refreshActions();
    }

    /** Clears the folders of slices that are neither on screen nor running nor the last finished one. */
    private void clearOldSliceFolders() {
        ArrayList<String> needed = new ArrayList<>();
        SliceJobStore.Job single = sliceJobStore == null ? null : sliceJobStore.load();
        BatchSliceJobStore.Job batch = batchSliceJobStore == null ? null : batchSliceJobStore.load();
        needed.add(single == null ? null : single.jobId);
        needed.add(batch == null ? null : batch.jobId);
        needed.add(activeSliceJobId);
        needed.add(activeBatchSliceJobId);
        needed.add(SliceJobService.runningJob());
        needed.add(BatchSliceJobService.runningJob());
        if (lastBatch != null) needed.add(lastBatchJobId);
        // In line with the requests, which are written on the same thread: a new one is either named here or not there yet.
        importExecutor.submit(() -> JobFolders.clear(getFilesDir(), needed));
    }

    private void handlePrinterEvent(Intent intent) {
        if (intent == null || printerJobStore == null) return;
        String jobId = intent.getStringExtra(PrinterJobService.EXTRA_JOB_ID);
        PrinterJobStore.Job current = printerJobStore.load();
        if (current == null || jobId == null || !jobId.equals(current.jobId)) return;
        String encoded = intent.getStringExtra(PrinterJobService.EXTRA_STATE);
        PrinterTransport.State state;
        try { state = PrinterTransport.State.valueOf(encoded); }
        catch (Exception ignored) { return; }
        int progress = intent.getIntExtra(PrinterJobService.EXTRA_PROGRESS, -1);
        String phase = intent.getStringExtra(PrinterJobService.EXTRA_PHASE);
        String detail = intent.getStringExtra(PrinterJobService.EXTRA_DETAIL);
        if (state == PrinterTransport.State.UPLOADING && progress >= 0) {
            status.setText("Printer  ·  " + progress + "%  ·  " + (phase == null ? "Sending the file" : phase));
        } else if (state == PrinterTransport.State.UPLOADED) {
            activePrinterJobId = current.jobId;
            activePrinterTarget = printerTarget(current);
            printActive = false;
            printerBusy = false;
            recoverUploadedArtifact(current);
            status.setText("Printer  ·  file sent  ·  ready to start");
        } else if (state == PrinterTransport.State.CONNECTING || state == PrinterTransport.State.START_REQUESTED
                || state == PrinterTransport.State.RUNNING || state == PrinterTransport.State.PAUSE_REQUESTED
                || state == PrinterTransport.State.PAUSED || state == PrinterTransport.State.RESUME_REQUESTED
                || state == PrinterTransport.State.CANCEL_REQUESTED) {
            activePrinterJobId = current.jobId;
            activePrinterTarget = printerTarget(current);
            printActive = state == PrinterTransport.State.START_REQUESTED
                    || state == PrinterTransport.State.RUNNING || state == PrinterTransport.State.PAUSE_REQUESTED
                    || state == PrinterTransport.State.PAUSED || state == PrinterTransport.State.RESUME_REQUESTED
                    || state == PrinterTransport.State.CANCEL_REQUESTED;
            printerBusy = true;
            status.setText("Printer  ·  " + JobNotice.printer(state, detail));
            // The print goes on, so the state alone would not say that the tap did nothing.
            if (intent.getBooleanExtra(PrinterJobService.EXTRA_REFUSED, false) && detail != null && detail.length() > 0)
                say.stays(detail);
        } else if (state == PrinterTransport.State.RECOVERY_REQUIRED) {
            printActive = false;
            printerBusy = false;
            activePrinterTarget = null;
            activePrinterJobId = null;
            recoverUploadedArtifact(current);
            status.setText("Printer  ·  look at the last job");
        } else if (state == PrinterTransport.State.FAILED || state == PrinterTransport.State.COMPLETED
                || state == PrinterTransport.State.CANCELLED) {
            printActive = false;
            printerBusy = false;
            activePrinterTarget = null;
            activePrinterJobId = null;
            if (state == PrinterTransport.State.COMPLETED) updateInventorySummary();
            status.setText("Printer  ·  " + JobNotice.printer(state));
            if (state == PrinterTransport.State.FAILED && detail != null && detail.length() > 0)
                say.stays("The printer stopped: " + detail);
        }
        refreshActions();
    }

    private void refreshPrinterUi() {
        if (printerJobStore == null) return;
        PrinterJobStore.Job job = printerJobStore.load();
        if (job == null) return;
        if (job.state == PrinterTransport.State.UPLOADED || job.state == PrinterTransport.State.RECOVERY_REQUIRED)
            recoverUploadedArtifact(job);
        if (job.state == PrinterTransport.State.CONNECTING || job.state == PrinterTransport.State.UPLOADING
                || job.state == PrinterTransport.State.START_REQUESTED || job.state == PrinterTransport.State.RUNNING
                || job.state == PrinterTransport.State.PAUSE_REQUESTED || job.state == PrinterTransport.State.PAUSED
                || job.state == PrinterTransport.State.RESUME_REQUESTED || job.state == PrinterTransport.State.CANCEL_REQUESTED) {
            activePrinterJobId = job.jobId;
            activePrinterTarget = printerTarget(job);
            printActive = job.state == PrinterTransport.State.START_REQUESTED
                    || job.state == PrinterTransport.State.RUNNING || job.state == PrinterTransport.State.PAUSE_REQUESTED
                    || job.state == PrinterTransport.State.PAUSED || job.state == PrinterTransport.State.RESUME_REQUESTED
                    || job.state == PrinterTransport.State.CANCEL_REQUESTED;
            printerBusy = true;
            status.setText("Printer  ·  " + JobNotice.printer(job.state, job.detail));
        } else if (job.state == PrinterTransport.State.UPLOADED) {
            activePrinterJobId = job.jobId;
            activePrinterTarget = printerTarget(job);
            printActive = false;
            printerBusy = false;
            status.setText("Printer  ·  file sent  ·  ready to start");
        } else if (job.state == PrinterTransport.State.RECOVERY_REQUIRED) {
            activePrinterTarget = null;
            activePrinterJobId = null;
            printActive = false;
            printerBusy = false;
        }
        refreshActions();
    }

    private void recoverUploadedArtifact(PrinterJobStore.Job job) {
        // Already checked, and still the same file: coming back to the app does not check it again.
        if (recoveredArtifact != null && recoveredArtifact.displayName.equals(job.artifactName) && recoveredArtifact.sha256.equalsIgnoreCase(job.artifactSha256)
                && recoveredArtifact.sourceFile.length() == job.artifactSize) return;
        try {
            recoveredArtifact = recoverPrinterArtifact(job);
        } catch (Exception ignored) {
            recoveredArtifact = null;
        }
    }

    private PrinterTransport.Artifact recoverPrinterArtifact(PrinterJobStore.Job job) throws Exception {
        if (BuildConfig.PHYSICAL_PILOT_ENABLED) {
            return ArtifactStore.recoverForA1MiniNoSupportPilot(getFilesDir(), job.artifactName,
                    job.artifactSize, job.artifactSha256);
        }
        return ArtifactStore.recoverForPhysicalPrint(getFilesDir(), job.artifactName,
                job.artifactSize, job.artifactSha256);
    }

    private PrinterTransport.PrinterTarget printerTarget(PrinterJobStore.Job job) {
        try { return new PrinterTransport.PrinterTarget(job.printerName, job.host, job.serial); }
        catch (Exception ignored) { return null; }
    }

    /**
     * Android 15 draws every window of the app under the system bars, dialogs that fill the screen included. This keeps what is on a page
     * clear of them, of a camera cutout, and on pages with a field also of the keyboard.
     */
    static void clearOfBars(View page, boolean keyboard) {
        final int left = page.getPaddingLeft(), top = page.getPaddingTop(), right = page.getPaddingRight(), bottom = page.getPaddingBottom();
        page.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                        | (keyboard ? WindowInsets.Type.ime() : 0));
                view.setPadding(left + bars.left, top + bars.top, right + bars.right, bottom + bars.bottom);
            } else {
                view.setPadding(left + insets.getSystemWindowInsetLeft(), top + insets.getSystemWindowInsetTop(),
                        right + insets.getSystemWindowInsetRight(), bottom + insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
    }

    private void buildUi() {
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(look.ground);
        root.setPadding(dp(16), 0, dp(16), dp(4));
        clearOfBars(root, false);
        root.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            float density = getResources().getDisplayMetrics().density;
            // The rows above the view grow with large letters. Beside the view they are not laid out.
            int above = screenLayout == null || screenLayout.beside ? 0 : Math.round((headerView.getHeight() + status.getHeight()) / density);
            ScreenLayout next = ScreenLayout.of(Math.round((right - left - view.getPaddingLeft() - view.getPaddingRight()) / density),
                    Math.round((bottom - top - view.getPaddingTop() - view.getPaddingBottom()) / density), above);
            // Rows cannot move while they are being laid out.
            if (!next.same(screenLayout)) view.post(() -> arrangeScreen(next));
        });

        headerView = new HeaderBar(this, look, v -> undoModel(), v -> redoModel(), v -> showProjectMenu());
        headerView.show("New project");

        status = label("Add a model to begin", 13, look.dim);
        status.setGravity(Gravity.CENTER_VERTICAL);
        status.setPadding(dp(2), dp(2), dp(2), dp(4));

        workspace = new FrameLayout(this);
        workspace.setBackground(look.card());
        workspace.setClipToOutline(true);
        viewport = new ViewportView(this);
        viewport.setNightStage(look.dark);
        viewport.setPartSelectionListener(part -> {
            if (model == null || model.parts == null || part < 0 || part >= model.parts.length) return;
            if (!modelUris.isEmpty()) projectStore.saveSelectedPart(part);
            saveCurrentPlate();
            status.setText("Prepare  ·  " + model.parts[part].name + " is chosen");
        });
        workspace.addView(viewport, new FrameLayout.LayoutParams(-1, -1));

        LinearLayout tools = new LinearLayout(this);
        tools.setOrientation(LinearLayout.VERTICAL);
        tools.setBackground(look.glass());
        tools.addView(look.control(R.drawable.ic_fit, "Fit", "Fit the model in view", v -> viewport.fitModel()));
        tools.addView(look.control(R.drawable.ic_reset, "Reset", "Reset the view", v -> viewport.resetView()));
        tools.addView(look.control(R.drawable.ic_full_view, "Full", "Full view of the model", v -> showImmersiveView()));
        FrameLayout.LayoutParams toolsPlace = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.END);
        toolsPlace.setMargins(0, dp(10), dp(10), 0);
        workspace.addView(tools, toolsPlace);
        // Below each other, and side by side where the row of pills needs the height.
        workspace.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            int turned = bottom - top < dp(260) * Math.max(1f, getResources().getConfiguration().fontScale) ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL;
            if (turned != tools.getOrientation()) view.post(() -> tools.setOrientation(turned));
        });

        // The corners around the model; the middle stays free.
        printerMarker = marker(R.drawable.ic_printer, "Printer", profilePrinterLabel(), v -> showPrinterStatus(), Gravity.BOTTOM | Gravity.START, 10);
        materialMarker = marker(R.drawable.ic_spool, "Material", profileMaterialLabel(), v -> showRecipe(RecipeSection.MATERIAL), Gravity.BOTTOM | Gravity.START, 66);
        qualityMarker = marker(R.drawable.ic_layers, "Layers", "", v -> showRecipe(RecipeSection.LAYERS), Gravity.BOTTOM | Gravity.END, 10);
        supportsMarker = marker(R.drawable.ic_supports, "Supports", "", v -> showRecipe(RecipeSection.SUPPORTS), Gravity.BOTTOM | Gravity.END, 66);
        plateMarker = marker(R.drawable.ic_plate, "Plate", Integer.toString(activePlateIndex + 1), v -> showPlates(), Gravity.TOP | Gravity.START, 10);
        new StagePills(this, workspace, new View[]{tools}, plateMarker, qualityMarker, supportsMarker, materialMarker, printerMarker);

        inventoryView = buildInventoryStrip();

        details = label(emptyPlateDetails(), 12, look.dim);
        details.setGravity(Gravity.CENTER_VERTICAL);
        details.setPadding(dp(2), dp(4), dp(2), dp(4));
        details.setOnClickListener(v -> showParts());

        arcNavigation = new ArcNavigationBar(this);
        arcNavigation.setListener(new ArcNavigationBar.Listener() {
            @Override public void onContext() { openArcContext(); }
            @Override public void onSearch() { showModelLibrary(); }
            @Override public void onAlerts() { showPrinterReadiness(); }
            @Override public void onHome() {
                if (viewport != null) viewport.resetView();
                status.setText(model == null ? "Add a model to begin" : READY);
            }
            @Override public void onLibrary() { showModelLibrary(); }
            @Override public void onPrepare() { showPrepare(); }
            @Override public void onHistory() { showModelHistory(); }
            @Override public void onMore() { showMoreActions(); }
        });

        layerInspector = new LinearLayout(this);
        layerInspector.setOrientation(LinearLayout.VERTICAL);
        layerInspectorLabel = label("", 13, look.ink);
        layerInspectorLabel.setPadding(dp(2), 0, dp(2), 0);
        layerInspector.addView(layerInspectorLabel, atLeast(layerInspectorLabel, -1, 22));
        layerSeek = new SeekBar(this);
        layerSeek.setMax(0);
        layerSeek.setProgressTintList(ColorStateList.valueOf(look.accent));
        layerSeek.setThumbTintList(ColorStateList.valueOf(look.accent));
        layerSeek.setProgressBackgroundTintList(ColorStateList.valueOf(look.dim));
        layerSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                if (!fromUser || slice == null || slice.layers == null || slice.layers.isEmpty()) return;
                viewport.setSelectedLayer(progress);
                sayLayer(progress);
            }
            @Override public void onStartTrackingTouch(SeekBar seekBar) { }
            @Override public void onStopTrackingTouch(SeekBar seekBar) { }
        });
        LinearLayout layerRow = new LinearLayout(this);
        layerRow.setGravity(Gravity.CENTER_VERTICAL);
        layerRow.addView(layerStep("−", "One layer down", -1), new LinearLayout.LayoutParams(dp(Look.TOUCH), dp(Look.TOUCH)));
        layerRow.addView(layerSeek, new LinearLayout.LayoutParams(0, dp(Look.TOUCH), 1));
        layerRow.addView(layerStep("+", "One layer up", 1), new LinearLayout.LayoutParams(dp(Look.TOUCH), dp(Look.TOUCH)));
        layerInspector.addView(layerRow, new LinearLayout.LayoutParams(-1, -2));
        // The 3D view stays where it is in this tree for good, because moving it would restart its drawing surface.
        topRows = new LinearLayout(this);
        topRows.setOrientation(LinearLayout.VERTICAL);
        rows = new LinearLayout(this);
        rows.setOrientation(LinearLayout.VERTICAL);
        rowsView = new RowsView(this);
        rowsView.addView(rows, new ScrollView.LayoutParams(-1, -2));
        lowerColumn = new LinearLayout(this);
        lowerColumn.setOrientation(LinearLayout.VERTICAL);
        lowerColumn.addView(rowsView);
        lowerColumn.addView(arcNavigation, new LinearLayout.LayoutParams(-1, dp(ArcNavigationBar.CURVED)));
        root.addView(topRows, new LinearLayout.LayoutParams(-1, -2));
        root.addView(workspace);
        root.addView(lowerColumn);
        android.content.res.Configuration screen = getResources().getConfiguration();
        arrangeScreen(ScreenLayout.of(screen.screenWidthDp - 32, screen.screenHeightDp - 4, 0));
        setContentView(root);
        root.requestApplyInsets();
        updateRecipeMarkers();
        refreshActions();
    }

    private Button layerStep(String sign, String said, int layers) {
        Button button = look.button(sign, v -> changeLayer(layers));
        button.setTextSize(18);
        button.setPadding(0, 0, 0, 0);
        button.setContentDescription(said);
        return button;
    }

    private void sayLayer(int layer) {
        String words = resultMark(slice) + ViewWords.layer(slice, layer);
        layerInspectorLabel.setText(words);
        // A screen reader would say how many percent of the slider that is.
        layerSeek.setContentDescription(Build.VERSION.SDK_INT >= 30 ? "Layer" : ViewWords.layer(slice, layer));
        if (Build.VERSION.SDK_INT >= 30) layerSeek.setStateDescription(ViewWords.layer(slice, layer));
    }

    /** Puts the rows under the 3D view or beside it. */
    private void arrangeScreen(ScreenLayout next) {
        if (isFinishing() || next.same(screenLayout)) return;
        screenLayout = next;
        topRows.removeAllViews();
        rows.removeAllViews();
        LinearLayout upper = next.beside ? rows : topRows;
        upper.addView(headerView, atLeast(headerView, -1, HeaderBar.HEIGHT));
        if (!next.tight) upper.addView(status, atLeast(status, -1, 32));
        LinearLayout.LayoutParams inspectorPlace = new LinearLayout.LayoutParams(-1, -2);
        inspectorPlace.bottomMargin = dp(4);
        rows.addView(layerInspector, inspectorPlace);
        if (next.tight) rows.addView(status, atLeast(status, -1, 32));
        rows.addView(details, atLeast(details, -1, Look.TOUCH));
        rows.addView(inventoryView, atLeast(inventoryView, -1, 48));

        root.setOrientation(next.beside ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        topRows.setVisibility(next.beside ? View.GONE : View.VISIBLE);
        LinearLayout.LayoutParams workspacePlace = next.beside
                ? new LinearLayout.LayoutParams(0, -1, 1) : new LinearLayout.LayoutParams(-1, 0, 1);
        workspacePlace.topMargin = dp(next.beside ? 12 : 4);
        workspacePlace.bottomMargin = dp(8);
        workspacePlace.rightMargin = dp(next.beside ? 12 : 0);
        workspace.setLayoutParams(workspacePlace);
        lowerColumn.setLayoutParams(next.beside
                ? new LinearLayout.LayoutParams(dp(next.columnWidth), -1) : new LinearLayout.LayoutParams(-1, -2));
        rowsView.setLayoutParams(next.beside
                ? new LinearLayout.LayoutParams(-1, 0, 1) : new LinearLayout.LayoutParams(-1, -2));
        rowsView.setVisibility(next.rowsHeight == 0 ? View.GONE : View.VISIBLE);
        rowsView.maxHeight = next.beside ? Integer.MAX_VALUE : dp(next.rowsHeight);
        rowsView.requestLayout();
        arcNavigation.setLayoutParams(new LinearLayout.LayoutParams(-1, dp(next.barHeight)));
    }

    /** As high as its rows, up to a limit; then it scrolls. */
    private static final class RowsView extends ScrollView {
        int maxHeight = Integer.MAX_VALUE;

        RowsView(android.content.Context context) { super(context); }

        @Override protected void onMeasure(int widthSpec, int heightSpec) {
            if (View.MeasureSpec.getMode(heightSpec) != View.MeasureSpec.EXACTLY) {
                int room = View.MeasureSpec.getMode(heightSpec) == View.MeasureSpec.UNSPECIFIED
                        ? maxHeight : Math.min(maxHeight, View.MeasureSpec.getSize(heightSpec));
                if (room < Integer.MAX_VALUE) heightSpec = View.MeasureSpec.makeMeasureSpec(room, View.MeasureSpec.AT_MOST);
            }
            super.onMeasure(widthSpec, heightSpec);
        }
    }

    /** The model, or the paths of its slice, over the whole screen. */
    private void showImmersiveView() {
        if (model == null) {
            say.briefly("Add a model first");
            return;
        }
        ViewportView scene = new ViewportView(this);
        scene.setPresentationMode(false);
        scene.setCleanPresentation(true);
        // The file counts from a corner of this printer's plate, so paths land on the model only on a plate of the same size.
        scene.setBuildVolume(config.bedX, config.bedY, config.bedZ);
        scene.setModel(model);
        scene.setResult(slice);
        scene.setSelectedPart(viewport == null ? -1 : viewport.getSelectedPart());
        StudyPage study = new StudyPage(this, look, scene, model.displayName, currentPlateLabel() + "  ·  " + profileMaterialLabel() + "  ·  " + profilePrinterLabel());
        if (slice != null) {
            Button path = study.way("Show the paths", null);
            path.setOnClickListener(v -> {
                scene.setToolpathOnly(!scene.isToolpathOnly());
                path.setText(scene.isToolpathOnly() ? "Show the model" : "Show the paths");
            });
        }
        if (model.parts != null && model.parts.length > 1) {
            Button apart = study.way("Take apart", null);
            apart.setOnClickListener(v -> {
                scene.setExplodedPresentation(!scene.isExplodedPresentation());
                apart.setText(scene.isExplodedPresentation() ? "Put together" : "Take apart");
            });
        }
        Button printer = study.way("Show on the printer", null);
        printer.setOnClickListener(v -> {
            boolean shown = printer.getText().toString().equals("Show on the printer");
            scene.setPresentationMode(shown);
            scene.setCleanPresentation(!shown);
            printer.setText(shown ? "Show the model alone" : "Show on the printer");
        });
        study.open();
    }

    private Button dialogButton(String text, View.OnClickListener listener) { return look.button(text, listener); }

    /** As wide as the page, this far under what stands above it. */
    private LinearLayout.LayoutParams below(int gap) {
        LinearLayout.LayoutParams place = new LinearLayout.LayoutParams(-1, -2);
        place.topMargin = dp(gap);
        return place;
    }

    /** The A1 mini as a 3D object, to turn and to look at. */
    private void showPrinterStudy() {
        ViewportView scene = new ViewportView(this);
        scene.setMachineStudy(true);
        scene.setPresentationMode(true);
        scene.setCleanPresentation(false);
        scene.setModel(null);
        StudyPage study = new StudyPage(this, look, scene, "Bambu Lab A1 mini", "Prints up to 180 × 180 × 180 mm  ·  0.4 mm nozzle");
        study.open();
    }

    /** What the workshop needs soon. While it needs nothing, the inventory is in the menu alone. */
    private LinearLayout buildInventoryStrip() {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(12), dp(6), dp(12), dp(6));
        row.setBackground(look.tappable(look.panel, Look.CONTROL));
        inventoryStatusDot = label("", 12, look.ok);
        inventoryStatusDot.setTypeface(null, android.graphics.Typeface.BOLD);
        row.addView(inventoryStatusDot, new LinearLayout.LayoutParams(-2, -2));
        inventorySummary = label("", 12, look.dim);
        inventorySummary.setPadding(dp(10), 0, 0, 0);
        row.addView(inventorySummary, new LinearLayout.LayoutParams(0, -2, 1));
        row.setOnClickListener(v -> showInventory());
        inventoryView = row;
        updateInventorySummary();
        return row;
    }

    /** After every change to the stock. The list may be open behind the dialog that made it, and shows the new amounts too. */
    private void updateInventorySummary() {
        closeForms(OpenForms.About.STOCK);
        fillInventoryRows();
        int reorder = 0;
        int service = 0;
        for (InventoryStore.Item item : inventoryStore.items()) {
            if (item.needsReorder()) reorder++;
            if (item.needsServiceAttention()) service++;
        }
        String summary = reorder == 0 ? service + " to service" : reorder + " to reorder" + (service == 0 ? "" : "  ·  " + service + " to service");
        inventorySummary.setText(summary);
        inventoryStatusDot.setText(reorder > 0 ? "Running low" : "Service due");
        inventoryStatusDot.setTextColor(reorder > 0 ? look.bad : look.warn);
        inventoryView.setContentDescription("Inventory: " + summary);
        inventoryView.setVisibility(reorder + service > 0 ? View.VISIBLE : View.GONE);
    }

    private TextView label(String text, float size, int color) { return look.text(text, size, color); }

    private int dp(float value) { return look.dp(value); }


    private String profilePrinterLabel() {
        if (profile == null) return "A1 Mini";
        String label = profile.name == null ? "A1 Mini" : profile.name;
        int separator = label.indexOf(" · ");
        if (separator > 0) label = label.substring(0, separator);
        if (label.toLowerCase(Locale.US).contains("a1 mini")) return "A1 Mini";
        return label.length() > 24 ? label.substring(0, 24).trim() + "…" : label;
    }

    private String profileMaterialLabel() {
        return profile == null ? "PLA Basic" : profile.filamentName.replace("Bambu ", "");
    }

    private String profileBuildVolumeLabel() {
        return profile == null ? "180 × 180 × 180 mm" : profile.buildVolumeLabel();
    }

    /** Active dimensions are profile-derived, bounded to the disclosed A1/P1S maximum. */
    private float activeBedX() { return ModelWorkbench.room(config.bedX); }
    private float activeBedY() { return ModelWorkbench.room(config.bedY); }
    private float activeBedZ() { return ModelWorkbench.room(config.bedZ); }

    private String emptyPlateDetails() {
        return ModelFormats.list(BuildConfig.NATIVE_ENGINE_ENABLED) + "  ·  " + profileBuildVolumeLabel() + " build volume";
    }

    private void requireActiveBuildVolume(MeshModel candidate) throws IOException {
        if (candidate == null) throw new IOException("the model is empty");
        float width = candidate.maxX - candidate.minX;
        float depth = candidate.maxY - candidate.minY;
        float height = candidate.maxZ - candidate.minZ;
        if (width > activeBedX() + 0.001f || depth > activeBedY() + 0.001f || height > activeBedZ() + 0.001f)
            throw new IOException("it is larger than the plate, " + profileBuildVolumeLabel());
    }

    private String currentPlateLabel() {
        return "Plate " + (activePlateIndex + 1);
    }

    private String currentPlateName() {
        if (model == null || model.displayName == null || model.displayName.trim().length() == 0)
            return currentPlateLabel();
        return currentPlateLabel() + "  ·  " + model.displayName;
    }

    private void updatePlateMarker() {
        if (plateMarker != null) plateMarker.show(Integer.toString(activePlateIndex + 1));
    }

    private void action(String group, String words, Runnable run) { actions.add(group, words, look.ink, run); }

    private Pill marker(int icon, String name, String value, View.OnClickListener listener, int gravity, int verticalMargin) {
        Pill pill = new Pill(this, look, icon, name, value, listener);
        pill.setLayoutParams(StagePills.place(gravity, dp(10), dp(verticalMargin)));
        return pill;
    }

    private void updateRecipeMarkers() {
        if (printerMarker == null) return;
        printerMarker.show(profilePrinterLabel());
        materialMarker.show(profileMaterialLabel());
        qualityMarker.show(FieldValues.text(config.layerHeight, 3) + " mm");
        supportsMarker.show(config.supports ? "On" : "Off");
        viewport.setBuildVolume(config.bedX, config.bedY, config.bedZ);
    }

    private void showPrinterStatus() {
        PrinterCredentialStore.Credentials credentials = savedCredentials();
        String statusTitle = profilePrinterLabel();
        String pairing = credentials == null ? "No printer is connected." : credentials.name + " at " + credentials.host
                + "\nModel code: " + (credentials.model.length() == 0 ? "not known" : credentials.model)
                + (credentials.certificateFingerprint.length() > 0 ? "\nIts certificate is saved on this phone" : "\nIts certificate is not saved yet");
        PrinterJobStore.Job previousJob = printerJobStore.load();
        if (previousJob != null && previousJob.state == PrinterTransport.State.RECOVERY_REQUIRED) {
            pairing += "\n\nA JOB WITHOUT AN ANSWER\n" + previousJob.summary() + "\n" + previousJob.detail
                    + "\n\n" + (recoveredArtifact == null
                    ? "The file that was sent is no longer on this phone, so nothing can be sent."
                    : "The file that was sent is still on this phone and has not changed.")
                    + "\nLook at the printer itself, or in its own app, before you dismiss this.";
        }
        AlertDialog.Builder dialog = new AlertDialog.Builder(this)
                .setTitle(statusTitle)
                .setMessage(pairing
                        + "\n\nPROFILE\n" + (profile == null ? "Built in, with careful values" : profile.name)
                        + "\n" + (profile != null && profile.verified ? "Checked" : "Not checked for printing")
                        + "\n\nReading the status does not start a print.")
                .setNegativeButton("Close", null)
                .setPositiveButton(credentials == null ? "Connect a printer" : "Read the status", (ignored, which) -> {
                    if (credentials == null) showPrinterPairing();
                    else refreshPrinterStatus();
                });
        if (credentials != null && (previousJob == null || previousJob.state != PrinterTransport.State.RECOVERY_REQUIRED))
            dialog.setNeutralButton("Change connection", (ignored, which) -> showPrinterPairing());
        if (previousJob != null && previousJob.state == PrinterTransport.State.RECOVERY_REQUIRED) {
            dialog.setNeutralButton("Dismiss", (ignored, which) -> {
                printerJobStore.clear();
                recoveredArtifact = null;
                status.setText("Printer  ·  dismissed");
                refreshActions();
            });
        }
        follow(dialog.show(), OpenForms.About.RECIPE);
    }

    private void refreshPrinterStatus() {
        PrinterCredentialStore.Credentials credentials = savedCredentials();
        if (credentials == null) {
            showPrinterPairing();
            return;
        }
        try {
            if (printerTransport != null) printerTransport.close();
            if (!credentials.hasCertificatePin()) {
                say.stays("Read and save the printer's certificate first. It makes sure that Alloy talks to your printer and to nothing else.");
                showPrinterPairing();
                return;
            }
            BambuLanTransport transport = BambuLanTransport.pinned(credentials, credentials.certificateFingerprint);
            printerTransport = transport;
            PrinterTransport.PrinterTarget target = new PrinterTransport.PrinterTarget(
                    credentials.name, credentials.host, credentials.serial);
            status.setText("Printer  ·  reading its status…");
            transport.readStatus(target, (state, detail) -> runOnUiThread(() -> {
                if (isFinishing() || printerTransport != transport) return;
                if (state == PrinterTransport.State.READY) status.setText("Printer  ·  " + detail);
                else if (state == PrinterTransport.State.STATUS_UNCONFIRMED) {
                    status.setText("Printer  ·  no clear answer");
                    say.stays(detail);
                }
                else if (state == PrinterTransport.State.FAILED) {
                    status.setText("Printer  ·  no answer");
                    say.stays("The printer did not answer: " + detail);
                }
            }));
        } catch (Exception error) {
            say.stays("The status could not be read: " + error.getMessage());
        }
    }

    private void showPrinterPairing() {
        if (printerBusy || slicing || batchSlicing || batchTransferring) {
            sayWait();
            return;
        }
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL);
        fields.setPadding(dp(24), dp(4), dp(24), 0);
        PrinterCredentialStore.Credentials current = savedCredentials();
        EditText name = textField(current == null ? profilePrinterLabel() : current.name, "Printer name");
        EditText host = textField(current == null ? "" : current.host, "Address on your Wi-Fi, like 192.168.1.20");
        EditText serial = textField(current == null ? "" : current.serial, "Serial number");
        EditText modelCode = textField(current == null ? "" : current.model,
                "Model code (N1 is the A1 mini)");
        EditText accessCode = textField(current == null ? "" : current.accessCode, "Access code, from the printer's own screen");
        accessCode.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        EditText fingerprint = textField(current == null ? "" : current.certificateFingerprint, "Certificate fingerprint");
        addField(fields, name); addField(fields, host); addField(fields, serial); addField(fields, modelCode);
        addField(fields, accessCode); addField(fields, fingerprint);
        final AlertDialog[] pairingDialogRef = new AlertDialog[1];
        Button findPrinter = dialogButton("Find a printer on Wi-Fi", null);
        findPrinter.setOnClickListener(view -> {
            if (activeDiscovery != null) activeDiscovery.close();
            findPrinter.setEnabled(false);
            findPrinter.setText("Looking on your Wi-Fi…");
            activeDiscovery = BambuPrinterDiscovery.discover(this, new BambuPrinterDiscovery.Callback() {
                @Override public void onComplete(List<BambuPrinterDiscovery.Printer> printers) {
                    runOnUiThread(() -> {
                        if (isFinishing() || pairingDialogRef[0] == null || !pairingDialogRef[0].isShowing()) return;
                        findPrinter.setEnabled(true);
                        findPrinter.setText("Find a printer on Wi-Fi");
                        if (printers.isEmpty()) {
                            say.stays("No printer was found. Check that it is on, and on the same Wi-Fi as this phone, or type its address.");
                        } else {
                            showDiscoveredPrinters(printers, name, host, serial, modelCode, accessCode, fingerprint);
                        }
                    });
                }

                @Override public void onError(Exception error) {
                    runOnUiThread(() -> {
                        if (isFinishing() || pairingDialogRef[0] == null || !pairingDialogRef[0].isShowing()) return;
                        findPrinter.setEnabled(true);
                        findPrinter.setText("Find a printer on Wi-Fi");
                        say.stays("The Wi-Fi could not be searched: " + error.getMessage());
                    });
                }
            });
        });
        fields.addView(findPrinter, below(10));
        fields.addView(explain("The access code stays on this phone, encrypted.", "About connecting a printer",
                "Finding a printer only listens, and fills in its name, address, serial number and model code. The access code is never sent out while looking.\n\n"
                        + "Reading the certificate is the one step without a check, so compare it when you can. After that Alloy talks only to the printer with exactly this certificate.\n\n"
                        + "Profiles for the A1 mini, A1 and P1S can be used for planning. Sending is not approved for printing yet: the physical pilot is deliberately restricted to model N1 (A1 mini), with a certificate you saved."));
        Button inspectCertificate = dialogButton("Read the printer's certificate", null);
        inspectCertificate.setOnClickListener(view -> {
            String hostValue = host.getText().toString().trim();
            activeCertificateInspectionId = certificateInspectionIds.incrementAndGet();
            long inspectionId = activeCertificateInspectionId;
            if (activeCertificateInspection != null) activeCertificateInspection.cancel(true);
            inspectCertificate.setEnabled(false);
            inspectCertificate.setText("Reading certificate…");
            activeCertificateInspection = OtherApps.start(() -> {
                try {
                    String digest = BambuLanTransport.inspectCertificateFingerprint(hostValue);
                    mainHandler.post(() -> {
                        if (isFinishing() || inspectionId != activeCertificateInspectionId) return;
                        fingerprint.setText(displayFingerprint(digest));
                        inspectCertificate.setText("Certificate read");
                        inspectCertificate.setEnabled(true);
                        say.briefly("Certificate read. Now save it.");
                    });
                } catch (Exception error) {
                    mainHandler.post(() -> {
                        if (isFinishing() || inspectionId != activeCertificateInspectionId) return;
                        inspectCertificate.setText("Read the printer's certificate");
                        inspectCertificate.setEnabled(true);
                        say.stays("The certificate could not be read: " + error.getMessage());
                    });
                }
            });
        });
        fields.addView(inspectCertificate);
        if (credentialStore.isSaved()) {
            Button forget = dialogButton("Forget this printer", view -> forgetPrinter(pairingDialogRef[0]));
            forget.setTextColor(look.bad);
            fields.addView(forget);
        }
        AlertDialog pairingDialog = showForm(new AlertDialog.Builder(this)
                .setTitle("Connect a printer")
                .setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Save and test", "The printer could not be connected", () -> {
            check(name, () -> PrinterCredentialStore.Credentials.requireName(name.getText().toString()));
            check(host, () -> PrinterHostValidator.require(host.getText().toString()));
            check(serial, () -> PrinterCredentialStore.Credentials.requireSerial(serial.getText().toString()));
            check(accessCode, () -> PrinterCredentialStore.Credentials.requireAccessCode(accessCode.getText().toString()));
            typedText(fingerprint, "the fingerprint, or read it from the printer below");
            check(fingerprint, () -> PrinterCredentialStore.Credentials.normalizeFingerprint(fingerprint.getText().toString()));
            PrinterCredentialStore.Credentials credentials = new PrinterCredentialStore.Credentials(
                    name.getText().toString(), host.getText().toString(), serial.getText().toString(),
                    accessCode.getText().toString(), fingerprint.getText().toString(),
                    modelCode.getText().toString());
            credentialStore.save(credentials);
            if (printerTransport != null) printerTransport.close();
            printerTransport = BambuLanTransport.pinned(credentials, credentials.certificateFingerprint);
            PrinterTransport.PrinterTarget target = new PrinterTransport.PrinterTarget(credentials.name, credentials.host, credentials.serial);
            status.setText("Printer  ·  testing the connection…");
            printerTransport.probe(target, (state, detail) -> runOnUiThread(() -> {
                status.setText(state == PrinterTransport.State.READY ? "Printer  ·  connected" : "Printer  ·  " + JobNotice.printer(state));
                if (state == PrinterTransport.State.FAILED) say.stays("The printer did not answer: " + detail);
            }));
        });
        pairingDialogRef[0] = pairingDialog;
        pairingDialog.setOnDismissListener(dialog -> {
            // The form may come back when it was left by mistake.
            findPrinter.setEnabled(true);
            findPrinter.setText("Find a printer on Wi-Fi");
            if (activeDiscovery != null) {
                activeDiscovery.close();
                activeDiscovery = null;
            }
        });
    }

    private void showDiscoveredPrinters(List<BambuPrinterDiscovery.Printer> printers,
                                        EditText name, EditText host, EditText serial, EditText modelCode,
                                        EditText accessCode, EditText fingerprint) {
        if (printers == null || printers.isEmpty()) return;
        String[] labels = new String[printers.size()];
        for (int index = 0; index < printers.size(); index++) {
            BambuPrinterDiscovery.Printer printer = printers.get(index);
            labels[index] = printer.summary() + (printer.isA1Mini() ? "" : "  ·  check its profile");
        }
        new AlertDialog.Builder(this)
                .setTitle("Found on your Wi-Fi")
                .setItems(labels, (dialog, which) -> {
                    if (which < 0 || which >= printers.size()) return;
                    BambuPrinterDiscovery.Printer printer = printers.get(which);
                    if (!printer.serial.equals(serial.getText().toString().trim())) {
                        // These belong to the printer that was here before.
                        accessCode.setText("");
                        fingerprint.setText("");
                    }
                    name.setText(printer.name);
                    host.setText(printer.host);
                    serial.setText(printer.serial);
                    modelCode.setText(printer.model);
                    say.briefly(printer.isLanMode() ? "Filled in. Now type its access code."
                                    : "This printer does not say that LAN mode is on. Switch it on at the printer first.");
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    /** Takes the access code and the other pairing details off this phone. */
    private void forgetPrinter(AlertDialog pairing) {
        if (printerBusy || printActive || hasPrinterRecovery()) {
            say.stays("Alloy is still following a print on this printer. Finish it, or dismiss it under Printer, first.");
            return;
        }
        new AlertDialog.Builder(this)
                .setTitle("Forget this printer?")
                .setMessage("Its address, access code and certificate fingerprint are removed from this phone. Nothing changes on the printer. To use it again, pair it again.")
                .setNegativeButton("Keep it", null)
                .setPositiveButton("Forget printer", (dialog, which) -> {
                    try {
                        credentialStore.clear();
                    } catch (IllegalStateException error) {
                        say.stays("The printer is still saved. " + error.getMessage());
                        return;
                    }
                    if (printerTransport != null) printerTransport.close();
                    printerTransport = null;
                    activePrinterTarget = null;
                    if (pairing != null) pairing.dismiss();
                    status.setText("Printer  ·  forgotten");
                    refreshActions();
                    say.briefly("The printer is forgotten");
                }).show();
    }

    private PrinterCredentialStore.Credentials savedCredentials() {
        try { return credentialStore == null ? null : credentialStore.load(); }
        catch (Exception ignored) { return null; }
    }

    private static String displayFingerprint(String digest) {
        if (digest == null || !digest.matches("[0-9a-fA-F]{64}")) return digest == null ? "" : digest;
        String normalized = digest.toLowerCase(Locale.US);
        StringBuilder display = new StringBuilder(95);
        for (int index = 0; index < normalized.length(); index++) {
            if (index > 0 && index % 2 == 0) display.append(':');
            display.append(normalized.charAt(index));
        }
        return display.toString();
    }

    private void explainUnsupported(String feature) {
        say.stays(feature + " needs the full slicing engine, which is not in this version.");
    }

    private void showInventory() {
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(16), dp(6), dp(16), dp(4));
        content.addView(explain("Tools, spares and spools you have.", "About the inventory",
                "It is kept on this phone only. Alloy cannot see what is on your shelf or on the printer, so an amount is unknown until you count it, and a service counts only once you have noted it."));
        Button add = dialogButton("Add something", v -> showAddInventoryItem());
        LinearLayout.LayoutParams addLp = new LinearLayout.LayoutParams(-1, -2);
        addLp.setMargins(0, 0, 0, dp(10));
        content.addView(add, addLp);
        LinearLayout rows = new LinearLayout(this);
        rows.setOrientation(LinearLayout.VERTICAL);
        content.addView(rows, new LinearLayout.LayoutParams(-1, -2));
        inventoryRows = rows;
        fillInventoryRows();

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(content);
        new AlertDialog.Builder(this)
                .setTitle("Inventory")
                .setView(scroll)
                .setNegativeButton("Close", null)
                .setOnDismissListener(closed -> { if (inventoryRows == rows) inventoryRows = null; })
                .show();
    }

    private void fillInventoryRows() {
        if (inventoryRows == null) return;
        inventoryRows.removeAllViews();
        for (InventoryStore.Item item : InventoryStore.orderedForAttention(inventoryStore.items())) inventoryRows.addView(inventoryRow(item));
    }

    private void showAddInventoryItem() {
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL);
        fields.setPadding(dp(24), dp(4), dp(24), 0);
        EditText name = textField("", "Item name");
        EditText category = textField("Tool", "Kind: tool, spare, spool…");
        EditText unit = textField("each", "Counted in: each, spools, g…");
        EditText quantity = field("", "How many you have");
        EditText minimum = field("0", "Tell me below this amount");
        EditText interval = field("0", "Days between services, 0 for none");
        EditText care = textField("", "Care");
        addField(fields, name); addField(fields, category); addField(fields, unit);
        addField(fields, quantity); addField(fields, minimum); addField(fields, interval); addField(fields, care);
        showForm(new AlertDialog.Builder(this)
                .setTitle("Add to the inventory")
                .setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Add", "The item could not be added", () -> {
            InventoryStore.Item added = inventoryStore.addCustom(
                    typedText(name, "a name"), typedText(category, "a category"), typedText(unit, "a unit"),
                    typedWhole(quantity, 0, InventoryStore.MAX_QUANTITY),
                    typedWhole(minimum, 0, InventoryStore.MAX_QUANTITY),
                    typedWhole(interval, 0, InventoryStore.MAX_SERVICE_INTERVAL_DAYS), care.getText().toString());
            updateInventorySummary();
            say.briefly(added.name + " added");
        });
    }

    private View inventoryRow(InventoryStore.Item item) {
        int color = inventoryStatusColor(item);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.VERTICAL);
        row.setPadding(dp(8), dp(10), dp(8), dp(10));
        row.setBackground(look.tappable(0, Look.CONTROL));
        LinearLayout first = new LinearLayout(this);
        first.setGravity(Gravity.CENTER_VERTICAL);
        first.addView(look.title(item.name, 14), new LinearLayout.LayoutParams(0, -2, 1));
        TextView state = look.title(item.statusLabel(), 12);
        state.setTextColor(color);
        state.setPadding(dp(10), 0, 0, 0);
        // With large letters the state stands under the name, which needs the width.
        boolean large = getResources().getConfiguration().fontScale > 1.4f;
        if (!large) first.addView(state);
        row.addView(first);
        if (large) { state.setPadding(0, 0, 0, 0); row.addView(state); }
        String usage = item.usageLabel();
        row.addView(label(item.quantityLabel() + (usage.length() == 0 ? "" : "  ·  " + usage), 12, look.dim));
        if (item.needsServiceAttention()) row.addView(label(item.serviceLabel(), 12, color));
        row.setOnClickListener(v -> showInventoryItem(item));
        row.setContentDescription(item.name + ". " + item.statusLabel() + ". " + item.quantityLabel());
        row.setLayoutParams(new LinearLayout.LayoutParams(-1, -2));
        return row;
    }

    private int inventoryStatusColor(InventoryStore.Item item) {
        if (item.needsReorder()) return look.bad;
        if (item.needsServiceAttention()) return look.warn;
        if (!item.quantityConfirmed || !item.serviceHistoryConfirmed) return look.dim;
        return look.ok;
    }

    private void showInventoryItem(InventoryStore.Item item) {
        boolean grams = item.usesGrams();
        ArrayList<String> actionList = new ArrayList<>();
        actionList.add(item.quantityConfirmed ? "Set the amount" : "Count it");
        if (item.quantityConfirmed) {
            actionList.add(grams ? "Add 100 g" : "Add one");
            actionList.add(grams ? "Use 100 g" : "Use one");
        }
        actionList.add(item.serviceHistoryConfirmed ? "Serviced today" : "Note a service");
        if (item.isCustom()) actionList.add("Remove item");
        String[] actions = actionList.toArray(new String[0]);
        follow(new ListDialog(this, item.name, item.category + "\n" + item.quantityLabel()
                        + (item.usageLabel().length() == 0 ? "" : "\n" + item.usageLabel())
                        + "\n\n" + item.care + "\n" + item.serviceLabel()
                        + "\n\n" + item.statusLabel())
                .setItems(actions, (dialog, which) -> {
                    String selected = actions[which];
                    if ("Set the amount".equals(selected) || "Count it".equals(selected)) {
                        showSetInventoryQuantity(item, dialog);
                        return;
                    }
                    if (selected.equals(grams ? "Add 100 g" : "Add one")) {
                        if (grams) inventoryStore.addQuantity(item, 100); else inventoryStore.addOne(item);
                    } else if (selected.equals(grams ? "Use 100 g" : "Use one")) {
                        if (grams) inventoryStore.useQuantity(item, 100); else inventoryStore.useOne(item);
                    } else if ("Serviced today".equals(selected) || "Note a service".equals(selected)) {
                        inventoryStore.markServiced(item);
                    } else if ("Remove item".equals(selected) && item.isCustom()) {
                        follow(new AlertDialog.Builder(this)
                                .setTitle("Remove " + item.name + "?")
                                .setMessage("It leaves the inventory on this phone.")
                                .setNegativeButton("Keep", null)
                                .setPositiveButton("Remove", (ignored, confirmed) -> {
                                    inventoryStore.delete(item);
                                    updateInventorySummary();
                                    say.briefly(item.name + " removed");
                                })
                                .show(), OpenForms.About.STOCK);
                        return;
                    }
                    updateInventorySummary();
                    InventoryStore.Item now = item;
                    for (InventoryStore.Item other : inventoryStore.items()) if (other.id.equals(item.id)) now = other;
                    say.briefly(item.name + "  ·  " + now.quantityLabel());
                })
                .setNegativeButton("Close", null)
                .show(), OpenForms.About.STOCK);
    }

    private void showSetInventoryQuantity(InventoryStore.Item item, android.content.DialogInterface itemDialog) {
        EditText quantity = field(item.quantityConfirmed ? String.valueOf(item.quantity) : "",
                item.unit.equalsIgnoreCase("g") ? "Grams left" : "How many, in " + item.unit);
        quantity.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(dp(24), dp(4), dp(24), 0);
        addField(form, quantity);
        showForm(new AlertDialog.Builder(this)
                .setTitle(item.quantityConfirmed ? "Set the amount" : "Count it")
                .setMessage("Type what you counted. Alloy cannot read this from the printer.")
                .setView(scrolling(form))
                .setNegativeButton("Cancel", null), "Save", "The amount could not be saved", () -> {
            inventoryStore.setExactQuantity(item, typedWhole(quantity, 0, InventoryStore.MAX_QUANTITY));
            updateInventorySummary();
            itemDialog.dismiss();
        }, OpenForms.About.STOCK);
    }

    private void showParts() {
        if (importing) {
            sayWait();
            return;
        }
        if (model == null || model.parts == null || model.parts.length == 0) {
            say.briefly("Add a model first");
            return;
        }
        String[] labels = new String[model.parts.length];
        for (int index = 0; index < model.parts.length; index++) {
            MeshModel.PartBounds bounds = model.partBounds(index);
            labels[index] = String.format(Locale.US, "%s\n%.1f × %.1f × %.1f mm", model.parts[index].name, bounds.width(), bounds.depth(), bounds.height());
        }
        follow(new ListDialog(this, "Parts", "Choose one to move, turn or remove it.  ·  " + model.geometryReport().summary()
                        + (geometryRepairEnabled ? "\n\nThis is the repaired model." : ""))
                .setItems(labels, (dialog, which) -> showPart(which))
                .setNegativeButton(geometryRepairEnabled ? "Undo the repair" : "Repair the model",
                        (dialog, which) -> {
                            if (geometryRepairEnabled) restoreOriginalGeometry();
                            else repairGeometry();
                        })
                .setPositiveButton("Close", null)
                .show(), OpenForms.About.MODEL);
    }

    private void choosePart(int part) {
        viewport.setSelectedPart(part);
        if (!modelUris.isEmpty()) projectStore.saveSelectedPart(part);
        saveCurrentPlate();
        status.setText(part < 0 ? READY : "Prepare  ·  " + model.parts[part].name + " is chosen");
    }

    private void showPart(int part) {
        if (model == null || part < 0 || part >= model.parts.length) return;
        choosePart(part);
        final boolean alone = model.parts.length == 1, piece = PartBodies.pieces(PartBodies.of(sourceModel), part) > 1;
        Choices menu = new Choices(this, look, model.parts[part].name)
                .add("Move, turn or scale", () -> showPartTransform(part));
        if (!alone) menu.add("Show all parts alike", () -> choosePart(-1));
        menu.add("Remove from the plate", alone ? "Undo brings it back" : piece ? "It is one solid with the parts beside it" : "Undo brings it back",
                look.bad, !alone && piece ? null : () -> { if (alone) clearPlate(); else removePart(part); });
        follow(menu.show(), OpenForms.About.MODEL);
    }

    private void removePart(int part) {
        if (editsWait() || model == null || part >= model.parts.length) return;
        final MeshModel source = model;
        final String name = source.parts.length == 2 ? source.parts[1 - part].name : source.parts.length - 1 + " parts";
        generateModel("removing " + source.parts[part].name, "The part could not be removed", name, null, () -> PlateParts.without(name, source, part));
    }

    /** While all plates are sliced, a change to one of them or to the recipe would leave the finished batch without its project. */
    private boolean editsWait() {
        if (!printerBusy && !importing && !slicing && !batchSlicing && !projectTransferring && !batchTransferring) return false;
        sayWait();
        return true;
    }

    private void showPartTransform(int partIndex) {
        if (editsWait()) return;
        if (sourceModel == null || model == null || partIndex < 0 || partIndex >= model.parts.length) return;
        if (partIndex >= PlateStore.MAX_PART_TRANSFORMS) {
            say.stays("Only the first " + PlateStore.MAX_PART_TRANSFORMS + " parts of a model can be moved one by one");
            return;
        }
        MeshModel.PartTransform current = partTransformAt(partIndex);
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL);
        fields.setPadding(dp(24), dp(4), dp(24), 0);
        final String shownScale = FieldValues.text(current.scale * 100f, 2), shownRotation = FieldValues.text(current.rotationDegrees, 2);
        final String shownTiltX = FieldValues.text(current.tiltXDegrees, 2), shownTiltY = FieldValues.text(current.tiltYDegrees, 2);
        final String shownOffsetX = FieldValues.text(current.offsetX, 2), shownOffsetY = FieldValues.text(current.offsetY, 2);
        EditText scale = field(shownScale, "Size (%)");
        EditText rotation = field(shownRotation, "Turn (degrees)", true);
        EditText tiltX = field(shownTiltX, "Tilt forwards (degrees)", true);
        EditText tiltY = field(shownTiltY, "Tilt sideways (degrees)", true);
        EditText offsetX = field(shownOffsetX, "Move right (mm)", true);
        EditText offsetY = field(shownOffsetY, "Move back (mm)", true);
        addField(fields, scale); addField(fields, rotation); addField(fields, tiltX); addField(fields, tiltY);
        // One part alone always ends up in the middle of the plate, so there is nothing to type where it goes.
        final boolean movable = PartPlacement.canMove(model);
        if (movable) { addField(fields, offsetX); addField(fields, offsetY); }
        final boolean piece = PartBodies.pieces(PartBodies.of(sourceModel), partIndex) > 1;
        TextView note = label((piece ? "This part is a piece of a solid that is made of several parts, and turns around the middle of that solid. Changed by itself it comes loose, and the solid is open there.\n\n" : "")
                + (movable ? "The other parts stay as they are. A part with nothing under it comes down to the bed. Any earlier slice is dropped."
                : "The part is printed in the middle of the plate, wherever its file has it. Any earlier slice is dropped."), 13, look.dim);
        note.setPadding(0, dp(12), 0, 0);
        fields.addView(note);
        showForm(new AlertDialog.Builder(this)
                .setTitle(model.parts[partIndex].name)
                .setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Apply", "The part could not be changed", () -> {
            // Percentages over an exact scale: an untouched box must not round it.
            float nextScale = scale.getText().toString().trim().equals(shownScale) ? current.scale : typedNumber(scale, 10f, 1_000f) / 100f;
            MeshModel.PartTransform next = new MeshModel.PartTransform(nextScale,
                    typedNumber(rotation, shownRotation, current.rotationDegrees, -360f, 360f),
                    typedNumber(tiltX, shownTiltX, current.tiltXDegrees, -360f, 360f),
                    typedNumber(tiltY, shownTiltY, current.tiltYDegrees, -360f, 360f),
                    movable ? typedNumber(offsetX, shownOffsetX, current.offsetX, -1_000f, 1_000f) : current.offsetX,
                    movable ? typedNumber(offsetY, shownOffsetY, current.offsetY, -1_000f, 1_000f) : current.offsetY);
            ArrayList<MeshModel.PartTransform> changed = new ArrayList<>(partTransforms);
            while (changed.size() <= partIndex) changed.add(MeshModel.PartTransform.identity());
            changed.set(partIndex, next);
            final MeshModel source = sourceModel;
            final String name = model.displayName, part = model.parts[partIndex].name;
            final float[] plate = plateTransform();
            viewport.setSelectedPart(partIndex);
            reshape("changing the part", "Changed  ·  " + part, "The part could not be changed", part + " changed",
                    () -> Shape.of(source, name, plate, changed), null);
        }, OpenForms.About.MODEL);
    }

    /** After any change to the model or the recipe: what was sliced before is not what would be printed now. */
    private void discardResults(OpenForms.About... changed) {
        changes++;
        closeForms(changed);
        hideResult();
        lastBatch = null;
        // The reason an earlier slice failed belonged to what has just been changed.
        SliceJobStore.Job job = sliceJobStore == null ? null : sliceJobStore.load();
        if (job != null && job.state == SliceJobStore.State.FAILED) sliceJobStore.clear();
        BatchSliceJobStore.Job batch = batchSliceJobStore == null ? null : batchSliceJobStore.load();
        if (batch != null && batch.state == BatchSliceJobStore.State.FAILED) batchSliceJobStore.clear();
    }

    /** Closes what is on screen about something that has just changed. */
    private void closeForms(OpenForms.About... changed) {
        if (openForms.changed(changed)) say.stays((changed[0] == OpenForms.About.RECIPE ? "The recipe" : changed[0] == OpenForms.About.MODEL ? "The model" : "The stock")
                + " has changed, so the form that was open is closed without what you entered. Open it again to go on from here.");
    }

    /** Takes this plate's result off the screen. The other plates of a batch keep theirs. */
    private void hideResult() {
        shownSlice.dropped();
        takeSliceOffScreen();
    }

    /** Back to the model alone. The slice stays where it is, and "Show last slice" brings it back. */
    private void putSliceAway() {
        shownSlice.putAway();
        takeSliceOffScreen();
        status.setText(READY);
        details.setText(modelDetails(model));
        refreshActions();
    }

    private void takeSliceOffScreen() {
        closeForms(OpenForms.About.SLICE);
        if (activeSliceReading != null) activeSliceReading.cancel(true);
        activeSliceReading = null;
        cancelPackage();
        slice = null;
        // What waited for that slice hears that it is gone.
        runAfterRestore();
        stagedArtifact = null;
        if (viewport != null) {
            viewport.setToolpathOnly(false);
            viewport.setResult(null);
        }
    }

    private interface PackageStep { void run(PrinterTransport.Artifact artifact) throws Exception; }

    /**
     * Gets the package of the slice on screen ready on the worker thread and does {@code there} with it there, then {@code here} on screen.
     * A change to the model, a new slice or Back cancels it.
     */
    private void withPackage(String doing, String failure, PackageStep there, PackageStep here) {
        if (packaging || model == null || slice == null) return;
        final java.util.Set<String> inUse = new java.util.HashSet<>();
        if (lastBatch != null) for (BatchSliceJobController.PlateResult plate : lastBatch.plates) if (plate.artifact != null) inUse.add(plate.artifact.displayName);
        final MeshModel onScreen = model;
        final Slicer.Result result = slice;
        final Slicer.Config recipe = config.copy();
        final PrinterTransport.Artifact staged = stagedArtifact;
        final String name = artifactDisplayName();
        final long ticket = ++packageTicket;
        packaging = true;
        status.setText(doing);
        refreshActions();
        activePackage = sliceFiles.submit(() -> {
            Throwable problem = null;
            PrinterTransport.Artifact ready = null;
            try {
                ready = PackageFile.ready(getFilesDir(), onScreen, result, recipe, name, staged, inUse, () -> viewport.thumbnailPng(512));
                if (there != null) there.run(ready);
            } catch (Exception | OutOfMemoryError error) {
                problem = error;
            }
            final Throwable error = problem;
            final PrinterTransport.Artifact artifact = ready;
            mainHandler.post(() -> {
                if (ticket != packageTicket || isFinishing()) return;
                packaging = false;
                activePackage = null;
                final Uri destination = exportingTo;
                exportingTo = null;
                if (error != null && destination != null) nothingSaved(destination);
                if (artifact != null) stagedArtifact = artifact;
                status.setText("Sliced  ·  " + result.layers.size() + " layers");
                refreshActions();
                try {
                    if (error != null) say.stays(failure + ": " + JobFailure.reason(error));
                    else here.run(artifact);
                } catch (Exception | OutOfMemoryError last) {
                    say.stays(failure + ": " + JobFailure.reason(last));
                }
            });
        });
    }

    private void cancelPackage() {
        packageTicket++;
        packaging = false;
        if (activePackage != null) activePackage.cancel(true);
        activePackage = null;
        // A file that was still finished stays.
        if (exportingTo != null) nothingSaved(exportingTo);
        exportingTo = null;
    }

    /** Writes something small that is ready, and says how it went. */
    private void saveTo(Uri document, byte[] data, String saved, String failure) {
        OtherApps.start(() -> {
            String problem = null;
            try {
                OtherApps.save(getContentResolver(), document, output -> output.write(data));
            } catch (Exception | OutOfMemoryError error) {
                problem = failure + ": " + JobFailure.reason(error);
            }
            final String why = problem;
            mainHandler.post(() -> {
                if (why != null) nothingSaved(document, why);
                else say.stays(saved);
            });
        });
    }

    private void repairGeometry() {
        if (printerBusy || slicing || batchSlicing || importing || projectTransferring || batchTransferring) {
            sayWait();
            return;
        }
        if (repairingGeometry || modeling || sourceModel == null || model == null) return;
        prepareModelMutation("Repaired");
        final MeshModel input = sourceModel, onScreen = model;
        final int openPlate = activePlateIndex;
        final String name = model.displayName;
        final float[] plate = plateTransform();
        final ArrayList<MeshModel.PartTransform> parts = new ArrayList<>(partTransforms);
        final long repairId = geometryRepairIds.incrementAndGet();
        activeGeometryRepairId = repairId;
        repairingGeometry = true;
        status.setText("Repairing the model…");
        refreshActions();
        activeGeometryRepair = importExecutor.submit(() -> {
            try {
                MeshModel.RepairResult result = input.repair(name);
                Shape repaired = Shape.of(result.mesh, name, plate, parts);
                mainHandler.post(() -> {
                    if (repairId != activeGeometryRepairId || !repairingGeometry || isFinishing()) return;
                    repairingGeometry = false;
                    activeGeometryRepair = null;
                    if (!stillOpen(onScreen, openPlate)) { refreshActions(); return; }
                    try {
                        sourceModel = result.mesh;
                        model = repaired.model;
                        geometryRepairEnabled = true;
                        discardResults(OpenForms.About.MODEL);
                        projectStore.saveGeometryRepair(true);
                        saveCurrentPlate();
                        viewport.setModel(model);
                        status.setText("Prepare  ·  model repaired");
                        details.setText(modelDetails(model));
                        finishModelMutation("Repaired");
                        refreshActions();
                        say.stays(result.report.summary());
                    } catch (Exception | OutOfMemoryError error) {
                        if (!geometryRepairEnabled) sourceModel = input;
                        say.stays("The repaired model could not be used: " + JobFailure.reason(error));
                        refreshActions();
                    }
                });
            } catch (Exception | OutOfMemoryError error) {
                mainHandler.post(() -> {
                    if (repairId != activeGeometryRepairId || !repairingGeometry || isFinishing()) return;
                    repairingGeometry = false;
                    activeGeometryRepair = null;
                    status.setText(model == null ? "Add a model to begin" : READY);
                    refreshActions();
                    say.stays("The model could not be repaired: " + JobFailure.reason(error));
                });
            }
        });
    }

    private void restoreOriginalGeometry() {
        if (printerBusy || slicing || batchSlicing || importing || projectTransferring || batchTransferring) {
            sayWait();
            return;
        }
        if (unmodifiedSourceModel == null || model == null) return;
        final MeshModel original = unmodifiedSourceModel;
        final String name = model.displayName;
        final float[] plate = plateTransform();
        final ArrayList<MeshModel.PartTransform> parts = new ArrayList<>(partTransforms);
        reshape("bringing back the original", "Repair undone", "The repair could not be undone", "the model is as it was opened",
                () -> Shape.of(original, name, plate, parts), () -> {
                    sourceModel = original;
                    geometryRepairEnabled = false;
                    projectStore.saveGeometryRepair(false);
                });
    }

    private synchronized void cancelGeometryRepair() {
        activeGeometryRepairId = geometryRepairIds.incrementAndGet();
        if (activeGeometryRepair != null) {
            activeGeometryRepair.cancel(true);
            activeGeometryRepair = null;
        }
        if (!repairingGeometry) return;
        repairingGeometry = false;
        if (status != null) status.setText(model == null ? "Add a model to begin" : READY);
        refreshActions();
    }

    private MeshModel.PartTransform partTransformAt(int index) {
        return index >= 0 && index < partTransforms.size()
                ? partTransforms.get(index) : MeshModel.PartTransform.identity();
    }

    private String modelDetails(MeshModel value) {
        int parts = value.parts == null ? 1 : value.parts.length;
        return String.format(Locale.US, "%.1f × %.1f × %.1f mm  ·  %d %s  ·  %s", value.maxX - value.minX, value.maxY - value.minY, value.maxZ - value.minZ,
                parts, parts == 1 ? "part" : "parts", value.geometryReport().summary());
    }

    /** What keeps the plate from being changed right now, in words; null when nothing does. */
    private String underWay() {
        if (importing) return "A model is being opened";
        if (projectTransferring) return "A project file is being written or read";
        if (batchTransferring) return "The plates are being written to a file";
        if (batchSlicing) return "All plates are being sliced";
        if (slicing) return "This plate is being sliced";
        if (packaging) return "The sliced file is being checked";
        if (profileImporting) return "A printer profile is being read";
        if (repairingGeometry) return "The model is being repaired";
        if (modeling) return "The model is being worked on";
        if (visualizing) return "A picture of the model is being made";
        if (printActive) return "The printer is printing";
        if (printerBusy) return "A file is on its way to the printer";
        return null;
    }

    /** Says why something cannot be done now, and how to go on. */
    private void sayWait() {
        String why = underWay();
        if (why == null) say.briefly("Add a model to this plate first");
        else say.stays(why + ". Wait until that is done, or stop it in the bar below the model.");
    }

    private void refreshActions() {
        actions.all.clear();
        boolean several = model != null && model.parts != null && model.parts.length > 1;
        if (projectTransferring || batchTransferring) action("", "Cancel", this::cancelTransfer);
        else if (visualizing) action("", "Cancel", this::cancelVisualization);
        else if (modeling) action("", "Cancel", this::cancelModeling);
        else if (repairingGeometry) action("", "Cancel", this::cancelGeometryRepair);
        else if (importing) action("", "Cancel", this::cancelImportOnRequest);
        else if (batchSlicing) action("", "Cancel", this::cancelBatchSlice);
        else if (slicing) action("", "Cancel", this::cancelSlice);
        else if (packaging) action("", "Cancel", this::stopPackage);
        else {
            action("Model", model == null ? "Add a model" : "Open another model", this::openModel);
            if (model != null) action("Model", "Add to this plate", this::addModel);
            action("Model", model == null ? "Draw a model" : "Edit model", this::showModelWorkbench);
            if (model != null) {
                action("Model", "Parts", this::showParts);
                if (several) action("Model", "Arrange parts", this::autoArrangeParts);
                action("Model", "Full view", this::showImmersiveView);
                action("Model", "Make a picture", this::showVisualization);
            }
            action("Slice", "Recipe", () -> showRecipe(null));
            if (model != null && slice == null) {
                action("Slice", "Slice", this::startSlice);
                if (shownSlice.canComeBack()) action("Slice", "Show the last slice", () -> {
                    status.setText(OPENING_SLICE);
                    openFinishedSlice(true, true);
                });
            }
            if (model != null && slice != null) {
                action("Slice", "Print plan", this::showPrintPlan);
                action("Slice", "About this layer", this::showInspection);
                action("Slice", viewport.isToolpathOnly() ? "Show the model" : "Show the paths", () -> {
                    viewport.setToolpathOnly(!viewport.isToolpathOnly());
                    status.setText(viewport.isToolpathOnly() ? "Sliced  ·  paths from above" : "Sliced  ·  model with paths");
                    refreshActions();
                });
                action("File", canPrint(slice) ? "Export .3mf" : "Save to look at", this::exportPackage);
                if (lastBatch != null && !lastBatch.plates.isEmpty()) action("File", "Export all plates", this::exportBatchArchive);
                action("File", "Share", this::sharePackage);
                action("File", "Try Bambu Handy", this::shareToBambuHandy);
            }
            addPrinterActions();
        }
        String why = underWay();
        if (arcNavigation != null) arcNavigation.setContextLabel(nextStep(), why == null);
        if (headerView != null) headerView.steps(why == null && modelHistoryStore.canUndo(activePlateIndex), why == null && modelHistoryStore.canRedo(activePlateIndex));
        // Every percent of a long job would be read out; what the job comes to is.
        if (status != null) status.setAccessibilityLiveRegion(why == null ? View.ACCESSIBILITY_LIVE_REGION_POLITE : View.ACCESSIBILITY_LIVE_REGION_NONE);
        if (why == null && stopQuestion != null) { stopQuestion.dismiss(); stopQuestion = null; }
        updateLayerInspector();
    }

    private void addPrinterActions() {
        action("Printer", "Printer check", this::showPrinterReadiness);
        if (printActive && activePrinterTarget != null) {
            PrinterJobStore.Job job = printerJobStore.load();
            if (job != null && job.state == PrinterTransport.State.PAUSED) action("Printer", "Resume print", this::resumePrint);
            else if (job != null && job.state == PrinterTransport.State.RUNNING) action("Printer", "Pause print", this::pausePrint);
            actions.add("Printer", "Cancel print", look.bad, this::askToCancelPrint);
        } else if (!printerBusy) {
            if (hasPrinterRecovery()) actions.add("Printer", "Review printer job", look.bad, this::showPrinterStatus);
            else if (hasUploadedPrinterArtifact()) addUploadedPrintAction();
            else if (slice != null && printerReadinessReport().canSend()) actions.add("Printer", "Send to printer", look.accent, this::sendToPrinter);
        }
    }

    /** The one next step, or what is under way. */
    private String nextStep() {
        if (projectTransferring) return "Project file…";
        if (batchTransferring) return "Saving…";
        if (visualizing) return "Picture…";
        if (importing) return "Opening…";
        if (modeling || repairingGeometry) return "Working…";
        if (batchSlicing || slicing) return "Slicing…";
        if (packaging) return "Checking…";
        if (profileImporting) return "Reading…";
        if (printActive) return "Printing…";
        if (printerBusy) return "Sending…";
        if (model == null) return "Add a model";
        return slice == null ? "Slice" : "Export";
    }

    /** The middle of the bar always does the next step: a model, its slice, its file. While something runs it shows that. */
    private void openArcContext() {
        if (underWay() != null) showActiveArcOperation();
        else if (model == null) openModel();
        else if (slice == null) startSlice();
        else exportPackage();
    }

    /** What is running, and the way to stop it. */
    private void showActiveArcOperation() {
        final String why = underWay();
        if (why == null) return;
        Actions.One cancel = actions.find("Cancel");
        AlertDialog.Builder builder = new AlertDialog.Builder(this).setTitle(why)
                .setMessage(status.getText())
                .setPositiveButton("Keep going", null);
        if (cancel != null) builder.setNegativeButton("Stop it", (dialog, which) -> askToStop(cancel.run));
        else if (printerBusy || printActive) builder.setNegativeButton("Printer", (dialog, which) -> showPrinterStatus());
        stopQuestion = builder.show();
    }

    /** Long work is given up only on a clear answer: a slip of the finger or the Back key never ends it. */
    private void askToStop(Runnable stop) {
        final String why = underWay();
        if (why == null) return;
        stopQuestion = new AlertDialog.Builder(this).setTitle("Stop this?")
                .setMessage(why + ". What is done so far is not kept; the plate stays as it is.")
                .setPositiveButton("Keep going", null)
                .setNegativeButton("Stop", (dialog, which) -> { if (underWay() != null) stop.run(); })
                .show();
    }

    private void stopPackage() {
        cancelPackage();
        status.setText("Sliced  ·  " + (slice == null ? "" : slice.layers.size() + " layers"));
        refreshActions();
    }

    /** Everything that can be done with this plate beyond the next step. */
    private void showMoreActions() {
        String why = underWay();
        Choices more = new Choices(this, look, why == null ? currentPlateLabel() : why);
        String group = "";
        for (Actions.One one : actions.all) {
            if (!one.group.equals(group)) more.group(group = one.group);
            if (one.words.equals("Cancel")) more.add("Stop it", null, look.bad, () -> askToStop(one.run));
            else more.add(one.words, null, one.color, one.run);
        }
        follow(more.show(), OpenForms.About.MODEL, OpenForms.About.SLICE);
    }

    /** Scrub the selected toolpath layer directly on a phone. */
    private void updateLayerInspector() {
        if (layerInspector == null || layerSeek == null || layerInspectorLabel == null) return;
        boolean available = slice != null && slice.layers != null && !slice.layers.isEmpty();
        layerInspector.setVisibility(available ? View.VISIBLE : View.GONE);
        if (!available) return;
        int max = Math.max(0, slice.layers.size() - 1);
        int selected = viewport == null ? max : viewport.getSelectedLayer();
        if (selected < 0) selected = max;
        selected = Math.max(0, Math.min(max, selected));
        layerSeek.setMax(max);
        if (layerSeek.getProgress() != selected) layerSeek.setProgress(selected);
        sayLayer(selected);
    }

    private void sendToPrinter() {
        PrinterReadiness.Report readiness = printerReadinessReport();
        if (!readiness.canSend()) {
            say.stays(readiness.summary());
            showPrinterReadiness();
            return;
        }
        PrinterCredentialStore.Credentials credentials = savedCredentials();
        if (credentials == null) {
            say.briefly("Connect a printer and slice a model first");
            return;
        }
        if (!credentials.hasCertificatePin()) {
            say.stays("Save the printer's certificate first. It makes sure that the file goes to your printer and to nothing else.");
            showPrinterPairing();
            return;
        }
        PrinterJobStore.Job previousJob = printerJobStore.load();
        if (previousJob != null && previousJob.state == PrinterTransport.State.RECOVERY_REQUIRED) {
            say.stays("Look at the last job first: the printer never said how it ended.");
            showPrinterStatus();
            return;
        }
        if (previousJob != null && previousJob.state == PrinterTransport.State.UPLOADED && recoveredArtifact != null) {
            PrinterTransport.PrinterTarget uploadedTarget = printerTarget(previousJob);
            if (uploadedTarget != null) {
                activePrinterTarget = uploadedTarget;
                activePrinterJobId = previousJob.jobId;
                showStartConfirmation(uploadedTarget,
                        previousJob.remotePath.length() == 0 ? "/" + recoveredArtifact.displayName : previousJob.remotePath,
                        recoveredArtifact, previousJob.jobId);
                return;
            }
        }
        if (stagedArtifact == null) {
            say.briefly("Connect a printer and slice a model first");
            return;
        }
        // A slice can finish while nothing is on screen, so its package may still lack the picture a Bambu printer shows.
        withPackage("Checking the file…", "The file cannot be sent", null, artifact -> {
            if (BuildConfig.PHYSICAL_PILOT_ENABLED) {
                follow(new AlertDialog.Builder(this)
                        .setTitle("Send the pilot print?")
                        .setMessage("This is a pilot version. It sends only the pilot model that comes with it, in PLA and without supports, to an A1 mini. It does not approve anything else for printing.")
                        .setNegativeButton("Cancel", null)
                        .setPositiveButton("Send", (dialog, which) -> beginPrinterUpload(credentials))
                        .show(), OpenForms.About.SLICE);
                return;
            }
            beginPrinterUpload(credentials);
        });
    }

    private void beginPrinterUpload(PrinterCredentialStore.Credentials credentials) {
        PrinterReadiness.Report readiness = printerReadinessReport();
        if (!readiness.canSend() || credentials == null || stagedArtifact == null) {
            say.stays(readiness.summary());
            showPrinterReadiness();
            return;
        }
        final PrinterTransport.Artifact artifact = stagedArtifact;
        final String filament = config.filament;
        final float filamentMm = slice.filamentMm;
        final float filamentDiameterMm = config.filamentDiameter;
        try {
            PrinterTransport.PrinterTarget target = new PrinterTransport.PrinterTarget(credentials.name, credentials.host, credentials.serial);
            final String jobId = printerJobStore.begin(target, artifact, filament, filamentMm, filamentDiameterMm);
            activePrinterJobId = jobId;
            activePrinterTarget = target;
            printActive = false;
            printerBusy = true;
            refreshActions();
            status.setText("Printer  ·  sending the file…");
            PrinterJobService.startUpload(this, jobId);
        } catch (Exception error) {
            try { printerJobStore.update(PrinterTransport.State.FAILED, "The file could not be sent: " + error.getMessage(), ""); }
            catch (Exception ignored) { }
            activePrinterTarget = null;
            activePrinterJobId = null;
            printActive = false;
            printerBusy = false;
            refreshActions();
            say.stays("The file could not be sent: " + error.getMessage());
        }
    }

    private boolean hasPrinterRecovery() {
        PrinterJobStore.Job job = printerJobStore == null ? null : printerJobStore.load();
        return job != null && job.state == PrinterTransport.State.RECOVERY_REQUIRED;
    }

    private boolean physicalPrintCredentialsReady() {
        PrinterCredentialStore.Credentials credentials = savedCredentials();
        return isA1MiniPhysicalScope() && credentials != null && credentials.isA1Mini()
                && credentials.hasCertificatePin();
    }

    /**
     * A1, A1 Mini and P1S all have shipped planning profiles. The only
     * physical lane has intentionally been scoped to the A1 Mini pilot, so a
     * future verified A1/P1S profile cannot accidentally inherit that pilot's
     * transport permission merely because the paired printer is N1.
     */
    private boolean isA1MiniPhysicalScope() {
        return profile != null && "bambu.a1-mini".equals(profile.printerId);
    }

    /**
     * Snapshot the current physical-print prerequisites without probing or
     * mutating the printer. The report is informational until every gate is
     * true; sendToPrinter() evaluates it again immediately before beginning a
     * durable transaction.
     */
    private PrinterReadiness.Report printerReadinessReport() {
        return printerReadinessReport(stagedArtifact);
    }

    private PrinterReadiness.Report printerReadinessReport(PrinterTransport.Artifact artifact) {
        PrinterCredentialStore.Credentials credentials = savedCredentials();
        boolean artifactReady = artifact != null && artifact.hasSourceFile()
                && artifact.sourceFile.isFile()
                && artifact.sourceFile.length() == artifact.sizeBytes;
        if (BuildConfig.PHYSICAL_PILOT_ENABLED) {
            A1MiniNoSupportPilot.Verdict pilot = A1MiniNoSupportPilot.evaluate(
                    profile, config, slice, trustedPilotFixtureAssetPath);
            return PrinterReadiness.evaluateA1MiniNoSupportPilot(
                    true, BuildConfig.NATIVE_ENGINE_ENABLED, pilot, artifactReady,
                    credentials != null, credentials != null && credentials.isA1Mini(),
                    credentials != null && credentials.hasCertificatePin(), !hasPrinterRecovery());
        }
        return PrinterReadiness.evaluate(
                BuildConfig.NATIVE_ENGINE_ENABLED,
                BuildConfig.NATIVE_ENGINE_VERIFIED,
                profile != null,
                profile != null && profile.verified && isA1MiniPhysicalScope(),
                slice != null,
                slice != null && slice.engineVerified,
                artifactReady,
                credentials != null,
                credentials != null && credentials.isA1Mini() && isA1MiniPhysicalScope(),
                credentials != null && credentials.hasCertificatePin(),
                !hasPrinterRecovery(),
                SupportEngineStatus.physicalPrintReady(config, slice),
                SupportEngineStatus.detail(config, slice));
    }

    private void showPrinterReadiness() {
        PrinterReadiness.Report report = printerReadinessReport();
        StringBuilder message = new StringBuilder(report.summary()).append("\n\n");
        for (PrinterReadiness.Check check : report.checks()) {
            message.append(check.passed() ? "✓ " : "! ")
                    .append(check.label).append("  ·  ")
                    .append(check.detail).append('\n');
        }
        message.append(BuildConfig.PHYSICAL_PILOT_ENABLED
                ? "\nThis is a pilot version. It is only for test prints of the pilot models on an A1 mini, and it does not approve anything else for printing."
                : "\nNo printer is approved for sending from Alloy yet. The profiles for the A1 mini, A1 and P1S are for planning. Until test prints have passed, sending stays locked, even when everything else here is ready.");
        AlertDialog.Builder dialog = new AlertDialog.Builder(this)
                .setTitle("Printer check")
                .setMessage(message.toString())
                .setNegativeButton("Close", null);
        if (savedCredentials() == null) {
            dialog.setPositiveButton("Connect a printer", (ignored, which) -> showPrinterPairing());
        } else {
            dialog.setPositiveButton("Printer", (ignored, which) -> showPrinterStatus());
        }
        follow(dialog.show(), OpenForms.About.SLICE, OpenForms.About.RECIPE);
    }

    private boolean hasUploadedPrinterArtifact() {
        PrinterJobStore.Job job = printerJobStore == null ? null : printerJobStore.load();
        return job != null && job.state == PrinterTransport.State.UPLOADED
                && recoveredArtifact != null && printerTarget(job) != null
                && physicalPrintCredentialsReady();
    }

    private void addUploadedPrintAction() {
        if (!hasUploadedPrinterArtifact()) return;
        PrinterJobStore.Job job = printerJobStore.load();
        PrinterTransport.PrinterTarget target = printerTarget(job);
        if (!printerReadinessReport(recoveredArtifact).canSend()) {
            return;
        }
        actions.add("Printer", "Start uploaded print", look.accent, () -> showStartConfirmation(target,
                job.remotePath.length() == 0 ? "/" + recoveredArtifact.displayName : job.remotePath,
                recoveredArtifact, job.jobId));
    }

    private void showStartConfirmation(PrinterTransport.PrinterTarget target, String remotePath,
                                       PrinterTransport.Artifact artifact, String jobId) {
        if (target == null || artifact == null || jobId == null) return;
        PrinterReadiness.Report readiness = printerReadinessReport(artifact);
        if (!readiness.canSend()) {
            say.stays(readiness.summary());
            showPrinterReadiness();
            return;
        }
        new AlertDialog.Builder(this)
                .setTitle("Start print?")
                .setMessage((BuildConfig.PHYSICAL_PILOT_ENABLED
                        ? "This is a pilot print. It does not approve anything else for printing.\n\n" : "")
                        + "The file is on " + target.name + ". Check that its plate is empty. Alloy says that it prints only once the printer has said so.")
                .setNegativeButton("Not yet", (dialog, which) -> {
                    if (!printerJobStore.updateIfMatches(jobId, target, artifact, PrinterTransport.State.UPLOADED,
                            "File sent, not started", remotePath)) return;
                    activePrinterTarget = null;
                    activePrinterJobId = null;
                    printerBusy = false;
                    refreshActions();
                })
                .setPositiveButton("Start", (dialog, which) -> {
                    PrinterJobStore.Job current = printerJobStore.load();
                    if (current == null || !jobId.equals(current.jobId) || current.state != PrinterTransport.State.UPLOADED) {
                        say.stays("This job has ended");
                        return;
                    }
                    PrinterReadiness.Report latest = printerReadinessReport(artifact);
                    if (!latest.canSend()) {
                        say.stays(latest.summary());
                        showPrinterReadiness();
                        return;
                    }
                    printActive = true;
                    printerBusy = true;
                    refreshActions();
                    status.setText("Printer  ·  asking it to start…");
                    try {
                        PrinterJobService.startPrint(this, jobId);
                    } catch (Exception error) {
                        printActive = false;
                        printerBusy = false;
                        activePrinterTarget = null;
                        activePrinterJobId = null;
                        refreshActions();
                        say.stays("The print could not be started: " + error.getMessage());
                    }
                })
                .show();
    }

    private void askToCancelPrint() {
        new AlertDialog.Builder(this).setTitle("Cancel the print?")
                .setMessage("The printer stops, and a print that was stopped cannot go on later.")
                .setPositiveButton("Keep printing", null)
                .setNegativeButton("Cancel print", (dialog, which) -> cancelPrint())
                .show();
    }

    private void cancelPrint() {
        if (!printActive || activePrinterTarget == null || activePrinterJobId == null) return;
        final String jobId = activePrinterJobId;
        status.setText("Printer  ·  asking it to stop…");
        try {
            PrinterJobService.cancelPrint(this, jobId);
        } catch (Exception error) {
            say.stays("The print could not be stopped: " + error.getMessage());
        }
    }

    private void pausePrint() {
        if (!printActive || activePrinterTarget == null || activePrinterJobId == null) return;
        final String jobId = activePrinterJobId;
        status.setText("Printer  ·  asking it to pause…");
        try {
            PrinterJobService.pausePrint(this, jobId);
        } catch (Exception error) {
            say.stays("The print could not be paused: " + error.getMessage());
        }
    }

    private void resumePrint() {
        if (!printActive || activePrinterTarget == null || activePrinterJobId == null) return;
        final String jobId = activePrinterJobId;
        status.setText("Printer  ·  asking it to go on…");
        try {
            PrinterJobService.resumePrint(this, jobId);
        } catch (Exception error) {
            say.stays("The print could not go on: " + error.getMessage());
        }
    }

    private void openModel() { pickModels(REQUEST_OPEN); }

    /** Another model beside what is on the plate. */
    private void addModel() { pickModels(model == null ? REQUEST_OPEN : REQUEST_ADD); }

    private void pickModels(int request) {
        if (printerBusy || importing || slicing || batchSlicing || batchTransferring || profileImporting) {
            sayWait();
            return;
        }
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT); intent.addCategory(Intent.CATEGORY_OPENABLE); intent.setType("*/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        // No list of file types: phones disagree on what an .stl, .obj or .3mf is, and a type that is not on the list is greyed out.
        // What the file really is shows when it is opened.
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startActivityForResult(intent, request);
    }

    @Override protected void onActivityResult(int request, int resultCode, Intent data) {
        super.onActivityResult(request, resultCode, data);
        if (resultCode != RESULT_OK || data == null) return;
        if (request == REQUEST_PROFILE) {
            ArrayList<Uri> sources = new ArrayList<>();
            if (data.getClipData() != null) {
                for (int index = 0; index < data.getClipData().getItemCount(); index++)
                    sources.add(data.getClipData().getItemAt(index).getUri());
            } else if (data.getData() != null) {
                sources.add(data.getData());
            }
            if (sources.isEmpty()) return;
            for (Uri uri : sources) rememberUriPermission(uri, data.getFlags());
            whenRestored(() -> importBambuProfiles(sources));
            return;
        }
        if (request == REQUEST_OPEN || request == REQUEST_ADD) {
            ArrayList<Uri> uris = new ArrayList<>();
            if (data.getClipData() != null) {
                for (int index = 0; index < data.getClipData().getItemCount(); index++)
                    uris.add(data.getClipData().getItemAt(index).getUri());
            } else if (data.getData() != null) {
                uris.add(data.getData());
            }
            if (uris.isEmpty()) return;
            for (Uri uri : uris) rememberUriPermission(uri, data.getFlags());
            whenRestored(() -> {
                if (request == REQUEST_ADD) addUris(uris, null);
                else importUris(uris, null, null);
            });
        }
        final Uri chosen = data.getData();
        if (chosen == null) return;
        if (request == REQUEST_PROFILE_EXPORT) whenRestored(() -> writeProfileExport(chosen));
        if (request == REQUEST_EXPORT) whenSliceIsBack(() -> writeExport(chosen));
        if (request == REQUEST_VIEW_EXPORT) whenSliceIsBack(() -> writeViewExport(chosen));
        if (request == REQUEST_VISUALIZATION_EXPORT) whenRestored(() -> writeVisualizationExport(chosen));
        if (request == REQUEST_PROJECT_EXPORT) {
            // The history offers to open it again, which the permission of this moment does not last for.
            rememberUriPermission(chosen, data.getFlags());
            whenRestored(() -> writeProjectArchive(chosen));
        }
        if (request == REQUEST_BATCH_EXPORT) whenSliceIsBack(() -> writeBatchArchive(chosen));
        if (request == REQUEST_PROJECT_OPEN) {
            rememberUriPermission(chosen, data.getFlags());
            whenRestored(() -> readProjectArchive(chosen));
        }
    }

    private void openBambuProfile() {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring || profileImporting) {
            sayWait();
            return;
        }
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "application/octet-stream", "text/plain"});
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(intent, REQUEST_PROFILE);
    }

    private void importBambuProfiles(ArrayList<Uri> sources) {
        if (sources == null || sources.isEmpty()) return;
        final ProfileCatalog.Profile baseline = profile;
        final long importId = profileImportIds.incrementAndGet();
        activeProfileImportId = importId;
        profileImporting = true;
        status.setText("Reading the profile…");
        refreshActions();
        profileImportTimeoutRunnable = () -> {
            synchronized (MainActivity.this) {
                if (importId != activeProfileImportId || !profileImporting || isFinishing()) return;
            }
            cancelProfileImport();
            say.stays("The profile did not open: the app it is kept in gave no answer. Try again.");
        };
        mainHandler.postDelayed(profileImportTimeoutRunnable, 60_000L);
        activeProfileImport = importExecutor.submit(() -> {
            try {
                byte[][] documents = new byte[sources.size()][];
                for (int index = 0; index < sources.size(); index++) {
                    try (InputStream input = OtherApps.open(getContentResolver(), sources.get(index))) {
                        if (input == null) throw new IOException("one of the files could not be opened");
                        documents[index] = ProfileCatalog.readProfileDocument(input);
                    }
                }
                final ProfileCatalog.Imported recipe = ProfileCatalog.importPresets(baseline, documents, BundledPresets.load(getAssets()));
                final ProfileCatalog.Profile imported = recipe.profile;
                mainHandler.post(() -> {
                    synchronized (MainActivity.this) {
                        if (importId != activeProfileImportId || !profileImporting || isFinishing()) return;
                        if (profileImportTimeoutRunnable != null) {
                            mainHandler.removeCallbacks(profileImportTimeoutRunnable);
                            profileImportTimeoutRunnable = null;
                        }
                    }
                    profileImporting = false;
                    activeProfileImport = null;
                    try {
                        rememberProfile(imported);
                    } catch (IOException error) {
                        status.setText(model == null ? "Add a model to begin" : READY);
                        refreshActions();
                        showProfileImportFailure(error);
                        return;
                    }
                    useProfile(imported);
                    status.setText(READY + "  ·  new profile");
                    refreshActions();
                    StringBuilder text = new StringBuilder(imported.name);
                    for (String note : recipe.notes) text.append("\n\n").append(note);
                    new AlertDialog.Builder(this).setTitle("Recipe imported")
                            .setMessage(text.append("\n\nLook the recipe over before you slice."))
                            .setPositiveButton("Done", null).show();
                });
            } catch (Exception error) {
                mainHandler.post(() -> {
                    synchronized (MainActivity.this) {
                        if (importId != activeProfileImportId || !profileImporting || isFinishing()) return;
                        if (profileImportTimeoutRunnable != null) {
                            mainHandler.removeCallbacks(profileImportTimeoutRunnable);
                            profileImportTimeoutRunnable = null;
                        }
                    }
                    profileImporting = false;
                    activeProfileImport = null;
                    if (isFinishing()) return;
                    status.setText(model == null ? "Add a model to begin" : READY);
                    refreshActions();
                    showProfileImportFailure(error);
                });
            }
        });
    }

    /** In a window and not a passing note: it may name a preset to look for. */
    private void showProfileImportFailure(Exception error) {
        new AlertDialog.Builder(this).setTitle("The recipe could not be imported")
                .setMessage(JobFailure.reason(error) + "\n\nYour recipe stays as it is.").setPositiveButton("Done", null).show();
    }

    private synchronized void cancelProfileImport() {
        activeProfileImportId = profileImportIds.incrementAndGet();
        if (profileImportTimeoutRunnable != null) {
            mainHandler.removeCallbacks(profileImportTimeoutRunnable);
            profileImportTimeoutRunnable = null;
        }
        if (activeProfileImport != null) {
            activeProfileImport.cancel(true);
            activeProfileImport = null;
        }
        if (!profileImporting) return;
        profileImporting = false;
        status.setText(model == null ? "Add a model to begin" : READY);
        refreshActions();
    }

    /** Persist a normalized profile with a same-directory temporary replacement. */
    private void writeImportedProfile(ProfileCatalog.Profile imported, byte[] normalized) throws IOException {
        if (imported == null || normalized == null || normalized.length == 0)
            throw new IOException("the profile is empty");
        java.io.File destination = new java.io.File(getFilesDir(), IMPORTED_PROFILE_FILE);
        java.io.File parent = destination.getParentFile();
        if (parent != null && !parent.isDirectory() && !parent.mkdirs() && !parent.isDirectory())
            throw new IOException("there is no room for it on this phone");
        if (parent == null) throw new IOException("there is no room for it on this phone");
        java.io.File temporary = new java.io.File(parent, destination.getName() + ".tmp");
        try (java.io.FileOutputStream output = new java.io.FileOutputStream(temporary)) {
            output.write(normalized);
            output.flush();
            output.getFD().sync();
        }
        if (!temporary.renameTo(destination)) {
            try (java.io.FileOutputStream output = new java.io.FileOutputStream(destination)) {
                output.write(normalized);
                output.flush();
                output.getFD().sync();
            }
            temporary.delete();
        }
    }

    private boolean importedProfileActive() {
        return ProfileCatalog.isImported(profile);
    }

    private void showBundledProfilePicker() {
        if (importedProfileActive()) {
            say.stays("You are using an imported profile. Go back to the built-in one first, under Printer profile.");
            return;
        }
        try {
            List<ProfileCatalog.Profile> choices = ProfileCatalog.loadInitial(getAssets());
            String[] labels = new String[choices.size()];
            for (int index = 0; index < choices.size(); index++) {
                ProfileCatalog.Profile choice = choices.get(index);
                labels[index] = choice.name + "\nFor planning, not approved for printing";
            }
            follow(new ListDialog(this, "Printer", "The plate takes the size of this printer, and the recipe starts again from its profile for PLA.")
                    .setItems(labels, (ignored, which) -> applyBundledProfile(choices.get(which)))
                    .setNegativeButton("Cancel", null)
                    .show(), OpenForms.About.RECIPE);
        } catch (Exception error) {
            say.stays("The profiles cannot be opened: " + error.getMessage());
        }
    }

    private void showMaterialRecipePicker() {
        if (profile == null) {
            say.stays("Choose a printer first");
            return;
        }
        if (importedProfileActive()) {
            say.stays("You are using an imported profile. Go back to the built-in one first, under Printer profile.");
            return;
        }
        try {
            List<ProfileCatalog.Profile> choices = ProfileCatalog.loadMaterialProfiles(getAssets(), profile.printerId);
            String[] labels = new String[choices.size()];
            for (int index = 0; index < choices.size(); index++) {
                labels[index] = materialRecipePickerLabel(choices.get(index));
            }
            String printerName = profile.printerId.equals("bambu.a1-mini") ? "A1 Mini"
                    : profile.printerId.equals("bambu.a1") ? "A1" : "P1S";
            follow(new ListDialog(this, "Material for the " + printerName, materialRecipePickerGuidance(profile.printerId))
                    .setItems(labels, (ignored, which) -> {
                        if (which >= 0 && which < choices.size()) applyBundledProfile(choices.get(which));
                    })
                    .setNegativeButton("Cancel", null)
                    .show(), OpenForms.About.RECIPE);
        } catch (Exception error) {
            say.stays("The materials cannot be opened: " + error.getMessage());
        }
    }

    static String materialRecipePickerLabel(ProfileCatalog.Profile choice) {
        if (choice != null && "bambu.a1-mini".equals(choice.printerId))
            return a1MiniMaterialPickerLabel(choice);
        if (choice == null) return "Unknown recipe · planning only";
        String routeNote = "TPU".equalsIgnoreCase(choice.material)
                ? "external/direct feed only · do not infer AMS compatibility"
                : "check material route and spool compatibility";
        if (isTpu95aHf(choice)) routeNote += " · dry before use";
        return choice.filamentName + "\n" + choice.material
                + " · " + routeNote + " · 0.4 mm nozzle · planning only";
    }

    static String materialRecipePickerGuidance(String printerId) {
        if ("bambu.a1-mini".equals(printerId)) return a1MiniMaterialPickerGuidance();
        String guidance = "Choose a source-backed 0.4 mm starter recipe for the selected printer. "
                + "Material suitability does not confirm the exact spool, feeder route, temperature, or printer condition. "
                + "Flexible TPU recipes require external/direct feed; do not infer powered-AMS compatibility. "
                + "Review material and feed route before slicing. These recipes are for planning and inspection only; "
                + "Alloy print/send actions remain unqualified.";
        if ("bambu.p1s".equals(printerId)) {
            guidance += " Bambu TPU 95A HF should be dried before use (70 °C for 8 hours); "
                    + "that advice is specific to the HF recipe, not a generic TPU preset.";
        }
        return guidance;
    }

    static String a1MiniMaterialPickerLabel(ProfileCatalog.Profile choice) {
        if (choice == null) return "Unknown recipe · planning only";
        String feedNote;
        if ("TPU".equalsIgnoreCase(choice.material)) {
            feedNote = "external/direct feed only";
            if (isTpu95aHf(choice)) feedNote += " · dry before use";
        } else if ("PVA".equalsIgnoreCase(choice.material)) {
            feedNote = "dry PVA only in AMS Lite; otherwise external";
        } else {
            feedNote = "AMS Lite-compatible spool (check fit) or external";
        }
        return choice.filamentName + "\n" + choice.material + " · " + feedNote
                + " · 0.4 mm nozzle · planning only";
    }

    static String a1MiniMaterialPickerGuidance() {
        return "Choose a source-backed 0.4 mm recipe. Bambu lists PLA, PETG, TPU and PVA as ideal for A1 Mini; ABS, ASA, PC, PA, PET and fiber-reinforced materials are not recommended. AMS Lite does not support TPU or wet/absorbent PVA; dry PVA is listed as compatible, but keep it dry. Check that every spool physically fits the AMS Lite. The bundled TPU recipe is specifically Bambu TPU 95A HF for A1 Mini and requires external/direct feed; it is not a generic TPU profile. Bambu says TPU 95A HF should be dried before use (70 °C for 8 hours). Choosing a recipe replaces the active recipe and clears the current slice. Alloy print/send actions remain unqualified.";
    }

    private static boolean isTpu95aHf(ProfileCatalog.Profile choice) {
        return choice != null && "TPU".equalsIgnoreCase(choice.material)
                && choice.filamentName != null
                && choice.filamentName.toUpperCase(java.util.Locale.ROOT).contains("95A HF");
    }

    /** The profile the app opens with from now on: one of its own by name, any other as a private copy. */
    private void rememberProfile(ProfileCatalog.Profile next) throws IOException {
        if (ProfileCatalog.isImported(next)) {
            writeImportedProfile(next, ProfileCatalog.serialize(next));
            return;
        }
        java.io.File override = new java.io.File(getFilesDir(), IMPORTED_PROFILE_FILE);
        if (override.exists() && !override.delete()) throw new IOException("the imported profile could not be removed");
        getPreferences(MODE_PRIVATE).edit()
                .putString(BUNDLED_PROFILE_PRINTER_ID, next.printerId)
                .putString(BUNDLED_PROFILE_ID, next.id).apply();
    }

    /** Puts a profile and its recipe to work on what is open. */
    private void useProfile(ProfileCatalog.Profile next) {
        profile = next;
        profile.applyTo(config);
        projectStore.saveRecipe(config);
        discardResults(OpenForms.About.RECIPE);
        if (model != null) {
            headerView.show(model.displayName);
            details.setText(modelDetails(model));
        } else {
            headerView.show("New project");
            details.setText(emptyPlateDetails());
        }
        updateRecipeMarkers();
    }

    private void applyBundledProfile(ProfileCatalog.Profile selected) {
        if (selected == null || editsWait()) return;
        try {
            rememberProfile(selected);
        } catch (IOException error) {
            say.stays("The profile could not be used: " + error.getMessage());
            return;
        }
        useProfile(selected);
        status.setText(READY + "  ·  " + profilePrinterLabel());
        refreshActions();
    }

    private void showProfileReview() {
        if (profile == null) {
            say.stays("No printer profile can be opened, so nothing can be sliced. Install Alloy again to get its profiles back.");
            return;
        }
        boolean imported = importedProfileActive();
        Choices page = new Choices(this, look, "Printer profile")
                .add("Printer", profilePrinterLabel() + "  ·  " + profile.buildVolumeLabel() + "  ·  " + FieldValues.text(profile.nozzle, 2) + " mm nozzle", look.ink, this::showBundledProfilePicker)
                .add("Material", profile.filamentName + "  ·  " + profile.material, look.ink, this::showMaterialRecipePicker)
                .add("What fits this printer", "Materials, feeders and spools", look.ink, this::showMaterialScopeReview)
                .group("Files")
                .add("Import a Bambu profile", this::openBambuProfile)
                .add("Export this profile", this::openProfileExport);
        if (imported) page.add("Back to the built-in profile", null, look.bad, this::resetImportedProfile);
        page.note((profile.verified ? "Approved for printing." : "For planning. Not approved for printing yet.") + "\nFrom " + profile.sourceName()
                + "\nScripts and unknown settings of a profile are never used.");
        follow(page.show(), OpenForms.About.RECIPE);
    }

    private void openProfileExport() {
        if (profile == null) {
            say.briefly("There is no profile to export");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/json");
        intent.putExtra(Intent.EXTRA_TITLE, FileNames.forSaving(profile.name) + ".alloy-profile.json");
        startActivityForResult(intent, REQUEST_PROFILE_EXPORT);
    }

    private void writeProfileExport(Uri uri) {
        final byte[] data;
        try {
            data = ProfileCatalog.serialize(profile);
        } catch (Exception error) {
            nothingSaved(uri, "The profile was not saved: " + JobFailure.reason(error));
            return;
        }
        saveTo(uri, data, "Profile saved", "The profile was not saved");
    }

    private void resetImportedProfile() {
        if (editsWait()) return;
        if (!importedProfileActive()) {
            say.briefly("The built-in profile is in use already");
            return;
        }
        follow(new AlertDialog.Builder(this)
                .setTitle("Go back to the built-in profile?")
                    .setMessage("The imported profile leaves this phone, and the recipe starts again from the built-in one. Models and plates stay.")
                .setNegativeButton("Keep it", null)
                .setPositiveButton("Go back", (ignored, which) -> {
                    try {
                        android.content.SharedPreferences profilePreferences = getPreferences(MODE_PRIVATE);
                        String bundledPrinterId = profilePreferences.getString(BUNDLED_PROFILE_PRINTER_ID, "bambu.a1-mini");
                        String bundledProfileId = profilePreferences.getString(BUNDLED_PROFILE_ID, "");
                        ProfileCatalog.Profile restored = bundledProfileId.isEmpty()
                                ? ProfileCatalog.loadInitialByPrinterId(getAssets(), bundledPrinterId)
                                : ProfileCatalog.loadPlanningById(getAssets(), bundledProfileId);
                        rememberProfile(restored);
                        useProfile(restored);
                        status.setText(model == null ? "Add a model to begin" : READY);
                        refreshActions();
                        say.briefly("Built-in profile in use");
                    } catch (Exception error) {
                        say.stays("The built-in profile could not be opened: " + error.getMessage());
                    }
                }).show(), OpenForms.About.RECIPE);
    }

    private void rememberUriPermission(Uri uri, int flags) {
        int takeFlags = flags & (Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        if (takeFlags == 0) takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION;
        try {
            getContentResolver().takePersistableUriPermission(uri, takeFlags);
        } catch (SecurityException ignored) {
            // Some providers expose a readable URI without persistable grants.
        }
    }

    /** Takes files the person chose onto the plate, and asks first when something of theirs is on it. */
    private void importUris(ArrayList<Uri> uris, ArrayList<String> names, String pilotFixtureAssetPath) {
        if (uris == null || uris.isEmpty() || openingWaits()) return;
        saveCurrentPlate();
        PlateStore.Plate current = plateStore.plateAt(activePlateIndex);
        if (!PreviousProject.isWork(current, modelHistoryStore)) {
            loadUris(uris, names, false, pilotFixtureAssetPath);
            return;
        }
        String arriving = uris.size() > 1 ? uris.size() + " files"
                : names != null && !names.isEmpty() ? names.get(0) : displayName(uris.get(0), 300L, "The file");
        Choices question = new Choices(this, look, arriving).otherwise(() -> incomingModels = null);
        // While the plate is coming back there is nothing on screen yet to put it beside.
        if (model != null) question.add("Add to this plate", "Beside what is there", look.ink, () -> addUris(uris, names));
        if (plateStore.plates().size() < PlateStore.MAX_PLATES) question.add("Put it on a new plate", "This plate stays as it is", look.ink, () -> {
            if (openingWaits()) return;
            // Without a new plate the model would land on the one it was meant to leave alone.
            if (createPlate()) loadUris(uris, names, false, pilotFixtureAssetPath);
            else incomingModels = null;
        });
        question.add("Replace what is there", "Undo brings it back", look.ink, () -> { if (!openingWaits()) loadUris(uris, names, false, pilotFixtureAssetPath); });
        question.show();
    }

    /** Opens files beside what is on the plate, as one more step that can be undone. */
    private void addUris(ArrayList<Uri> uris, ArrayList<String> names) {
        if (openingWaits()) return;
        if (model == null) importUris(uris, names, null);
        else loadUris(uris, names, false, null, true);
    }

    /** Looks inside with a stream of its own, so the one being read stays at its start. */
    private boolean isPackage3mf(InputStream probe, Uri uri) throws IOException {
        if (!ModelBundleExtractor.isZip(probe)) return false;
        try (InputStream inside = OtherApps.open(getContentResolver(), uri)) {
            return inside != null && ModelBundleExtractor.isPackage3mf(inside);
        }
    }

    private void loadUris(ArrayList<Uri> uris, ArrayList<String> preferredNames, boolean restoreTransform) {
        loadUris(uris, preferredNames, restoreTransform, null);
    }

    private void loadUris(ArrayList<Uri> uris, ArrayList<String> preferredNames, boolean restoreTransform, String pilotFixtureAssetPath) {
        loadUris(uris, preferredNames, restoreTransform, pilotFixtureAssetPath, false);
    }

    /** @param beside whether it joins what is on the plate instead of taking its place */
    private void loadUris(ArrayList<Uri> uris, ArrayList<String> preferredNames, boolean restoreTransform,
                          String pilotFixtureAssetPath, boolean beside) {
        if (uris == null || uris.isEmpty()) return;
        final ArrayList<Uri> requestedUris = new ArrayList<>(uris);
        final ArrayList<String> requestedNames = preferredNames == null ? null : new ArrayList<>(preferredNames);
        final String requestedPilotFixture = A1MiniNoSupportPilot.isFixtureAsset(pilotFixtureAssetPath)
                ? pilotFixtureAssetPath : null;
        // A document import runs off the UI thread. Snapshot the recipe used
        // for STEP conversion so a concurrent editor change cannot produce a
        // converted mesh whose cache identity and visible recipe disagree.
        final Slicer.Config importConfig = config.copy();
        final ProfileCatalog.Profile importProfileBaseline = profile;
        final boolean restoreGeometryRepair = restoreTransform && projectStore.savedGeometryRepair();
        final float layoutWidth = restoreTransform ? plateChange.packingWidth(PlateStore.packingWidth(config)) : PlateStore.packingWidth(config);
        cancelImport();
        // Work on the model before this one would be thrown away, and the new one would wait behind it.
        cancelModeling();
        cancelGeometryRepair();
        sliceJobs.cancel();
        final long importId = importIds.incrementAndGet();
        activeImportId = importId;
        importing = true;
        status.setText("Opening the model…");
        refreshActions();
        importTimeoutRunnable = () -> {
            synchronized (MainActivity.this) {
                if (importId != activeImportId || !importing || isFinishing()) return;
            }
            cancelImport();
            say.stays("The model did not open: the app it is kept in gave no answer for a minute and a half. Try again, or copy the file to this phone first.");
        };
        mainHandler.postDelayed(importTimeoutRunnable, 90_000L);
        activeImport = importExecutor.submit(() -> {
            try {
            ArrayList<MeshModel> pristineLoaded = new ArrayList<>();
            ArrayList<Uri> loadedUris = new ArrayList<>();
            ArrayList<String> names = new ArrayList<>();
            final FileRecipe fileRecipe = new FileRecipe();
            // What the file says about printer and recipe counts when it is opened, not each time its model is loaded again.
            final boolean readSettings = !restoreTransform;
            for (int index = 0; index < requestedUris.size(); index++) {
                if (Thread.currentThread().isInterrupted()) throw new CancellationException("Import cancelled");
                Uri uri = requestedUris.get(index);
                if (uri == null) throw new IllegalArgumentException("one of the files is missing");
                String preferred = requestedNames != null && index < requestedNames.size() ? requestedNames.get(index) : null;
                String name = preferred == null || preferred.trim().length() == 0 ? displayName(uri) : preferred;
                try (InputStream raw = OtherApps.open(getContentResolver(), uri)) {
                    if (raw == null) throw new IllegalArgumentException("the app it is kept in does not hand it over");
                    java.io.BufferedInputStream probe = new java.io.BufferedInputStream(raw);
                    boolean direct3mf = ModelBundleExtractor.isOwnCopy(getFilesDir(), uri)
                            || ModelBundleExtractor.isDirect3mf(name, OtherApps.askFor(10_000L, "", () -> getContentResolver().getType(uri))) || isPackage3mf(probe, uri);
                    if (ModelBundleExtractor.isZip(probe) && !direct3mf) {
                        if (name.toLowerCase(Locale.US).endsWith(".alloy.zip"))
                            throw new IOException("This is an Alloy project. Open it with Open project, in the menu.");
                        ArrayList<ModelBundleExtractor.Extracted> extracted = ModelBundleExtractor.extract(getFilesDir(), probe);
                        if (!BuildConfig.NATIVE_ENGINE_ENABLED) {
                            // Leave the STEP files of a bundle aside when it has something else to open.
                            ArrayList<ModelBundleExtractor.Extracted> readable = new ArrayList<>();
                            for (ModelBundleExtractor.Extracted item : extracted)
                                if (!".step".equals(item.materialized.extension)) readable.add(item);
                            if (readable.isEmpty()) throw new IOException(ModelFormats.NO_STEP);
                            extracted = readable;
                        }
                        for (ModelBundleExtractor.Extracted item : extracted) {
                            String itemName = item.displayName;
                            if (".3mf".equals(item.materialized.extension)) {
                                rejectUnsupportedMultiPlateBambuProject(item.materialized.file);
                                if (readSettings) fileRecipe.add(item.materialized.file);
                            }
                            ModelStore.Materialized renderable = renderableMaterialized(item.materialized, itemName, importConfig);
                            loadedUris.add(renderable.uri);
                            pristineLoaded.add(PlateModel.read(getContentResolver(), renderable, itemName));
                            names.add(itemName);
                        }
                    } else {
                        ModelStore.Materialized materialized = ModelStore.materialize(getFilesDir(), getContentResolver(), uri, name);
                        if (".3mf".equals(materialized.extension)) {
                            rejectUnsupportedMultiPlateBambuProject(materialized.file);
                            if (readSettings) fileRecipe.add(materialized.file);
                        }
                        ModelStore.Materialized renderable = renderableMaterialized(materialized, name, importConfig);
                        loadedUris.add(renderable.uri);
                        pristineLoaded.add(PlateModel.read(getContentResolver(), renderable, name));
                        names.add(name);
                    }
                }
            }
            String projectName = names.size() == 1 ? names.get(0) : names.size() + " models";
            MeshModel pristineCombined = PlateModel.together(projectName, pristineLoaded, names, false, layoutWidth);
            MeshModel combined = restoreGeometryRepair ? PlateModel.together(projectName, pristineLoaded, names, true, layoutWidth) : pristineCombined;
            float scale = restoreTransform ? projectStore.savedScale() : 1f;
            float rotation = restoreTransform ? projectStore.savedRotation() : 0f;
            float tiltX = restoreTransform ? projectStore.savedTiltX() : 0f;
            float tiltY = restoreTransform ? projectStore.savedTiltY() : 0f;
            combined.geometryReport();
            final ArrayList<Uri> importedUris = new ArrayList<>(loadedUris);
            final ArrayList<String> importedNames = new ArrayList<>(names);
            final ImportReview review = fileRecipe.review(importProfileBaseline, combined.leftOut, combined.painted);
            mainHandler.post(() -> {
                synchronized (MainActivity.this) {
                    if (importId != activeImportId || !importing || isFinishing()) return;
                    importing = false;
                    activeImport = null;
                    if (importTimeoutRunnable != null) {
                        mainHandler.removeCallbacks(importTimeoutRunnable);
                        importTimeoutRunnable = null;
                    }
                }
                try {
                    if (!restoreTransform) incomingModels = null;
                    if (beside) {
                        status.setText(READY);
                        importedModelStore.remember(getFilesDir(), importedUris, importedNames);
                        addToPlate(combined, projectName, true, "It was not added");
                        reviewOpenedFile(review.withoutProfile(), () -> {});
                        runAfterRestore();
                        return;
                    }
                    packingWidth = layoutWidth;
                    // Plates from earlier versions can name a file where it was before Alloy took its own copy.
                    java.util.Map<String, Uri> moved = restoreTransform ? PlateStore.moved(requestedUris, importedUris) : java.util.Collections.emptyMap();
                    if (!moved.isEmpty()) {
                        plateStore.readdress(moved);
                        modelHistoryStore.readdress(moved);
                    }
                    applyLoadedModel(combined, pristineCombined, projectName, importedUris, importedNames,
                            scale, rotation, tiltX, tiltY, restoreTransform, restoreGeometryRepair);
                    trustedPilotFixtureAssetPath = !restoreTransform ? requestedPilotFixture : null;
                    if (!restoreTransform && importedModelStore != null)
                        importedModelStore.remember(getFilesDir(), importedUris, importedNames);
                    if (!restoreTransform) reviewOpenedFile(review, () -> {});
                } catch (Exception | OutOfMemoryError error) {
                    showImportFailure(error);
                    refreshActions();
                    // The new model is half in place; go back to the plate as it was saved.
                    PlateStore.Plate kept = restoreTransform ? plateChange.goBack() : plateStore.plateAt(activePlateIndex);
                    model = null;
                    sourceModel = null;
                    closeForms(OpenForms.About.MODEL);
                    if (kept == null) {
                        loadShowcaseWithoutReplacingSavedProject();
                        status.setText("Your saved model did not open. This is a stand-in.");
                    } else {
                        activePlateIndex = kept.index;
                        updatePlateMarker();
                        if (kept.uris.isEmpty()) clearLoadedModelForPlate();
                        else {
                            plateChange.begin(kept);
                            loadUris(kept.uris, kept.names, true);
                        }
                    }
                }
                runAfterRestore();
            });
            } catch (CancellationException ignored) {
                // Cancellation is an expected user action; no error toast is needed.
            } catch (Exception | OutOfMemoryError error) {
                mainHandler.post(() -> {
                    synchronized (MainActivity.this) {
                        if (importId != activeImportId || !importing || isFinishing()) return;
                        importing = false;
                        activeImport = null;
                        if (importTimeoutRunnable != null) {
                            mainHandler.removeCallbacks(importTimeoutRunnable);
                            importTimeoutRunnable = null;
                        }
                    }
                    if (!restoreTransform) incomingModels = null;
                    boolean back = returnToPlate();
                    if (!back) status.setText(model == null ? "Add a model to begin" : READY);
                    pruneModelCache();
                    refreshActions();
                    if (restoreTransform && model == null && !back) {
                        // Keep the saved URI/project intact for a later retry,
                        // but never strand a phone-only session on an empty
                        // workspace because a provider document disappeared.
                        loadShowcaseWithoutReplacingSavedProject();
                        status.setText("Your saved model did not open. This is a stand-in.");
                        // The workspace itself is already the recovery affordance.
                        // Keep the explanation in the durable status line so a
                        // stale provider URI cannot cover the first useful 3D
                        // frame with a transient warning surface.
                    } else {
                        showImportFailure(error);
                    }
                    runAfterRestore();
                });
            }
        });
    }

    /** Says what of a file was left out, and asks whose printer and recipe to use. Nothing changes until that is answered. */
    private boolean reviewOpenedFile(ImportReview review, Runnable then) {
        if (review.profile != null) {
            Slicer.Config theirs = config.copy();
            review.profile.applyTo(theirs);
            if (SliceRestore.sameConfig(theirs, config)) review = review.withoutProfile();
        }
        if (review.isEmpty()) return false;
        final ProfileCatalog.Profile offered = review.profile;
        AlertDialog.Builder question = new AlertDialog.Builder(this).setTitle(review.title())
                .setMessage(review.message(profile == null ? "the built-in recipe" : profile.name))
                .setOnDismissListener(dialog -> then.run());
        if (offered == null) question.setPositiveButton("Done", null);
        else question.setNegativeButton("Keep mine", null).setPositiveButton("Use the file's", (dialog, which) -> {
            try {
                rememberProfile(offered);
                useProfile(offered);
                status.setText(READY + "  ·  printer and recipe from the file");
                refreshActions();
            } catch (IOException error) {
                say.stays("The file's recipe could not be used: " + error.getMessage());
            }
        });
        question.show();
        return true;
    }

    /** Says what went wrong and what to do about it, for as long as it takes to read. */
    private void showImportFailure(Throwable error) {
        String reason = error instanceof OutOfMemoryError ? MeshModel.tooLarge(0) : error.getMessage();
        new AlertDialog.Builder(this)
                .setTitle("The file could not be opened")
                .setMessage(reason == null || reason.length() == 0 ? "It may be damaged. Try saving it again." : reason)
                .setPositiveButton("Done", null)
                .show();
    }

    /** Turn CAD sources into the mesh format consumed by the renderer/project store. */
    private ModelStore.Materialized renderableMaterialized(ModelStore.Materialized materialized,
                                                            String displayName,
                                                            Slicer.Config importConfig) throws IOException {
        if (materialized == null) throw new IOException("the model is missing");
        if (!".step".equals(materialized.extension)) return materialized;
        return NativeStepImporter.convertTo3mf(getFilesDir(), materialized, importConfig, displayName);
    }

    private static void rejectUnsupportedMultiPlateBambuProject(java.io.File packageFile) throws IOException {
        if (BambuPlateAssignmentExtractor.hasMultiplePlates(packageFile))
            throw new IOException("This Bambu project has several plates, which Alloy cannot keep apart yet. "
                    + "In Bambu Studio, save each plate as a 3MF of its own and open those.");
    }

    private synchronized void cancelImport() {
        activeImportId = importIds.incrementAndGet();
        if (importTimeoutRunnable != null) {
            mainHandler.removeCallbacks(importTimeoutRunnable);
            importTimeoutRunnable = null;
        }
        if (activeImport != null) {
            activeImport.cancel(true);
            activeImport = null;
        }
        if (!importing) return;
        importing = false;
        if (!returnToPlate()) {
            status.setText(model == null ? "Add a model to begin" : READY);
            refreshActions();
        }
        runAfterRestore();
    }

    private void cancelImportOnRequest() {
        incomingModels = null;
        cancelImport();
    }

    private boolean firstRunOnboardingPending() {
        try {
            return getPreferences(MODE_PRIVATE).getInt(FIRST_RUN_ONBOARDING_VERSION, 0)
                    < CURRENT_FIRST_RUN_ONBOARDING_VERSION;
        } catch (ClassCastException ignored) {
            return true;
        }
    }

    /**
     * A first run needs orientation, not an unexplained model canvas or a
     * premature permission prompt. This deliberately stays independent of the
     * immersive visual intro so an external Android share can still open its
     * model immediately.
     */
    private void scheduleFirstRunOnboarding() {
        if (!firstRunOnboardingPending()) return;
        mainHandler.postDelayed(() -> {
            if (!isFinishing() && firstRunOnboardingPending()) showFirstRunOnboarding(0);
        }, 280L);
    }

    private void finishFirstRunOnboarding() {
        getPreferences(MODE_PRIVATE).edit()
                .putInt(FIRST_RUN_ONBOARDING_VERSION, CURRENT_FIRST_RUN_ONBOARDING_VERSION)
                .apply();
    }

    private void showFirstRunOnboarding(int step) {
        final int last = 2, safeStep = Math.max(0, Math.min(last, step));
        final Dialog dialog = new Dialog(this);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout page = learnPage();
        page.addView(look.mark("Welcome  ·  " + (safeStep + 1) + " of " + (last + 1)));
        String title = safeStep == 0 ? "From a model to a sliced file, on your phone"
                : safeStep == 1 ? "Tell Alloy what you have" : "Look first, print later";
        String body = safeStep == 0 ? "Open a file (" + ModelFormats.list(BuildConfig.NATIVE_ENGINE_ENABLED) + ") or take a model from the Library. Turn it, put it on the plate, and tap Slice. Everything stays on this phone."
                : safeStep == 1 ? "Choose your printer, nozzle, plate and filament in the recipe. Alloy cannot see them, so what you choose is what it slices for."
                : "Sliced files are for planning and for looking through the layers. They are not approved for printing yet, and sending to a printer stays locked until they are.";
        TextView heading = look.title(title, 24);
        heading.setPadding(0, dp(8), 0, 0);
        Look.heading(heading);
        page.addView(heading, new LinearLayout.LayoutParams(-1, -2));
        TextView intro = label(body, 15, look.dim);
        intro.setLineSpacing(dp(4), 1f);
        LinearLayout.LayoutParams introLp = new LinearLayout.LayoutParams(-1, -2);
        introLp.topMargin = dp(12);
        page.addView(intro, introLp);
        addLearnArtwork(page, safeStep == 1 ? FEED_PICTURE : LINE_PICTURE,
                safeStep == 1 ? "A spool and the way of its filament to the printer" : "A nozzle laying down a line");

        LinearLayout actions = new LinearLayout(this);
        actions.setGravity(Gravity.CENTER_VERTICAL);
        actions.setPadding(0, dp(18), 0, 0);
        Button skip = dialogButton(safeStep == last ? "Done" : "Skip", v -> {
            finishFirstRunOnboarding();
            dialog.dismiss();
        });
        actions.addView(skip, atLeast(skip, 0, 50, 1f));
        Button next = look.main(safeStep == last ? "Open the Library" : "Next", v -> {
            if (safeStep < last) {
                dialog.dismiss();
                showFirstRunOnboarding(safeStep + 1);
            } else {
                finishFirstRunOnboarding();
                dialog.dismiss();
                showModelLibrary();
            }
        });
        // Back goes one page back, and from the first page out of the tour.
        dialog.setOnCancelListener(cancelled -> {
            if (safeStep > 0) showFirstRunOnboarding(safeStep - 1);
            else finishFirstRunOnboarding();
        });
        LinearLayout.LayoutParams nextLp = new LinearLayout.LayoutParams(0, -2, 1);
        nextLp.leftMargin = dp(8);
        actions.addView(next, nextLp);
        page.addView(actions, atLeast(actions, -1, 70));
        setDialogPage(dialog, page);
    }

    /** Offline, data-driven field guide. It deliberately has no print-control affordance. */
    private void showLearnHub() {
        try {
            LearningCatalog catalog = LearningCatalog.load(getAssets());
            final Dialog dialog = new Dialog(this);
            dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
            LinearLayout page = learnPage();
            addPageHead(page, "Learn", dialog::dismiss);
            page.addView(label("Short help for your first prints. It works without the internet.", 14, look.dim), new LinearLayout.LayoutParams(-1, -2));
            addLearnArtwork(page, LINE_PICTURE, "A nozzle laying down a line");
            addLearnButton(page, "Start here", "What to check before the first print", v -> showLearnArticles(dialog, catalog.ofKind("start"), "Start here"));
            addLearnButton(page, "The basics", "Layers, materials, supports and the first layer", v -> showLearnArticles(dialog, catalog.ofKind("cheatsheet"), "The basics"));
            addLearnButton(page, "Questions", "Files, slicing, materials and sending", v -> showLearnArticles(dialog, catalog.ofKind("faq"), "Questions"));
            addLearnButton(page, "Materials", "What the A1 mini, A1 and P1S can take", v -> showMaterials(dialog));
            addLearnButton(page, "Something went wrong", "Find it by what you see", v -> showTroubleshooting(dialog, catalog));
            addLearnButton(page, "See the welcome again", "Three short pages", v -> { dialog.dismiss(); showFirstRunOnboarding(0); });
            TextView boundary = label("If a printer smokes, grinds or smells burnt, switch it off at the wall first. Its maker's own guidance comes before anything here.", 13, look.bad);
            boundary.setPadding(0, dp(20), 0, 0);
            page.addView(boundary, new LinearLayout.LayoutParams(-1, -2));
            setDialogPage(dialog, page);
        } catch (IOException error) {
            say.stays("Learn cannot be opened: " + error.getMessage());
        }
    }

    private static final String LINE_PICTURE = "learn/first-layer-hotend-v1.webp", FEED_PICTURE = "learn/material-feed-route-v1.webp";

    /** The name of a page that fills the screen, with the way out beside it. */
    private void addPageHead(LinearLayout page, String name, Runnable leave) {
        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = look.title(name, 22);
        Look.heading(title);
        head.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        head.addView(look.control(R.drawable.ic_close, "Close", "Close " + name, v -> leave.run()), new LinearLayout.LayoutParams(-2, -2));
        page.addView(head, new LinearLayout.LayoutParams(-1, -2));
    }

    private LinearLayout learnPage() {
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(20), dp(10), dp(20), dp(24));
        content.setBackgroundColor(look.ground);
        return content;
    }

    // Dialog accepts the content root directly; wrapping makes long articles
    // readable with large text and keeps the action rail off the content.
    private void setDialogPage(Dialog dialog, LinearLayout content) {
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(content, new ScrollView.LayoutParams(-1, -2));
        scroll.setBackgroundColor(look.ground);
        clearOfBars(scroll, true);
        dialog.setContentView(scroll);
        dialog.show();
        Window window = dialog.getWindow();
        if (window != null) {
            window.setBackgroundDrawableResource(android.R.color.transparent);
            window.setLayout(-1, -1);
        }
    }

    private void addLearnButton(LinearLayout page, String title, String detail, View.OnClickListener listener) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(16), dp(10), dp(12), dp(10));
        row.setMinimumHeight(dp(64));
        row.setBackground(look.tappable(look.panel, Look.CARD));
        LinearLayout words = new LinearLayout(this);
        words.setOrientation(LinearLayout.VERTICAL);
        words.addView(look.title(title, 15));
        words.addView(label(detail, 13, look.dim));
        row.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        TextView arrow = label("", 10, look.dim);
        android.graphics.drawable.Drawable icon = look.icon(R.drawable.ic_chevron_right, look.dim);
        icon.setBounds(0, 0, dp(18), dp(18));
        arrow.setCompoundDrawables(icon, null, null, null);
        row.addView(arrow, new LinearLayout.LayoutParams(dp(18), dp(18)));
        row.setContentDescription(title + ". " + detail);
        row.setFocusable(true);
        row.setOnClickListener(listener);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = dp(10);
        page.addView(row, lp);
    }

    /** The few pictures of the field guide. One of them stands on many pages, and a search shows new pages with every letter. */
    private final java.util.HashMap<String, Bitmap> learnPictures = new java.util.HashMap<>();

    private Bitmap learnPicture(String asset) throws IOException {
        Bitmap known = learnPictures.get(asset);
        if (known != null) return known;
        BitmapFactory.Options size = new BitmapFactory.Options();
        size.inJustDecodeBounds = true;
        try (InputStream input = getAssets().open(asset)) { BitmapFactory.decodeStream(input, null, size); }
        // They are shown 164 dp high.
        size.inSampleSize = 1;
        while (size.outHeight / (size.inSampleSize * 2) >= dp(164)) size.inSampleSize *= 2;
        size.inJustDecodeBounds = false;
        try (InputStream input = getAssets().open(asset)) { known = BitmapFactory.decodeStream(input, null, size); }
        if (known != null) learnPictures.put(asset, known);
        return known;
    }

    private void addLearnArtwork(LinearLayout page, String asset, String description) {
        if (asset == null || asset.length() == 0) return;
        try {
            Bitmap bitmap = learnPicture(asset);
            if (bitmap == null) return;
            ImageView image = new ImageView(this);
            image.setImageBitmap(bitmap);
            image.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
            image.setAdjustViewBounds(true);
            image.setContentDescription(description);
            image.setBackground(look.card());
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, dp(164));
            lp.topMargin = dp(14); lp.bottomMargin = dp(4);
            page.addView(image, lp);
        } catch (IOException ignored) {
            // Text remains a complete accessible equivalent when art is absent.
        }
    }

    private void showLearnArticles(Dialog parent, List<LearningCatalog.Article> articles, String heading) {
        parent.dismiss();
        final Dialog dialog = new Dialog(this);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout page = learnPage();
        addPageHead(page, heading, dialog::dismiss);
        for (LearningCatalog.Article article : articles) addLearnArticle(page, article);
        Button back = dialogButton("Back to Learn", v -> { dialog.dismiss(); showLearnHub(); });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2); lp.topMargin = dp(12); page.addView(back, lp);
        setDialogPage(dialog, page);
    }

    private void addLearnArticle(LinearLayout page, LearningCatalog.Article article) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(16), dp(16), dp(16), dp(16));
        card.setBackground(look.card());
        TextView safety = look.mark(article.safety);
        safety.setTextColor("Hard stop".equals(article.safety) ? look.bad : look.warn);
        card.addView(safety);
        TextView title = look.title(article.title, 17);
        title.setPadding(0, dp(4), 0, 0);
        Look.heading(title);
        card.addView(title);
        addFact(card, null, article.summary);
        if (article.artwork.length() > 0) {
            addLearnArtwork(card, article.artwork, article.title + ". " + article.summary
                    + (article.visualNote.isEmpty() ? "" : ". " + article.visualNote));
            if (!article.visualNote.isEmpty()) addFact(card, null, article.visualNote);
        } else addLearnDiagram(card, article);
        card.addView(sectionLabel("WHAT TO DO"));
        for (int i = 0; i < article.steps.size(); i++) {
            TextView step = label((i + 1) + ". " + article.steps.get(i), 14, look.ink);
            step.setPadding(0, dp(6), 0, 0);
            step.setLineSpacing(dp(2), 1f);
            card.addView(step);
        }
        TextView scope = label("For " + article.scope + "\nFrom " + article.source, 12, look.dim);
        scope.setPadding(0, dp(14), 0, 0);
        scope.setLineSpacing(dp(2), 1f);
        card.addView(scope);
        LinearLayout.LayoutParams place = new LinearLayout.LayoutParams(-1, -2);
        place.topMargin = dp(12);
        page.addView(card, place);
    }

    /** Every text-only field-guide article gets an offline visual and accessible equivalent. */
    private void addLearnDiagram(LinearLayout page, LearningCatalog.Article article) {
        LearningIllustrationView illustration = new LearningIllustrationView(this, look, article.id,
                "Diagram for " + article.title + ". " + article.summary);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, dp(144));
        lp.topMargin = dp(14); lp.bottomMargin = dp(4);
        page.addView(illustration, lp);
    }

    private void showTroubleshooting(Dialog parent, LearningCatalog catalog) {
        parent.dismiss();
        final Dialog dialog = new Dialog(this); dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout page = learnPage();
        addPageHead(page, "What do you see?", dialog::dismiss);
        EditText search = new EditText(this);
        look.field(search);
        search.setSingleLine(true);
        search.setTextSize(14);
        search.setHint("Like lifting, strings, noise");
        search.setContentDescription("Find help by what you see");
        page.addView(search, atLeast(search, -1, Look.TOUCH));
        TextView resultStatus = label("", 11, look.dim);
        resultStatus.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        resultStatus.setPadding(dp(2), dp(10), dp(2), dp(2));
        page.addView(resultStatus, new LinearLayout.LayoutParams(-1, -2));
        LinearLayout results = new LinearLayout(this); results.setOrientation(LinearLayout.VERTICAL); page.addView(results, new LinearLayout.LayoutParams(-1, -2));
        renderTroubleshootingResults(results, resultStatus, catalog, "");
        search.addTextChangedListener(new android.text.TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) { }
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {
                renderTroubleshootingResults(results, resultStatus, catalog, s.toString());
            }
            @Override public void afterTextChanged(android.text.Editable editable) { }
        });
        Button back = dialogButton("Back to Learn", v -> { dialog.dismiss(); showLearnHub(); }); LinearLayout.LayoutParams backLp = new LinearLayout.LayoutParams(-1, -2); backLp.topMargin = dp(12); page.addView(back, backLp);
        setDialogPage(dialog, page);
    }

    private void renderTroubleshootingResults(LinearLayout results, TextView status,
                                             LearningCatalog catalog, String query) {
        results.removeAllViews();
        List<LearningCatalog.Article> matches = catalog.searchTroubleshooting(query);
        String trimmed = query == null ? "" : query.trim();
        if (trimmed.isEmpty()) {
            status.setText("First, when to stop at once");
        } else {
            status.setText(matches.size() + (matches.size() == 1 ? " answer" : " answers"));
        }
        for (LearningCatalog.Article article : matches) addLearnArticle(results, article);
        if (!trimmed.isEmpty() && matches.isEmpty()) {
            TextView empty = label("Nothing here under these words. If the printer smokes, grinds, hits something or has a damaged cable, switch it off and ask its maker.", 13, look.bad);
            empty.setPadding(0, dp(14), 0, 0); results.addView(empty);
        }
    }

    private void showMaterials(Dialog parent) {
        parent.dismiss();
        try {
            PrinterCapabilityCatalog catalog = PrinterCapabilityCatalog.load(getAssets());
            final Dialog dialog = new Dialog(this); dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
            LinearLayout page = learnPage();
            addPageHead(page, "Materials", dialog::dismiss);
            page.addView(label("What Bambu Lab says each printer can take. Sending from Alloy is not approved for any of them yet.", 14, look.dim), new LinearLayout.LayoutParams(-1, -2));
            addLearnArtwork(page, FEED_PICTURE, "A spool and the way of its filament to the printer");
            for (PrinterCapabilityCatalog.Printer printer : catalog.printers) addPrinterCapability(page, printer);
            Button back = dialogButton("Back to Learn", v -> { dialog.dismiss(); showLearnHub(); }); LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2); lp.topMargin = dp(12); page.addView(back, lp);
            setDialogPage(dialog, page);
        } catch (IOException error) { say.stays("The list of materials cannot be opened: " + error.getMessage()); }
    }

    private void addPrinterCapability(LinearLayout page, PrinterCapabilityCatalog.Printer printer) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(16), dp(16), dp(16), dp(16));
        card.setBackground(look.card());
        card.addView(look.title(printer.name, 18));
        addFact(card, null, printer.buildVolume + "  ·  " + printer.nozzle + "  ·  Plate " + printer.bed);
        addFact(card, null, PrinterCapabilityCatalog.unavailable(printer.directSendState) ? "Alloy cannot send to this printer yet." : "Sending from Alloy: " + printer.directSendState);
        card.addView(sectionLabel("MATERIALS"));
        for (PrinterCapabilityCatalog.Material material : printer.materials)
            addFact(card, material.name, material.bambuStatus + (material.amsLiteStatus.isEmpty() ? "" : "  ·  AMS Lite: " + material.amsLiteStatus) + "\n" + material.note);
        addSource(card, "Bambu Lab's list for the AMS Lite", printer.materials.isEmpty() ? "" : printer.materials.get(0).amsLiteSourceUrl);
        card.addView(sectionLabel("FEEDING"));
        for (PrinterCapabilityCatalog.FeedRoute route : printer.feedRoutes) {
            addFact(card, route.title, route.state + "\n" + route.note);
            addSource(card, "Bambu Lab on " + route.title, route.sourceUrl);
        }
        card.addView(sectionLabel("SPOOLS"));
        for (PrinterCapabilityCatalog.SpoolForm form : printer.spoolForms)
            addFact(card, form.title, form.state + "  ·  " + form.form + "  ·  " + form.compatibleRoutes + "\n" + form.geometry + "\n" + form.note);
        for (String guidance : printer.spoolGuidance) addFact(card, null, guidance);
        addFact(card, null, "From " + printer.source + ", read " + printer.reviewed);
        addSource(card, "Open it at Bambu Lab", printer.sourceUrl);
        LinearLayout.LayoutParams place = new LinearLayout.LayoutParams(-1, -2);
        place.topMargin = dp(12);
        page.addView(card, place);
    }

    private void addFact(LinearLayout card, String name, String text) {
        if (name != null) {
            TextView head = look.title(name, 14);
            head.setPadding(0, dp(10), 0, 0);
            card.addView(head);
        }
        TextView words = label(text, 13, look.dim);
        words.setPadding(0, dp(name == null ? 6 : 2), 0, 0);
        words.setLineSpacing(dp(2), 1f);
        card.addView(words);
    }

    private void addSource(LinearLayout card, String words, String address) {
        if (address == null || address.isEmpty()) return;
        LinearLayout.LayoutParams place = new LinearLayout.LayoutParams(-1, -2);
        place.topMargin = dp(8);
        card.addView(dialogButton(words, v -> openCapabilitySource(address)), place);
    }

    private void showModelLibrary() {
        if (printerBusy || slicing || batchSlicing || batchTransferring) {
            sayWait();
            return;
        }
        if (importing) {
            sayWait();
            return;
        }
        try {
            ArrayList<ModelCatalog.Entry> examples = ModelCatalog.load(getAssets());
            if (!BuildConfig.NATIVE_ENGINE_ENABLED) examples.removeIf(entry -> ModelFormats.isStep(entry.assetPath));
            new LibraryPage(this, look, examples, importedModelStore.entries(getFilesDir()), getSharedPreferences("alloy_model_favourites", MODE_PRIVATE), new LibraryPage.Host() {
                @Override public void open(ModelCatalog.Entry example) { loadAssetModel(example.assetPath, example.name); }
                @Override public void open(ImportedModelStore.Entry saved) {
                    importUris(new ArrayList<>(Arrays.asList(saved.uri)), new ArrayList<>(Arrays.asList(saved.name)), null);
                }
                @Override public void addFile() { openModel(); }
            }).open();
        } catch (Exception error) {
            say.stays("The Library cannot be opened: " + JobFailure.reason(error));
        }
    }

    /** New shapes, and ways to change the model on the plate. */
    private void showModelWorkbench() {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring || visualizing || modeling) {
            sayWait();
            return;
        }
        Choices menu = new Choices(this, look, model == null ? "Draw a model" : "Edit model");
        if (model != null) menu.group("Change this model")
                .add("Lay flat", "On its widest flat side", look.ink, this::layCurrentModelFlat)
                .add("Best side down", "The side that needs the least support", look.ink, this::autoOrientCurrentModel)
                .add("Mirror", this::showMirrorModel)
                .add("Copies in rows", this::showModelArray)
                .add("Join or cut with a shape", BuildConfig.NATIVE_ENGINE_ENABLED ? null : "Needs the full slicing engine, which this version does not have",
                        look.ink, BuildConfig.NATIVE_ENGINE_ENABLED ? this::showBooleanOperation : null);
        menu.group("New shape");
        for (ModelWorkbench.Primitive primitive : ModelWorkbench.Primitive.values()) menu.add(primitive.label, () -> showPrimitiveDimensions(primitive));
        menu.add("From a drawn outline", this::showSketchExtrusion);
        follow(menu.show(), OpenForms.About.MODEL, OpenForms.About.RECIPE);
    }

    private void layCurrentModelFlat() {
        if (model == null) {
            say.briefly("Add a model first");
            return;
        }
        final MeshModel source = model;
        final String name = source.displayName + " · laid flat";
        generateModel("laying it flat", "The model could not be laid flat", name, "The model rests on its widest flat side. Check it before slicing.", () -> source.layFlat(name));
    }

    private void autoOrientCurrentModel() {
        if (model == null) {
            say.briefly("Add a model first");
            return;
        }
        final MeshModel source = model;
        final String name = source.displayName + " · best side down";
        generateModel("finding the best side", "No better side was found", name,
                "The model stands on the side that needs the least support. Check it before slicing.", () -> source.autoOrient(name));
    }

    private void showMirrorModel() {
        if (model == null) {
            say.briefly("Add a model first");
            return;
        }
        final MeshModel source = model;
        follow(new Choices(this, look, "Mirror")
                .add("Left to right", () -> mirror(source, true))
                .add("Front to back", () -> mirror(source, false))
                .show(), OpenForms.About.MODEL);
    }

    private void mirror(MeshModel source, boolean leftToRight) {
        final String name = source.displayName;
        generateModel("mirroring", "The model could not be mirrored", name, null, () -> ModelWorkbench.mirror(name, source, leftToRight));
    }

    private void showModelArray() {
        if (model == null) {
            say.briefly("Add a model first");
            return;
        }
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL); fields.setPadding(dp(24), dp(4), dp(24), 0);
        EditText copies = field("2", "How many, 2 to 32");
        addField(fields, copies);
        TextView note = label("They stand 5 mm apart and have to fit on the plate, " + profileBuildVolumeLabel() + ".", 12, look.dim);
        note.setPadding(0, dp(12), 0, 0); fields.addView(note);
        showForm(new AlertDialog.Builder(this).setTitle("Copies in rows").setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Make copies", "The copies could not be made", () -> {
            int count = typedWhole(copies, 2, 32);
            final MeshModel source = model;
            final float bedX = activeBedX(), bedY = activeBedY(), bedZ = activeBedZ();
            generateModel("making copies", "The copies could not be made", source.displayName + " · " + count + " copies", null,
                    () -> ModelWorkbench.createArray(source.displayName + " · copies", source, count, bedX, bedY, bedZ));
        }, OpenForms.About.MODEL);
    }

    /** Configure a native exact-solid operation using the current model as the first operand. */
    private void showBooleanOperation() {
        if (!BuildConfig.NATIVE_ENGINE_ENABLED) {
            explainUnsupported("Joining and cutting");
            return;
        }
        if (model == null) {
            say.briefly("Add a model first");
            return;
        }
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL); fields.setPadding(dp(24), dp(4), dp(24), 0);

        Pick operations = choiceGroup(new String[][]{{"Cut the shape out", String.valueOf(NativeGeometry.CUT)}, {"Add the shape", "0"}, {"Keep only what both share", "2"}}, String.valueOf(NativeGeometry.CUT));
        addPick(fields, "What to do", operations);
        ModelWorkbench.Primitive[] available = ModelWorkbench.Primitive.values();
        String[][] shapes = new String[available.length][];
        for (int index = 0; index < available.length; index++) shapes[index] = new String[]{available[index].label, String.valueOf(index)};
        Pick primitives = choiceGroup(shapes, "0");
        addPick(fields, "Shape", primitives);
        EditText width = field("30", "Width, or how wide it is across (mm)");
        EditText depth = field("30", "Depth (mm)");
        EditText height = field("20", "Height (mm)");
        addField(fields, width); addField(fields, depth); addField(fields, height);
        TextView note = label("The model has to be one closed solid for this. Undo brings it back.", 12, look.dim);
        note.setPadding(0, dp(12), 0, 0); fields.addView(note);
        showForm(new AlertDialog.Builder(this).setTitle("Join or cut").setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Apply", "This could not be started", () -> {
            int operation = Integer.parseInt(operations.value());
            int primitiveIndex = Integer.parseInt(primitives.value());
            startNativeBoolean(operation, available[primitiveIndex], typedNumber(width, 0.5f, activeBedX()),
                    typedNumber(depth, 0.5f, activeBedY()), typedNumber(height, 0.5f, activeBedZ()));
        }, OpenForms.About.MODEL);
    }

    /** Says so, and gives true, while something else is at work on the model. */
    private boolean modelWaits() {
        if (!modeling && !importing && !repairingGeometry && !slicing && !batchSlicing) return false;
        sayWait();
        return true;
    }

    /**
     * Whether what was begun on this model may still go onto the plate. Another plate can be open by the time it is done, or on its way
     * while the screen still holds the model before it.
     */
    private boolean stillOpen(MeshModel onScreen, int plate) { return model == onScreen && plate == activePlateIndex && !importing; }

    private interface ModelStep<T> { void run(T made) throws Exception; }

    /**
     * Work on a model takes seconds when it is large, so it happens away from the screen's thread, and the screen stays usable and offers
     * Cancel. What comes back is dropped when another model or plate is on screen by then.
     */
    private <T> void modelWork(String doing, String failure, java.util.concurrent.Callable<T> work, ModelStep<T> then) {
        if (modelWaits()) return;
        final MeshModel onScreen = model;
        final int plate = activePlateIndex;
        final CharSequence before = status.getText();
        final long id = modelingIds.incrementAndGet();
        activeModelingId = id;
        modeling = true;
        final String working = "Model  ·  " + doing + "…";
        status.setText(working);
        refreshActions();
        activeModeling = importExecutor.submit(() -> {
            T made = null;
            Throwable problem = null;
            try { made = work.call(); }
            catch (Exception | OutOfMemoryError error) { problem = error; }
            final T result = made;
            final Throwable error = problem;
            mainHandler.post(() -> {
                if (id != activeModelingId || isFinishing()) return;
                modeling = false;
                activeModeling = null;
                if (working.contentEquals(status.getText())) status.setText(before);
                refreshActions();
                if (!stillOpen(onScreen, plate)) return;
                try {
                    if (error != null) say.stays(failure + ": " + JobFailure.reason(error));
                    else then.run(result);
                } catch (Exception | OutOfMemoryError last) {
                    refreshActions();
                    say.stays(failure + ": " + JobFailure.reason(last));
                }
            });
        });
    }

    /** A model that was made here, with the file it is kept in. */
    private static final class Generated {
        final MeshModel model;
        final Uri uri;
        Generated(MeshModel model, Uri uri) { this.model = model; this.uri = uri; }
    }

    private void generateModel(String doing, String failure, String name, String said, java.util.concurrent.Callable<MeshModel> work) {
        // What is on the plate now goes into the history first. That also clears unused files, so it has to come before the new one is written.
        final boolean mutation = model != null;
        if (mutation && !modeling) prepareModelMutation("New  ·  " + name);
        modelWork(doing, failure, () -> {
            ModelStore.Materialized materialized = ModelStore.materializeGenerated(getFilesDir(), ModelWorkbench.toStoredStl(work.call()));
            try (InputStream input = getContentResolver().openInputStream(materialized.uri)) {
                if (input == null) throw new IOException("the finished model could not be read back");
                MeshModel parsed = MeshModel.read(ModelStore.parserName(name, materialized.extension), input);
                parsed.geometryReport();
                return new Generated(parsed, materialized.uri);
            }
        }, made -> {
            ArrayList<Uri> uris = new ArrayList<>(); uris.add(made.uri);
            ArrayList<String> names = new ArrayList<>(); names.add(name);
            applyLoadedModel(made.model, made.model, name, uris, names, 1f, 0f, 0f, 0f, false, false,
                    mutation ? HISTORY_MUTATION : HISTORY_RESET);
            if (mutation) finishModelMutation("New  ·  " + name);
            if (said != null) say.stays(said);
        });
    }

    /** What is on the plate with another size, turn or place, as {@link PartPlacement} takes them. */
    private static final class Shape {
        final MeshModel model;
        final float[] plate;
        final ArrayList<MeshModel.PartTransform> parts;
        Shape(MeshModel model, float[] plate, ArrayList<MeshModel.PartTransform> parts) { this.model = model; this.plate = plate; this.parts = parts; }

        static Shape of(MeshModel source, String name, float[] plate, ArrayList<MeshModel.PartTransform> parts) throws IOException {
            MeshModel made = PartPlacement.place(source, name, plate[0], plate[1], plate[2], plate[3], parts);
            made.geometryReport();
            return new Shape(made, plate, parts);
        }
    }

    /** Changes how the model stands. When that cannot be done it stays as it was. */
    private void reshape(String doing, String step, String failure, String done, java.util.concurrent.Callable<Shape> work, Runnable also) {
        if (!modeling) prepareModelMutation(step);
        modelWork(doing, failure, work, shape -> {
            int selectedPart = viewport.getSelectedPart();
            // Saving refuses what it could not read back, so it comes before anything on screen changes.
            projectStore.savePartTransforms(shape.parts);
            partTransforms.clear();
            partTransforms.addAll(shape.parts);
            modelScale = shape.plate[0];
            modelRotationDegrees = shape.plate[1];
            modelTiltXDegrees = shape.plate[2];
            modelTiltYDegrees = shape.plate[3];
            model = shape.model;
            if (also != null) also.run();
            discardResults(OpenForms.About.MODEL);
            if (!modelUris.isEmpty()) projectStore.saveTransform(modelScale, modelRotationDegrees, modelTiltXDegrees, modelTiltYDegrees);
            saveCurrentPlate();
            viewport.setModel(model);
            viewport.setSelectedPart(selectedPart);
            headerView.show(model.displayName);
            status.setText("Prepare  ·  " + done);
            details.setText(modelDetails(model));
            finishModelMutation(step);
            refreshActions();
        });
    }

    private void startNativeBoolean(int operation, ModelWorkbench.Primitive primitive,
                                    float width, float depth, float height) {
        if (model == null || primitive == null) return;
        final MeshModel source = model;
        final String label = NativeGeometry.label(operation), resultName = model.displayName + "  ·  " + label.toLowerCase(Locale.US);
        if (!modeling) prepareModelMutation(label);
        modelWork(label.toLowerCase(Locale.US), "This did not work", () -> {
            ModelStore.Materialized first = ModelStore.materializeGenerated(getFilesDir(), ModelWorkbench.toBinaryStl(source, 200_000));
            MeshModel toolMesh = ModelWorkbench.create(primitive, "Boolean tool", width, depth, height);
            ModelStore.Materialized second = ModelStore.materializeGenerated(getFilesDir(), ModelWorkbench.toBinaryStl(toolMesh));
            if (Thread.currentThread().isInterrupted()) throw new java.util.concurrent.CancellationException("Modeling cancelled");
            ModelStore.Materialized resultFile = NativeGeometry.apply(getFilesDir(), first.file, second.file, operation);
            try (InputStream input = new java.io.FileInputStream(resultFile.file)) {
                MeshModel result = MeshModel.read(ModelStore.parserName("Boolean result", resultFile.extension), input);
                result.geometryReport();
                return new Generated(result, resultFile.uri);
            }
        }, made -> {
            requireActiveBuildVolume(made.model);
            ArrayList<Uri> uris = new ArrayList<>(); uris.add(made.uri);
            ArrayList<String> names = new ArrayList<>(); names.add(resultName);
            applyLoadedModel(made.model, made.model, resultName, uris, names, 1f, 0f, 0f, 0f, false, false, HISTORY_MUTATION);
            finishModelMutation(label);
        });
    }

    private synchronized void cancelModeling() {
        activeModelingId = modelingIds.incrementAndGet();
        if (activeModeling != null) { activeModeling.cancel(true); activeModeling = null; }
        if (!modeling) return;
        modeling = false;
        status.setText(model == null ? "Add a model to begin" : READY);
        refreshActions();
    }

    private void showSketchExtrusion() {
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL); fields.setPadding(dp(24), dp(4), dp(24), 0);
        EditText sketch = textField("-20,-15\n20,-15\n20,15\n-20,15", "Corners, one x,y in mm on each line");
        severalLines(sketch);
        sketch.setMinLines(4); sketch.setGravity(android.view.Gravity.TOP | android.view.Gravity.START);
        EditText height = field("25", "Height (mm)");
        CheckBox addToAssembly = new CheckBox(dialogContext());
        addToAssembly.setText("Put it beside what is on the plate"); addToAssembly.setTextColor(look.ink);
        addToAssembly.setChecked(model != null); addToAssembly.setEnabled(model != null);
        addField(fields, sketch); addField(fields, height); fields.addView(addToAssembly);
        TextView note = label("3 to 16 corners in order around the shape, without dents.", 12, look.dim);
        note.setPadding(0, dp(12), 0, 0); fields.addView(note);
        showForm(new AlertDialog.Builder(this).setTitle("From a drawn outline").setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Create", "The shape could not be made", () -> {
            float[][] points;
            try { points = parseSketchPoints(sketch.getText().toString()); }
            catch (IOException error) { throw new FormMistake(sketch, error.getMessage()); }
            float h = typedNumber(height, 0.5f, activeBedZ());
            MeshModel generated = ModelWorkbench.createExtrudedPolygon("Outline", points, h);
            requireActiveBuildVolume(generated);
            addToPlate(generated, "Outline with " + points.length + " corners", addToAssembly.isChecked(), "The shape could not be made");
        }, OpenForms.About.MODEL);
    }

    private static float[][] parseSketchPoints(String text) throws IOException {
        if (text == null) throw new IOException("Type at least three corners");
        String[] rows = text.trim().split("(?:\\r?\\n|;)+");
        ArrayList<float[]> points = new ArrayList<>();
        for (String row : rows) {
            String[] pair = row.trim().split("[,\\s]+", 3);
            if (pair.length != 2) throw new IOException("Each line has to be two numbers, like 20,15");
            try { points.add(new float[]{Float.parseFloat(pair[0]), Float.parseFloat(pair[1])}); }
            catch (NumberFormatException error) { throw new IOException("Each line has to be two numbers, like 20,15", error); }
        }
        return points.toArray(new float[0][]);
    }

    private void showPrimitiveDimensions(ModelWorkbench.Primitive primitive) {
        if (primitive == null) return;
        float defaultWidth = primitive == ModelWorkbench.Primitive.CYLINDER || primitive == ModelWorkbench.Primitive.SPHERE ? 30f : 40f;
        float defaultDepth = primitive == ModelWorkbench.Primitive.SPHERE ? 30f : 40f;
        float defaultHeight = primitive == ModelWorkbench.Primitive.SPHERE ? 30f : 25f;
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL);
        fields.setPadding(dp(24), dp(4), dp(24), 0);
        EditText width = field(String.format(Locale.US, "%.1f", defaultWidth), "Width, or how wide it is across (mm)");
        EditText depth = field(String.format(Locale.US, "%.1f", defaultDepth), "Depth (mm)");
        EditText height = field(String.format(Locale.US, "%.1f", defaultHeight), "Height (mm)");
        addField(fields, width); addField(fields, depth); addField(fields, height);
        EditText bevel = null;
        EditText wall = null;
        EditText bottom = null;
        if (primitive == ModelWorkbench.Primitive.CHAMFERED_BOX) {
            bevel = field("4.8", "Cut corners by (mm)");
            addField(fields, bevel);
        } else if (primitive == ModelWorkbench.Primitive.HOLLOW_BOX) {
            wall = field("2.0", "Walls (mm)");
            bottom = field("2.0", "Floor (mm)");
            addField(fields, wall); addField(fields, bottom);
        }
        final EditText bevelField = bevel;
        final EditText wallField = wall;
        final EditText bottomField = bottom;
        CheckBox addToAssembly = new CheckBox(dialogContext());
        addToAssembly.setText("Put it beside what is on the plate");
        addToAssembly.setTextColor(look.ink);
        addToAssembly.setChecked(model != null);
        addToAssembly.setEnabled(model != null);
        fields.addView(addToAssembly);
        if (primitive == ModelWorkbench.Primitive.TUBE || primitive == ModelWorkbench.Primitive.HOLLOW_BOX) {
            TextView note = label(primitive == ModelWorkbench.Primitive.TUBE ? "The hole is a little over half as wide as the tube." : "Open at the top.", 13, look.dim);
            note.setPadding(0, dp(12), 0, 0);
            fields.addView(note);
        }
        showForm(new AlertDialog.Builder(this)
                .setTitle(primitive.label)
                .setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Create", "The shape could not be made", () -> {
            float w = typedNumber(width, 0.5f, activeBedX());
            float d = typedNumber(depth, 0.5f, activeBedY());
            float h = typedNumber(height, 0.5f, activeBedZ());
            MeshModel generated;
            if (primitive == ModelWorkbench.Primitive.CHAMFERED_BOX) {
                generated = ModelWorkbench.createChamferedBox(primitive.label, w, d, h,
                        typedNumber(bevelField, Math.min(0.5f, Math.min(w, d) * 0.24f), Math.min(w, d) * 0.24f));
            } else if (primitive == ModelWorkbench.Primitive.HOLLOW_BOX) {
                generated = ModelWorkbench.createHollowBox(primitive.label, w, d, h,
                        typedNumber(wallField, 0.5f, Math.max(0.5f, Math.min(w, d) / 2f)),
                        typedNumber(bottomField, 0.5f, Math.max(0.5f, h)));
            } else {
                generated = ModelWorkbench.create(primitive, primitive.label, w, d, h);
            }
            requireActiveBuildVolume(generated);
            addToPlate(generated, primitive.label + "  ·  " + String.format(Locale.US, "%.0f × %.0f × %.0f mm", w, d, h), addToAssembly.isChecked(),
                    "The shape could not be added");
        }, OpenForms.About.MODEL);
    }

    /** Puts a new body on the plate, alone or beside what is there. */
    private void addToPlate(MeshModel body, String name, boolean beside, String failure) {
        final MeshModel source = beside ? model : null;
        final float bedX = activeBedX();
        final int parts = source == null ? 1 : source.parts.length + body.parts.length;
        final String together = source == null ? name : parts == 2 ? source.displayName + " and " + name : parts + " parts";
        generateModel("adding it", failure, together, null, () -> {
            if (source == null) return body;
            MeshModel made = PlateParts.with(together, source, body, bedX);
            requireActiveBuildVolume(made);
            return made;
        });
    }

    /** Let the user preview a bounded finish and environment locally without misrepresenting it as generative AI. */
    private void showOnDevicePreview(byte[] thumbnail) {
        StudioPreviewRenderer.Finish[] finishes = StudioPreviewRenderer.Finish.values();
        String[] labels = new String[finishes.length];
        for (int index = 0; index < finishes.length; index++) labels[index] = finishes[index].label;
        new ListDialog(this, "Finish", "Only the picture changes, not the model.")
                .setItems(labels, (dialog, which) -> showLocalEnvironmentPreview(thumbnail, finishes[which]))
                .setNegativeButton("Cancel", null)
                .show();
    }

    private void showLocalEnvironmentPreview(byte[] thumbnail, StudioPreviewRenderer.Finish finish) {
        StudioPreviewRenderer.Environment[] environments = StudioPreviewRenderer.Environment.values();
        String[] labels = new String[environments.length];
        for (int index = 0; index < environments.length; index++) labels[index] = environments[index].label;
        new ListDialog(this, "Scene", "What stands around the model in the picture.")
                .setItems(labels, (dialog, which) -> showStyledLocalPreview(thumbnail, finish, environments[which]))
                .setNegativeButton("Back", null)
                .show();
    }

    private void showStyledLocalPreview(byte[] thumbnail, StudioPreviewRenderer.Finish finish,
                                        StudioPreviewRenderer.Environment environment) {
        try {
            VisualizationProvider.Result result = new OnDeviceVisualizationProvider(getFilesDir()).generate(
                    new VisualizationProvider.Request(thumbnail, finish.label + " in a " + environment.label + " scene"));
            Bitmap bitmap = BitmapFactory.decodeByteArray(result.imagePng, 0, result.imagePng.length);
            if (bitmap == null) throw new IOException("the picture is damaged");
            ImageView image = new ImageView(this);
            image.setAdjustViewBounds(true); image.setPadding(dp(12), dp(12), dp(12), dp(12)); image.setImageBitmap(bitmap);
            pendingVisualizationPng = result.imagePng.clone();
            new AlertDialog.Builder(this).setTitle("Picture")
                    .setMessage(result.providerLabel + " · " + finish.label + " · " + environment.label
                            + "\nDrawn on this phone from the model itself.")
                    .setView(image).setNegativeButton("Done", null)
                    .setPositiveButton("Save", (dialog, which) -> openVisualizationExport()).show();
        } catch (Exception error) {
            say.stays("The picture could not be made: " + error.getMessage());
        }
    }

    private void showVisualization() {
        if (model == null || viewport == null) {
            say.briefly("Add a model first");
            return;
        }
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring || visualizing || modeling) {
            sayWait();
            return;
        }
        final byte[] thumbnail = viewport.thumbnailPng(768);
        if (thumbnail == null) {
            say.briefly("The 3D view is not ready yet");
            return;
        }
        VisualizationCredentialStore.Credentials current = null;
        try { current = visualizationCredentialStore.load(); } catch (Exception ignored) { }
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL); fields.setPadding(dp(24), dp(4), dp(24), 0);
        EditText endpoint = textField(current == null ? "" : current.endpoint, "Address of your image service (https)");
        EditText modelName = textField(current == null ? "" : current.model, "Name of its image model");
        EditText apiKey = textField("", current == null ? "Your key for it" : "Your key, empty for the one saved for " + current.host());
        apiKey.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        EditText prompt = textField("Show this 3D-printed model painted, on a workbench, and keep its shape and proportions.", "What the picture should show");
        severalLines(prompt);
        addField(fields, endpoint); addField(fields, modelName); addField(fields, apiKey); addField(fields, prompt);
        if (visualizationCredentialStore.isSaved()) {
            final Button remove = dialogButton("Remove saved key", null);
            remove.setTextColor(look.bad);
            remove.setOnClickListener(view -> new AlertDialog.Builder(this)
                    .setTitle("Remove the saved key?")
                    .setMessage("The key, its address and the model name are removed from this phone. The key itself keeps working; withdraw it with your provider if you no longer want it.")
                    .setNegativeButton("Keep it", null)
                    .setPositiveButton("Remove key", (dialog, which) -> {
                        try {
                            visualizationCredentialStore.clear();
                        } catch (IllegalStateException error) {
                            say.stays("The key is still saved. " + error.getMessage());
                            return;
                        }
                        fields.removeView(remove);
                        
                        say.briefly("The key is removed");
                    }).show());
            fields.addView(remove);
        }
        fields.addView(explain("Your key stays on this phone.", "What is sent", "One small picture of the model and your words go to the address above, and to nobody else. The model, the project, the printer and the inventory are never sent.\n\n"
                + "A picture made on this phone needs no key and sends nothing."));
        showForm(new AlertDialog.Builder(this).setTitle("Make a picture")
                .setView(scrolling(fields))
                .setNeutralButton("On this phone", (dialog, which) -> showOnDevicePreview(thumbnail))
                .setNegativeButton("Cancel", null), "Send", "The picture could not be made", () -> {
            check(endpoint, () -> VisualizationCredentialStore.Credentials.endpoint(endpoint.getText().toString()));
            String key = apiKey.getText().toString().trim();
            if (key.length() == 0) {
                VisualizationCredentialStore.Credentials saved = null;
                // A key this phone can no longer read has to be typed again.
                try { saved = visualizationCredentialStore.load(); } catch (Exception ignored) { }
                if (saved == null) throw new FormMistake(apiKey, "Enter your key. None is saved on this phone.");
                // A key goes only to the server it was entered for.
                if (!saved.isFor(endpoint.getText().toString()))
                    throw new FormMistake(apiKey, "Enter the key for this address. The saved one is for " + saved.host() + " and is not sent anywhere else.");
                key = saved.apiKey;
            }
            final String usedKey = key;
            typedText(modelName, "the name your service uses");
            typedText(prompt, "what the picture should show");
            VisualizationCredentialStore.Credentials credentials = new VisualizationCredentialStore.Credentials(
                    endpoint.getText().toString(), modelName.getText().toString(), usedKey);
            visualizationCredentialStore.save(credentials);
            startByokVisualization(credentials, new VisualizationProvider.Request(thumbnail, prompt.getText().toString()));
        }, OpenForms.About.MODEL);
    }

    private void startByokVisualization(VisualizationCredentialStore.Credentials credentials,
                                        VisualizationProvider.Request request) {
        final long id = visualizationIds.incrementAndGet();
        activeVisualizationId = id; visualizing = true;
        status.setText("Making a picture…"); refreshActions();
        activeVisualization = OtherApps.start(() -> {
            try {
                VisualizationProvider.Result result = new ByokVisualizationProvider(credentials).generate(request);
                mainHandler.post(() -> {
                    if (id != activeVisualizationId || isFinishing()) return;
                    visualizing = false; activeVisualization = null;
                    status.setText(READY); refreshActions(); showVisualizationResult(result);
                });
            } catch (Exception error) {
                mainHandler.post(() -> {
                    if (id != activeVisualizationId || isFinishing()) return;
                    visualizing = false; activeVisualization = null;
                    status.setText(model == null ? "Add a model to begin" : READY);
                    refreshActions(); say.stays("The picture could not be made: " + error.getMessage());
                });
            }
        });
    }

    private void showVisualizationResult(VisualizationProvider.Result result) {
        if (result == null) return;
        Bitmap bitmap = BitmapFactory.decodeByteArray(result.imagePng, 0, result.imagePng.length);
        if (bitmap == null) {
            say.stays("The service sent something that is not a picture.");
            return;
        }
        ImageView image = new ImageView(this);
        image.setAdjustViewBounds(true); image.setPadding(dp(12), dp(12), dp(12), dp(12)); image.setImageBitmap(bitmap);
        ScrollView scroll = new ScrollView(this); scroll.addView(image);
        pendingVisualizationPng = result.imagePng.clone();
        new AlertDialog.Builder(this).setTitle("Picture")
                .setMessage("From " + result.providerLabel + ". It can differ from the model.")
                .setView(scroll).setNegativeButton("Done", null)
                .setPositiveButton("Save", (dialog, which) -> openVisualizationExport()).show();
    }

    private void openVisualizationExport() {
        if (pendingVisualizationPng == null || !VisualizationProvider.isBoundedPng(pendingVisualizationPng)) {
            say.briefly("The picture is no longer there");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image/png");
        intent.putExtra(Intent.EXTRA_TITLE, "alloy-picture.png");
        startActivityForResult(intent, REQUEST_VISUALIZATION_EXPORT);
    }

    private void writeVisualizationExport(Uri uri) {
        byte[] png = pendingVisualizationPng;
        pendingVisualizationPng = null;
        if (png == null || !VisualizationProvider.isBoundedPng(png)) {
            nothingSaved(uri, "Nothing was saved, because the picture is no longer open. Make it again, then save it.");
            return;
        }
        saveTo(uri, png, "Picture saved", "The picture was not saved");
    }

    private synchronized void cancelVisualization() {
        activeVisualizationId = visualizationIds.incrementAndGet();
        if (activeVisualization != null) { activeVisualization.cancel(true); activeVisualization = null; }
        if (!visualizing) return;
        visualizing = false;
        if (status != null) status.setText(model == null ? "Add a model to begin" : READY);
        refreshActions();
    }

    private void loadAssetModel(String assetPath, String name) {
        if (importing) {
            sayWait();
            return;
        }
        try {
            ModelStore.Materialized materialized = ModelStore.materializeAsset(getFilesDir(), getAssets(), assetPath);
            ArrayList<Uri> uris = new ArrayList<>();
            uris.add(materialized.uri);
            ArrayList<String> names = new ArrayList<>();
            names.add(name);
            // Route bundled sources through the same worker-backed import
            // path as phone-selected files. This is important for the private
            // STEP assembly: OCCT tessellation must never block the UI thread.
            importUris(uris, names, assetPath);
        } catch (Exception e) {
            say.stays("The model could not be opened: " + e.getMessage());
        }
    }

    /** Optional owner-only startup design, absent from ordinary/public APKs. */
    private ModelCatalog.Entry privateOwnerStartupModel() {
        try {
            ModelCatalog.Entry chassis = null;
            for (ModelCatalog.Entry entry : ModelCatalog.load(getAssets())) {
                // The positioned STEP assembly is the most useful first-run
                // study because it preserves the owner's editable multi-part
                // layout. Keep the single STL as a fallback for builds that
                // deliberately omit the native OCCT importer.
                if (BuildConfig.NATIVE_ENGINE_ENABLED
                        && entry.assetPath.endsWith("redmagic-keyboard-case-assembly-v04-angled.step"))
                    return entry;
                if (entry.assetPath.endsWith("redmagic-keyboard-main-chassis-v04.stl")) chassis = entry;
            }
            return chassis;
        } catch (Exception ignored) {
            // A missing private overlay must not prevent the normal showcase.
        }
        return null;
    }

    /** Asset presence is the stable owner-review switch during first launch. */
    private boolean hasBundledA1Reference() {
        try (InputStream input = getAssets().open("visuals/a1-mini-reference.mesh")) {
            return input.read() >= 0;
        } catch (Exception ignored) {
            return false;
        }
    }

    private void loadShowcaseModel() {
        if (importing) {
            sayWait();
            return;
        }
        try {
            MeshModel showcase = ModelWorkbench.createShowcase();
            byte[] stl = ModelWorkbench.toStoredStl(showcase);
            ModelStore.Materialized materialized = ModelStore.materializeGenerated(getFilesDir(), stl);
            ArrayList<Uri> uris = new ArrayList<>(); uris.add(materialized.uri);
            ArrayList<String> names = new ArrayList<>(); names.add(PreviousProject.STARTER);
            // The stored file carries the parts, so the model that opens again has the same ones.
            applyLoadedModel(showcase, showcase, PreviousProject.STARTER, uris, names,
                    1f, 0f, 0f, 0f, false, false);
        } catch (Exception | OutOfMemoryError error) {
            say.stays("The first model could not be made: " + JobFailure.reason(error));
        }
    }

    /** Show a local recovery model without overwriting the user's saved plate. */
    private void loadShowcaseWithoutReplacingSavedProject() {
        ProjectStore.SavedProject savedProject = projectStore.savedProject();
        PlateStore.Plate savedPlate = plateStore.activePlate();
        int savedActivePlate = plateStore.activeIndex();
        ArrayList<ModelHistoryStore.Timeline> savedHistory = modelHistoryStore == null
                ? new ArrayList<>() : modelHistoryStore.exportTimelines();
        loadShowcaseModel();
        try {
            if (savedProject == null) projectStore.clearModel();
            else projectStore.saveModels(savedProject.uris, savedProject.names);
            projectStore.saveTransform(savedPlate.scale, savedPlate.rotationDegrees,
                    savedPlate.tiltXDegrees, savedPlate.tiltYDegrees);
            projectStore.saveSelectedPart(savedPlate.selectedPart);
            projectStore.savePartTransforms(savedPlate.partTransforms);
            projectStore.saveGeometryRepair(savedPlate.geometryRepairEnabled);
            plateStore.save(savedPlate);
            plateStore.setActiveIndex(savedActivePlate);
            if (modelHistoryStore != null) modelHistoryStore.importTimelines(savedHistory);
            showingRecoveryModel = !savedPlate.uris.isEmpty();
        } catch (Exception ignored) {
            // The local showcase remains a valid recovery surface even if an
            // older checkpoint is too damaged to restore every sidecar.
        }
    }

    private void applyLoadedModel(MeshModel loaded, MeshModel pristine, String name, ArrayList<Uri> uris,
                                  ArrayList<String> names, float scale, float rotationDegrees,
                                  float tiltXDegrees, float tiltYDegrees, boolean restoreTransform,
                                  boolean repairEnabled) throws Exception {
        applyLoadedModel(loaded, pristine, name, uris, names, scale, rotationDegrees,
                tiltXDegrees, tiltYDegrees, restoreTransform, repairEnabled,
                restoreTransform ? HISTORY_RESTORE : HISTORY_RESET);
    }

    private void applyLoadedModel(MeshModel loaded, MeshModel pristine, String name, ArrayList<Uri> uris,
                                  ArrayList<String> names, float scale, float rotationDegrees,
                                  float tiltXDegrees, float tiltYDegrees, boolean restoreTransform,
                                  boolean repairEnabled, int historyMode) throws Exception {
        trustedPilotFixtureAssetPath = null;
        showingRecoveryModel = false;
        // A model that takes the place of someone's work is one more step on that plate, so Undo leads back to it.
        PlateStore.Plate replaced = plateStore.plateAt(activePlateIndex);
        boolean keepsWork = historyMode == HISTORY_RESET && modelHistoryStore != null
                && PreviousProject.isWork(replaced, modelHistoryStore);
        if (keepsWork) modelHistoryStore.ensureCurrent(activePlateIndex, replaced, "Current model");
        // A foreground slice owns an immutable request snapshot. Loading the
        // same project again during Activity recreation must not cancel it;
        // a genuinely new model is blocked by the slicing UI until the job is
        // explicitly cancelled or completed.
        if (activeSliceJobId == null) {
            sliceJobs.cancel();
            slicing = false;
        }
        sourceModel = loaded;
        unmodifiedSourceModel = pristine == null ? loaded : pristine;
        geometryRepairEnabled = repairEnabled;
        modelScale = finite(scale) ? clamp(scale, MeshModel.MIN_MODEL_SCALE, MeshModel.MAX_MODEL_SCALE) : 1f;
        modelRotationDegrees = finite(rotationDegrees) ? clamp(rotationDegrees, -360f, 360f) : 0f;
        modelTiltXDegrees = finite(tiltXDegrees) ? clamp(tiltXDegrees, -360f, 360f) : 0f;
        modelTiltYDegrees = finite(tiltYDegrees) ? clamp(tiltYDegrees, -360f, 360f) : 0f;
        partTransforms.clear();
        modelNames.clear();
        if (names != null) modelNames.addAll(names);
        if (restoreTransform) partTransforms.addAll(projectStore.savedPartTransforms(loaded.parts.length));
        else projectStore.savePartTransforms(partTransforms);
        model = rebuildModel(name);
        modelUris.clear();
        if (uris != null) modelUris.addAll(uris);
        if (restoreTransform) { closeForms(OpenForms.About.MODEL); hideResult(); }
        else discardResults(OpenForms.About.MODEL);
        viewport.setModel(model);
        viewport.setSelectedPart(restoreTransform ? projectStore.savedSelectedPart() : -1);
        if (!modelUris.isEmpty()) {
            projectStore.saveModels(modelUris, names);
            projectStore.saveTransform(modelScale, modelRotationDegrees, modelTiltXDegrees, modelTiltYDegrees);
            if (!restoreTransform) projectStore.saveSelectedPart(-1);
        }
        plateChange.arrived();
        saveCurrentPlate();
        pruneModelCache();
        if (modelHistoryStore != null) {
            if (keepsWork) {
                modelHistoryStore.append(activePlateIndex, currentPlateSnapshot(), "Opened  ·  " + name);
            } else if (historyMode == HISTORY_RESET) {
                modelHistoryStore.resetDocument(activePlateIndex, currentPlateSnapshot(), "Opened  ·  " + name);
            } else if (historyMode == HISTORY_RESTORE) {
                modelHistoryStore.ensureCurrent(activePlateIndex, currentPlateSnapshot(), "Recovered plate");
            }
            pruneModelCache();
        }
        headerView.show(name);
        status.setText(READY);
        details.setText(modelDetails(model));
        refreshActions();
        openFinishedSlice(false, false);
        refreshSliceUi();
        refreshBatchSliceUi();
    }

    private MeshModel rebuildModel(String name) throws Exception {
        if (sourceModel == null) throw new IllegalStateException("No source model is selected");
        return PartPlacement.place(sourceModel, name, modelScale, modelRotationDegrees, modelTiltXDegrees, modelTiltYDegrees, partTransforms);
    }

    /** Size and turns of the whole plate, as PartPlacement takes them. */
    private float[] plateTransform() { return new float[]{modelScale, modelRotationDegrees, modelTiltXDegrees, modelTiltYDegrees}; }

    /**
     * Pack logical parts into a bounded phone-side layout. The planner may
     * rotate each part by 90 degrees in XY, but never silently changes its
     * Z-up/tilt orientation because that can alter supports and first-layer
     * behavior. Existing scale, tilt and global transforms remain intact.
     */
    private void autoArrangeParts() {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            sayWait();
            return;
        }
        if (sourceModel == null || model == null || model.parts == null || model.parts.length < 2) {
            say.briefly("There is only one part on the plate");
            return;
        }
        if (model.parts.length > PlateStore.MAX_PART_TRANSFORMS) {
            say.stays("Arrange works with up to " + PlateStore.MAX_PART_TRANSFORMS + " parts. This model has " + model.parts.length + ".");
            return;
        }
        final MeshModel source = sourceModel;
        final String name = model.displayName;
        final float[] plate = plateTransform();
        final ArrayList<MeshModel.PartTransform> parts = new ArrayList<>(partTransforms);
        final float bedX = config.bedX, bedY = config.bedY, margin = Math.max(2f, config.nozzle * 2f);
        final NoPrintArea noPrint = Slicer.noPrintArea(config);
        // Packing only chooses a reversible 0°/90° XY rotation. It must not be presented as an orientation recommendation: tilt and
        // first-contact decisions can change supports, strength and surface quality and remain visible user choices.
        reshape("arranging the parts", "Arranged", "The parts could not be arranged", "parts arranged",
                () -> Shape.of(source, name, plate, PartPlacement.arranged(source, plate, parts, bedX, bedY, margin, noPrint)), null);
    }

    private void showPrepare() {
        if (printerBusy || batchSlicing || batchTransferring) {
            sayWait();
            return;
        }
        if (importing) {
            sayWait();
            return;
        }
        if (model == null || sourceModel == null) {
            say.briefly("Add a model first");
            return;
        }
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL);
        fields.setPadding(dp(24), dp(4), dp(24), 0);
        final AlertDialog[] prepare = new AlertDialog[1];
        LinearLayout quick = new LinearLayout(this);
        addQuickStep(quick, prepare, "Lay flat", this::layCurrentModelFlat);
        addQuickStep(quick, prepare, "Best side down", this::autoOrientCurrentModel);
        if (model.parts != null && model.parts.length > 1) addQuickStep(quick, prepare, "Arrange parts", this::autoArrangeParts);
        addQuickStep(quick, prepare, "Recipe", () -> showRecipe(null));
        HorizontalScrollView aside = new HorizontalScrollView(this);
        aside.setHorizontalScrollBarEnabled(false);
        aside.addView(quick, new HorizontalScrollView.LayoutParams(-2, -2));
        fields.addView(aside, new LinearLayout.LayoutParams(-1, -2));
        final String shownScale = FieldValues.text(modelScale * 100f, 2), shownRotation = FieldValues.text(modelRotationDegrees, 2);
        final String shownTiltX = FieldValues.text(modelTiltXDegrees, 2), shownTiltY = FieldValues.text(modelTiltYDegrees, 2);
        EditText scale = field(shownScale, "Size (%)");
        EditText rotation = field(shownRotation, "Turn (degrees)", true);
        EditText tiltX = field(shownTiltX, "Tilt forwards (degrees)", true);
        EditText tiltY = field(shownTiltY, "Tilt sideways (degrees)", true);
        addField(fields, scale);
        addField(fields, rotation);
        addField(fields, tiltX);
        addField(fields, tiltY);
        Button scaleHelper = dialogButton("Size by a measure", null);
        scaleHelper.setOnClickListener(v -> showScaleToKnownDimension(scale));
        fields.addView(scaleHelper, below(10));
        TextView note = label("The model always stands on the plate.", 13, look.dim);
        note.setPadding(0, dp(12), 0, 0);
        fields.addView(note);
        prepare[0] = showForm(new AlertDialog.Builder(this)
                .setTitle("Prepare")
                .setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Apply", "The model could not be changed", () -> {
            float nextScale = scale.getText().toString().trim().equals(shownScale) ? modelScale
                    : typedNumber(scale, MeshModel.MIN_MODEL_SCALE * 100f, MeshModel.MAX_MODEL_SCALE * 100f) / 100f;
            transformModel(nextScale, typedNumber(rotation, shownRotation, modelRotationDegrees, -360f, 360f),
                    typedNumber(tiltX, shownTiltX, modelTiltXDegrees, -360f, 360f),
                    typedNumber(tiltY, shownTiltY, modelTiltYDegrees, -360f, 360f), "Size and turn", "model changed");
        }, OpenForms.About.MODEL);
    }

    /** A step that needs no typing. It closes the form, which would show the sizes from before. */
    private void addQuickStep(LinearLayout row, AlertDialog[] form, String words, Runnable step) {
        Button button = look.button(words, v -> { form[0].dismiss(); step.run(); });
        LinearLayout.LayoutParams place = new LinearLayout.LayoutParams(-2, -2);
        if (row.getChildCount() > 0) place.leftMargin = dp(8);
        row.addView(button, place);
    }

    /** Scales and turns the whole model. When that cannot be done the model stays as it was. */
    private void transformModel(float scale, float rotation, float tiltX, float tiltY, String step, String done) {
        final MeshModel source = sourceModel;
        final String name = model.displayName;
        final float[] from = plateTransform(), to = {scale, rotation, tiltX, tiltY};
        final ArrayList<MeshModel.PartTransform> parts = new ArrayList<>(partTransforms);
        // Parts that were moved go round with the plate, so a row stays a row.
        reshape("changing the model", step, "The model could not be changed", done,
                () -> Shape.of(source, name, to, PartPlacement.carried(source, parts, from, to)), null);
    }

    /**
     * Unitless STL/OBJ files are common in community libraries. Let the user
     * anchor one physical dimension without making an unsafe automatic guess;
     * the normal build-volume preflight still decides whether the result fits.
     * Asked from the Prepare dialog, the answer goes into its scale box, so that dialog applies it with the rest or not at all.
     */
    private void showScaleToKnownDimension(EditText scaleField) {
        if (model == null || sourceModel == null) return;
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            sayWait();
            return;
        }
        final String[] axes = {"Width (X)", "Depth (Y)", "Height (Z)"};
        final RadioGroup axis = new RadioGroup(dialogContext());
        axis.setOrientation(RadioGroup.VERTICAL);
        for (String label : axes) {
            RadioButton button = new RadioButton(dialogContext());
            button.setText(label);
            button.setMinHeight(dp(48));
            button.setTextColor(look.ink);
            axis.addView(button, new RadioGroup.LayoutParams(-1, -2));
        }
        ((RadioButton) axis.getChildAt(0)).setChecked(true);
        EditText target = field(FieldValues.size(model.maxX - model.minX),
                "Real size (mm)");
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL);
        fields.setPadding(dp(24), dp(4), dp(24), 0);
        fields.addView(axis);
        addField(fields, target);
        String current = "Now " + FieldValues.size(model.maxX - model.minX) + " × " + FieldValues.size(model.maxY - model.minY)
                + " × " + FieldValues.size(model.maxZ - model.minZ) + " mm";
        TextView note = label(current + "\nEverything on the plate grows or shrinks together.", 12, look.dim);
        note.setPadding(0, dp(12), 0, 0);
        fields.addView(note);
        showForm(new AlertDialog.Builder(this)
                .setTitle("Size by a measure")
                .setView(scrolling(fields))
                .setNegativeButton("Cancel", null), scaleField == null ? "Apply" : "Use this", "The size could not be changed", () -> {
            float targetMm = typedNumber(target, 0.001f, 10_000f);
            int selected = axis.indexOfChild(axis.findViewById(axis.getCheckedRadioButtonId()));
            float currentMm = selected == 1 ? model.maxY - model.minY
                    : selected == 2 ? model.maxZ - model.minZ : model.maxX - model.minX;
            if (!finite(currentMm) || currentMm <= 0f) throw new IOException("the model has no size in this direction");
            float nextScale = modelScale * targetMm / currentMm;
            if (!finite(nextScale) || nextScale < MeshModel.MIN_MODEL_SCALE || nextScale > MeshModel.MAX_MODEL_SCALE)
                throw new FormMistake(target, "That would be a size outside " + MeshModel.SCALE_RANGE);
            if (scaleField != null) scaleField.setText(FieldValues.text(nextScale * 100f, 4));
            else transformModel(nextScale, modelRotationDegrees, modelTiltXDegrees, modelTiltYDegrees,
                    "Sized by a measure", "size changed");
        }, OpenForms.About.MODEL);
    }

    private String displayName(Uri uri) {
        String path = uri.getLastPathSegment();
        return displayName(uri, 10_000L, path == null ? "model.stl" : path);
    }

    /** The name another app gives the file. It may have none, or not say so in time. */
    private String displayName(Uri uri, long milliseconds, String otherwise) {
        String name = OtherApps.askFor(milliseconds, null, () -> {
            try (android.database.Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                return cursor != null && cursor.moveToFirst() ? cursor.getString(0) : null;
            }
        });
        return name == null || name.trim().isEmpty() ? otherwise : name;
    }

    private void startSlice() {
        if (importing) {
            sayWait();
            return;
        }
        if (model == null || slicing || batchSlicing) return;
        final MeshModel checked = model;
        final Slicer.Config recipe = config.copy();
        final ProfileCatalog.Profile from = profile;
        final int asked = changes;
        modelWork("checking it", "The model could not be checked", () -> PreparationValidator.validate(checked, recipe, from), report -> {
            // The recipe can still be changed while the model is looked at.
            if (asked == changes) reviewBeforeSlicing(report);
            else startSlice();
        });
    }

    private void reviewBeforeSlicing(PreparationValidator.Report preflight) {
        if (!preflight.isReady()) {
            follow(new AlertDialog.Builder(this)
                    .setTitle("This cannot be sliced yet")
                    .setMessage(preflight.message())
                    .setPositiveButton("Done", null)
                    .show(), OpenForms.About.MODEL, OpenForms.About.RECIPE);
            return;
        }
        Runnable slice = () -> requestNotificationPermissionIfNeeded(this::beginSlice);
        if (!preflight.warnings.isEmpty()) {
            follow(new AlertDialog.Builder(this)
                    .setTitle("Look at this first")
                    .setMessage(preflight.message())
                    .setNegativeButton("Cancel", null)
                    .setPositiveButton("Slice anyway", (dialog, which) -> slice.run())
                    .show(), OpenForms.About.MODEL, OpenForms.About.RECIPE);
            rememberNotes(preflight);
            return;
        }
        // What is the same for every model of this recipe is said once. That files are not for printing is said again on the result and at every export.
        if (rememberNotes(preflight)) {
            follow(new AlertDialog.Builder(this)
                    .setTitle("Good to know")
                    .setMessage(preflight.message())
                    .setNegativeButton("Cancel", null)
                    .setPositiveButton("Slice", (dialog, which) -> slice.run())
                    .show(), OpenForms.About.MODEL, OpenForms.About.RECIPE);
            return;
        }
        slice.run();
    }

    /** True when there is something in these notes that has not been read yet. */
    private boolean rememberNotes(PreparationValidator.Report report) {
        String read = getPreferences(MODE_PRIVATE).getString(NOTES_READ, "");
        StringBuilder all = new StringBuilder(read);
        for (String note : report.notes) {
            String mark = Integer.toHexString(note.hashCode()) + " ";
            if (!read.contains(mark)) all.append(mark);
        }
        if (all.length() == read.length()) return false;
        getPreferences(MODE_PRIVATE).edit().putString(NOTES_READ, all.length() > 2_000 ? all.substring(read.length()) : all.toString()).apply();
        return true;
    }

    private void beginSlice() {
        // The button may be tapped twice before the progress view covers it.
        if (model == null || sliceJobStore == null || slicing || batchSlicing || importing || modeling || repairingGeometry) return;
        discardResults();
        forgetBatch();
        final String jobId = SliceRequestStore.newJobId();
        final MeshModel requested = model;
        final Slicer.Config recipe = config.copy();
        final String name = artifactDisplayName();
        activeSliceJobId = jobId;
        slicing = true;
        refreshActions();
        status.setText("Slice  ·  saving the model…");
        showSliceProgressLoader(0, "Saving the model");
        try {
            sliceJobStore.clear();
        } catch (RuntimeException error) {
            sliceCouldNotStart(jobId, error.getMessage());
            return;
        }
        clearOldSliceFolders();
        activeSliceRequest = importExecutor.submit(() -> {
            try {
                String modelHash = SliceRequestStore.write(getFilesDir(), jobId, requested, recipe, name);
                mainHandler.post(() -> {
                    if (!jobId.equals(activeSliceJobId) || isFinishing()) return;
                    activeSliceRequest = null;
                    try {
                        sliceJobStore.begin(jobId, name, modelHash);
                        status.setText("Slice  ·  starting…");
                        showSliceProgressLoader(0, "Preparing the slice");
                        SliceJobService.start(this, jobId);
                    } catch (Exception error) {
                        sliceJobStore.fail(jobId, "Slicing could not start: " + error.getMessage());
                        sliceCouldNotStart(jobId, error.getMessage());
                    }
                });
            } catch (CancellationException cancelled) {
                // Cancel has already put the screen back.
            } catch (Exception | OutOfMemoryError error) {
                String reason = error instanceof OutOfMemoryError ? MeshModel.tooLarge(0) : error.getMessage();
                mainHandler.post(() -> sliceCouldNotStart(jobId, reason));
            }
        });
    }

    private void sliceCouldNotStart(String jobId, String reason) {
        if (!jobId.equals(activeSliceJobId) || isFinishing()) return;
        activeSliceRequest = null;
        activeSliceJobId = null;
        slicing = false;
        dismissSliceProgressLoader();
        status.setText(READY);
        refreshActions();
        say.stays("Slicing could not start: " + reason);
    }

    private void cancelSlice() {
        if (!slicing && activeSliceJobId == null) return;
        String jobId = activeSliceJobId;
        if (jobId == null) return;
        if (activeSliceRequest != null) {
            // The service has not been given the job yet, so there is nothing to wait for.
            activeSliceRequest.cancel(true);
            activeSliceRequest = null;
            activeSliceJobId = null;
            slicing = false;
            dismissSliceProgressLoader();
            status.setText(READY + "  ·  stopped");
            refreshActions();
            return;
        }
        try {
            SliceJobService.cancel(this, jobId);
            status.setText("Slice  ·  stopping…");
            // Preserve the head position while cancellation is acknowledged.
            // Snapping it back to zero would falsely suggest the durable job
            // restarted, even though SliceJobStore retains its last progress.
            SliceJobStore.Job current = sliceJobStore == null ? null : sliceJobStore.load();
            int visibleProgress = current == null ? 0 : current.progress;
            showSliceProgressLoader(visibleProgress, "Stopping");
            refreshActions();
        } catch (Exception error) {
            say.stays("Slicing could not be stopped: " + error.getMessage());
        }
    }

    private void changeLayer(int delta) {
        if (slice == null || slice.layers.isEmpty()) return;
        int current = viewport.getSelectedLayer() < 0 ? slice.layers.size() - 1 : viewport.getSelectedLayer();
        int next = Math.max(0, Math.min(slice.layers.size() - 1, current + delta));
        viewport.setSelectedLayer(next);
        updateLayerInspector();
    }

    private void showInspection() {
        if (importing) {
            sayWait();
            return;
        }
        if (slice == null || slice.layers == null || slice.layers.isEmpty()) {
            say.briefly("Slice the model first");
            return;
        }
        int selected = viewport.getSelectedLayer() < 0 ? slice.layers.size() - 1 : viewport.getSelectedLayer();
        Slicer.Layer layer = slice.layers.get(Math.max(0, Math.min(slice.layers.size() - 1, selected)));
        String time = PrintPlanEstimate.formatTime(slice);
        String message = String.format(Locale.US, "%s\n%d lines\n\nWHOLE PRINT\n%.1f m of filament\n%s\n%s", ViewWords.layer(slice, selected), layer.segments.size(), slice.filamentMm / 1000f, time,
                slice.travelMm < 0f ? "Way without printing not known" : String.format(Locale.US, "%.1f m of way without printing", slice.travelMm / 1000f))
                + (slice.warnings == 0 ? "" : "\n" + slice.warnings + (slice.warnings == 1 ? " warning" : " warnings"))
                + (slice.engineVerified ? "" : "\n\nThe engine that made this is not approved for printing.")
                + engineLimits(slice);
        follow(new AlertDialog.Builder(this)
                .setTitle("About this layer")
                .setMessage(message)
                .setPositiveButton("Done", null)
                .show(), OpenForms.About.SLICE);
    }

    /**
     * A preflight summary deliberately distinguishes the model toolpath from
     * consumables a phone-side engine cannot measure. In particular, a
     * single-material slice must never claim a purge, prime, or separately
     * weighed support total that has not been emitted by the engine.
     */
    private void showPrintPlan() {
        if (slice == null || slice.layers == null || slice.layers.isEmpty()) {
            say.briefly("Slice the model first");
            return;
        }
        PrintPlanEstimate estimate = PrintPlanEstimate.from(slice, config);
        String message = String.format(Locale.US,
                "TIME\n%s\n\n%s\n%.1f m, about %.0f g of %s\n\nSUPPORTS\n%s\n\nSTART AND CLEANING\n%s\n\nRECIPE\nNozzle %.0f °C, first layer %.0f °C\nPlate %.0f °C, first layer %.0f °C\n%s mm layers, %.0f%% infill, %d walls",
                estimate.time, estimate.filamentScope, estimate.reportedFilamentMm / 1000f, estimate.approximateReportedFilamentGrams, config.filament,
                estimate.supportMaterial, estimate.primePurgeCleaning,
                config.nozzleTemperature, config.firstLayerNozzleTemperature, config.bedTemperature, config.firstLayerBedTemperature,
                FieldValues.text(config.layerHeight, 3), config.infill * 100f, config.perimeters)
                + (canPrint(slice) ? "" : "\n\n" + PrintMark.RESULT.toUpperCase(Locale.US) + "\nThis is a plan to look at. The file is not approved for printing.")
                + engineLimits(slice);
        follow(new AlertDialog.Builder(this)
                .setTitle("Print plan")
                .setMessage(message)
                .setNeutralButton("Turn the model", (dialog, which) -> showPrepare())
                .setPositiveButton("Close", null)
                .show(), OpenForms.About.SLICE);
    }

    /** What the file leaves out: places of this model, and recipe settings the engine that made it does not follow. */
    private String engineLimits(Slicer.Result result) {
        StringBuilder text = new StringBuilder();
        for (String note : Slicer.notes(result)) text.append(text.length() == 0 ? "\n\nIN THIS MODEL\n" : "\n").append(note);
        String heading = "\n\nIN THE RECIPE, BUT NOT IN THE FILE";
        for (String setting : Slicer.unusedSettings(config, result)) {
            text.append(heading).append("\n• ").append(setting);
            heading = "";
        }
        return text.toString();
    }

    private static String formatDuration(float seconds) {
        int total = Math.max(0, Math.round(seconds));
        int hours = total / 3600;
        int minutes = (total % 3600) / 60;
        int remainder = total % 60;
        return hours > 0 ? String.format(Locale.US, "%dh %02dm", hours, minutes)
                : String.format(Locale.US, "%dm %02ds", minutes, remainder);
    }

    private String artifactDisplayName() {
        return (model == null ? "alloy-job" : model.displayName) + "-plate-" + (activePlateIndex + 1);
    }

    private void exportPackage() {
        if (importing) {
            sayWait();
            return;
        }
        boolean printable = canPrint(slice);
        askIfNotPrintable(printable, () -> {
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT); intent.addCategory(Intent.CATEGORY_OPENABLE); intent.setType("application/octet-stream");
            intent.putExtra(Intent.EXTRA_TITLE, PrintMark.fileName(FileNames.forSaving(model == null ? null : model.displayName) + "-plate-" + (activePlateIndex + 1), ".gcode.3mf", printable));
            startActivityForResult(intent, REQUEST_EXPORT);
        });
    }

    /** True only when the engine, its supports and the recipe have all passed their print checks. */
    private boolean canPrint(Slicer.Result result) {
        return PrintMark.printable(config, result, profile != null && profile.verified);
    }

    private String resultMark(Slicer.Result result) {
        return canPrint(result) ? "" : PrintMark.RESULT + "  ·  ";
    }

    private boolean batchPrintable() {
        if (lastBatch == null || lastBatch.plates.isEmpty()) return false;
        for (BatchSliceJobController.PlateResult plate : lastBatch.plates) if (!canPrint(plate.slice)) return false;
        return true;
    }

    /** Goes on at once with a file that may be printed; says what the other kind is before it is saved. */
    private void askIfNotPrintable(boolean printable, Runnable save) {
        if (printable) { save.run(); return; }
        follow(new AlertDialog.Builder(this)
                .setTitle(PrintMark.TITLE)
                .setMessage(PrintMark.MESSAGE)
                .setNegativeButton("Cancel", null)
                .setPositiveButton("Save to look at", (dialog, which) -> save.run())
                .show(), OpenForms.About.SLICE);
    }

    /** Share only a qualified print package; exporting an unverified file remains a separate path. */
    private void sharePackage() {
        sharePackage(false);
    }

    /**
     * Attempt Bambu Handy only when it advertises a suitable Android share
     * target. An available activity is not treated as package/import proof.
     */
    private void shareToBambuHandy() {
        sharePackage(true);
    }

    private void sharePackage(boolean preferBambuHandy) {
        if (importing || model == null || slice == null) {
            say.briefly("Slice the model first");
            return;
        }
        String handoffBlock = BambuHandyHandoff.validationBlockReason(
                true, slice.engineVerified, profile != null && profile.verified,
                SupportEngineStatus.physicalPrintReady(config, slice));
        if (handoffBlock != null) {
            new AlertDialog.Builder(this)
                    .setTitle(preferBambuHandy ? "Not ready for Bambu Handy" : "Not ready to share")
                    .setMessage(handoffBlock + "\n\nAlloy does not hand a file that is not approved for printing to another app. You can save it to look at; its name then says that it is not for printing.")
                    .setPositiveButton("Close", null)
                    .show();
            return;
        }
        final Slicer.Config recipe = config.copy();
        withPackage("Share  ·  checking the file…", "The file was not shared", artifact -> {
            try {
                GcodePackageValidator.validateForPhysicalPrint(artifact.sourceFile, recipe);
            } catch (IOException notPrinterReady) {
                throw new IOException("it did not pass the checks for printing. " + notPrinterReady.getMessage()
                        + " You can save it to look at, but not to print.", notPrinterReady);
            }
        }, artifact -> openShareTarget(ArtifactShareProvider.uriFor(getPackageName(), artifact.displayName), preferBambuHandy));
    }

    private void openShareTarget(Uri uri, boolean preferBambuHandy) {
        Intent targeted = BambuHandyHandoff.targetedShare(uri);
        if (preferBambuHandy && BambuHandyHandoff.canHandle(getPackageManager(), targeted)) {
            try {
                startActivity(targeted);
                say.stays("Bambu Handy opened. Confirm its import result; recipient compatibility is not yet verified.");
                return;
            } catch (ActivityNotFoundException disappeared) {
                // Handy may be removed or updated between the question and the launch.
                say.stays("Bambu Handy is no longer available. Choose another recipient.");
            }
        } else if (preferBambuHandy) {
            say.stays("Bambu Handy is unavailable for this package type. Choose a recipient manually.");
        }
        startActivity(BambuHandyHandoff.chooserShare(uri));
    }

    private void openViewExport() {
        if (viewport == null) {
            say.briefly("The 3D view is not ready");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image/png");
        intent.putExtra(Intent.EXTRA_TITLE, viewport.isMachineStudy()
                ? "alloy-a1-mini-study.png" : "alloy-3d-view.png");
        startActivityForResult(intent, REQUEST_VIEW_EXPORT);
    }

    private void writeViewExport(Uri uri) {
        if (viewport == null) {
            nothingSaved(uri, "The 3D view is not ready");
            return;
        }
        // Capture the live GLES surface so A1 study exports contain the
        // supplied machine mesh, real material pass and receding plates.
        // thumbnailPng remains intentionally reserved for bounded archive and
        // BYOK references, where deterministic CPU rendering is preferable.
        viewport.capturePng(1_024, png -> {
            if (png == null || png.length == 0) {
                nothingSaved(uri, "3D view capture failed");
                return;
            }
            saveTo(uri, png, "Saved 3D view PNG", "3D view export failed");
        });
    }

    /** Nothing was written: takes away the empty document that the "Save to…" screen left. */
    private void nothingSaved(Uri document) {
        if (importExecutor.isShutdown() || sliceFiles.isShutdown()) {
            OtherApps.tidy(getContentResolver(), document);
            return;
        }
        // In line after whatever may still be about to write it.
        importExecutor.submit(() -> sliceFiles.submit(() -> OtherApps.tidy(getContentResolver(), document)));
    }

    private void nothingSaved(Uri document, String why) {
        say.stays(why);
        nothingSaved(document);
    }

    private void writeExport(Uri uri) {
        if (packaging) {
            nothingSaved(uri, "Finish or cancel the current export first");
            return;
        }
        if (model == null || slice == null) {
            nothingSaved(uri, "Nothing was saved, because this slice is no longer open. Slice again, then export.");
            return;
        }
        final boolean printable = canPrint(slice);
        exportingTo = uri;
        withPackage("Export  ·  checking and writing the file…", "Export failed", artifact ->
                OtherApps.save(getContentResolver(), uri, output -> PackageFile.copy(artifact, output)), artifact ->
                say.stays(printable ? "Exported .gcode.3mf" : PrintMark.SAVED));
    }

    private void showRecipe(RecipeSection section) {
        if (printerBusy || batchSlicing || batchTransferring) {
            sayWait();
            return;
        }
        if (importing) {
            sayWait();
            return;
        }
        if (slicing || batchSlicing) {
            sayWait();
            return;
        }
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL);
        fields.setPadding(dp(24), dp(4), dp(24), 0);
        EditText layer = field(FieldValues.text(config.layerHeight, 3), "Layer height (mm)");
        EditText firstLayer = field(FieldValues.text(config.firstLayerHeight, 3), "First layer (mm)");
        EditText infill = field(FieldValues.text(config.infill * 100, 3), "Infill (%)");
        EditText perimeters = field(Integer.toString(config.perimeters), "Walls");
        EditText topLayers = field(Integer.toString(config.topLayers), "Solid layers at the top");
        EditText bottomLayers = field(Integer.toString(config.bottomLayers), "Solid layers at the bottom");
        EditText nozzleTemperature = field(FieldValues.text(config.nozzleTemperature, 3), "Nozzle (°C)");
        EditText firstLayerNozzleTemperature = field(FieldValues.text(config.firstLayerNozzleTemperature, 3), "Nozzle, first layer (°C)");
        String currentBuildPlate = nativeSetting(config, "curr_bed_type", BuildPlate.DEFAULT);
        float displayedBedTemperature = BuildPlate.temperature(config.nativeSettings, currentBuildPlate, false, config.bedTemperature);
        float displayedFirstLayerBedTemperature = BuildPlate.temperature(config.nativeSettings, currentBuildPlate, true, config.firstLayerBedTemperature);
        EditText bedTemperature = field(FieldValues.text(displayedBedTemperature, 3), "Plate (°C)");
        EditText firstLayerBedTemperature = field(FieldValues.text(displayedFirstLayerBedTemperature, 3), "Plate, first layer (°C)");
        EditText extrusionMultiplier = field(FieldValues.text(config.extrusionMultiplier, 3), "Flow, 1 is normal");
        EditText maxVolumetricSpeed = field(FieldValues.text(config.maxVolumetricSpeed, 3), "Most plastic (mm³/s)");
        EditText travelSpeed = field(FieldValues.text(config.travelSpeed, 3), "Travel speed (mm/s)");
        EditText outerWallSpeed = field(FieldValues.text(config.outerWallSpeed, 3), "Outer wall speed (mm/s)");
        EditText innerWallSpeed = field(FieldValues.text(config.innerWallSpeed, 3), "Inner wall speed (mm/s)");
        EditText infillSpeed = field(FieldValues.text(config.infillSpeed, 3), "Infill speed (mm/s)");
        EditText initialLayerSpeed = field(FieldValues.text(config.initialLayerSpeed, 3), "First layer speed (mm/s)");
        EditText fanMin = field(FieldValues.text(config.fanMinPercent, 3), "Fan at least (%)");
        EditText fanMax = field(FieldValues.text(config.fanMaxPercent, 3), "Fan at most (%)");
        EditText threshold = field(FieldValues.text(config.supportAngle(), 3), "Support what hangs lower than (degrees)");
        Pick buildPlateTypes = choiceGroup(new String[][]{
                {"Cool Plate", "Cool Plate"},
                {"Textured Cool Plate", "Textured Cool Plate"},
                {"Engineering Plate", "Engineering Plate"},
                {"Textured PEI Plate", "Textured PEI Plate"},
                {"SuperTack Plate", "SuperTack Plate", "Cool Plate SuperTack", "Cool Plate (SuperTack)"},
                {"Hot Plate", BuildPlate.DEFAULT, "High Temp Plate", "Smooth PEI Plate / High Temp Plate"}
        }, currentBuildPlate);
        // Every plate wants a temperature of its own. Choosing another plate brings along what the recipe has for it, or asks.
        TextView plateNote = label("Check that this plate is on the printer.", 12, look.dim);
        plateNote.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        String plateWords = plateNote.getText().toString();
        if (BuildPlate.borrowed(config.nativeSettings)) plateNote.setText(BuildPlate.ask(currentBuildPlate));
        Map<String, String[]> plateTemperatures = new HashMap<>();
        String[] displayedPlate = {buildPlateTypes.value()};
        buildPlateTypes.onChange(plate -> {
            plateTemperatures.put(displayedPlate[0], new String[]{bedTemperature.getText().toString(), firstLayerBedTemperature.getText().toString()});
            displayedPlate[0] = plate;
            String[] shown = plateTemperatures.getOrDefault(plate, new String[]{
                    BuildPlate.shown(config.nativeSettings, plate, false, currentBuildPlate, config.bedTemperature),
                    BuildPlate.shown(config.nativeSettings, plate, true, currentBuildPlate, config.firstLayerBedTemperature)});
            bedTemperature.setText(shown[0]);
            firstLayerBedTemperature.setText(shown[1]);
            plateNote.setText(shown[0].isEmpty() || shown[1].isEmpty() ? BuildPlate.ask(plate) : plateWords);
        });
        Pick topSurfacePatterns = choiceGroup(new String[][]{
                {"Monotonic", "monotoniclines", "monotonicline"}, {"Rectilinear", "rectilinear"}, {"Concentric", "concentric"}
        }, nativeSetting(config, "top_fill_pattern", "monotoniclines"));
        Pick bottomSurfacePatterns = choiceGroup(new String[][]{
                {"Monotonic", "monotonic"}, {"Rectilinear", "rectilinear"}, {"Concentric", "concentric"}
        }, nativeSetting(config, "bottom_fill_pattern", "monotonic"));
        Pick seamPositions = choiceGroup(new String[][]{
                {"Aligned", "aligned", "aligned_back"}, {"Nearest", "nearest"}, {"Rear", "back", "rear"}, {"Random", "random"}
        }, nativeSetting(config, "seam_position", "aligned"));
        CheckBox ironing = new CheckBox(dialogContext());
        ironing.setText("Iron the top");
        ironing.setTextColor(look.ink);
        ironing.setChecked(!"no ironing".equals(EngineChoices.used("ironing", config.nativeSettings.get("ironing"))));
        EditText ironingFlow = field(RecipeNumber.IRONING_FLOW.shown(config.nativeSettings), "Ironing flow (%)");
        EditText bridgeSpeed = field(RecipeNumber.BRIDGE_SPEED.shown(config.nativeSettings), "Bridge speed (mm/s)");
        EditText defaultAcceleration = field(RecipeNumber.DEFAULT_ACCELERATION.shown(config.nativeSettings), "Acceleration (mm/s²)");
        CheckBox supports = new CheckBox(dialogContext());
        supports.setText("Hold up what hangs over");
        supports.setTextColor(look.ink);
        supports.setChecked(config.supports);

        // Keep the common tree-support controls in the recipe surface instead
        // of forcing phone users to edit a project file. These values travel
        // through the same allowlisted native-settings boundary as the
        // packaged profile, so edits remain portable and auditable.
        String supportStyleValue = nativeSetting(config, "support_material_style", "organic");
        // The ordinary on-device fallback emits only conservative grid
        // supports. Do not expose native tree labels there: selecting one
        // would create a user expectation the fallback cannot meet. The
        // native build keeps the source-backed choices visible, while its
        // Bambu TreeSupport3D parity remains separately gated.
        Pick supportStyles = BuildConfig.NATIVE_ENGINE_ENABLED
                ? choiceGroup(new String[][]{{"Organic tree", "organic"}, {"Slim tree", "tree"}, {"Grid", "grid"}}, supportStyleValue)
                : choiceGroup(new String[][]{{"Grid", "grid"}}, "grid");
        EditText supportTopLayers = field(RecipeNumber.SUPPORT_TOP_LAYERS.shown(config.nativeSettings), "Dense layers under the model");
        EditText supportBottomLayers = field(RecipeNumber.SUPPORT_BOTTOM_LAYERS.shown(config.nativeSettings), "Dense layers on the model");
        EditText supportXyDistance = field(RecipeNumber.SUPPORT_XY_DISTANCE.shown(config.nativeSettings), "Gap to the sides (mm)");
        EditText supportContactDistance = field(RecipeNumber.SUPPORT_TOP_GAP.shown(config.nativeSettings), "Gap below the model (mm)");
        EditText supportBottomContactDistance = field(RecipeNumber.SUPPORT_BOTTOM_GAP.shown(config.nativeSettings), "Gap above the model (mm)");
        EditText supportSpacing = field(RecipeNumber.SUPPORT_SPACING.shown(config.nativeSettings), "Distance between lines (mm)");
        EditText supportSpeed = field(RecipeNumber.SUPPORT_SPEED.shown(config.nativeSettings), "Support speed (mm/s)");
        EditText supportInterfaceSpeed = field(RecipeNumber.SUPPORT_INTERFACE_SPEED.shown(config.nativeSettings), "Speed of dense layers (mm/s)");
        EditText treeAngle = field(RecipeNumber.TREE_ANGLE.shown(config.nativeSettings), "Branch angle (degrees)");
        EditText treeDistance = field(RecipeNumber.treeDistance(supportStyleValue).shown(config.nativeSettings), "Branch distance (mm)");
        EditText treeDiameter = field(RecipeNumber.treeDiameter(supportStyleValue).shown(config.nativeSettings), "Branch width (mm)");
        Map<String, String> treeGeometryValues = new HashMap<>();
        String[] displayedTreeStyle = {supportStyleValue};
        treeGeometryValues.put(supportStyleValue + ":distance", treeDistance.getText().toString());
        treeGeometryValues.put(supportStyleValue + ":diameter", treeDiameter.getText().toString());
        supportStyles.onChange(nextStyle -> {
            String previousStyle = displayedTreeStyle[0];
            treeGeometryValues.put(previousStyle + ":distance", treeDistance.getText().toString());
            treeGeometryValues.put(previousStyle + ":diameter", treeDiameter.getText().toString());
            treeDistance.setText(treeGeometryValues.getOrDefault(nextStyle + ":distance",
                    RecipeNumber.treeDistance(nextStyle).shown(config.nativeSettings)));
            treeDiameter.setText(treeGeometryValues.getOrDefault(nextStyle + ":diameter",
                    RecipeNumber.treeDiameter(nextStyle).shown(config.nativeSettings)));
            displayedTreeStyle[0] = nextStyle;
        });
        EditText treeDiameterAngle = field(RecipeNumber.TREE_THICKENING.shown(config.nativeSettings), "Branches widen by (degrees)");
        EditText treeWallCount = field(RecipeNumber.TREE_WALLS.shown(config.nativeSettings), "Branch walls, 0 to 4, -1 for automatic", true);
        // What most prints need stands open; the rest is one tap away. Settings that the engine of this version does not follow are not
        // offered: the recipe keeps them as they are.
        final boolean all = BuildConfig.NATIVE_ENGINE_ENABLED;
        final TextView quality = sectionLabel("QUALITY"), material = sectionLabel("MATERIAL"), supportsHead = sectionLabel("SUPPORTS");
        fields.addView(quality);
        addField(fields, layer); addField(fields, infill); addField(fields, perimeters);
        fields.addView(material);
        fields.addView(explain(profileMaterialLabel() + "  ·  " + profilePrinterLabel(), "About this material", "The material and the printer come from the printer profile, which is in the menu. Another material brings its own temperatures and speeds.\n\nWhat fits which spool and feeder is under Learn, in Materials."));
        fields.addView(dialogButton("Change the material", v -> showMaterialRecipePicker()), below(4));
        addField(fields, nozzleTemperature);
        addPick(fields, "Build plate", buildPlateTypes);
        fields.addView(plateNote);
        addField(fields, bedTemperature);
        fields.addView(supportsHead);
        fields.addView(supports);
        addField(fields, threshold);
        Fold more = new Fold(this, look, "All settings", "Fewer settings");
        LinearLayout.LayoutParams morePlace = new LinearLayout.LayoutParams(-1, -2);
        morePlace.topMargin = dp(16);
        fields.addView(more, morePlace);
        LinearLayout rest = more.inside;
        rest.addView(sectionLabel("FIRST LAYER"));
        addField(rest, firstLayer); addField(rest, firstLayerNozzleTemperature); addField(rest, firstLayerBedTemperature); addField(rest, initialLayerSpeed);
        rest.addView(sectionLabel("SURFACES"));
        addField(rest, topLayers); addField(rest, bottomLayers);
        if (all) {
            addPick(rest, "Pattern at the top", topSurfacePatterns);
            addPick(rest, "Pattern at the bottom", bottomSurfacePatterns);
            addPick(rest, "Seam", seamPositions);
            rest.addView(ironing); addField(rest, ironingFlow);
        }
        rest.addView(sectionLabel("SPEED"));
        addField(rest, outerWallSpeed); addField(rest, innerWallSpeed); addField(rest, infillSpeed); addField(rest, travelSpeed);
        if (all) { addField(rest, bridgeSpeed); addField(rest, defaultAcceleration); }
        rest.addView(sectionLabel("PLASTIC AND FAN"));
        addField(rest, extrusionMultiplier); addField(rest, maxVolumetricSpeed);
        if (all) addField(rest, fanMin);
        addField(rest, fanMax);
        if (all) {
            rest.addView(sectionLabel("HOW SUPPORTS ARE BUILT"));
            addPick(rest, "Kind", supportStyles);
            addField(rest, supportTopLayers); addField(rest, supportBottomLayers);
            addField(rest, supportXyDistance); addField(rest, supportContactDistance); addField(rest, supportBottomContactDistance);
            addField(rest, supportSpacing); addField(rest, supportSpeed); addField(rest, supportInterfaceSpeed);
            addField(rest, treeAngle); addField(rest, treeDistance); addField(rest, treeDiameter);
            addField(rest, treeDiameterAngle); addField(rest, treeWallCount);
        } else rest.addView(explain("Some settings are not here.", "Settings this version does not follow",
                "This version slices on the phone with a simple engine. It does not follow surface patterns, the seam, ironing, bridge speed, acceleration, the lowest fan speed or the details of supports, so they are not offered. "
                        + "If your profile sets them, they stay in it, and the print plan lists them after slicing."));
        fields.addView(explain(profile != null && profile.verified ? "Files of this recipe can be looked at and checked." : "For planning. Not approved for printing yet.", "About this recipe",
                (profile == null ? "The built-in recipe is for an A1 mini with a 0.4 mm nozzle and PLA." : "It starts from " + profile.name + ".")
                        + (all ? "\n\nTree supports are made by this engine's own method, not by Bambu Studio's." : "\n\nSupports are straight lines under simple overhangs.")
                        + (profile == null || !profile.verified ? "\n\nThis profile is not approved for physical printing. The files are for looking and planning." : "")));
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(fields);
        if (section != null) scroll.post(() -> scroll.scrollTo(0, (section == RecipeSection.MATERIAL ? material : section == RecipeSection.SUPPORTS ? supportsHead : quality).getTop()));
        final Slicer.Config opened = config.copy();
        final String plateShown = buildPlateTypes.value();
        final String topShown = topSurfacePatterns.value(), bottomShown = bottomSurfacePatterns.value();
        final String seamShown = seamPositions.value();
        final boolean ironingShown = ironing.isChecked();
        showForm(new AlertDialog.Builder(this).setTitle("Recipe").setView(scroll).setNegativeButton("Cancel", null),
                "Apply", "The recipe could not be applied", () -> {
            // Boxes nobody touched keep the profile's own value, also where that is a list or has more decimals than the box shows.
            Slicer.Config next = opened.copy();
            next.layerHeight = typedNumber(layer, FieldValues.text(opened.layerHeight, 3), opened.layerHeight, LayerHeights.least(opened), LayerHeights.most(opened));
            next.firstLayerHeight = typedNumber(firstLayer, FieldValues.text(opened.firstLayerHeight, 3), opened.firstLayerHeight, LayerHeights.least(opened), LayerHeights.most(opened));
            if (!infill.getText().toString().trim().equals(FieldValues.text(opened.infill * 100, 3)))
                next.infill = typedNumber(infill, 0f, 100f) / 100f;
            // What this printer can do; the review before slicing and the check of the finished file use the same numbers.
            float coldestNozzle = (float) GcodeSafetyValidator.COLDEST_PRINT_C, hottestNozzle = (float) GcodeSafetyValidator.nozzleLimit(opened);
            float hottestBed = (float) GcodeSafetyValidator.bedLimit(opened);
            next.perimeters = typedWhole(perimeters, 1, 20);
            next.topLayers = typedWhole(topLayers, 0, 100);
            next.bottomLayers = typedWhole(bottomLayers, 0, 100);
            next.nozzleTemperature = typedNumber(nozzleTemperature, FieldValues.text(opened.nozzleTemperature, 3), opened.nozzleTemperature, coldestNozzle, hottestNozzle);
            next.firstLayerNozzleTemperature = typedNumber(firstLayerNozzleTemperature,
                    FieldValues.text(opened.firstLayerNozzleTemperature, 3), opened.firstLayerNozzleTemperature, coldestNozzle, hottestNozzle);
            next.bedTemperature = typedNumber(bedTemperature, 0f, hottestBed);
            next.firstLayerBedTemperature = typedNumber(firstLayerBedTemperature, 0f, hottestBed);
            String plate = buildPlateTypes.value();
            if (!plate.equals(plateShown)) BuildPlate.change(next.nativeSettings, plateShown, opened.bedTemperature, opened.firstLayerBedTemperature, plate);
            // A number that was only borrowed from another plate does not become this one's because somebody changed the infill.
            boolean confirmed = !BuildPlate.borrowed(next.nativeSettings) || !plate.equals(plateShown)
                    || next.bedTemperature != opened.bedTemperature || next.firstLayerBedTemperature != opened.firstLayerBedTemperature;
            if (confirmed) BuildPlate.keep(next.nativeSettings, plate, false, next.bedTemperature);
            if (confirmed) BuildPlate.keep(next.nativeSettings, plate, true, next.firstLayerBedTemperature);
            next.extrusionMultiplier = typedNumber(extrusionMultiplier, FieldValues.text(opened.extrusionMultiplier, 3), opened.extrusionMultiplier, 0.5f, 2f);
            next.maxVolumetricSpeed = typedNumber(maxVolumetricSpeed, FieldValues.text(opened.maxVolumetricSpeed, 3), opened.maxVolumetricSpeed, 0.1f, 200f);
            next.travelSpeed = typedNumber(travelSpeed, FieldValues.text(opened.travelSpeed, 3), opened.travelSpeed, 1f, 2_000f);
            next.outerWallSpeed = typedNumber(outerWallSpeed, FieldValues.text(opened.outerWallSpeed, 3), opened.outerWallSpeed, 1f, 1_000f);
            next.innerWallSpeed = typedNumber(innerWallSpeed, FieldValues.text(opened.innerWallSpeed, 3), opened.innerWallSpeed, 1f, 1_000f);
            next.infillSpeed = typedNumber(infillSpeed, FieldValues.text(opened.infillSpeed, 3), opened.infillSpeed, 1f, 1_000f);
            next.initialLayerSpeed = typedNumber(initialLayerSpeed, FieldValues.text(opened.initialLayerSpeed, 3), opened.initialLayerSpeed, 1f, 1_000f);
            next.fanMinPercent = typedNumber(fanMin, 0f, 100f);
            next.fanMaxPercent = typedNumber(fanMax, 0f, 100f);
            if (next.fanMaxPercent < next.fanMinPercent) {
                if (all) throw new FormMistake(fanMax, "This is below the lowest fan speed");
                // Nobody could see why: that speed is not on the page.
                next.fanMinPercent = next.fanMaxPercent;
            }
            next.supports = supports.isChecked();
            // 0 is automatic in presets and would hold up nothing here.
            next.supportThresholdDegrees = typedNumber(threshold, FieldValues.text(opened.supportAngle(), 3), opened.supportAngle(), 1f, 90f);
            String top = topSurfacePatterns.value(), bottom = bottomSurfacePatterns.value();
            String seam = seamPositions.value();
            if (!top.equals(topShown)) next.nativeSettings.put("top_fill_pattern", top);
            if (!bottom.equals(bottomShown)) next.nativeSettings.put("bottom_fill_pattern", bottom);
            if (!seam.equals(seamShown)) next.nativeSettings.put("seam_position", seam);
            if (ironing.isChecked() != ironingShown) next.nativeSettings.put("ironing", ironing.isChecked() ? "1" : "0");
            // The offline engine has one kind of support, so there the profile's own choice of style stays as it is.
            String style = BuildConfig.NATIVE_ENGINE_ENABLED ? supportStyles.value() : supportStyleValue;
            if (!style.equalsIgnoreCase(supportStyleValue)) next.nativeSettings.put("support_material_style", style);
            recipeNumber(ironingFlow, RecipeNumber.IRONING_FLOW, opened, next);
            recipeNumber(bridgeSpeed, RecipeNumber.BRIDGE_SPEED, opened, next);
            recipeNumber(defaultAcceleration, RecipeNumber.DEFAULT_ACCELERATION, opened, next);
            recipeNumber(supportTopLayers, RecipeNumber.SUPPORT_TOP_LAYERS, opened, next);
            recipeNumber(supportBottomLayers, RecipeNumber.SUPPORT_BOTTOM_LAYERS, opened, next);
            recipeNumber(supportXyDistance, RecipeNumber.SUPPORT_XY_DISTANCE, opened, next);
            recipeNumber(supportContactDistance, RecipeNumber.SUPPORT_TOP_GAP, opened, next);
            recipeNumber(supportBottomContactDistance, RecipeNumber.SUPPORT_BOTTOM_GAP, opened, next);
            recipeNumber(supportSpacing, RecipeNumber.SUPPORT_SPACING, opened, next);
            recipeNumber(supportSpeed, RecipeNumber.SUPPORT_SPEED, opened, next);
            recipeNumber(supportInterfaceSpeed, RecipeNumber.SUPPORT_INTERFACE_SPEED, opened, next);
            recipeNumber(treeAngle, RecipeNumber.TREE_ANGLE, opened, next);
            recipeNumber(treeDistance, RecipeNumber.treeDistance(style), opened, next);
            recipeNumber(treeDiameter, RecipeNumber.treeDiameter(style), opened, next);
            recipeNumber(treeDiameterAngle, RecipeNumber.TREE_THICKENING, opened, next);
            recipeNumber(treeWallCount, RecipeNumber.TREE_WALLS, opened, next);
            if (SliceRestore.sameConfig(next, config)) return;
            projectStore.saveRecipe(next);
            copyConfig(next, config);
            discardResults(OpenForms.About.RECIPE);
            updateRecipeMarkers();
            details.setText(String.format(Locale.US, "%s mm layers  ·  %.0f%% infill  ·  %d walls  ·  supports %s", FieldValues.text(config.layerHeight, 3), config.infill * 100, config.perimeters, config.supports ? "on" : "off"));
            refreshActions();
        }, OpenForms.About.RECIPE);
    }

    private static void recipeNumber(EditText field, RecipeNumber number, Slicer.Config opened, Slicer.Config next) throws FormMistake {
        try { number.read(field.getText().toString(), opened.nativeSettings, next.nativeSettings); }
        catch (FieldValues.Mistake mistake) { throw new FormMistake(field, mistake.getMessage()); }
    }

    /**
     * Keep Bambu-published material/spool capability beside the actual recipe
     * decision. This deliberately is not a material selector: choosing PETG
     * while retaining a PLA profile would be an unsafe, misleading shortcut.
     */
    private void showMaterialScopeReview() {
        try {
            PrinterCapabilityCatalog.Printer printer = profile == null ? null : PrinterCapabilityCatalog.load(getAssets()).forProfile(profile);
            if (printer == null) {
                say.stays("There is no list of materials for this printer.");
                return;
            }
            final Dialog dialog = new Dialog(this);
            dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
            LinearLayout page = learnPage();
            addPageHead(page, "What fits", dialog::dismiss);
            addPrinterCapability(page, printer);
            setDialogPage(dialog, page);
        } catch (IOException error) {
            say.stays("The list of materials cannot be opened: " + error.getMessage());
        }
    }

    private void openCapabilitySource(String sourceUrl) {
        try {
            Uri uri = Uri.parse(sourceUrl);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                    || !(uri.getHost().equalsIgnoreCase("bambulab.com")
                    || uri.getHost().toLowerCase(Locale.US).endsWith(".bambulab.com")))
                throw new IllegalArgumentException("The capability source is not an official HTTPS URL");
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception error) {
            say.stays("Could not open the official source: " + error.getMessage());
        }
    }

    private void showPlates() {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            sayWait();
            return;
        }
        saveCurrentPlate();
        ArrayList<PlateStore.Plate> entries = plateStore.plates();
        if (entries.isEmpty()) {
            saveCurrentPlate();
            entries = plateStore.plates();
        }
        Choices menu = new Choices(this, look, "Plates");
        for (PlateStore.Plate plate : entries) {
            int files = plate.uris.size();
            menu.add(plate.summary(), plate.index == activePlateIndex ? "Open now" : files > 1 ? files + " models" : null,
                    plate.index == activePlateIndex ? look.accent : look.ink, () -> switchPlate(plate.index));
        }
        boolean full = entries.size() >= PlateStore.MAX_PLATES, filled = populatedPlateCount(entries) > 0;
        menu.group("Do")
                .add("New plate", full ? "A project holds up to " + PlateStore.MAX_PLATES : null, look.ink, full ? null : this::createPlate)
                .add("Slice all plates", filled ? null : "All plates are empty", look.ink, filled ? this::beginBatchSlice : null);
        if (lastBatch != null && !lastBatch.plates.isEmpty()) menu.add("Export all plates", this::exportBatchArchive);
        if (deletedPlate != null && plateStore.plateAt(deletedPlate.index).uris.isEmpty())
            menu.add("Bring back plate " + (deletedPlate.index + 1), deletedPlate.summary(), look.ink, this::bringBackPlate);
        menu.add(entries.size() > 1 ? "Delete this plate" : "Clear this plate", entries.size() > 1 ? "It can be brought back here until Alloy is closed" : "Undo brings it back",
                look.bad, entries.size() > 1 ? this::deletePlate : this::clearPlate);
        follow(menu.show(), OpenForms.About.MODEL);
    }

    /** Takes the open plate out of the project and opens the one beside it. */
    private void deletePlate() {
        if (editsWait()) return;
        cancelModeling();
        cancelGeometryRepair();
        saveCurrentPlate();
        final int gone = activePlateIndex;
        int next = -1;
        for (PlateStore.Plate plate : plateStore.plates()) if (plate.index != gone && (next < 0 || plate.index < gone)) next = plate.index;
        if (next < 0) { clearPlate(); return; }
        deletedPlate = plateStore.plateAt(gone);
        deletedSteps = null;
        for (ModelHistoryStore.Timeline steps : modelHistoryStore.exportTimelines()) if (steps.plateIndex == gone) deletedSteps = steps;
        // What was sliced of all plates is no longer all of them.
        lastBatch = null;
        switchPlate(next);
        if (activePlateIndex != next) return;
        plateStore.remove(gone);
        modelHistoryStore.clearDocument(gone);
        say.briefly("Plate " + (gone + 1) + " deleted");
    }

    private void bringBackPlate() {
        if (editsWait() || deletedPlate == null) return;
        PlateStore.Plate plate = deletedPlate;
        plateStore.save(plate);
        if (deletedSteps != null) {
            ArrayList<ModelHistoryStore.Timeline> steps = modelHistoryStore.exportTimelines();
            steps.removeIf(each -> each.plateIndex == plate.index);
            steps.add(deletedSteps);
            modelHistoryStore.importTimelines(steps);
        }
        deletedPlate = null;
        deletedSteps = null;
        switchPlate(plate.index);
    }

    /** Empties the open plate, as a step that Undo takes back. */
    private void clearPlate() {
        if (editsWait() || model == null) return;
        prepareModelMutation("Cleared");
        clearLoadedModelForPlate();
        finishModelMutation("Cleared");
        pruneModelCache();
        refreshActions();
        say.briefly("The plate is empty. Undo brings the model back.");
    }

    private static int populatedPlateCount(ArrayList<PlateStore.Plate> plates) {
        int count = 0;
        if (plates == null) return count;
        for (PlateStore.Plate plate : plates) {
            if (plate != null && plate.uris != null && !plate.uris.isEmpty()) count++;
        }
        return count;
    }

    private void beginBatchSlice() {
        requestNotificationPermissionIfNeeded(this::beginBatchSliceAfterPermission);
    }

    private void beginBatchSliceAfterPermission() {
        if (printerBusy || importing || profileImporting || modeling || repairingGeometry || slicing || batchSlicing || projectTransferring || batchTransferring) {
            sayWait();
            return;
        }
        saveCurrentPlate();
        final ArrayList<PlateStore.Plate> plates = plateStore.plates();
        if (populatedPlateCount(plates) == 0) {
            say.briefly("Add a model to at least one plate first");
            return;
        }
        final String jobId = BatchSliceRequestStore.newJobId();
        final Slicer.Config recipe = config.copy();
        final ProfileCatalog.Profile reviewed = profile;
        batchSlicing = true;
        activeBatchSliceJobId = jobId;
        status.setText("Checking the plates…");
        refreshActions();
        activeBatchSnapshot = importExecutor.submit(() -> {
            try {
                PreparationValidator.Report review = BatchReview.check(plates, recipe, reviewed,
                        plate -> BatchSliceJobController.loadPlate(getContentResolver(), getFilesDir(), plate, recipe));
                mainHandler.post(() -> {
                    if (!jobId.equals(activeBatchSliceJobId) || isFinishing()) return;
                    stopBatchPreparation(model == null ? "Add a model to begin" : READY);
                    if (!review.isReady()) {
                        follow(new AlertDialog.Builder(this)
                                .setTitle("This cannot be sliced yet")
                                .setMessage(review.message())
                                .setPositiveButton("Done", null)
                                .show(), OpenForms.About.MODEL, OpenForms.About.RECIPE);
                    } else if (!review.warnings.isEmpty() | rememberNotes(review)) {
                        follow(new AlertDialog.Builder(this)
                                .setTitle("Look at this first")
                                .setMessage(review.message())
                                .setNegativeButton("Cancel", null)
                                .setPositiveButton("Slice anyway", (dialog, which) -> saveBatchRequest(plates, recipe))
                                .show(), OpenForms.About.MODEL, OpenForms.About.RECIPE);
                    } else {
                        saveBatchRequest(plates, recipe);
                    }
                });
            } catch (CancellationException cancelled) {
                // Cancel has already put the screen back.
            } catch (Exception | OutOfMemoryError error) {
                String reason = error instanceof OutOfMemoryError ? MeshModel.tooLarge(0) : error.getMessage();
                mainHandler.post(() -> {
                    if (!jobId.equals(activeBatchSliceJobId) || isFinishing()) return;
                    stopBatchPreparation("Prepare  ·  the plates could not be checked");
                    say.stays("The plates could not be checked: " + reason);
                });
            }
        });
    }

    private void stopBatchPreparation(String message) {
        activeBatchSnapshot = null;
        activeBatchSliceJobId = null;
        batchSlicing = false;
        status.setText(message);
        refreshActions();
    }

    /** Hands plates that passed the review to the service, exactly as they were reviewed. */
    private void saveBatchRequest(ArrayList<PlateStore.Plate> plates, Slicer.Config recipe) {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) return;
        discardResults();
        final String jobId = BatchSliceRequestStore.newJobId();
        final String displayName = currentPlateLabel();
        final int populated = populatedPlateCount(plates);
        batchSlicing = true;
        activeBatchSliceJobId = jobId;
        status.setText("Getting the plates ready…");
        refreshActions();
        clearOldSliceFolders();
        activeBatchSnapshot = importExecutor.submit(() -> {
            try {
                BatchSliceRequestStore.write(getFilesDir(), getContentResolver(), jobId, plates, recipe, displayName);
                batchSliceJobStore.clear();
                if (!batchSliceJobStore.begin(jobId, displayName, populated)) return;
                mainHandler.post(() -> {
                    if (!jobId.equals(activeBatchSliceJobId) || isFinishing()) return;
                    activeBatchSnapshot = null;
                    try {
                        BatchSliceJobService.start(this, jobId);
                    } catch (Exception error) {
                        batchSliceJobStore.fail(jobId, "The plates could not be sliced: " + error.getMessage());
                        activeBatchSliceJobId = null;
                        batchSlicing = false;
                        status.setText(model == null ? "Add a model to begin" : "Prepare  ·  the plates could not be sliced");
                        refreshActions();
                        say.stays("The plates could not be sliced: " + error.getMessage());
                    }
                });
            } catch (Exception error) {
                mainHandler.post(() -> {
                    if (!jobId.equals(activeBatchSliceJobId) || isFinishing()) return;
                    activeBatchSnapshot = null;
                    activeBatchSliceJobId = null;
                    batchSlicing = false;
                    status.setText(model == null ? "Add a model to begin" : "Prepare  ·  the plates could not be sliced");
                    refreshActions();
                    say.stays("The plates could not be sliced: " + error.getMessage());
                });
            }
        });
    }

    /** Nothing stays on record of the last batch, also when its request is still being written. */
    private void forgetBatch() {
        if (batchSliceJobStore != null) {
            if (activeBatchSliceJobId != null) batchSliceJobStore.cancel(activeBatchSliceJobId, null);
            batchSliceJobStore.clear();
        }
        activeBatchSliceJobId = null;
    }

    private void cancelBatchSlice() {
        if (!batchSlicing) return;
        String jobId = activeBatchSliceJobId;
        if (jobId != null && BatchSliceJobService.ownsJob(jobId)) {
            try {
                BatchSliceJobService.cancel(this, jobId);
                status.setText("Stopping…");
                refreshActions();
            } catch (Exception error) {
                say.stays("It could not be stopped: " + error.getMessage());
            }
            return;
        }
        if (activeBatchSnapshot != null) activeBatchSnapshot.cancel(true);
        if (jobId != null && batchSliceJobStore != null) batchSliceJobStore.cancel(jobId, "Stopped");
        activeBatchSnapshot = null;
        activeBatchSliceJobId = null;
        batchSlicing = false;
        lastBatch = null;
        status.setText(model == null ? "Add a model to begin" : READY);
        refreshActions();
    }

    private void showBatchSummary(BatchSliceJobController.BatchResult result) {
        if (result == null || result.plates.isEmpty()) return;
        StringBuilder message = new StringBuilder("");
        for (BatchSliceJobController.PlateResult plate : result.plates) {
            Slicer.Result slice = plate.slice;
            message.append("Plate ").append(plate.plate.index + 1).append("  ·  ").append(plate.plate.name)
                    .append("\n").append(plate.layers).append(" layers  ·  ")
                    .append(String.format(Locale.US, "%.0f mm", slice.filamentMm));
            if (slice.printTimeSeconds >= 0f) message.append("  ·  ").append(formatDuration(slice.printTimeSeconds));
            message.append("\n");
        }
        follow(new AlertDialog.Builder(this)
                .setTitle(batchPrintable() ? "All plates sliced" : "All plates sliced, not for printing")
                .setMessage(message.toString().trim())
                .setNegativeButton("Done", null)
                .setPositiveButton("Export all", (dialog, which) -> exportBatchArchive())
                .show(), OpenForms.About.SLICE);
    }

    private static ArrayList<PlateStore.Plate> slicedPlates(BatchSliceJobController.BatchResult batch) {
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        for (BatchSliceJobController.PlateResult plate : batch.plates) plates.add(plate.plate);
        return plates;
    }

    private void exportBatchArchive() {
        if (lastBatch == null || lastBatch.plates.isEmpty()) {
            say.briefly("Slice the plates first");
            return;
        }
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            sayWait();
            return;
        }
        boolean printable = batchPrintable();
        askIfNotPrintable(printable, () -> {
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(BatchArtifactArchive.MIME_TYPE);
            intent.putExtra(Intent.EXTRA_TITLE, PrintMark.fileName(FileNames.forProject(slicedPlates(lastBatch)), ".alloy-batch.zip", printable));
            startActivityForResult(intent, REQUEST_BATCH_EXPORT);
        });
    }

    private void writeBatchArchive(Uri destination) {
        if (destination == null) return;
        if (batchTransferring || lastBatch == null) {
            nothingSaved(destination, batchTransferring ? "Finish or cancel the current export first"
                    : "Nothing was saved, because these plates are no longer open. Slice all plates again, then export.");
            return;
        }
        final BatchSliceJobController.BatchResult batch = lastBatch;
        final long transferId = batchTransferIds.incrementAndGet();
        activeBatchTransferId = transferId;
        batchTransferring = true;
        transferTo = destination;
        status.setText("Saving all plates…");
        refreshActions();
        activeBatchTransfer = importExecutor.submit(() -> {
            java.io.File temporary = new java.io.File(getCacheDir(), ".alloy-batch-" + transferId + ".part");
            try {
                try (java.io.OutputStream output = new java.io.FileOutputStream(temporary)) {
                    BatchArtifactArchive.write(output, batch);
                    output.flush();
                }
                BatchArtifactArchive.validate(temporary);
                OtherApps.save(getContentResolver(), destination, temporary);
                mainHandler.post(() -> {
                    if (transferId != activeBatchTransferId || isFinishing()) return;
                    batchTransferring = false;
                    activeBatchTransfer = null;
                    transferTo = null;
                    status.setText("All plates saved");
                    refreshActions();
                    say.stays(batchPrintable() ? "All plates saved" : PrintMark.SAVED);
                });
            } catch (Exception | OutOfMemoryError error) {
                mainHandler.post(() -> {
                    if (transferId != activeBatchTransferId || isFinishing()) return;
                    batchTransferring = false;
                    activeBatchTransfer = null;
                    transferTo = null;
                    status.setText(model == null ? "Add a model to begin" : READY);
                    refreshActions();
                    nothingSaved(destination, "The plates were not saved: " + JobFailure.reason(error));
                });
            } finally {
                if (temporary.exists() && !temporary.delete()) temporary.deleteOnExit();
            }
        });
    }

    /** Opens a new empty plate; false when there is none. */
    private boolean createPlate() {
        if (printerBusy || importing || slicing || batchSlicing || batchTransferring) {
            sayWait();
            return false;
        }
        try {
            saveCurrentPlate();
            PlateStore.Plate created = plateStore.createNext();
            switchPlate(created.index);
            return activePlateIndex == created.index;
        } catch (Exception error) {
            say.stays("New plate could not be created: " + error.getMessage());
            return false;
        }
    }

    private void switchPlate(int index) {
        if (index < 0 || index >= PlateStore.MAX_PLATES || printerBusy || importing || slicing || batchSlicing || batchTransferring) return;
        if (index == activePlateIndex && model != null) return;
        if (modeling || repairingGeometry)
            say.stays("The change to " + currentPlateLabel() + " was stopped, because another plate was opened");
        saveCurrentPlate();
        PlateStore.Plate onScreen = model == null && plateChange.underWay() ? null : plateStore.plateAt(activePlateIndex);
        PlateStore.Plate target = plateStore.plateAt(index);
        activePlateIndex = index;
        plateStore.setActiveIndex(index);
        hideResult();
        updatePlateMarker();
        if (target.uris.isEmpty()) {
            plateChange.arrived();
            // The other plates and what was sliced of them are as they were.
            showEmptyPlate();
            if (modelHistoryStore != null) {
                modelHistoryStore.ensureCurrent(activePlateIndex, currentPlateSnapshot(), "New plate");
                pruneModelCache();
            }
        } else {
            plateChange.begin(onScreen, target);
            loadUris(target.uris, target.names, true);
        }
    }

    /** The plate on its way did not arrive, so the one still on screen is the open one again and its edits keep being saved. */
    private boolean returnToPlate() {
        PlateStore.Plate kept = plateChange.goBack();
        if (kept == null) return false;
        activePlateIndex = kept.index;
        updatePlateMarker();
        status.setText(model == null ? currentPlateLabel() + "  ·  Add a model to begin" : READY);
        refreshActions();
        openFinishedSlice(false, false);
        return true;
    }

    private void saveCurrentPlate() {
        if (plateStore == null || plateChange.underWay() || showingRecoveryModel) return;
        ArrayList<String> names = new ArrayList<>();
        for (int index = 0; index < modelUris.size(); index++) {
            names.add(index < modelNames.size() ? modelNames.get(index) : "model.stl");
        }
        int selectedPart = viewport == null ? -1 : viewport.getSelectedPart();
        plateStore.save(new PlateStore.Plate(activePlateIndex, currentPlateName(),
                new ArrayList<>(modelUris), names, modelScale, modelRotationDegrees,
                modelTiltXDegrees, modelTiltYDegrees, selectedPart, new ArrayList<>(partTransforms),
                geometryRepairEnabled, packingWidth));
        plateStore.setActiveIndex(activePlateIndex);
    }

    private PlateStore.Plate currentPlateSnapshot() {
        ArrayList<String> names = new ArrayList<>();
        for (int index = 0; index < modelUris.size(); index++) {
            names.add(index < modelNames.size() ? modelNames.get(index) : "model.stl");
        }
        int selectedPart = viewport == null ? -1 : viewport.getSelectedPart();
        return new PlateStore.Plate(activePlateIndex, currentPlateName(),
                new ArrayList<>(modelUris), names, modelScale, modelRotationDegrees,
                modelTiltXDegrees, modelTiltYDegrees, selectedPart,
                new ArrayList<>(partTransforms), geometryRepairEnabled, packingWidth);
    }

    private void pruneModelCache() {
        // While a project is being read its models are in the cache, and nothing names them yet.
        if (plateStore == null || projectTransferring) return;
        ArrayList<PlateStore.Plate> history = modelHistoryStore == null
                ? null : modelHistoryStore.referencedPlates();
        if (previousProject != null) {
            if (history == null) history = new ArrayList<>();
            history.addAll(previousProject.referencedPlates());
        }
        if (offeredProject != null) {
            if (history == null) history = new ArrayList<>();
            history.addAll(offeredProject.referencedPlates());
        }
        if (deletedPlate != null) {
            if (history == null) history = new ArrayList<>();
            history.add(deletedPlate);
            if (deletedSteps != null) for (ModelHistoryStore.HistoryEntry step : deletedSteps.entries) history.add(step.plate);
        }
        ArrayList<Uri> recent = new ArrayList<>();
        if (importedModelStore != null) {
            for (ImportedModelStore.Entry entry : importedModelStore.entries(getFilesDir())) {
                if (entry != null && entry.uri != null) recent.add(entry.uri);
            }
        }
        ModelStore.prune(getFilesDir(), plateStore.plates(), history, recent);
    }

    private void prepareModelMutation(String label) {
        trustedPilotFixtureAssetPath = null;
        // Changing the stand-in makes it the person's own model.
        showingRecoveryModel = false;
        if (modelHistoryStore == null || plateStore == null || plateChange.underWay()) return;
        try {
            modelHistoryStore.ensureCurrent(activePlateIndex, currentPlateSnapshot(), "Current model");
            pruneModelCache();
        } catch (RuntimeException error) {
            // The edit remains local and visible, but the failure is explicit;
            // never pretend an edit is undoable when its snapshot did not save.
            say.stays("Edit history unavailable: " + error.getMessage());
        }
    }

    private void finishModelMutation(String label) {
        if (modelHistoryStore == null || plateStore == null || plateChange.underWay()) return;
        try {
            saveCurrentPlate();
            modelHistoryStore.append(activePlateIndex, currentPlateSnapshot(), label);
            pruneModelCache();
            updateHistoryActions();
        } catch (RuntimeException error) {
            say.stays("Edit completed, but history could not be saved: " + error.getMessage());
        }
    }

    private void updateHistoryActions() {
        refreshActions();
    }

    private void undoModel() {
        if (!canMutateModel()) return;
        PlateStore.Plate target;
        try { target = modelHistoryStore.undo(activePlateIndex); }
        catch (RuntimeException error) {
            say.stays("This step cannot be undone: " + error.getMessage());
            return;
        }
        if (target == null) {
            say.briefly("Nothing to undo");
            return;
        }
        restoreHistorySnapshot(target, "Undo", -1);
    }

    private void redoModel() {
        if (!canMutateModel()) return;
        PlateStore.Plate target;
        try { target = modelHistoryStore.redo(activePlateIndex); }
        catch (RuntimeException error) {
            say.stays("This step cannot be done again: " + error.getMessage());
            return;
        }
        if (target == null) {
            say.briefly("Nothing to redo");
            return;
        }
        restoreHistorySnapshot(target, "Redo", 1);
    }

    private boolean canMutateModel() {
        if (modelHistoryStore == null || printerBusy || importing || slicing || batchSlicing
                || projectTransferring || batchTransferring || visualizing || modeling || repairingGeometry) {
            sayWait();
            return false;
        }
        return true;
    }

    private void restoreHistorySnapshot(PlateStore.Plate target, String action, int step) {
        if (target == null || target.index != activePlateIndex) return;
        saveCurrentPlate();
        PlateStore.Plate onScreen = plateStore.plateAt(activePlateIndex);
        discardResults(OpenForms.About.MODEL);
        plateStore.save(target);
        if (target.uris.isEmpty()) {
            clearLoadedModelForPlate();
            plateStore.save(target);
            modelHistoryStore.ensureCurrent(activePlateIndex, target, action + " state");
            status.setText(action + "  ·  the plate is empty");
            pruneModelCache();
            return;
        }
        plateChange.begin(onScreen, target, step);
        status.setText(action + "  ·  bringing the model back…");
        refreshActions();
        loadUris(target.uris, target.names, true);
    }

    private void showModelHistory() {
        if (modelHistoryStore == null) return;
        ArrayList<String> labels = modelHistoryStore.labels(activePlateIndex);
        final int now = modelHistoryStore.current(activePlateIndex);
        Choices steps = new Choices(this, look, "History of " + currentPlateLabel().toLowerCase(Locale.US));
        // The last step first. A tap goes straight to it, back or forth.
        for (int index = labels.size() - 1; index >= 0; index--) {
            final int step = index;
            steps.add(labels.get(index), index == now ? "On the plate now" : index > now ? "Undone" : null,
                    index == now ? look.accent : index > now ? look.dim : look.ink, index == now ? () -> {} : () -> goToStep(step));
        }
        if (labels.size() < 2) steps.note("What you do to this plate is listed here, and a tap goes back to it.");
        follow(steps.show(), OpenForms.About.MODEL);
    }

    private void goToStep(int step) {
        if (!canMutateModel()) return;
        int from = modelHistoryStore.current(activePlateIndex);
        PlateStore.Plate target;
        try { target = modelHistoryStore.goTo(activePlateIndex, step); }
        catch (RuntimeException error) {
            say.stays("This step cannot be opened: " + error.getMessage());
            return;
        }
        if (target != null) restoreHistorySnapshot(target, "History", step - from);
    }

    /** The model of this plate is gone, and with it every result that was made with it. */
    private void clearLoadedModelForPlate() {
        if (batchSliceJobs != null) batchSliceJobs.cancel();
        discardResults(OpenForms.About.MODEL);
        forgetBatch();
        showEmptyPlate();
    }

    private void showEmptyPlate() {
        cancelImport();
        cancelGeometryRepair();
        cancelModeling();
        if (sliceJobs != null) sliceJobs.cancel();
        batchSlicing = false;
        slicing = false;
        model = null;
        sourceModel = null;
        unmodifiedSourceModel = null;
        geometryRepairEnabled = false;
        partTransforms.clear();
        modelUris.clear();
        modelNames.clear();
        modelScale = 1f;
        modelRotationDegrees = 0f;
        modelTiltXDegrees = 0f;
        modelTiltYDegrees = 0f;
        hideResult();
        plateChange.arrived();
        showingRecoveryModel = false;
        projectStore.clearModel();
        plateStore.save(PlateStore.Plate.empty(activePlateIndex));
        pruneModelCache();
        if (viewport != null) {
            viewport.setModel(null);
            viewport.setResult(null);
        }
        sayPlateIsEmpty();
    }

    private void sayPlateIsEmpty() {
        headerView.show("New plate");
        status.setText(currentPlateLabel() + "  ·  Add a model to begin");
        details.setText(emptyPlateDetails());
        updatePlateMarker();
        refreshActions();
    }

    private void saveProjectArchive() {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            sayWait();
            return;
        }
        saveCurrentPlate();
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(ProjectArchive.MIME_TYPE);
        intent.putExtra(Intent.EXTRA_TITLE, FileNames.forProject(plateStore.plates()) + ".alloy.zip");
        startActivityForResult(intent, REQUEST_PROJECT_EXPORT);
    }

    private void openProjectArchive() {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            sayWait();
            return;
        }
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(ProjectArchive.MIME_TYPE);
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{ProjectArchive.MIME_TYPE, "application/x-zip-compressed", "application/x-zip", "application/octet-stream"});
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(intent, REQUEST_PROJECT_OPEN);
    }

    private void writeProjectArchive(Uri destination) {
        if (destination == null) return;
        if (projectTransferring || batchTransferring) {
            nothingSaved(destination, "Nothing was saved. Finish the current operation first, then save the project again.");
            return;
        }
        saveCurrentPlate();
        final ArrayList<PlateStore.Plate> plates = plateStore.plates();
        final Slicer.Config recipe = config.copy();
        final ProfileCatalog.Profile projectProfile = profile;
        final int active = activePlateIndex;
        final String historyName = model == null ? currentPlateLabel() : model.displayName;
        final int historyModelCount = projectModelCount(plates);
        final int historyPlateCount = plates.size();
        final ArrayList<ModelHistoryStore.Timeline> modelHistory = modelHistoryStore == null
                ? new ArrayList<>() : modelHistoryStore.exportTimelines();
        final long transferId = projectTransferIds.incrementAndGet();
        activeProjectTransferId = transferId;
        projectTransferring = true;
        transferTo = destination;
        status.setText("Project  ·  saving portable archive…");
        refreshActions();
        activeProjectTransfer = importExecutor.submit(() -> {
            // Built on the phone first: a save that fails halfway leaves the file that was there as it was.
            java.io.File built = null;
            try {
                byte[] thumbnail = viewport == null ? null : viewport.thumbnailPng(512);
                built = java.io.File.createTempFile("project", ".alloy.zip", getCacheDir());
                int droppedSteps;
                try (java.io.OutputStream output = new java.io.BufferedOutputStream(new java.io.FileOutputStream(built))) {
                    droppedSteps = ProjectArchive.write(output, active, plates, recipe,
                            uri -> OtherApps.open(getContentResolver(), uri), inventoryStore.snapshot(), thumbnail,
                            modelHistory, projectProfile);
                }
                OtherApps.save(getContentResolver(), destination, built);
                final int leftBehind = droppedSteps;
                mainHandler.post(() -> {
                    if (transferId != activeProjectTransferId || isFinishing()) return;
                    projectTransferring = false;
                    activeProjectTransfer = null;
                    transferTo = null;
                    try {
                        projectHistoryStore.record(historyName, destination, historyModelCount, historyPlateCount);
                    } catch (Exception ignored) {
                        // History is an enhancement; a successfully written archive remains usable.
                    }
                    status.setText("Project  ·  portable archive saved");
                    refreshActions();
                    say.stays(leftBehind == 0 ? "Saved .alloy.zip project"
                            : "Saved without the " + leftBehind + " oldest undo steps, which did not fit");
                });
            } catch (Exception | OutOfMemoryError error) {
                mainHandler.post(() -> {
                    if (transferId != activeProjectTransferId || isFinishing()) return;
                    projectTransferring = false;
                    activeProjectTransfer = null;
                    transferTo = null;
                    status.setText(model == null ? "Add a model to begin" : READY);
                    refreshActions();
                    nothingSaved(destination, "Project save failed: " + JobFailure.reason(error));
                });
            } finally {
                if (built != null) built.delete();
            }
        });
    }

    /** The place a project or an export goes to may never answer, so waiting for it can be given up. */
    private void cancelTransfer() {
        activeProjectTransferId = projectTransferIds.incrementAndGet();
        activeBatchTransferId = batchTransferIds.incrementAndGet();
        if (activeProjectTransfer != null) activeProjectTransfer.cancel(true);
        if (activeBatchTransfer != null) activeBatchTransfer.cancel(true);
        activeProjectTransfer = null;
        activeBatchTransfer = null;
        projectTransferring = false;
        batchTransferring = false;
        if (transferTo != null) nothingSaved(transferTo);
        transferTo = null;
        status.setText(model == null ? "Add a model to begin" : READY);
        refreshActions();
    }

    private InputStream openArchive(Uri source) throws IOException {
        try {
            return OtherApps.open(getContentResolver(), source);
        } catch (SecurityException error) {
            throw new IOException("Alloy may no longer read this file. Choose it again with Open project archive.", error);
        }
    }

    private void readProjectArchive(Uri source) {
        if (source == null || printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            if (printerBusy || importing || slicing || batchSlicing || batchTransferring)
                sayWait();
            return;
        }
        final long transferId = projectTransferIds.incrementAndGet();
        activeProjectTransferId = transferId;
        projectTransferring = true;
        status.setText("Project  ·  opening portable archive…");
        refreshActions();
        activeProjectTransfer = importExecutor.submit(() -> {
            try (InputStream input = openArchive(source)) {
                if (input == null) throw new IllegalArgumentException("The project archive could not be opened");
                ProjectArchive.ImportedProject imported = ProjectArchive.read(input, getFilesDir());
                final String historyName = displayName(source);
                mainHandler.post(() -> {
                    if (transferId != activeProjectTransferId || isFinishing()) return;
                    projectTransferring = false;
                    activeProjectTransfer = null;
                    transferTo = null;
                    status.setText(model == null ? "Add a model to begin" : READY);
                    refreshActions();
                    offerImportedProject(imported, historyName, source);
                });
            } catch (Exception | OutOfMemoryError error) {
                mainHandler.post(() -> {
                    if (transferId != activeProjectTransferId || isFinishing()) return;
                    projectTransferring = false;
                    activeProjectTransfer = null;
                    transferTo = null;
                    status.setText(model == null ? "Add a model to begin" : READY);
                    refreshActions();
                    say.stays("Project open failed: " + JobFailure.reason(error));
                });
            }
        });
    }

    /** The project that has been read and waits for a yes. Its models stay until then. */
    private ProjectArchive.ImportedProject offeredProject;

    /** Opens a project that has been read, after saying what it takes the place of. */
    private void offerImportedProject(ProjectArchive.ImportedProject imported, String name, Uri source) {
        offeredProject = imported;
        boolean work = projectHasWork();
        boolean otherInventory = imported.inventorySnapshot != null
                && !imported.inventorySnapshot.toString().equals(inventoryStore.snapshot().toString());
        if (!work && !otherInventory) {
            openImportedProject(imported, name, source, false);
            return;
        }
        AlertDialog.Builder question = new AlertDialog.Builder(this)
                .setTitle("Open " + name + "?")
                .setMessage(work ? "It takes the place of all plates, the printer and recipe, and the undo steps that are open now. "
                        + "Bring back the previous project, in the menu, returns them." + keptProjectWarning()
                        : "This project was saved with a workshop inventory of its own.");
        final CheckBox inventory = new CheckBox(dialogContext());
        if (otherInventory) {
            inventory.setText("Also replace the workshop inventory on this phone with the one in the project");
            inventory.setTextColor(look.ink);
            // Counts someone made on this phone stay unless they ask; a phone without any has nothing to lose.
            inventory.setChecked(!inventoryHasRecords());
            LinearLayout page = new LinearLayout(this);
            page.setPadding(dp(20), dp(4), dp(20), 0);
            page.addView(inventory, new LinearLayout.LayoutParams(-1, -2));
            question.setView(page);
        }
        question.setPositiveButton("Open", (dialog, which) ->
                        openImportedProject(imported, name, source, otherInventory && inventory.isChecked()))
                .setOnCancelListener(dialog -> forgetOffer(imported))
                .setNegativeButton("Cancel", (dialog, which) -> forgetOffer(imported))
                .show();
    }

    private void forgetOffer(ProjectArchive.ImportedProject imported) {
        if (offeredProject != imported) return;
        offeredProject = null;
        pruneModelCache();
    }

    private void openImportedProject(ProjectArchive.ImportedProject imported, String name, Uri source, boolean withInventory) {
        // One that is brought back is kept nowhere else once the open project takes its place.
        offeredProject = imported;
        if ((projectHasWork() || withInventory) && !putProjectAway(withInventory)) { forgetOffer(imported); return; }
        try {
            applyImportedProject(imported, withInventory);
            // Its plates and undo steps hold the files now.
            forgetOffer(imported);
            pruneProjectFiles();
            if (source != null) projectHistoryStore.record(name, source, projectModelCount(imported.plates), imported.plates.size());
            say.stays(source == null ? "Brought back " + name : "Opened portable Alloy project");
        } catch (Exception | OutOfMemoryError error) {
            forgetOffer(imported);
            say.stays("Project could not be opened: " + JobFailure.reason(error));
            refreshActions();
        }
    }

    private boolean inventoryHasRecords() {
        for (InventoryStore.Item item : inventoryStore.items())
            if (item.quantityConfirmed || item.serviceHistoryConfirmed || item.isCustom()) return true;
        return false;
    }

    private boolean projectHasWork() {
        saveCurrentPlate();
        for (PlateStore.Plate plate : plateStore.plates()) if (PreviousProject.isWork(plate, modelHistoryStore)) return true;
        return false;
    }

    /** Keeps the open project so it can be brought back; when that fails, nothing may be replaced. */
    private boolean putProjectAway(boolean withInventory) {
        try {
            saveCurrentPlate();
            previousProject.keep(model == null ? currentPlateLabel() : model.displayName, plateStore, modelHistoryStore, config,
                    withInventory ? inventoryStore.snapshot() : null, profile);
            return true;
        } catch (Exception error) {
            say.stays("Nothing was changed, because the open project could not be kept: " + error.getMessage());
            return false;
        }
    }

    private void bringBackPreviousProject() {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            sayWait();
            return;
        }
        if (!previousProject.exists()) {
            say.stays("There is no previous project yet. One is kept here when you start or open another.");
            return;
        }
        final ProjectArchive.ImportedProject previous;
        final String name = previousProject.name();
        try {
            previous = previousProject.load();
        } catch (Exception error) {
            say.stays("The previous project could not be read: " + error.getMessage());
            return;
        }
        final boolean withInventory = previous.inventorySnapshot != null;
        new AlertDialog.Builder(this)
                .setTitle("Bring back " + name + "?")
                .setMessage((projectHasWork() ? "What is open now is kept in its place, so you can go back to it the same way." : "Its plates, recipe and undo steps return.")
                        + (withInventory ? " The workshop inventory goes back to what it was then." : ""))
                .setNegativeButton("Cancel", null)
                .setPositiveButton("Bring back", (dialog, which) -> openImportedProject(previous, name, null, withInventory))
                .show();
    }

    /** Opened project files stay on the phone while a plate, an undo step or the previous project uses them. */
    private void pruneProjectFiles() {
        ArrayList<PlateStore.Plate> used = plateStore.plates();
        used.addAll(modelHistoryStore.referencedPlates());
        used.addAll(previousProject.referencedPlates());
        ProjectArchive.pruneStoredProjects(ProjectArchive.storedProjects(getFilesDir()), used);
    }

    private void applyImportedProject(ProjectArchive.ImportedProject imported, boolean withInventory) throws Exception {
        if (imported == null || imported.plates == null || imported.plates.isEmpty())
            throw new IllegalArgumentException("The project contains no plates");
        // The recipe has no nozzle, bed or printer of its own after a restart: those come from the profile.
        ProfileCatalog.Profile projectProfile = ProfileCatalog.forProject(getAssets(), imported.profile, imported.config);
        rememberProfile(projectProfile);
        profile = projectProfile;
        if (withInventory && imported.inventorySnapshot != null) inventoryStore.restoreSnapshot(imported.inventorySnapshot);
        cancelImport();
        cancelGeometryRepair();
        cancelModeling();
        sliceJobs.cancel();
        batchSliceJobs.cancel();
        batchSlicing = false;
        slicing = false;
        model = null;
        sourceModel = null;
        unmodifiedSourceModel = null;
        geometryRepairEnabled = false;
        partTransforms.clear();
        modelUris.clear();
        modelNames.clear();
        modelScale = 1f;
        modelRotationDegrees = 0f;
        modelTiltXDegrees = 0f;
        modelTiltYDegrees = 0f;
        discardResults(OpenForms.About.MODEL, OpenForms.About.RECIPE);
        forgetBatch();
        plateChange.arrived();
        showingRecoveryModel = false;
        projectStore.clearModel();
        if (modelHistoryStore != null) modelHistoryStore.clearAll();
        plateStore.clear();
        for (PlateStore.Plate plate : imported.plates) plateStore.save(plate);
        if (modelHistoryStore != null && imported.history != null && !imported.history.isEmpty())
            modelHistoryStore.importTimelines(imported.history);
        activePlateIndex = imported.activePlateIndex;
        plateStore.setActiveIndex(activePlateIndex);
        copyConfig(imported.config, config);
        projectStore.saveRecipe(config);
        updateInventorySummary();
        viewport.setModel(null);
        viewport.setResult(null);
        updateRecipeMarkers();
        updatePlateMarker();
        PlateStore.Plate target = plateStore.activePlate();
        if (target.uris.isEmpty()) {
            headerView.show("New plate");
            status.setText(currentPlateLabel() + "  ·  Add a model to begin");
            details.setText(emptyPlateDetails());
            refreshActions();
        } else {
            plateChange.begin(target);
            loadUris(target.uris, target.names, true);
        }
    }

    private static int projectModelCount(ArrayList<PlateStore.Plate> plates) {
        int count = 0;
        if (plates == null) return count;
        for (PlateStore.Plate plate : plates) if (plate != null && plate.uris != null) count += plate.uris.size();
        return count;
    }

    private static void copyConfig(Slicer.Config source, Slicer.Config target) {
        if (source == null || target == null) return;
        target.layerHeight = source.layerHeight;
        target.firstLayerHeight = source.firstLayerHeight;
        target.nozzle = source.nozzle;
        target.filamentDiameter = source.filamentDiameter;
        target.infill = source.infill;
        target.bedX = source.bedX;
        target.bedY = source.bedY;
        target.bedZ = source.bedZ;
        target.printer = source.printer;
        target.filament = source.filament;
        target.nozzleTemperature = source.nozzleTemperature;
        target.firstLayerNozzleTemperature = source.firstLayerNozzleTemperature;
        target.bedTemperature = source.bedTemperature;
        target.firstLayerBedTemperature = source.firstLayerBedTemperature;
        target.extrusionMultiplier = source.extrusionMultiplier;
        target.maxVolumetricSpeed = source.maxVolumetricSpeed;
        target.travelSpeed = source.travelSpeed;
        target.outerWallSpeed = source.outerWallSpeed;
        target.innerWallSpeed = source.innerWallSpeed;
        target.infillSpeed = source.infillSpeed;
        target.initialLayerSpeed = source.initialLayerSpeed;
        target.fanMinPercent = source.fanMinPercent;
        target.fanMaxPercent = source.fanMaxPercent;
        target.supports = source.supports;
        target.supportThresholdDegrees = source.supportThresholdDegrees;
        target.perimeters = source.perimeters;
        target.topLayers = source.topLayers;
        target.bottomLayers = source.bottomLayers;
        target.nativeSettings.clear();
        target.nativeSettings.putAll(source.nativeSettings);
    }

    private void showProjectMenu() {
        Choices menu = new Choices(this, look, "Menu").group("Project")
                .add("New project", this::resetProject)
                .add("Open a project", this::openProjectArchive)
                .add("Save the project", this::saveProjectArchive)
                .add("Recent projects", this::showProjectHistory);
        if (previousProject.exists()) menu.add("Bring back the previous project", previousProject.name(), look.ink, this::bringBackPreviousProject);
        menu.add("Plates", this::showPlates)
                .group("Printer")
                .add("Printer profile", this::showProfileReview)
                .add("Printer", "Connection and status", look.ink, this::showPrinterStatus)
                .add("The A1 mini in 3D", this::showPrinterStudy)
                .group("Workshop")
                .add("Inventory", this::showInventory)
                .add("Save a picture of the view", this::openViewExport)
                .group("App")
                .add("Learn", this::showLearnHub)
                .add("Light or dark", ThemeChoice.words(this), look.ink, this::showThemeChoice);
        menu.show();
    }

    private void showThemeChoice() {
        // The screen starts anew for it, which would end whatever runs on it.
        if (underWay() != null) {
            sayWait();
            return;
        }
        Choices menu = new Choices(this, look, "Light or dark");
        for (ThemeChoice choice : ThemeChoice.values()) menu.add(choice.words, null, choice == ThemeChoice.of(this) ? look.accent : look.ink, () -> {
            if (choice == ThemeChoice.of(this)) return;
            choice.keep(this);
            recreate();
        });
        menu.show();
    }

    private void showProjectHistory() {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            sayWait();
            return;
        }
        ArrayList<ProjectHistoryStore.Record> records = projectHistoryStore.records();
        if (records.isEmpty()) {
            new AlertDialog.Builder(this).setTitle("Recent projects")
                    .setMessage("Projects you save or open are listed here.")
                    .setPositiveButton("Close", null).show();
            return;
        }
        String[] labels = new String[records.size()];
        for (int index = 0; index < records.size(); index++) labels[index] = records.get(index).summary();
        new ListDialog(this, "Recent projects", "Tap one to open it again.")
                .setItems(labels, (dialog, which) -> {
                    ProjectHistoryStore.Record record = records.get(which);
                    if (record.archiveUri.length() == 0) {
                        say.stays("This one was not saved to a file, so it cannot be opened again.");
                        return;
                    }
                    Uri archive = Uri.parse(record.archiveUri);
                    rememberUriPermission(archive, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    readProjectArchive(archive);
                })
                .setNeutralButton("Clear the list", (dialog, which) -> {
                    projectHistoryStore.clear();
                    say.briefly("List cleared");
                })
                .setNegativeButton("Close", null).show();
    }

    private String keptProjectWarning() {
        return previousProject.exists() ? "\n\nOnly one project is kept there, so " + previousProject.name() + " goes for good." : "";
    }

    private void resetProject() {
        if (importing) {
            sayWait();
            return;
        }
        if (printerBusy || slicing || batchSlicing || batchTransferring) {
            sayWait();
            return;
        }
        if (!projectHasWork()) {
            clearProject();
            return;
        }
        new AlertDialog.Builder(this)
                .setTitle("Start a new project?")
                .setMessage("All plates and their undo steps leave the screen. Bring back the previous project, in the menu, returns them."
                        + keptProjectWarning())
                .setNegativeButton("Cancel", null)
                .setPositiveButton("New project", (dialog, which) -> { if (putProjectAway(false)) clearProject(); })
                .show();
    }

    private void clearProject() {
        cancelImport();
        cancelGeometryRepair();
        cancelModeling();
        sliceJobs.cancel();
        batchSliceJobs.cancel();
        batchSlicing = false;
        model = null;
        sourceModel = null;
        unmodifiedSourceModel = null;
        geometryRepairEnabled = false;
        partTransforms.clear();
        modelUris.clear();
        modelNames.clear();
        modelScale = 1f;
        modelRotationDegrees = 0f;
        modelTiltXDegrees = 0f;
        modelTiltYDegrees = 0f;
        discardResults(OpenForms.About.MODEL);
        forgetBatch();
        slicing = false;
        plateChange.arrived();
        showingRecoveryModel = false;
        if (modelHistoryStore != null) modelHistoryStore.clearAll();
        projectStore.clearModel();
        plateStore.clear();
        activePlateIndex = 0;
        plateStore.save(PlateStore.Plate.empty(activePlateIndex));
        pruneModelCache();
        viewport.setModel(null);
        viewport.setResult(null);
        headerView.show("New project");
        status.setText(currentPlateLabel() + "  ·  Add a model to begin");
        details.setText(emptyPlateDetails());
        updatePlateMarker();
        refreshActions();
    }

    /** The dialogs' own light theme, for what goes into them: the window's theme draws light marks that vanish there. */
    private android.content.Context dialogContext() {
        if (dialogContext == null) dialogContext = new android.view.ContextThemeWrapper(this, R.style.AlloyDialog);
        return dialogContext;
    }

    /** A few words that stay in sight, and the rest behind an i. */
    private View explain(String words, String title, String more) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.addView(label(words, 13, look.dim), new LinearLayout.LayoutParams(0, -2, 1));
        TextView info = label("", 10, look.dim);
        android.graphics.drawable.Drawable icon = look.icon(R.drawable.ic_info, look.accent);
        icon.setBounds(0, 0, dp(20), dp(20));
        info.setCompoundDrawables(icon, null, null, null);
        info.setPadding(dp(14), dp(14), dp(14), dp(14));
        info.setContentDescription(title);
        info.setBackground(look.tappable(0, Look.CONTROL));
        info.setOnClickListener(v -> new AlertDialog.Builder(this).setTitle(title).setMessage(more).setPositiveButton("Close", null).show());
        row.addView(info, new LinearLayout.LayoutParams(dp(Look.TOUCH), dp(Look.TOUCH)));
        return row;
    }

    /** A box with its name above it, where it can still be read once the box is filled. */
    private void addField(LinearLayout page, EditText field) {
        TextView name = label(String.valueOf(field.getHint()), 12, look.dim);
        name.setPadding(dp(4), dp(10), dp(4), 0);
        field.setId(View.generateViewId());
        field.setHint(null);
        field.setMinHeight(dp(48));
        name.setLabelFor(field.getId());
        look.field(field);
        page.addView(name, new LinearLayout.LayoutParams(-1, -2));
        page.addView(field, new LinearLayout.LayoutParams(-1, -2));
    }

    /** What a form's button does. It may say which box is wrong. */
    private interface FormStep { void run() throws Exception; }

    private static final class FormMistake extends Exception {
        final EditText field;

        FormMistake(EditText field, String message) {
            super(message);
            this.field = field;
        }
    }

    /** Shows a form that stays open, with everything typed into it, until its button has done its work. */
    private AlertDialog showForm(AlertDialog.Builder form, String button, String failure, FormStep step, OpenForms.About... about) {
        AlertDialog dialog = form.setPositiveButton(button, null).create();
        // A tap beside a long form is a slip of the hand, and Back is one often enough to ask.
        dialog.setCanceledOnTouchOutside(false);
        dialog.show();
        final String opened = entered(dialog.getWindow().getDecorView());
        final OpenForms.Window window = new OpenForms.Window() {
            @Override public boolean isOpen() { return dialog.isShowing(); }
            @Override public boolean hasEntries() { return !entered(dialog.getWindow().getDecorView()).equals(opened); }
            @Override public void close() { dialog.dismiss(); }
        };
        openForms.opened(window, about);
        dialog.setOnCancelListener(cancelled -> {
            if (isFinishing() || entered(dialog.getWindow().getDecorView()).equals(opened)) return;
            dialog.show();
            follow(new AlertDialog.Builder(this).setTitle("Leave without your changes?").setMessage("What you entered here is not kept.")
                    .setNegativeButton("Keep editing", null).setPositiveButton("Leave", (question, which) -> dialog.dismiss()).show(), about);
        });
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            // Asked before the form closes: a model at work takes no other step, and what was entered would be gone.
            if (!dialog.isShowing() || java.util.Arrays.asList(about).contains(OpenForms.About.MODEL) && modelWaits()) return;
            openForms.works(window, true);
            try {
                step.run();
                dialog.dismiss();
            } catch (FormMistake mistake) {
                Fold.reveal(mistake.field);
                mistake.field.setError(mistake.getMessage());
                mistake.field.requestFocus();
            } catch (Exception | OutOfMemoryError error) {
                say.stays(failure + ": " + JobFailure.reason(error));
            } finally {
                openForms.works(window, false);
            }
        });
        return dialog;
    }

    /** For a dialog without boxes to fill in: it closes when what it shows, or what its buttons were made for, changes. */
    private AlertDialog follow(AlertDialog dialog, OpenForms.About... about) {
        openForms.opened(new OpenForms.Window() {
            @Override public boolean isOpen() { return dialog.isShowing(); }
            @Override public boolean hasEntries() { return false; }
            @Override public void close() { dialog.dismiss(); }
        }, about);
        return dialog;
    }

    /** Everything a person can change in a form, one after the other. */
    private static String entered(View view) {
        StringBuilder text = new StringBuilder();
        if (view instanceof EditText) text.append(((EditText) view).getText()).append('\n');
        else if (view instanceof Pick) text.append(((Pick) view).value()).append('\n');
        else if (view instanceof android.widget.CompoundButton) text.append(((android.widget.CompoundButton) view).isChecked()).append('\n');
        else if (view instanceof android.widget.AdapterView) text.append(((android.widget.AdapterView<?>) view).getSelectedItemPosition()).append('\n');
        else if (view instanceof android.view.ViewGroup) for (int index = 0; index < ((android.view.ViewGroup) view).getChildCount(); index++) text.append(entered(((android.view.ViewGroup) view).getChildAt(index)));
        return text.toString();
    }

    private static float typedNumber(EditText field, float min, float max) throws FormMistake {
        try { return FieldValues.number(field.getText().toString(), min, max); }
        catch (FieldValues.Mistake mistake) { throw new FormMistake(field, mistake.getMessage()); }
    }

    /** As above, and a box that still shows what it was opened with stands for the exact value. */
    private static float typedNumber(EditText field, String shown, float exact, float min, float max) throws FormMistake {
        try { return FieldValues.read(field.getText().toString(), shown, exact, min, max); }
        catch (FieldValues.Mistake mistake) { throw new FormMistake(field, mistake.getMessage()); }
    }

    private static int typedWhole(EditText field, int min, int max) throws FormMistake {
        try { return FieldValues.whole(field.getText().toString(), min, max); }
        catch (FieldValues.Mistake mistake) { throw new FormMistake(field, mistake.getMessage()); }
    }

    private static String typedText(EditText field, String what) throws FormMistake {
        String value = field.getText().toString().trim();
        if (value.length() == 0) throw new FormMistake(field, "Enter " + what);
        return value;
    }

    /** Runs a check that belongs to one box. */
    private static void check(EditText field, FormStep rule) throws Exception {
        try { rule.run(); }
        catch (IllegalArgumentException error) {
            String reason = JobFailure.reason(error);
            throw new FormMistake(field, reason.substring(0, 1).toUpperCase(Locale.US) + reason.substring(1));
        }
    }

    /** Dialog content of any length, also with large text or the keyboard up. */
    private ScrollView scrolling(View content) {
        ScrollView scroll = new ScrollView(this);
        scroll.addView(content);
        return scroll;
    }

    /** A row that is this high and grows with large text instead of cutting it off. */
    private LinearLayout.LayoutParams atLeast(View row, int width, int height) {
        return atLeast(row, width, height, 0f);
    }

    private LinearLayout.LayoutParams atLeast(View row, int width, int height, float weight) {
        row.setMinimumHeight(dp(height));
        return new LinearLayout.LayoutParams(width, -2, weight);
    }

    private EditText textField(String value, String hint) {
        EditText field = new EditText(dialogContext());
        field.setText(value);
        field.setHint(hint);
        field.setTextColor(look.ink);
        field.setHintTextColor(look.dim);
        field.setInputType(android.text.InputType.TYPE_CLASS_TEXT);
        return field;
    }

    /** Lets a field break its lines and take a new one; every other text field is one line, in which Enter goes on to the next field. */
    private static void severalLines(EditText field) {
        field.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE);
    }

    private TextView sectionLabel(String text) {
        TextView view = look.mark(text);
        view.setPadding(dp(4), dp(20), dp(4), 0);
        Look.heading(view);
        return view;
    }

    private EditText field(String value, String hint) { return field(value, hint, false); }
    private EditText field(String value, String hint, boolean signed) { EditText field = new EditText(dialogContext()); field.setText(value); field.setHint(hint); field.setTextColor(look.ink); field.setHintTextColor(look.dim); field.setInputType(android.text.InputType.TYPE_CLASS_NUMBER | android.text.InputType.TYPE_NUMBER_FLAG_DECIMAL | (signed ? android.text.InputType.TYPE_NUMBER_FLAG_SIGNED : 0)); return field; }
    private static String nativeSetting(Slicer.Config config, String key, String fallback) {
        if (config == null || key == null) return fallback;
        String value = config.nativeSettings.get(key);
        return value == null || value.trim().length() == 0 ? fallback : value;
    }
    /** Options are a label, the value, and other names for it. A value that is none of them stays a choice of its own. */
    private Pick choiceGroup(String[][] options, String selected) { return new Pick(this, look, options, selected); }

    private void addPick(LinearLayout page, String name, Pick pick) {
        TextView words = label(name, 12, look.dim);
        words.setPadding(dp(4), dp(10), dp(4), dp(4));
        words.setLabelFor(pick.labelled());
        page.addView(words, new LinearLayout.LayoutParams(-1, -2));
        page.addView(pick, new LinearLayout.LayoutParams(-1, -2));
    }

    private static String number(float value) { return String.format(Locale.US, "%.5f", value); }
    private static float clamp(float value, float min, float max) { return Math.max(min, Math.min(max, value)); }
    private static boolean finite(float value) { return !Float.isNaN(value) && !Float.isInfinite(value); }
    @Override public void onBackPressed() {
        if (importing) {
            cancelImportOnRequest();
            return;
        }
        if (repairingGeometry) {
            cancelGeometryRepair();
            return;
        }
        if (visualizing) {
            cancelVisualization();
            return;
        }
        if (modeling) {
            cancelModeling();
            return;
        }
        if (profileImporting) {
            cancelProfileImport();
            return;
        }
        // Minutes of work are never lost to the Back key: the app steps aside and the work goes on. The bar below the model stops it.
        if (projectTransferring || batchTransferring || batchSlicing || slicing || printerBusy) {
            moveTaskToBack(true);
            return;
        }
        if (packaging) {
            stopPackage();
            return;
        }
        if (slice != null && viewport.isToolpathOnly()) {
            viewport.setToolpathOnly(false);
            status.setText("Sliced  ·  model with paths");
            refreshActions();
            return;
        }
        if (slice != null) { putSliceAway(); return; }
        super.onBackPressed();
    }

    @Override protected void onPause() {
        onScreen = false;
        try {
            saveCurrentPlate();
        } catch (RuntimeException error) {
            // Leaving the app must always work; the plate stays as it was last saved.
            android.util.Log.w("Alloy", "The plate was not saved", error);
        }
        if (viewport != null) viewport.onHostPause();
        super.onPause();
    }

    /** With Alloy open the screen itself says how the slice went. */
    private void dropSliceNotice() {
        android.app.NotificationManager manager = (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager != null) manager.cancel(SliceJobService.RESULT_NOTIFICATION_ID);
    }

    @Override protected void onResume() {
        super.onResume();
        onScreen = true;
        dropSliceNotice();
        if (viewport != null) viewport.onHostResume();
        refreshPrinterUi();
        refreshSliceUi();
        refreshBatchSliceUi();
    }

    @Override protected void onDestroy() {
        dismissSliceProgressLoader();
        if (printerEventReceiver != null) {
            try { unregisterReceiver(printerEventReceiver); } catch (Exception ignored) { }
            printerEventReceiver = null;
        }
        if (sliceEventReceiver != null) {
            try { unregisterReceiver(sliceEventReceiver); } catch (Exception ignored) { }
            sliceEventReceiver = null;
        }
        if (batchSliceEventReceiver != null) {
            try { unregisterReceiver(batchSliceEventReceiver); } catch (Exception ignored) { }
            batchSliceEventReceiver = null;
        }
        // The plate that was opening is the one to open next time.
        if (plateChange != null) plateChange.arrived();
        cancelImport();
        cancelGeometryRepair();
        cancelVisualization();
        cancelModeling();
        activeCertificateInspectionId = certificateInspectionIds.incrementAndGet();
        if (activeCertificateInspection != null) activeCertificateInspection.cancel(true);
        activeProjectTransferId = projectTransferIds.incrementAndGet();
        if (activeProjectTransfer != null) activeProjectTransfer.cancel(true);
        activeBatchTransferId = batchTransferIds.incrementAndGet();
        if (activeBatchTransfer != null) activeBatchTransfer.cancel(true);
        if (activeDiscovery != null) {
            activeDiscovery.close();
            activeDiscovery = null;
        }
        if (activeBatchSnapshot != null && !BatchSliceJobService.ownsAnyJob()) activeBatchSnapshot.cancel(true);
        if (activeProfileImport != null) activeProfileImport.cancel(true);
        importExecutor.shutdownNow();
        sliceFiles.shutdownNow();
        mainHandler.removeCallbacksAndMessages(null);
        if (sliceJobs != null) sliceJobs.close();
        if (batchSliceJobs != null) batchSliceJobs.close();
        if (printerTransport != null) printerTransport.close();
        super.onDestroy();
    }
}
