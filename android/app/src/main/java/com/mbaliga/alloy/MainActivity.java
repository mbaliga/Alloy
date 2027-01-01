package com.mbaliga.alloy;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.content.ActivityNotFoundException;
import android.content.res.ColorStateList;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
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
import android.widget.Toast;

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
    private static final String IMPORTED_PROFILE_FILE = "profiles/imported-bambu.json";
    private static final String BUNDLED_PROFILE_PRINTER_ID = "bundled_profile_printer_id";
    private static final String BUNDLED_PROFILE_ID = "bundled_profile_id";
    private static final String OPENING_SLICE = "Slice  ·  opening the result…";
    private static final String STATE_INCOMING_MODELS = "incoming_models";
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
    private static final int BG = Color.rgb(246, 245, 241);
    private static final int SURFACE = Color.WHITE;
    private static final int PANEL = Color.rgb(237, 234, 227);
    private static final int TEXT = Color.rgb(30, 29, 27);
    private static final int MUTED = Color.rgb(112, 108, 101);
    private static final int INK = Color.rgb(66, 61, 54);
    private static final int GOLD = Color.rgb(146, 103, 48);
    private static final int GREEN = Color.rgb(43, 125, 92);
    private static final int AMBER = Color.rgb(143, 82, 0);
    private static final int RED = Color.rgb(181, 69, 54);
    private static final String[] STUDIO_FINISHES = {
            "Natural PLA", "Matte black", "Arctic white", "Safety orange", "Metallic"
    };

    private LinearLayout root, actions, layerInspector, topRows, lowerColumn, rows;
    private RowsView rowsView;
    private FrameLayout workspace;
    private View headerView, inventoryView;
    private ScreenLayout screenLayout;
    private ArcNavigationBar arcNavigation;
    private SeekBar layerSeek;
    private TextView layerInspectorLabel;
    private TextView status, details, modelMeta, inventorySummary, inventoryStatusDot;
    private TextView printerMarkerValue, materialMarkerValue, qualityMarkerValue, qualityMarkerBadge, supportsMarkerValue, plateMarkerValue, plateMarkerBadge;
    private View printerMarker, materialMarker, qualityMarker, supportsMarker, plateMarker;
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
        Window window = getWindow();
        window.setStatusBarColor(BG);
        window.setNavigationBarColor(BG);
        window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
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
                Toast.makeText(this, "Notifications are off; job progress remains available inside Alloy", Toast.LENGTH_LONG).show();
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
        Toast.makeText(this, "Finish the current operation before opening another model", Toast.LENGTH_SHORT).show();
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
            status.setText("Batch  ·  " + (progress < 0 ? "working" : progress + "%")
                    + "  ·  " + (phase == null || phase.length() == 0 ? "processing" : phase));
        } else if (state == BatchSliceJobStore.State.COMPLETED) {
            activeBatchSliceJobId = null;
            batchSlicing = false;
            status.setText("Batch  ·  validating plate results…");
            refreshActions();
            restoreForegroundBatchAsync(true);
            return;
        } else if (state == BatchSliceJobStore.State.CANCELLED) {
            activeBatchSliceJobId = null;
            batchSlicing = false;
            status.setText(model == null ? "Import a model to begin" : "Prepare  ·  batch slice cancelled");
        } else if (state == BatchSliceJobStore.State.RECOVERY_REQUIRED) {
            activeBatchSliceJobId = null;
            batchSlicing = false;
            status.setText(model == null ? "Import a model to begin" : "Prepare  ·  previous batch needs review");
        } else if (state == BatchSliceJobStore.State.FAILED) {
            activeBatchSliceJobId = null;
            batchSlicing = false;
            status.setText(model == null ? "Import a model to begin" : JobNotice.onScreen(detail, true));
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
            status.setText("Batch  ·  " + (job.progress > 0 ? job.progress + "%  ·  " : "") + job.phase);
        } else if (job.state == BatchSliceJobStore.State.COMPLETED && model != null && lastBatch == null) {
            restoreForegroundBatchAsync(false);
        } else if (job.state == BatchSliceJobStore.State.FAILED && !batchSlicing && model != null && slice == null) {
            status.setText(JobNotice.onScreen(job.detail, true));
        } else if (job.state == BatchSliceJobStore.State.RECOVERY_REQUIRED && !batchSlicing) {
            status.setText(model == null ? "Import a model to begin" : "Prepare  ·  previous batch needs review");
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
                    throw new IOException("The completed batch belongs to a different project or recipe");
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
                    status.setText("Inspect  ·  " + restored.plates.size() + " plates ready");
                    details.setText(String.format(Locale.US, "%d plates  ·  %d layers  ·  %.0f mm filament  ·  %s",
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
                    status.setText("Prepare  ·  completed batch needs review");
                    refreshActions();
                    Toast.makeText(this, "Batch result could not be revalidated: " + JobFailure.reason(error), Toast.LENGTH_LONG).show();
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
            status.setText(model == null ? "Import a model to begin" : OPENING_SLICE);
            openFinishedSlice(true, true);
        } else if (state == SliceJobStore.State.CANCELLED) {
            activeSliceJobId = null;
            slicing = false;
            dismissSliceProgressLoader();
            status.setText(model == null ? "Import a model to begin" : "Prepare  ·  slice cancelled");
        } else if (state == SliceJobStore.State.RECOVERY_REQUIRED) {
            activeSliceJobId = null;
            slicing = false;
            dismissSliceProgressLoader();
            status.setText(model == null ? "Import a model to begin" : "Prepare  ·  previous slice needs review");
        } else if (state == SliceJobStore.State.FAILED) {
            activeSliceJobId = null;
            slicing = false;
            dismissSliceProgressLoader();
            status.setText(model == null ? "Import a model to begin" : JobNotice.onScreen(detail, false));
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
            page.setBackgroundColor(Color.rgb(5, 8, 8));
            sliceProgressLoader = new FilamentSweepLoader(this);
            page.addView(sliceProgressLoader, new FrameLayout.LayoutParams(-1, -1));
            TextView cancel = label("Cancel slice", 14, Color.rgb(184, 188, 184));
            cancel.setGravity(Gravity.CENTER);
            cancel.setPadding(dp(18), dp(12), dp(18), dp(12));
            cancel.setContentDescription("Cancel slicing");
            cancel.setOnClickListener(v -> cancelSlice());
            FrameLayout.LayoutParams cancelLp = new FrameLayout.LayoutParams(-2, -2,
                    Gravity.TOP | Gravity.CENTER_HORIZONTAL);
            cancelLp.topMargin = dp(24);
            page.addView(cancel, cancelLp);
            clearOfBars(page, false);
            sliceProgressDialog.setContentView(page);
            Window dialogWindow = sliceProgressDialog.getWindow();
            if (dialogWindow != null) {
                dialogWindow.setBackgroundDrawable(new ColorDrawable(Color.rgb(5, 8, 8)));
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
            status.setText("Prepare  ·  slice result needs review");
            refreshActions();
            Toast.makeText(this, "Slice completed but its local result could not be revalidated", Toast.LENGTH_LONG).show();
            return;
        }
        if (!shownSlice.arrived(ticket)) return;
        slice = found.slice;
        stagedArtifact = found.artifact;
        viewport.setResult(slice);
        modelMeta.setText(viewportDisplayName(model.displayName) + "\n" + profileShortLabel());
        status.setText("Inspect  ·  " + slice.layers.size() + " layers");
        details.setText(String.format(Locale.US, resultMark(slice) + "%.0f mm filament  ·  %s  ·  %d warning(s)", slice.filamentMm,
                slice.printTimeSeconds < 0f ? "time pending" : formatDuration(slice.printTimeSeconds), slice.warnings));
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
            status.setText("Printer  ·  " + progress + "%  ·  " + (phase == null ? "Uploading artifact" : phase));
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
                Toast.makeText(this, detail, Toast.LENGTH_LONG).show();
        } else if (state == PrinterTransport.State.RECOVERY_REQUIRED) {
            printActive = false;
            printerBusy = false;
            activePrinterTarget = null;
            activePrinterJobId = null;
            recoverUploadedArtifact(current);
            status.setText("Printer  ·  recovery review required");
        } else if (state == PrinterTransport.State.FAILED || state == PrinterTransport.State.COMPLETED
                || state == PrinterTransport.State.CANCELLED) {
            printActive = false;
            printerBusy = false;
            activePrinterTarget = null;
            activePrinterJobId = null;
            if (state == PrinterTransport.State.COMPLETED) updateInventorySummary();
            status.setText("Printer  ·  " + JobNotice.printer(state));
            if (state == PrinterTransport.State.FAILED && detail != null && detail.length() > 0)
                Toast.makeText(this, "Printer job failed: " + detail, Toast.LENGTH_LONG).show();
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
    private static void clearOfBars(View page, boolean keyboard) {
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
        root.setBackgroundColor(BG);
        root.setPadding(dp(18), dp(12), dp(18), 0);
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

        headerView = buildHeader();

        status = label("Import a model to begin", 13, MUTED);
        status.setGravity(Gravity.CENTER_VERTICAL);
        status.setPadding(dp(14), dp(4), dp(14), dp(4));
        status.setBackground(round(Color.rgb(239, 236, 230), Color.rgb(222, 216, 206), 1, 14));

        workspace = new FrameLayout(this);
        workspace.setBackground(round(SURFACE, Color.rgb(226, 222, 213), 2, 28));
        workspace.setClipToOutline(true);
        viewport = new ViewportView(this);
        viewport.setPartSelectionListener(part -> {
            if (model == null || model.parts == null || part < 0 || part >= model.parts.length) return;
            if (!modelUris.isEmpty()) projectStore.saveSelectedPart(part);
            saveCurrentPlate();
            status.setText("Prepare  ·  focused on " + model.parts[part].name);
        });
        workspace.addView(viewport, new FrameLayout.LayoutParams(-1, -1));

        modelMeta = label("NEW PROJECT\n" + profileShortLabel(), 10, MUTED);
        modelMeta.setLetterSpacing(0.12f);
        modelMeta.setLineSpacing(2, 1.0f);
        final float letters = getResources().getConfiguration().fontScale;
        modelMeta.setMaxLines(letters > 1.5f ? 2 : 3);
        modelMeta.setEllipsize(android.text.TextUtils.TruncateAt.END);
        int cardWidth = dp(Math.min(Math.round(132 * Math.min(1.5f, letters)), getResources().getConfiguration().screenWidthDp - 178));
        FrameLayout.LayoutParams metaLp = new FrameLayout.LayoutParams(cardWidth, -2, Gravity.TOP | Gravity.START);
        metaLp.setMargins(dp(16), dp(16), 0, 0);
        modelMeta.setPadding(dp(12), dp(9), dp(12), dp(9));
        modelMeta.setBackground(round(Color.argb(236, 255, 255, 255), Color.rgb(226, 222, 213), 1, 14));
        modelMeta.setElevation(dp(2));
        workspace.addView(modelMeta, metaLp);

        TextView fit = control("⊙", "Fit model", v -> { viewport.fitModel(); Toast.makeText(this, "Model fitted to the build plate", Toast.LENGTH_SHORT).show(); });
        FrameLayout.LayoutParams fitLp = new FrameLayout.LayoutParams(dp(TOUCH), dp(TOUCH), Gravity.TOP | Gravity.END);
        fitLp.setMargins(0, dp(16), dp(16), 0);
        workspace.addView(fit, fitLp);

        TextView orbit = control("↻", "Reset view", v -> { viewport.resetView(); Toast.makeText(this, "View reset", Toast.LENGTH_SHORT).show(); });
        FrameLayout.LayoutParams orbitLp = new FrameLayout.LayoutParams(dp(TOUCH), dp(TOUCH), Gravity.TOP | Gravity.END);
        orbitLp.setMargins(0, dp(70), dp(16), 0);
        workspace.addView(orbit, orbitLp);

        // One above the other, and side by side where the row of pills needs the height.
        workspace.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            // Sideways the stage is only a part of the screen, and the card ends before the buttons there.
            int card = Math.min(cardWidth, right - left - dp(16 + 8 + TOUCH + 16));
            if (card > 0 && card != metaLp.width) {
                metaLp.width = card;
                view.post(modelMeta::requestLayout);
            }
            boolean low = bottom - top < dp(130 + Math.max(59, Math.round(26 + 25 * letters)));
            if (low == (orbitLp.topMargin == dp(16))) return;
            orbitLp.setMargins(0, dp(low ? 16 : 70), dp(low ? 70 : 16), 0);
            view.post(orbit::requestLayout);
        });

        // Keep the subject unobstructed: these pills stand around the model, clear of the name card on the left and of the fit and reset
        // controls on the right. Plate and quality sit in the lane between those two, which is not the middle of the stage.
        View plate = marker(Integer.toString(activePlateIndex + 1), "Plate", currentPlateLabel(), v -> showPlates(), Gravity.TOP | Gravity.CENTER_HORIZONTAL, 0, dp(16));
        View quality = marker(String.format(Locale.US, "%.2f", config.layerHeight), "Quality", "Layer height", v -> showRecipe(), Gravity.TOP | Gravity.CENTER_HORIZONTAL, 0, dp(70));
        ((FrameLayout.LayoutParams) plate.getLayoutParams()).leftMargin = dp(42);
        ((FrameLayout.LayoutParams) quality.getLayoutParams()).leftMargin = dp(42);
        new StagePills(this, workspace, new View[]{modelMeta, fit, orbit},
                marker("▣", "Printer", profilePrinterLabel(), v -> showPrinterStatus(), Gravity.TOP | Gravity.START, dp(16), dp(150)),
                marker("M", "Material", profileMaterialLabel(), v -> showRecipe(), Gravity.TOP | Gravity.END, dp(16), dp(150)),
                quality,
                marker("⌁", "Supports", config.supports ? "Auto supports" : "Off", v -> showRecipe(), Gravity.BOTTOM | Gravity.END, dp(22), dp(22)),
                marker("↗", "Arrange", "Scale / tilt / pack", v -> showPrepare(), Gravity.BOTTOM | Gravity.START, dp(22), dp(22)),
                plate);

        inventoryView = buildInventoryStrip();

        details = label(emptyPlateDetails(), 12, MUTED);
        details.setGravity(Gravity.CENTER_VERTICAL);
        details.setPadding(dp(14), dp(4), dp(14), dp(4));
        details.setMinimumHeight(dp(42));
        details.setBackground(round(Color.rgb(239, 236, 230), Color.rgb(222, 216, 206), 1, 14));
        details.setOnClickListener(v -> showParts());

        // Dynamic task actions stay in this off-screen source of truth. The
        // upper curve triggers one contextual next step; the lower "more"
        // destination exposes the remaining routes. This avoids turning the
        // contextual bar into an unstructured list of every action.
        actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        arcNavigation = new ArcNavigationBar(this);
        arcNavigation.setListener(new ArcNavigationBar.Listener() {
            @Override public void onContext() { openArcContext(); }
            @Override public void onSearch() { showModelLibrary(); }
            @Override public void onAlerts() { showPrinterReadiness(); }
            @Override public void onHome() {
                if (viewport != null) viewport.resetView();
                status.setText(model == null ? "Start  ·  choose a model" : "Prepare  ·  " + model.displayName);
            }
            @Override public void onLibrary() { showModelLibrary(); }
            @Override public void onPrepare() { showPrepare(); }
            @Override public void onHistory() { showModelHistory(); }
            @Override public void onMore() { showMoreActions(); }
        });

        layerInspector = new LinearLayout(this);
        layerInspector.setOrientation(LinearLayout.VERTICAL);
        layerInspector.setPadding(dp(12), dp(2), dp(12), 0);
        layerInspector.setBackground(round(Color.rgb(239, 236, 230), Color.rgb(222, 216, 206), 1, 14));
        layerInspectorLabel = label("LAYER INSPECTION", 10, MUTED);
        layerInspector.addView(layerInspectorLabel, atLeast(layerInspectorLabel, -1, 22));
        layerSeek = new SeekBar(this);
        layerSeek.setContentDescription("Toolpath layer scrubber");
        layerSeek.setMax(0);
        layerSeek.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                if (!fromUser || slice == null || slice.layers == null || slice.layers.isEmpty()) return;
                viewport.setSelectedLayer(progress);
                layerInspectorLabel.setText(resultMark(slice) + ViewWords.layer(slice, progress));
                status.setText("Inspect  ·  " + ViewWords.layer(slice, progress));
            }
            @Override public void onStartTrackingTouch(SeekBar seekBar) { }
            @Override public void onStopTrackingTouch(SeekBar seekBar) { }
        });
        layerInspector.addView(layerSeek, new LinearLayout.LayoutParams(-1, dp(TOUCH)));
        layerInspector.setMinimumHeight(dp(74));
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
        lowerColumn.addView(arcNavigation, new LinearLayout.LayoutParams(-1, dp(116)));
        root.addView(topRows, new LinearLayout.LayoutParams(-1, -2));
        root.addView(workspace);
        root.addView(lowerColumn);
        android.content.res.Configuration screen = getResources().getConfiguration();
        arrangeScreen(ScreenLayout.of(screen.screenWidthDp - 36, screen.screenHeightDp - 12, 0));
        setContentView(root);
        root.requestApplyInsets();
        updateRecipeMarkers();
        refreshActions();
    }

    /** Puts the rows under the 3D view or beside it. */
    private void arrangeScreen(ScreenLayout next) {
        if (isFinishing() || next.same(screenLayout)) return;
        screenLayout = next;
        topRows.removeAllViews();
        rows.removeAllViews();
        LinearLayout upper = next.beside ? rows : topRows;
        upper.addView(headerView, atLeast(headerView, -1, 86));
        (next.tight ? rows : upper).addView(status, atLeast(status, -1, 42));
        LinearLayout.LayoutParams inspectorLp = new LinearLayout.LayoutParams(-1, -2);
        inspectorLp.topMargin = dp(next.beside ? 8 : 0);
        inspectorLp.bottomMargin = dp(8);
        // Beside the view the scrubber comes first, where it needs no scrolling.
        if (next.beside) rows.addView(layerInspector, inspectorLp);
        rows.addView(inventoryView, atLeast(inventoryView, -1, 76));
        LinearLayout.LayoutParams detailsLp = new LinearLayout.LayoutParams(-1, -2);
        detailsLp.bottomMargin = dp(8);
        rows.addView(details, detailsLp);
        if (!next.beside) rows.addView(layerInspector, inspectorLp);

        root.setOrientation(next.beside ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        topRows.setVisibility(next.beside ? View.GONE : View.VISIBLE);
        LinearLayout.LayoutParams workspaceLp = next.beside
                ? new LinearLayout.LayoutParams(0, -1, 1) : new LinearLayout.LayoutParams(-1, 0, 1);
        workspaceLp.topMargin = dp(next.beside ? 0 : 10);
        workspaceLp.bottomMargin = dp(10);
        workspaceLp.rightMargin = dp(next.beside ? 12 : 0);
        workspace.setLayoutParams(workspaceLp);
        lowerColumn.setLayoutParams(next.beside
                ? new LinearLayout.LayoutParams(dp(next.columnWidth), -1) : new LinearLayout.LayoutParams(-1, -2));
        rowsView.setLayoutParams(next.beside
                ? new LinearLayout.LayoutParams(-1, 0, 1) : new LinearLayout.LayoutParams(-1, -2));
        rowsView.maxHeight = next.beside ? Integer.MAX_VALUE : dp(next.rowsHeight);
        rowsView.requestLayout();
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

    /** A distraction-free presentation surface for the model and toolpath. */
    private void showImmersiveView() {
        if (model == null) {
            Toast.makeText(this, "Import or create a model before opening the 3D view", Toast.LENGTH_SHORT).show();
            return;
        }
        final Dialog dialog = new Dialog(this);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setBackgroundColor(Color.WHITE);
        page.setPadding(0, 0, 0, 0);

        FrameLayout stage = new FrameLayout(this);
        stage.setBackgroundColor(Color.WHITE);
        stage.setClipToOutline(false);
        ViewportView scene = new ViewportView(this);
        // Immersive study keeps the selected model as the hero, matching the
        // supplied configurator reference. The main workspace retains the
        // contextual printer envelope; this view is for inspecting the part.
        scene.setPresentationMode(false);
        scene.setCleanPresentation(true);
        // The file counts from a corner of this printer's plate, so paths land on the model only on a plate of the same size.
        scene.setBuildVolume(config.bedX, config.bedY, config.bedZ);
        scene.setModel(model);
        scene.setResult(slice);
        scene.setSelectedPart(viewport == null ? -1 : viewport.getSelectedPart());
        stage.addView(scene, new FrameLayout.LayoutParams(-1, -1));

        TextView title = label(presentationTitle(model.displayName) + "\n"
                + profileMaterialLabel() + "  ·  " + currentPlateLabel(), 13, TEXT);
        title.setTypeface(null, android.graphics.Typeface.BOLD);
        title.setLineSpacing(3, 1.0f);
        // Keep the plate badge in its own visual lane on narrow phones; the
        // supplied configurator reference has generous desktop whitespace,
        // while Android presentation surfaces can be only 360dp wide.
        android.content.res.Configuration screen = getResources().getConfiguration();
        title.setMaxWidth(Math.min(dp(Math.round(185 * screen.fontScale)), dp(screen.screenWidthDp - 84)));
        title.setMaxLines(2);
        title.setEllipsize(android.text.TextUtils.TruncateAt.END);
        title.setPadding(dp(16), dp(12), dp(16), dp(12));
        title.setBackground(round(Color.argb(248, 255, 255, 255), Color.rgb(231, 228, 221), 1, 18));
        FrameLayout.LayoutParams titleLp = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.START);
        titleLp.setMargins(dp(14), dp(14), 0, 0);
        stage.addView(title, titleLp);

        ImageView logo = alloyLogo();
        FrameLayout.LayoutParams logoLp = new FrameLayout.LayoutParams(dp(42), dp(42), Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        logoLp.topMargin = dp(14);
        stage.addView(logo, logoLp);

        TextView close = control("×", "Close immersive 3D view", v -> dialog.dismiss());
        FrameLayout.LayoutParams closeLp = new FrameLayout.LayoutParams(dp(TOUCH), dp(TOUCH), Gravity.TOP | Gravity.END);
        closeLp.setMargins(0, dp(14), dp(14), 0);
        stage.addView(close, closeLp);
        TextView fit = control("⊙", "Fit model in immersive view", v -> scene.fitModel());
        FrameLayout.LayoutParams fitLp = new FrameLayout.LayoutParams(dp(TOUCH), dp(TOUCH), Gravity.TOP | Gravity.END);
        fitLp.setMargins(0, dp(68), dp(14), 0);
        stage.addView(fit, fitLp);
        View[] looks = addPresentationAppearanceControls(stage, scene, dp(122));

        TextView hint = label("DRAG TO ORBIT  ·  PINCH TO ZOOM  ·  TAP A PART TO FOCUS", 10, MUTED);
        hint.setGravity(Gravity.CENTER);
        hint.setLetterSpacing(0.08f);
        FrameLayout.LayoutParams hintLp = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        hintLp.bottomMargin = dp(12);
        stage.addView(hint, hintLp);

        // These are deliberately lightweight callouts: the model remains the
        // hero while the same product vocabulary as the supplied reference
        // identifies the print context around it.
        // The reference has a desktop-sized centered badge. On a phone, drop
        // it into the open upper stage so it never competes with the title.
        View[] names = {
                sceneTag("01", "PLATE", currentPlateLabel(), Gravity.TOP | Gravity.CENTER_HORIZONTAL, 0, dp(88)),
        // Give each callout a dedicated visual lane. Center-vertical
        // placement looks balanced on a desktop canvas, but on a tall phone
        // it puts pills over the hero mesh or the appearance controls and
        // makes the study feel like an early debug overlay.
                sceneTag("M", "MATERIAL", profileMaterialLabel(), Gravity.TOP | Gravity.START, dp(16), dp(136)),
                sceneTag("⌁", "SUPPORTS", config.supports ? "AUTO" : "OFF", Gravity.BOTTOM | Gravity.END, dp(16), dp(154)),
                sceneTag("▣", "PRINTER", profilePrinterLabel().toUpperCase(Locale.US), Gravity.BOTTOM | Gravity.START, dp(22), dp(62))
        };
        for (View name : names) stage.addView(name);
        StagePills.keepClear(stage, new View[]{close, fit, looks[0], looks[1], title}, new View[]{logo}, names[0], names[1], names[2], names[3], hint);
        page.addView(stage, new LinearLayout.LayoutParams(-1, 0, 1));

        LinearLayout footer = new LinearLayout(this);
        footer.setOrientation(LinearLayout.VERTICAL);
        footer.setPadding(dp(14), dp(4), dp(14), dp(12));
        footer.setBackgroundColor(Color.WHITE);
        TextView meta = label(currentPlateLabel() + "  ·  " + profileShortLabel(), 11, MUTED);
        meta.setGravity(Gravity.CENTER_VERTICAL);
        meta.setSingleLine(true);
        meta.setEllipsize(android.text.TextUtils.TruncateAt.END);
        footer.addView(meta, atLeast(meta, -1, 26));
        // The ways to look at the model scroll beside "Done", which always stays in reach.
        LinearLayout buttons = new LinearLayout(this);
        buttons.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout views = new LinearLayout(this);
        HorizontalScrollView viewsScroll = new HorizontalScrollView(this);
        viewsScroll.setHorizontalScrollBarEnabled(false);
        viewsScroll.addView(views, new HorizontalScrollView.LayoutParams(-2, -2));
        buttons.addView(viewsScroll, new LinearLayout.LayoutParams(0, -2, 1));
        Button study = dialogButton("A1 study", v -> {
            dialog.dismiss();
            showPrinterStudy();
        });
        study.setContentDescription("Open A1 Mini visual study");
        views.addView(study, atLeast(study, -2, 50));
        if (slice != null) {
            Button path = dialogButton("Path view", null);
            path.setOnClickListener(v -> {
                scene.setToolpathOnly(!scene.isToolpathOnly());
                path.setText(scene.isToolpathOnly() ? "Model view" : "Path view");
            });
            views.addView(path, atLeast(path, -2, 50));
        }
        if (model.parts != null && model.parts.length > 1) {
            Button assembly = dialogButton("Explode", null);
            assembly.setContentDescription("Toggle exploded assembly view");
            assembly.setOnClickListener(v -> {
                boolean exploded = !scene.isExplodedPresentation();
                scene.setExplodedPresentation(exploded);
                assembly.setText(exploded ? "Assemble" : "Explode");
                Toast.makeText(this, exploded ? "Exploded inspection view" : "Assembled inspection view", Toast.LENGTH_SHORT).show();
            });
            views.addView(assembly, atLeast(assembly, -2, 50));
        }
        Button framing = dialogButton("Machine view", null);
        framing.setOnClickListener(v -> {
            boolean machine = framing.getText().toString().equals("Machine view");
            scene.setPresentationMode(machine);
            scene.setCleanPresentation(!machine);
            framing.setText(machine ? "Hero view" : "Machine view");
        });
        views.addView(framing, atLeast(framing, -2, 50));
        Button done = dialogButton("Done", v -> dialog.dismiss());
        done.setTextSize(13);
        done.setTypeface(null, android.graphics.Typeface.BOLD);
        LinearLayout.LayoutParams doneLp = new LinearLayout.LayoutParams(-2, -2);
        doneLp.leftMargin = dp(8);
        buttons.addView(done, doneLp);
        footer.addView(buttons, new LinearLayout.LayoutParams(-1, -2));
        page.addView(footer, new LinearLayout.LayoutParams(-1, -2));

        dialog.setContentView(page);
        dialog.setOnDismissListener(ignored -> scene.onHostPause());
        dialog.show();
        Window window = dialog.getWindow();
        if (window != null) {
            window.setBackgroundDrawableResource(android.R.color.transparent);
            window.setLayout(-1, -1);
            enterPresentationMode(window);
        }
    }

    private Button dialogButton(String text, View.OnClickListener listener) {
        Button button = new Button(this);
        button.setText(text);
        button.setTextSize(12);
        button.setTextColor(TEXT);
        button.setAllCaps(false);
        button.setStateListAnimator(null);
        button.setMinHeight(dp(48));
        button.setPadding(dp(14), dp(6), dp(14), dp(6));
        button.setBackground(round(SURFACE, Color.rgb(226, 222, 213), 1, 18));
        button.setOnClickListener(listener);
        return button;
    }

    /** Remove platform chrome while a presentation study is on screen. */
    private void enterPresentationMode(Window window) {
        if (window == null) return;
        // Dialog windows can briefly inherit the host activity's system-bar
        // policy during a cold launch. The study is a full-bleed product
        // surface, so make fullscreen an explicit window property as well as
        // an insets request; otherwise status/navigation chrome can appear
        // over marketing captures and change the composition.
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_FULLSCREEN);
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            android.view.WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.systemBars());
                controller.setSystemBarsBehavior(
                        android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            window.getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
    }

    /**
     * Presentation controls are intentionally inside the 3D stage so the
     * visual treatment is discoverable. They only change renderer uniforms;
     * geometry, recipes, slices and printer commands remain untouched.
     */
    private View[] addPresentationAppearanceControls(FrameLayout stage, ViewportView scene, int topMargin) {
        Button finish = dialogButton(STUDIO_FINISHES[scene.getFinishMode()], null);
        finish.setTextSize(10);
        finish.setMinWidth(dp(112));
        finish.setContentDescription("Cycle studio finish");
        finish.setOnClickListener(v -> {
            int next = (scene.getFinishMode() + 1) % STUDIO_FINISHES.length;
            scene.setFinishMode(next);
            finish.setText(STUDIO_FINISHES[next]);
            Toast.makeText(this, "Studio finish · " + STUDIO_FINISHES[next], Toast.LENGTH_SHORT).show();
        });
        FrameLayout.LayoutParams finishLp = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.END);
        finishLp.setMargins(0, topMargin, dp(14), 0);
        stage.addView(finish, finishLp);

        Button theme = dialogButton("Light stage", null);
        theme.setTextSize(10);
        theme.setMinWidth(dp(112));
        theme.setContentDescription("Toggle studio stage theme");
        theme.setOnClickListener(v -> {
            boolean dark = !scene.isNightStage();
            scene.setNightStage(dark);
            theme.setText(dark ? "Dark stage" : "Light stage");
            Toast.makeText(this, dark ? "Dark studio stage" : "Light studio stage", Toast.LENGTH_SHORT).show();
        });
        FrameLayout.LayoutParams themeLp = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.END);
        themeLp.setMargins(0, topMargin + dp(52), dp(14), 0);
        stage.addView(theme, themeLp);
        // Under the round buttons on a tall stage, beside them on a low one.
        if (topMargin > dp(100)) stage.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            boolean low = bottom - top < topMargin + dp(170);
            int start = low ? dp(14) : topMargin, side = low ? dp(14 + TOUCH + 8) : dp(14);
            if (finishLp.topMargin == start) return;
            finishLp.setMargins(0, start, side, 0);
            themeLp.setMargins(0, start + dp(52), side, 0);
            view.post(() -> { finish.requestLayout(); theme.requestLayout(); });
        });
        return new View[]{finish, theme};
    }

    private View sceneTag(String glyph, String eyebrow, String value, int gravity,
                          int horizontalMargin, int verticalMargin) {
        LinearLayout tag = new LinearLayout(this);
        tag.setOrientation(LinearLayout.HORIZONTAL);
        tag.setGravity(Gravity.CENTER_VERTICAL);
        tag.setPadding(dp(6), dp(5), dp(12), dp(5));
        tag.setBackground(round(Color.argb(246, 255, 255, 255), Color.rgb(226, 222, 213), 1, 22));
        tag.setElevation(dp(4));
        TextView icon = label(glyph, glyph.length() > 2 ? 10 : 13, INK);
        icon.setGravity(Gravity.CENTER);
        icon.setTypeface(null, android.graphics.Typeface.BOLD);
        icon.setBackground(round(Color.rgb(247, 244, 237), Color.rgb(191, 184, 171), 1, 17));
        tag.addView(icon, new LinearLayout.LayoutParams(dp(32), dp(32)));
        LinearLayout copy = new LinearLayout(this);
        copy.setOrientation(LinearLayout.VERTICAL);
        copy.setPadding(dp(7), 0, 0, 0);
        TextView small = label(eyebrow, 10, MUTED);
        small.setLetterSpacing(0.08f);
        TextView main = label(value, 11, TEXT);
        main.setTypeface(null, android.graphics.Typeface.BOLD);
        copy.addView(small);
        copy.addView(main);
        tag.addView(copy);
        tag.setLayoutParams(StagePills.place(gravity, horizontalMargin, verticalMargin));
        return tag;
    }

    /** A quieter configurator pill for the standalone machine marketing study. */
    private View compactSceneTag(String glyph, String eyebrow, String value, int gravity,
                                 int horizontalMargin, int verticalMargin) {
        LinearLayout tag = new LinearLayout(this);
        tag.setOrientation(LinearLayout.HORIZONTAL);
        tag.setGravity(Gravity.CENTER_VERTICAL);
        tag.setPadding(dp(3), dp(2), dp(7), dp(2));
        tag.setBackground(round(Color.argb(238, 255, 255, 255), Color.rgb(226, 222, 213), 1, 18));
        tag.setElevation(dp(3));
        tag.setMinimumHeight(dp(40));
        TextView icon = label(glyph, 10, INK);
        icon.setGravity(Gravity.CENTER);
        icon.setTypeface(null, android.graphics.Typeface.BOLD);
        icon.setBackground(round(Color.rgb(247, 244, 237), Color.rgb(191, 184, 171), 1, 12));
        tag.addView(icon, new LinearLayout.LayoutParams(dp(28), dp(28)));
        LinearLayout copy = new LinearLayout(this);
        copy.setOrientation(LinearLayout.VERTICAL);
        copy.setPadding(dp(6), 0, 0, 0);
        TextView small = label(eyebrow, 10, MUTED);
        small.setLetterSpacing(0.07f);
        TextView main = label(value, 10, TEXT);
        main.setTypeface(null, android.graphics.Typeface.BOLD);
        copy.addView(small);
        copy.addView(main);
        tag.addView(copy);
        tag.setLayoutParams(StagePills.place(gravity, horizontalMargin, verticalMargin));
        return tag;
    }

    private View buildHeader() {
        FrameLayout header = new FrameLayout(this);
        // The bundled profile is source-backed, but physical-print promotion
        // remains a separate gate until the native/runtime and real-printer
        // acceptance evidence is complete. Avoid presenting that intentional
        // fail-closed state as if the profile were malformed or untrusted.
        String profileState = profile != null && profile.verified ? "PROFILE VERIFIED" : "PROFILE REVIEW REQUIRED";
        TextView context = label("WORKSHOP\nPHONE-FIRST  ·  " + profileState, 10, MUTED);
        context.setLetterSpacing(0.11f);
        context.setLineSpacing(2, 1.0f);
        // Keep the contextual copy below the centered wordmark on narrow
        // phones; a long profile state must never render underneath the logo.
        FrameLayout.LayoutParams contextLp = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.START);
        contextLp.leftMargin = dp(8);
        contextLp.topMargin = dp(50);
        header.addView(context, contextLp);
        context.setContentDescription("Open Learn: beginner guide, materials and troubleshooting");
        context.setOnClickListener(v -> showLearnHub());
        context.setGravity(Gravity.BOTTOM);
        context.setMinHeight(dp(36));

        // The real mark owns the visual centre of the header. It is clipped
        // to a circle, rather than being scaled down inside one, so the black
        // field and luminous lettering retain the intended icon treatment.
        ImageView logo = alloyLogo();
        FrameLayout.LayoutParams logoLp = new FrameLayout.LayoutParams(dp(42), dp(42), Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        logoLp.topMargin = 0;
        header.addView(logo, logoLp);

        LinearLayout leftControls = new LinearLayout(this);
        leftControls.setGravity(Gravity.CENTER_VERTICAL);
        TextView printerStudy = control("3D", "Open model 3D study", v -> {
            if (model == null) showModelLibrary();
            else showImmersiveView();
        });
        TextView machineStudy = control("A1", "Open A1 Mini 3D study", v -> showPrinterStudy());
        leftControls.addView(printerStudy, new LinearLayout.LayoutParams(dp(TOUCH), dp(TOUCH)));
        LinearLayout.LayoutParams machineStudyLp = new LinearLayout.LayoutParams(dp(TOUCH), dp(TOUCH));
        machineStudyLp.leftMargin = dp(6);
        leftControls.addView(machineStudy, machineStudyLp);
        FrameLayout.LayoutParams leftControlsLp = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.START);
        leftControlsLp.leftMargin = dp(2);
        header.addView(leftControls, leftControlsLp);

        LinearLayout rightControls = new LinearLayout(this);
        rightControls.setGravity(Gravity.CENTER_VERTICAL);
        TextView inventory = control("▦", "Workshop inventory", v -> showInventory());
        TextView menu = control("·", "Project menu", v -> showProjectMenu());
        LinearLayout.LayoutParams printerInventoryLp = new LinearLayout.LayoutParams(dp(TOUCH), dp(TOUCH));
        rightControls.addView(inventory, printerInventoryLp);
        LinearLayout.LayoutParams menuLp = new LinearLayout.LayoutParams(dp(TOUCH), dp(TOUCH));
        menuLp.leftMargin = dp(6);
        rightControls.addView(menu, menuLp);
        FrameLayout.LayoutParams rightControlsLp = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.END);
        rightControlsLp.rightMargin = dp(2);
        header.addView(rightControls, rightControlsLp);
        return header;
    }

    /** A standalone A1 Mini study makes the supplied/reviewed printer model discoverable. */
    private void showPrinterStudy() {
        final Dialog dialog = new Dialog(this);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setBackgroundColor(Color.WHITE);
        page.setPadding(0, 0, 0, 0);

        FrameLayout stage = new FrameLayout(this);
        stage.setBackgroundColor(Color.WHITE);
        stage.setClipToOutline(false);
        ViewportView scene = new ViewportView(this);
        scene.setMachineStudy(true);
        scene.setPresentationMode(true);
        scene.setCleanPresentation(false);
        // Start in the light, airy treatment used by the supplied product
        // reference. The appearance control still exposes the dark study,
        // but the first frame should make the machine and its scale props
        // immediately discoverable instead of hiding them in a black field.
        scene.setNightStage(false);
        scene.setModel(null);
        stage.addView(scene, new FrameLayout.LayoutParams(-1, -1));

        TextView title = label("A1 MINI\nBambu Lab\n180 × 180 × 180 MM", 10, TEXT);
        title.setTypeface(null, android.graphics.Typeface.BOLD);
        title.setLetterSpacing(0.06f);
        title.setLineSpacing(3, 1.0f);
        title.setPadding(dp(2), dp(2), dp(2), dp(2));
        title.setBackgroundColor(Color.TRANSPARENT);
        FrameLayout.LayoutParams titleLp = new FrameLayout.LayoutParams(-2, -2, Gravity.TOP | Gravity.START);
        titleLp.setMargins(dp(20), dp(18), 0, 0);
        stage.addView(title, titleLp);
        ImageView logo = alloyLogo();
        FrameLayout.LayoutParams logoLp = new FrameLayout.LayoutParams(dp(42), dp(42), Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        logoLp.topMargin = dp(12);
        stage.addView(logo, logoLp);
        TextView close = control("×", "Close A1 Mini 3D study", v -> dialog.dismiss());
        FrameLayout.LayoutParams closeLp = new FrameLayout.LayoutParams(dp(TOUCH), dp(TOUCH), Gravity.TOP | Gravity.END);
        closeLp.setMargins(0, dp(14), dp(14), 0);
        stage.addView(close, closeLp);
        TextView fit = control("⊙", "Fit A1 Mini in study view", v -> scene.fitModel());
        FrameLayout.LayoutParams fitLp = new FrameLayout.LayoutParams(dp(TOUCH), dp(TOUCH), Gravity.TOP | Gravity.END);
        fitLp.setMargins(0, dp(68), dp(14), 0);
        stage.addView(fit, fitLp);
        // The supplied reference is a calm product configurator: callouts
        // orbit the hero subject while controls stay quiet at the edges.
        // Keep the renderer controls available through the scene itself, but
        // do not let them dominate the first marketing frame.
        // Match the supplied configurator's visual grammar: one quiet size
        // selector above the hero, material and nozzle selectors orbiting it,
        // and only two small context selectors near the lower edge. The
        // labels are presentation-only; printer configuration remains in the
        // actual preparation and pairing flows.
        // Keep the configurable labels in quiet top/bottom bands. The older
        // orbit layout put material and nozzle pills directly over the
        // machine's gantry and uprights on portrait phones, obscuring the
        // very mesh this study is meant to present.
        // The fit button occupies the upper-right control rail. Keep all
        // three configurator callouts below that rail on portrait screens;
        // the previous 78dp row collided with the nozzle pill and fit button
        // on narrow devices, making the first frame feel like a debug HUD.
        // Leave a full control-height plus touch-spacing below the fit button.
        // On tall, dense phones 124dp still landed on that rail after status
        // bar/window insets were applied to the stage.
        int calloutTop = dp(160);
        View sizeTag = compactSceneTag("□", "SIZE", "180 × 180 × 180 MM",
                Gravity.TOP | Gravity.CENTER_HORIZONTAL, 0, calloutTop);
        sizeTag.setOnClickListener(v -> {
            scene.fitModel();
            Toast.makeText(this, "A1 Mini volume · 180 × 180 × 180 mm", Toast.LENGTH_SHORT).show();
        });
        View materialTag = compactSceneTag("◌", "MATERIAL", "NATURAL PLA",
                Gravity.TOP | Gravity.START, dp(8), calloutTop);
        materialTag.setOnClickListener(v -> {
            int next = (scene.getFinishMode() + 1) % 5;
            scene.setFinishMode(next);
            String[] finishes = {"Natural PLA", "Matte black", "Silk white", "Signal orange", "Steel blue"};
            Toast.makeText(this, "Preview finish · " + finishes[next], Toast.LENGTH_SHORT).show();
        });
        View nozzleTag = compactSceneTag("⌁", "NOZZLE", "0.4 MM",
                Gravity.TOP | Gravity.END, dp(8), calloutTop);
        nozzleTag.setOnClickListener(v -> showProfileReview());
        View printerTag = compactSceneTag("A1", "PRINTER", "A1 MINI",
                Gravity.BOTTOM | Gravity.START, dp(12), dp(18));
        printerTag.setOnClickListener(v -> showPrinterStatus());
        View scaleTag = compactSceneTag("≈", "SCALE", "CAN  ·  BALL  ·  KEY",
                Gravity.BOTTOM | Gravity.END, dp(12), dp(18));
        scaleTag.setOnClickListener(v -> {
            if (model == null) {
                Toast.makeText(this, "Import a model to use known-dimension scaling", Toast.LENGTH_SHORT).show();
            } else {
                showScaleToKnownDimension(null);
            }
        });
        new StagePills(this, stage, new View[]{title, close, fit}, sizeTag, materialTag, nozzleTag, printerTag, scaleTag);
        StagePills.keepClear(stage, new View[]{title, close}, new View[]{logo});
        page.addView(stage, new LinearLayout.LayoutParams(-1, 0, 1));

        LinearLayout footer = new LinearLayout(this);
        footer.setOrientation(LinearLayout.VERTICAL);
        footer.setGravity(Gravity.CENTER_VERTICAL);
        footer.setPadding(dp(18), dp(10), dp(18), dp(12));
        footer.setBackgroundColor(Color.WHITE);
        TextView note = label("ALLOY  ·  A1 MINI", 10, MUTED);
        note.setGravity(Gravity.CENTER);
        note.setTextAlignment(View.TEXT_ALIGNMENT_CENTER);
        note.setLineSpacing(1, 1.0f);
        footer.addView(note, atLeast(note, -1, 22));
        LinearLayout footerActions = new LinearLayout(this);
        footerActions.setOrientation(LinearLayout.HORIZONTAL);
        footerActions.setGravity(Gravity.CENTER);
        Button done = dialogButton("Done", v -> dialog.dismiss());
        done.setTextSize(13);
        done.setTypeface(null, android.graphics.Typeface.BOLD);
        LinearLayout.LayoutParams doneLp = new LinearLayout.LayoutParams(-1, -2);
        footerActions.addView(done, doneLp);
        footer.addView(footerActions, atLeast(footerActions, -1, 44));
        page.addView(footer, atLeast(footer, -1, 88));

        dialog.setContentView(page);
        dialog.setOnDismissListener(ignored -> scene.onHostPause());
        dialog.show();
        Window window = dialog.getWindow();
        if (window != null) {
            window.setBackgroundDrawableResource(android.R.color.transparent);
            window.setLayout(-1, -1);
            enterPresentationMode(window);
        }
    }

    private LinearLayout buildInventoryStrip() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.HORIZONTAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setPadding(dp(14), dp(8), dp(10), dp(8));
        card.setBackground(round(SURFACE, Color.rgb(226, 222, 213), 1, 20));

        inventoryStatusDot = label("●", 16, GREEN);
        inventoryStatusDot.setContentDescription("Workshop inventory status");
        card.addView(inventoryStatusDot, new LinearLayout.LayoutParams(dp(26), -2));
        LinearLayout copy = new LinearLayout(this);
        copy.setOrientation(LinearLayout.VERTICAL);
        TextView title = label("Workshop inventory", 13, TEXT);
        title.setTypeface(null, android.graphics.Typeface.BOLD);
        inventorySummary = label("", 11, MUTED);
        copy.addView(title);
        copy.addView(inventorySummary);
        card.addView(copy, new LinearLayout.LayoutParams(0, -2, 1));
        TextView open = label("VIEW", 10, GOLD);
        open.setTypeface(null, android.graphics.Typeface.BOLD);
        open.setGravity(Gravity.CENTER);
        card.setOnClickListener(v -> showInventory());
        card.addView(open, new LinearLayout.LayoutParams(dp(58), -1));
        updateInventorySummary();
        return card;
    }

    /** After every change to the stock. The list may be open behind the dialog that made it, and shows the new amounts too. */
    private void updateInventorySummary() {
        closeForms(OpenForms.About.STOCK);
        fillInventoryRows();
        int reorder = 0;
        int service = 0;
        int attention = 0;
        int stockUnknown = 0;
        int serviceUnknown = 0;
        for (InventoryStore.Item item : inventoryStore.items()) {
            boolean low = item.needsReorder();
            boolean upkeep = item.needsServiceAttention();
            if (low) reorder++;
            if (upkeep) service++;
            if (low || upkeep) attention++;
            if (!item.quantityConfirmed) stockUnknown++;
            if (!item.serviceHistoryConfirmed) serviceUnknown++;
        }
        String summary = attention > 0
                ? attention + " item" + (attention == 1 ? "" : "s") + " need attention  ·  "
                        + reorder + " reorder  ·  " + service + " service due"
                        + (stockUnknown + serviceUnknown == 0 ? "" : "  ·  "
                        + stockUnknown + " stock unknown  ·  " + serviceUnknown + " service histories unknown")
                : stockUnknown > 0 || serviceUnknown > 0
                        ? stockUnknown + " stock amounts not recorded  ·  " + serviceUnknown + " service histories unknown"
                        : "Stock recorded  ·  no service due";
        inventorySummary.setText(summary);
        if (inventoryStatusDot != null) {
            int color = reorder > 0 ? RED : service > 0 ? AMBER
                    : stockUnknown > 0 || serviceUnknown > 0 ? MUTED : GREEN;
            inventoryStatusDot.setTextColor(color);
            inventoryStatusDot.setContentDescription(summary);
        }
    }

    /** The smallest side of anything to tap, in dp, and the smallest text, in sp. */
    private static final int TOUCH = 48;
    private static final float SMALLEST_TEXT = 10f;

    private TextView label(String text, float size, int color) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(Math.max(SMALLEST_TEXT, size));
        view.setTextColor(color);
        view.setFontFeatureSettings("kern");
        return view;
    }

    /** Keep the hand-built product shell consistent across phone densities. */
    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private String profileShortLabel() {
        return profile == null ? "A1 MINI  ·  0.4 MM NOZZLE" : profile.name.toUpperCase(Locale.US);
    }

    private String viewportDisplayName(String value) {
        String name = value == null ? "MODEL" : value.trim();
        if (name.length() == 0) name = "MODEL";
        if ("ALLOY SHOWCASE".equalsIgnoreCase(name)) name = "SHOWCASE";
        name = name.toUpperCase(Locale.US);
        return name.length() > 24 ? name.substring(0, 24).trim() + "…" : name;
    }

    /** Keep filesystem-heavy CAD names legible in the small presentation title. */
    private String presentationTitle(String value) {
        String name = value == null ? "MODEL" : value.trim().toLowerCase(Locale.US);
        if (name.contains("redmagic") && name.contains("assembly")) return "REDMAGIC ASSEMBLY";
        if (name.contains("redmagic") && name.contains("chassis")) return "REDMAGIC CHASSIS";
        if (name.contains("redmagic") && name.contains("bezel")) return "REDMAGIC BEZEL";
        if (name.contains("showcase")) return "SHOWCASE";
        String compact = viewportDisplayName(value);
        return compact.length() > 18 ? compact.substring(0, 18).trim() + "…" : compact;
    }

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
        if (candidate == null) throw new IOException("Generated model is empty");
        float width = candidate.maxX - candidate.minX;
        float depth = candidate.maxY - candidate.minY;
        float height = candidate.maxZ - candidate.minZ;
        if (width > activeBedX() + 0.001f || depth > activeBedY() + 0.001f || height > activeBedZ() + 0.001f)
            throw new IOException("Generated model exceeds the " + profileBuildVolumeLabel() + " "
                    + profilePrinterLabel() + " build volume");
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
        showInMarker(plateMarker, plateMarkerValue, "Plate", currentPlateLabel());
        if (plateMarkerBadge != null) plateMarkerBadge.setText(Integer.toString(activePlateIndex + 1));
    }

    private Button action(String text, View.OnClickListener listener) {
        Button button = new Button(this);
        button.setText(text);
        button.setTextSize(12);
        button.setTextColor(TEXT);
        button.setAllCaps(false);
        button.setOnClickListener(listener);
        button.setMinHeight(dp(48));
        button.setPadding(dp(14), 0, dp(14), 0);
        button.setStateListAnimator(null);
        button.setBackground(round(SURFACE, Color.rgb(226, 222, 213), 1, 18));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-2, -2);
        lp.setMargins(dp(3), 0, dp(3), 0);
        actions.addView(button, lp);
        return button;
    }

    private TextView control(String glyph, String description, View.OnClickListener listener) {
        TextView view = label(glyph, 20, INK);
        view.setGravity(Gravity.CENTER);
        view.setContentDescription(description);
        view.setBackground(round(SURFACE, Color.rgb(226, 222, 213), 1, 24));
        view.setElevation(dp(3));
        view.setOnClickListener(listener);
        return view;
    }

    private View marker(String glyph, String eyebrow, String value, View.OnClickListener listener, int gravity, int margin, int verticalMargin) {
        LinearLayout pill = new LinearLayout(this);
        pill.setOrientation(LinearLayout.HORIZONTAL);
        pill.setGravity(Gravity.CENTER_VERTICAL);
        pill.setPadding(dp(6), dp(5), dp(11), dp(5));
        pill.setBackground(round(SURFACE, Color.rgb(216, 211, 201), 1, 24));
        pill.setElevation(dp(5));
        TextView badge = label(glyph, glyph.length() > 2 ? 10 : 13, INK);
        badge.setGravity(Gravity.CENTER);
        badge.setTypeface(null, android.graphics.Typeface.BOLD);
        badge.setBackground(round(Color.rgb(247, 244, 237), Color.rgb(191, 184, 171), 1, 17));
        badge.setMinWidth(dp(33));
        badge.setMinHeight(dp(33));
        badge.setPadding(dp(3), 0, dp(3), 0);
        pill.addView(badge, new LinearLayout.LayoutParams(-2, -2));
        LinearLayout copy = new LinearLayout(this);
        copy.setOrientation(LinearLayout.VERTICAL);
        copy.setPadding(dp(6), 0, 0, 0);
        TextView small = label(eyebrow.toUpperCase(Locale.US), 10, MUTED);
        small.setLetterSpacing(0.08f);
        TextView main = label(value, 11, TEXT);
        main.setTypeface(null, android.graphics.Typeface.BOLD);
        if ("Quality".equals(eyebrow)) { qualityMarkerValue = main; qualityMarkerBadge = badge; qualityMarker = pill; }
        if ("Supports".equals(eyebrow)) { supportsMarkerValue = main; supportsMarker = pill; }
        if ("Plate".equals(eyebrow)) { plateMarkerValue = main; plateMarkerBadge = badge; plateMarker = pill; }
        if ("Printer".equals(eyebrow)) { printerMarkerValue = main; printerMarker = pill; }
        if ("Material".equals(eyebrow)) { materialMarkerValue = main; materialMarker = pill; }
        copy.addView(small);
        copy.addView(main);
        pill.addView(copy);
        pill.setContentDescription(eyebrow + ": " + value);
        pill.setOnClickListener(listener);
        pill.setLayoutParams(StagePills.place(gravity, margin, verticalMargin));
        return pill;
    }

    /** What is written in a marker and what a screen reader says for it always change together. */
    private static void showInMarker(View marker, TextView shown, String name, String value) {
        if (marker == null || shown == null) return;
        shown.setText(value);
        marker.setContentDescription(name + ": " + value);
    }

    private void updateRecipeMarkers() {
        showInMarker(printerMarker, printerMarkerValue, "Printer", profilePrinterLabel());
        showInMarker(materialMarker, materialMarkerValue, "Material", profileMaterialLabel());
        showInMarker(qualityMarker, qualityMarkerValue, "Layer height", String.format(Locale.US, "%.2f mm", config.layerHeight));
        if (qualityMarkerBadge != null) qualityMarkerBadge.setText(String.format(Locale.US, "%.2f", config.layerHeight));
        showInMarker(supportsMarker, supportsMarkerValue, "Supports", config.supports ? "Auto supports" : "Off");
        if (viewport != null) viewport.setBuildVolume(config.bedX, config.bedY, config.bedZ);
    }

    private android.graphics.drawable.Drawable round(int fill, int stroke, int strokeWidth, int radius) {
        android.graphics.drawable.GradientDrawable drawable = new android.graphics.drawable.GradientDrawable();
        drawable.setColor(fill);
        drawable.setStroke(dp(strokeWidth), stroke);
        drawable.setCornerRadius(dp(radius));
        return drawable;
    }

    /** One true mark everywhere: centred, circle-clipped and never shrunk into a badge. */
    private ImageView alloyLogo() {
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.alloy_logo);
        logo.setScaleType(ImageView.ScaleType.CENTER_CROP);
        logo.setBackground(round(Color.BLACK, Color.rgb(99, 224, 211), 1, 21));
        logo.setClipToOutline(true);
        logo.setContentDescription("Alloy");
        return logo;
    }

    private void showPrinterStatus() {
        PrinterCredentialStore.Credentials credentials = savedCredentials();
        String statusTitle = profile == null ? "Printer status" : profilePrinterLabel();
        String pairing = credentials == null ? "No printer is paired." : "Paired target: " + credentials.name + " · " + credentials.host
                + "\nModel: " + (credentials.model.length() == 0 ? "not confirmed" : credentials.model)
                + (credentials.certificateFingerprint.length() > 0 ? "\nCertificate pin: configured" : "\nCertificate pin: not configured");
        PrinterJobStore.Job previousJob = printerJobStore.load();
        PrinterReadiness.Report readiness = printerReadinessReport();
        StringBuilder readinessText = new StringBuilder(readiness.summary());
        for (PrinterReadiness.Check check : readiness.checks()) {
            readinessText.append("\n").append(check.passed() ? "✓ " : "! ")
                    .append(check.label).append(" · ").append(check.detail);
        }
        if (previousJob != null && previousJob.state == PrinterTransport.State.RECOVERY_REQUIRED) {
            pairing += "\n\nUNCONFIRMED JOB\n" + previousJob.summary() + "\n" + previousJob.detail
                    + "\n\n" + (recoveredArtifact == null
                    ? "The staged artifact could not be revalidated; sending is blocked."
                    : "The staged artifact was recovered and its package, size and SHA-256 identity were revalidated.")
                    + "\nVerify the printer's physical/app state before dismissing this record.";
        }
        AlertDialog.Builder dialog = new AlertDialog.Builder(this)
                .setTitle(statusTitle)
                .setMessage("" + (profile == null ? "Conservative fallback profile" : profile.name)
                        + "\n\nProfile status: " + (profile != null && profile.verified ? "verified" : "unverified")
                        + "\nSource: " + (profile == null ? "built-in fallback" : profile.provenanceSource)
                        + "\n\n" + pairing
                        + "\n\nPRINT READINESS\n" + readinessText
                        + "\n\nLAN upload/control stays behind the transport and physical-printer gates. This screen can probe the paired services; it does not start a print.")
                .setNegativeButton("Close", null)
                .setPositiveButton(credentials == null ? "Pair / test LAN" : "Refresh telemetry", (ignored, which) -> {
                    if (credentials == null) showPrinterPairing();
                    else refreshPrinterStatus();
                });
        if (credentials != null && (previousJob == null || previousJob.state != PrinterTransport.State.RECOVERY_REQUIRED))
            dialog.setNeutralButton("Pair / test LAN", (ignored, which) -> showPrinterPairing());
        if (previousJob != null && previousJob.state == PrinterTransport.State.RECOVERY_REQUIRED) {
            dialog.setNeutralButton("Dismiss record", (ignored, which) -> {
                printerJobStore.clear();
                recoveredArtifact = null;
                status.setText("Printer  ·  recovery record dismissed");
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
                Toast.makeText(this, "Read and save the printer certificate fingerprint before checking LAN status", Toast.LENGTH_LONG).show();
                showPrinterPairing();
                return;
            }
            BambuLanTransport transport = BambuLanTransport.pinned(credentials, credentials.certificateFingerprint);
            printerTransport = transport;
            PrinterTransport.PrinterTarget target = new PrinterTransport.PrinterTarget(
                    credentials.name, credentials.host, credentials.serial);
            status.setText("Printer  ·  reading telemetry…");
            transport.readStatus(target, (state, detail) -> runOnUiThread(() -> {
                if (isFinishing() || printerTransport != transport) return;
                if (state == PrinterTransport.State.READY) status.setText("Printer  ·  " + detail);
                else if (state == PrinterTransport.State.STATUS_UNCONFIRMED) {
                    status.setText("Printer  ·  status unconfirmed");
                    Toast.makeText(this, detail, Toast.LENGTH_LONG).show();
                }
                else if (state == PrinterTransport.State.FAILED) {
                    status.setText("Printer  ·  status unavailable");
                    Toast.makeText(this, "Printer status failed: " + detail, Toast.LENGTH_LONG).show();
                }
            }));
        } catch (Exception error) {
            Toast.makeText(this, "Printer status could not begin: " + error.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void showPrinterPairing() {
        if (printerBusy || slicing || batchSlicing || batchTransferring) {
            Toast.makeText(this, "Finish or cancel the active printer job first", Toast.LENGTH_SHORT).show();
            return;
        }
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL);
        fields.setPadding(dp(24), dp(4), dp(24), 0);
        PrinterCredentialStore.Credentials current = savedCredentials();
        EditText name = textField(current == null ? profilePrinterLabel() : current.name, "Printer name");
        EditText host = textField(current == null ? "" : current.host, "LAN IP or hostname");
        EditText serial = textField(current == null ? "" : current.serial, "Printer serial");
        EditText modelCode = textField(current == null ? "" : current.model,
                "Bambu model code (N1 = A1 Mini; required for current pilot)");
        EditText accessCode = textField(current == null ? "" : current.accessCode, "Developer/LAN access code");
        accessCode.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        EditText fingerprint = textField(current == null ? "" : current.certificateFingerprint, "SHA-256 certificate fingerprint (needed to pair)");
        addField(fields, name); addField(fields, host); addField(fields, serial); addField(fields, modelCode);
        addField(fields, accessCode); addField(fields, fingerprint);
        final AlertDialog[] pairingDialogRef = new AlertDialog[1];
        Button findPrinter = dialogButton("Find printer on Wi-Fi", null);
        findPrinter.setTextColor(GOLD);
        findPrinter.setOnClickListener(view -> {
            if (activeDiscovery != null) activeDiscovery.close();
            findPrinter.setEnabled(false);
            findPrinter.setText("Searching local network…");
            activeDiscovery = BambuPrinterDiscovery.discover(this, new BambuPrinterDiscovery.Callback() {
                @Override public void onComplete(List<BambuPrinterDiscovery.Printer> printers) {
                    runOnUiThread(() -> {
                        if (isFinishing() || pairingDialogRef[0] == null || !pairingDialogRef[0].isShowing()) return;
                        findPrinter.setEnabled(true);
                        findPrinter.setText("Find printer on Wi-Fi");
                        if (printers.isEmpty()) {
                            Toast.makeText(MainActivity.this,
                                    "No Bambu printer announced itself. Try manual IP entry on blocked/VLAN networks.",
                                    Toast.LENGTH_LONG).show();
                        } else {
                            showDiscoveredPrinters(printers, name, host, serial, modelCode, accessCode, fingerprint);
                        }
                    });
                }

                @Override public void onError(Exception error) {
                    runOnUiThread(() -> {
                        if (isFinishing() || pairingDialogRef[0] == null || !pairingDialogRef[0].isShowing()) return;
                        findPrinter.setEnabled(true);
                        findPrinter.setText("Find printer on Wi-Fi");
                        Toast.makeText(MainActivity.this,
                                "Wi-Fi discovery unavailable: " + error.getMessage(), Toast.LENGTH_LONG).show();
                    });
                }
            });
        });
        fields.addView(findPrinter);
        TextView note = label("Discovery is read-only and fills the printer name, host, serial and model code; the access code is never broadcast. A1 Mini, A1 and P1S planning profiles can be reviewed here, but the current physical pilot is deliberately restricted to model N1 (A1 Mini) plus an explicitly saved certificate fingerprint. Certificate inspection is the only unauthenticated network step; Alloy never sends MQTT/FTP commands over an unpinned session. Pairing stores the secret only in Android Keystore-backed encrypted preferences.", 12, MUTED);
        note.setPadding(0, 16, 0, 0); fields.addView(note);
        Button inspectCertificate = dialogButton("Read printer certificate", null);
        inspectCertificate.setTextColor(GOLD);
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
                        inspectCertificate.setText("Fingerprint loaded");
                        inspectCertificate.setEnabled(true);
                        Toast.makeText(this, "Fingerprint loaded; tap Save and probe to pair", Toast.LENGTH_LONG).show();
                    });
                } catch (Exception error) {
                    mainHandler.post(() -> {
                        if (isFinishing() || inspectionId != activeCertificateInspectionId) return;
                        inspectCertificate.setText("Read printer certificate");
                        inspectCertificate.setEnabled(true);
                        Toast.makeText(this, "Certificate inspection failed: " + error.getMessage(), Toast.LENGTH_LONG).show();
                    });
                }
            });
        });
        fields.addView(inspectCertificate);
        if (credentialStore.isSaved()) {
            Button forget = dialogButton("Forget this printer", view -> forgetPrinter(pairingDialogRef[0]));
            forget.setTextColor(RED);
            fields.addView(forget);
        }
        AlertDialog pairingDialog = showForm(new AlertDialog.Builder(this)
                .setTitle("Pair printer")
                .setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Save and probe", "Printer pairing failed", () -> {
            check(name, () -> PrinterCredentialStore.Credentials.requireName(name.getText().toString()));
            check(host, () -> PrinterHostValidator.require(host.getText().toString()));
            check(serial, () -> PrinterCredentialStore.Credentials.requireSerial(serial.getText().toString()));
            check(accessCode, () -> PrinterCredentialStore.Credentials.requireAccessCode(accessCode.getText().toString()));
            typedText(fingerprint, "the fingerprint, or tap Read printer certificate below");
            check(fingerprint, () -> PrinterCredentialStore.Credentials.normalizeFingerprint(fingerprint.getText().toString()));
            PrinterCredentialStore.Credentials credentials = new PrinterCredentialStore.Credentials(
                    name.getText().toString(), host.getText().toString(), serial.getText().toString(),
                    accessCode.getText().toString(), fingerprint.getText().toString(),
                    modelCode.getText().toString());
            credentialStore.save(credentials);
            if (printerTransport != null) printerTransport.close();
            printerTransport = BambuLanTransport.pinned(credentials, credentials.certificateFingerprint);
            PrinterTransport.PrinterTarget target = new PrinterTransport.PrinterTarget(credentials.name, credentials.host, credentials.serial);
            status.setText("Printer  ·  probing LAN services…");
            printerTransport.probe(target, (state, detail) -> runOnUiThread(() -> {
                status.setText(state == PrinterTransport.State.READY ? "Printer  ·  LAN services ready" : "Printer  ·  " + JobNotice.printer(state));
                if (state == PrinterTransport.State.FAILED) Toast.makeText(this, "Printer probe failed: " + detail, Toast.LENGTH_LONG).show();
            }));
        });
        pairingDialogRef[0] = pairingDialog;
        pairingDialog.setOnDismissListener(dialog -> {
            // The form may come back when it was left by mistake.
            findPrinter.setEnabled(true);
            findPrinter.setText("Find printer on Wi-Fi");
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
            labels[index] = printer.summary() + (printer.isA1Mini() ? "" : " · profile review needed");
        }
        new AlertDialog.Builder(this)
                .setTitle("Printers found on Wi-Fi")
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
                    Toast.makeText(this,
                            printer.isLanMode() ? "Printer details filled; enter the access code to continue"
                                    : "Printer is not advertising LAN mode; review before pairing",
                            Toast.LENGTH_LONG).show();
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    /** Takes the access code and the other pairing details off this phone. */
    private void forgetPrinter(AlertDialog pairing) {
        if (printerBusy || printActive || hasPrinterRecovery()) {
            Toast.makeText(this, "Alloy is still following a print on this printer. Finish it, or dismiss its record in Printer status, first.", Toast.LENGTH_LONG).show();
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
                        Toast.makeText(this, "The printer is still saved. " + error.getMessage(), Toast.LENGTH_LONG).show();
                        return;
                    }
                    if (printerTransport != null) printerTransport.close();
                    printerTransport = null;
                    activePrinterTarget = null;
                    if (pairing != null) pairing.dismiss();
                    status.setText("Printer  ·  forgotten");
                    refreshActions();
                    Toast.makeText(this, "The printer is no longer saved on this phone", Toast.LENGTH_LONG).show();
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
        Toast.makeText(this, feature + " is reserved for the validated native engine", Toast.LENGTH_SHORT).show();
    }

    private void showInventory() {
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(16), dp(6), dp(16), dp(4));
        TextView intro = label("A local workshop ledger for tools, spares and spools. Stock starts as not recorded—not zero and not detected by the printer. Enter a checked amount; record service only after it happens.", 12, MUTED);
        intro.setLineSpacing(3, 1.0f);
        intro.setPadding(dp(4), 0, dp(4), dp(14));
        content.addView(intro, new LinearLayout.LayoutParams(-1, -2));
        Button add = dialogButton("Add workshop item", v -> showAddInventoryItem());
        add.setTextColor(GOLD);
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
                .setTitle("Workshop inventory")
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
        EditText category = textField("Tool", "Category (tool, consumable, spare…)");
        EditText unit = textField("each", "Unit (each, spools, bottles…)");
        EditText quantity = field("", "Current quantity · enter checked amount");
        EditText minimum = field("0", "Reorder below this quantity");
        EditText interval = field("0", "Service interval in days (0 = none)");
        EditText care = textField("Inspect, clean, or replace as needed", "Care notes");
        addField(fields, name); addField(fields, category); addField(fields, unit);
        addField(fields, quantity); addField(fields, minimum); addField(fields, interval); addField(fields, care);
        TextView note = label("Items are stored only on this phone. Add the amount you physically checked. A service interval starts only after you record a completed service.", 12, MUTED);
        note.setPadding(0, 16, 0, 0);
        fields.addView(note);
        showForm(new AlertDialog.Builder(this)
                .setTitle("Add workshop item")
                .setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Add", "The item could not be added", () -> {
            InventoryStore.Item added = inventoryStore.addCustom(
                    typedText(name, "a name"), typedText(category, "a category"), typedText(unit, "a unit"),
                    typedWhole(quantity, 0, InventoryStore.MAX_QUANTITY),
                    typedWhole(minimum, 0, InventoryStore.MAX_QUANTITY),
                    typedWhole(interval, 0, InventoryStore.MAX_SERVICE_INTERVAL_DAYS), care.getText().toString());
            updateInventorySummary();
            Toast.makeText(this, added.name + " added to inventory", Toast.LENGTH_SHORT).show();
        });
    }

    private View inventoryRow(InventoryStore.Item item) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(10), dp(10), dp(10), dp(10));
        int statusColor = inventoryStatusColor(item);
        row.setBackground(round(statusColor == RED ? Color.rgb(255, 245, 242) : statusColor == AMBER ? Color.rgb(255, 250, 239) : SURFACE, Color.rgb(226, 222, 213), 1, 16));
        row.setElevation(2);
        LinearLayout.LayoutParams rowLp = new LinearLayout.LayoutParams(-1, -2);
        rowLp.setMargins(0, 0, 0, dp(8));

        TextView icon = label(item.glyph(), 15, statusColor);
        icon.setGravity(Gravity.CENTER);
        icon.setTypeface(null, android.graphics.Typeface.BOLD);
        icon.setBackground(round(Color.rgb(247, 244, 237), Color.rgb(216, 211, 201), 1, 22));
        row.addView(icon, new LinearLayout.LayoutParams(dp(42), dp(42)));

        LinearLayout copy = new LinearLayout(this);
        copy.setOrientation(LinearLayout.VERTICAL);
        copy.setPadding(dp(10), 0, dp(8), 0);
        TextView name = label(item.name, 13, TEXT);
        name.setTypeface(null, android.graphics.Typeface.BOLD);
        String usage = item.usageLabel();
        TextView meta = label(item.category + "  ·  " + item.quantityLabel()
                + (usage.length() == 0 ? "" : "  ·  " + usage), 11, MUTED);
        TextView schedule = label(item.serviceLabel(), 10, item.needsServiceAttention() ? statusColor : MUTED);
        TextView care = label(item.care, 10, MUTED);
        // A compact stock gauge makes the reorder state legible without
        // opening the item. The scale is intentionally relative to four
        // minimum-stock units, so a full spool or spare does not disappear
        // into a nearly-empty bar while a zero-stock item remains obvious.
        android.widget.ProgressBar stock = new android.widget.ProgressBar(
                this, null, android.R.attr.progressBarStyleHorizontal);
        int gaugeMax = Math.max(1, Math.max(item.quantity, Math.max(1, item.minimum * 4)));
        stock.setMax(gaugeMax);
        stock.setProgress(item.quantityConfirmed ? Math.max(0, Math.min(gaugeMax, item.quantity)) : 0);
        stock.setProgressTintList(ColorStateList.valueOf(statusColor));
        stock.setVisibility(item.quantityConfirmed ? View.VISIBLE : View.GONE);
        stock.setContentDescription(item.name + " stock: " + item.quantityLabel());
        copy.addView(name);
        copy.addView(meta);
        copy.addView(stock, new LinearLayout.LayoutParams(-1, dp(5)));
        copy.addView(schedule);
        copy.addView(care);
        row.addView(copy, new LinearLayout.LayoutParams(0, -2, 1));

        // With large letters the status stands under the text, which needs the width.
        boolean large = getResources().getConfiguration().fontScale > 1.4f;
        TextView status = label(item.statusLabel(), 10, statusColor);
        status.setGravity(Gravity.CENTER);
        status.setTypeface(null, android.graphics.Typeface.BOLD);
        status.setLetterSpacing(0.08f);
        status.setBackground(round(Color.WHITE, statusColor, 1, 14));
        status.setPadding(dp(8), dp(6), dp(8), dp(6));
        LinearLayout.LayoutParams statusLp = new LinearLayout.LayoutParams(-2, -2);
        statusLp.topMargin = dp(large ? 6 : 0);
        (large ? copy : row).addView(status, statusLp);
        row.setOnClickListener(v -> showInventoryItem(item));
        row.setContentDescription(item.name + " inventory status: " + item.statusLabel());
        row.setLayoutParams(rowLp);
        return row;
    }

    private int inventoryStatusColor(InventoryStore.Item item) {
        if (item.needsReorder()) return RED;
        if (item.needsServiceAttention()) return AMBER;
        if (!item.quantityConfirmed || !item.serviceHistoryConfirmed) return MUTED;
        return GREEN;
    }

    private void showInventoryItem(InventoryStore.Item item) {
        boolean grams = item.usesGrams();
        ArrayList<String> actionList = new ArrayList<>();
        actionList.add(item.quantityConfirmed ? "Set exact quantity" : "Record current quantity");
        if (item.quantityConfirmed) {
            actionList.add(grams ? "Add 100 g" : "Add one");
            actionList.add(grams ? "Use 100 g" : "Use one");
        }
        actionList.add(item.serviceHistoryConfirmed ? "Mark serviced" : "Record service done");
        if (item.isCustom()) actionList.add("Remove item");
        String[] actions = actionList.toArray(new String[0]);
        follow(new ListDialog(this, item.name, item.category + "\n" + item.quantityLabel()
                        + (item.usageLabel().length() == 0 ? "" : "\n" + item.usageLabel())
                        + "\n\n" + item.care + "\n" + item.serviceLabel()
                        + "\n\nCurrent state: " + item.statusLabel())
                .setItems(actions, (dialog, which) -> {
                    String selected = actions[which];
                    if ("Set exact quantity".equals(selected) || "Record current quantity".equals(selected)) {
                        showSetInventoryQuantity(item, dialog);
                        return;
                    }
                    if (selected.equals(grams ? "Add 100 g" : "Add one")) {
                        if (grams) inventoryStore.addQuantity(item, 100); else inventoryStore.addOne(item);
                    } else if (selected.equals(grams ? "Use 100 g" : "Use one")) {
                        if (grams) inventoryStore.useQuantity(item, 100); else inventoryStore.useOne(item);
                    } else if ("Mark serviced".equals(selected) || "Record service done".equals(selected)) {
                        inventoryStore.markServiced(item);
                    } else if ("Remove item".equals(selected) && item.isCustom()) {
                        follow(new AlertDialog.Builder(this)
                                .setTitle("Remove " + item.name + "?")
                                .setMessage("This removes the custom inventory record from this phone.")
                                .setNegativeButton("Keep", null)
                                .setPositiveButton("Remove", (ignored, confirmed) -> {
                                    inventoryStore.delete(item);
                                    updateInventorySummary();
                                    Toast.makeText(this, item.name + " removed", Toast.LENGTH_SHORT).show();
                                })
                                .show(), OpenForms.About.STOCK);
                        return;
                    }
                    updateInventorySummary();
                    InventoryStore.Item now = item;
                    for (InventoryStore.Item other : inventoryStore.items()) if (other.id.equals(item.id)) now = other;
                    Toast.makeText(this, item.name + "  ·  " + now.quantityLabel(), Toast.LENGTH_SHORT).show();
                })
                .setNegativeButton("Close", null)
                .show(), OpenForms.About.STOCK);
    }

    private void showSetInventoryQuantity(InventoryStore.Item item, android.content.DialogInterface itemDialog) {
        EditText quantity = field(item.quantityConfirmed ? String.valueOf(item.quantity) : "",
                item.unit.equalsIgnoreCase("g") ? "Exact current quantity in grams" : "Exact current quantity · " + item.unit);
        quantity.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        form.setPadding(dp(24), dp(4), dp(24), 0);
        addField(form, quantity);
        showForm(new AlertDialog.Builder(this)
                .setTitle(item.quantityConfirmed ? "Set exact quantity" : "Record current quantity")
                .setMessage("Enter the amount you physically checked. Alloy cannot read spool or spare stock from the printer.")
                .setView(scrolling(form))
                .setNegativeButton("Cancel", null), "Save checked amount", "The quantity could not be saved", () -> {
            inventoryStore.setExactQuantity(item, typedWhole(quantity, 0, InventoryStore.MAX_QUANTITY));
            updateInventorySummary();
            itemDialog.dismiss();
        }, OpenForms.About.STOCK);
    }

    private void showParts() {
        if (importing) {
            Toast.makeText(this, "Finish or cancel the current model import first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (model == null || model.parts == null || model.parts.length == 0) {
            Toast.makeText(this, "Import a model before viewing parts", Toast.LENGTH_SHORT).show();
            return;
        }
        String[] labels = new String[model.parts.length + 1];
        labels[0] = "All parts  ·  " + (model.triangles.length / 3) + " triangles";
        for (int index = 0; index < model.parts.length; index++) {
            MeshModel.Part part = model.parts[index];
            MeshModel.PartBounds bounds = model.partBounds(index);
            labels[index + 1] = String.format(Locale.US, "%s  ·  %.1f × %.1f × %.1f mm  ·  %d triangles",
                    part.name, bounds.width(), bounds.depth(), bounds.height(), part.triangleCount);
        }
        follow(new ListDialog(this, "Model parts", "Select a part to bring it forward in the 3D view.\n\nGeometry: " + model.geometryReport().summary()
                        + (geometryRepairEnabled ? "\n\nConservative repair is active for this plate." : ""))
                .setSingleChoiceItems(labels, viewport.getSelectedPart() + 1, (dialog, which) -> {
                    viewport.setSelectedPart(which - 1);
                    if (!modelUris.isEmpty()) projectStore.saveSelectedPart(which - 1);
                    saveCurrentPlate();
                    status.setText(which == 0 ? "Prepare  ·  showing all parts" : "Prepare  ·  focused on " + model.parts[which - 1].name);
                })
                .setNeutralButton("Transform", (dialog, which) -> {
                    int selected = viewport.getSelectedPart();
                    if (selected < 0) {
                        Toast.makeText(this, "Select a part before transforming it", Toast.LENGTH_SHORT).show();
                        return;
                    }
                    dialog.dismiss();
                    showPartTransform(selected);
                })
                .setNegativeButton(geometryRepairEnabled ? "Original geometry" : "Repair geometry",
                        (dialog, which) -> {
                            if (geometryRepairEnabled) restoreOriginalGeometry();
                            else repairGeometry();
                        })
                .setPositiveButton("Done", null)
                .show(), OpenForms.About.MODEL);
    }

    /** While all plates are sliced, a change to one of them or to the recipe would leave the finished batch without its project. */
    private boolean editsWait() {
        if (!printerBusy && !importing && !slicing && !batchSlicing && !projectTransferring && !batchTransferring) return false;
        Toast.makeText(this, "Finish the current operation first", Toast.LENGTH_SHORT).show();
        return true;
    }

    private void showPartTransform(int partIndex) {
        if (editsWait()) return;
        if (sourceModel == null || model == null || partIndex < 0 || partIndex >= model.parts.length) return;
        if (partIndex >= PlateStore.MAX_PART_TRANSFORMS) {
            Toast.makeText(this, "Only the first " + PlateStore.MAX_PART_TRANSFORMS + " parts of a model can be moved one by one", Toast.LENGTH_LONG).show();
            return;
        }
        MeshModel.PartTransform current = partTransformAt(partIndex);
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL);
        fields.setPadding(dp(24), dp(4), dp(24), 0);
        final String shownScale = FieldValues.text(current.scale * 100f, 2), shownRotation = FieldValues.text(current.rotationDegrees, 2);
        final String shownTiltX = FieldValues.text(current.tiltXDegrees, 2), shownTiltY = FieldValues.text(current.tiltYDegrees, 2);
        final String shownOffsetX = FieldValues.text(current.offsetX, 2), shownOffsetY = FieldValues.text(current.offsetY, 2);
        EditText scale = field(shownScale, "Part scale (%)");
        EditText rotation = field(shownRotation, "Part rotation (degrees)", true);
        EditText tiltX = field(shownTiltX, "Tilt X (degrees)", true);
        EditText tiltY = field(shownTiltY, "Tilt Y (degrees)", true);
        EditText offsetX = field(shownOffsetX, "Move X (mm)", true);
        EditText offsetY = field(shownOffsetY, "Move Y (mm)", true);
        addField(fields, scale); addField(fields, rotation); addField(fields, tiltX); addField(fields, tiltY);
        // One part alone always ends up in the middle of the plate, so there is nothing to type where it goes.
        final boolean movable = PartPlacement.canMove(model);
        if (movable) { addField(fields, offsetX); addField(fields, offsetY); }
        final boolean piece = PartBodies.pieces(PartBodies.of(sourceModel), partIndex) > 1;
        TextView note = label((piece ? "This part is a piece of a solid that is made of several parts, and turns around the middle of that solid. Changed by itself it comes loose, and the solid is open there.\n\n" : "")
                + (movable ? "The other parts stay as they are. A part with nothing under it comes down to the bed. Any earlier slice is dropped."
                : "The part is printed in the middle of the plate, wherever its file has it. Any earlier slice is dropped."), 13, MUTED);
        note.setPadding(0, 18, 0, 0);
        fields.addView(note);
        showForm(new AlertDialog.Builder(this)
                .setTitle("Transform · " + model.parts[partIndex].name)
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
            reshape("changing the part", "Transform  ·  " + part, "The part could not be changed", "transformed " + part,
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
        if (openForms.changed(changed)) Toast.makeText(this, (changed[0] == OpenForms.About.RECIPE ? "The recipe" : changed[0] == OpenForms.About.MODEL ? "The model" : "The stock")
                + " has changed, so the form that was open is closed without what you entered. Open it again to go on from here.", Toast.LENGTH_LONG).show();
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
        status.setText("Prepare  ·  " + model.displayName);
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
                status.setText("Inspect  ·  " + result.layers.size() + " layers");
                refreshActions();
                try {
                    if (error != null) Toast.makeText(this, failure + ": " + JobFailure.reason(error), Toast.LENGTH_LONG).show();
                    else here.run(artifact);
                } catch (Exception | OutOfMemoryError last) {
                    Toast.makeText(this, failure + ": " + JobFailure.reason(last), Toast.LENGTH_LONG).show();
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
                else Toast.makeText(this, saved, Toast.LENGTH_LONG).show();
            });
        });
    }

    private void repairGeometry() {
        if (printerBusy || slicing || batchSlicing || importing || projectTransferring || batchTransferring) {
            Toast.makeText(this, "Finish the current operation before repairing geometry", Toast.LENGTH_SHORT).show();
            return;
        }
        if (repairingGeometry || modeling || sourceModel == null || model == null) return;
        prepareModelMutation("Repair geometry");
        final MeshModel input = sourceModel, onScreen = model;
        final int openPlate = activePlateIndex;
        final String name = model.displayName;
        final float[] plate = plateTransform();
        final ArrayList<MeshModel.PartTransform> parts = new ArrayList<>(partTransforms);
        final long repairId = geometryRepairIds.incrementAndGet();
        activeGeometryRepairId = repairId;
        repairingGeometry = true;
        status.setText("Prepare  ·  repairing geometry…");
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
                        status.setText("Prepare  ·  geometry repaired");
                        details.setText(modelDetails(model));
                        finishModelMutation("Repair geometry");
                        refreshActions();
                        Toast.makeText(this, result.report.summary(), Toast.LENGTH_LONG).show();
                    } catch (Exception | OutOfMemoryError error) {
                        if (!geometryRepairEnabled) sourceModel = input;
                        Toast.makeText(this, "Repaired geometry could not be applied: " + JobFailure.reason(error), Toast.LENGTH_LONG).show();
                        refreshActions();
                    }
                });
            } catch (Exception | OutOfMemoryError error) {
                mainHandler.post(() -> {
                    if (repairId != activeGeometryRepairId || !repairingGeometry || isFinishing()) return;
                    repairingGeometry = false;
                    activeGeometryRepair = null;
                    status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
                    refreshActions();
                    Toast.makeText(this, "Geometry repair failed: " + JobFailure.reason(error), Toast.LENGTH_LONG).show();
                });
            }
        });
    }

    private void restoreOriginalGeometry() {
        if (printerBusy || slicing || batchSlicing || importing || projectTransferring || batchTransferring) {
            Toast.makeText(this, "Finish the current operation before restoring geometry", Toast.LENGTH_SHORT).show();
            return;
        }
        if (unmodifiedSourceModel == null || model == null) return;
        final MeshModel original = unmodifiedSourceModel;
        final String name = model.displayName;
        final float[] plate = plateTransform();
        final ArrayList<MeshModel.PartTransform> parts = new ArrayList<>(partTransforms);
        reshape("bringing back the original", "Restore original geometry", "Original geometry could not be restored", "original geometry restored",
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
        if (status != null) status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
        if (actions != null) refreshActions();
    }

    private MeshModel.PartTransform partTransformAt(int index) {
        return index >= 0 && index < partTransforms.size()
                ? partTransforms.get(index) : MeshModel.PartTransform.identity();
    }

    private String modelDetails(MeshModel value) {
        int partCount = value.parts == null ? 1 : value.parts.length;
        return String.format(Locale.US, "%.1f × %.1f × %.1f mm  ·  %d triangles  ·  %d %s  ·  %s  ·  centered on %s plate",
                value.maxX - value.minX, value.maxY - value.minY, value.maxZ - value.minZ,
                value.triangles.length / 3, partCount, partCount == 1 ? "part" : "parts",
                value.geometryReport().summary(), profilePrinterLabel());
    }

    private void refreshActions() {
        actions.removeAllViews();
        // Help stays available during every task state. It is intentionally a
        // read-only route: lessons may explain a blocked gate, never open it.
        action("Learn", v -> showLearnHub());
        if (projectTransferring || batchTransferring) {
            Button busy = action(projectTransferring ? "Project file…" : "Batch archive…", null);
            busy.setEnabled(false);
            action("Cancel", v -> cancelTransfer()).setTextColor(RED);
        } else if (visualizing) {
            Button busy = action("Visualizing…", null);
            busy.setEnabled(false);
            action("Cancel", v -> cancelVisualization()).setTextColor(RED);
        } else if (modeling) {
            Button busy = action("Modeling…", null);
            busy.setEnabled(false);
            action("Cancel", v -> cancelModeling()).setTextColor(RED);
        } else if (repairingGeometry) {
            Button busy = action("Repairing geometry…", null);
            busy.setEnabled(false);
            Button cancel = action("Cancel", v -> cancelGeometryRepair());
            cancel.setTextColor(RED);
        } else if (importing) {
            Button busy = action("Loading model…", null);
            busy.setEnabled(false);
            Button cancel = action("Cancel", v -> cancelImportOnRequest());
            cancel.setTextColor(RED);
        } else if (model == null && (batchSlicing || slicing)) {
            Button busy = action(batchSlicing ? "Slicing plates…" : "Slicing…", null);
            busy.setEnabled(false);
            Button cancel = action("Cancel", v -> {
                if (batchSlicing) cancelBatchSlice(); else cancelSlice();
            });
            cancel.setTextColor(RED);
        } else if (model == null) {
            action("Import model", v -> openModel());
            action("A1 3D", v -> showPrinterStudy());
            action("Model", v -> showModelWorkbench());
            action("Library", v -> showModelLibrary());
            action("Profile", v -> showProfileReview());
            action("Recipe", v -> showRecipe());
            action("Print readiness", v -> showPrinterReadiness());
            if (hasPrinterRecovery()) {
                Button review = action("Review printer job", v -> showPrinterStatus());
                review.setTextColor(RED);
            }
            addUploadedPrintAction();
        } else if (batchSlicing) {
            Button busy = action("Slicing plates…", null); busy.setEnabled(false);
            Button cancel = action("Cancel", v -> cancelBatchSlice()); cancel.setTextColor(RED);
        } else if (packaging) {
            Button busy = action("Checking the file…", null); busy.setEnabled(false);
            Button cancel = action("Cancel", v -> onBackPressed()); cancel.setTextColor(RED);
        } else if (slicing) {
            Button busy = action("Slicing…", null); busy.setEnabled(false);
            Button cancel = action("Cancel", v -> cancelSlice()); cancel.setTextColor(RED);
        } else if (slice == null) {
            action("Import another", v -> openModel());
            action("A1 3D", v -> showPrinterStudy());
            action("Model", v -> showModelWorkbench());
            action("Library", v -> showModelLibrary());
            action("Model 3D", v -> showImmersiveView());
            action("Print readiness", v -> showPrinterReadiness());
            addHistoryActions();
            action("Visualize", v -> showVisualization());
            if (model.parts != null && model.parts.length > 1) action("Parts", v -> showParts());
            if (model.parts != null && model.parts.length > 1) action("Arrange", v -> autoArrangeParts());
            action("Profile", v -> showProfileReview());
            action("Prepare", v -> showPrepare());
            Button sliceButton = action("Slice", v -> startSlice());
            sliceButton.setTextColor(GOLD);
            if (shownSlice.canComeBack()) action("Show last slice", v -> {
                status.setText(OPENING_SLICE);
                openFinishedSlice(true, true);
            });
            if (hasPrinterRecovery()) {
                Button review = action("Review printer job", v -> showPrinterStatus());
                review.setTextColor(RED);
            }
            addUploadedPrintAction();
        } else {
            action("Model", v -> showModelWorkbench());
            action("A1 3D", v -> showPrinterStudy());
            action("Library", v -> showModelLibrary());
            action("Model 3D", v -> showImmersiveView());
            action("Print readiness", v -> showPrinterReadiness());
            addHistoryActions();
            action("Visualize", v -> showVisualization());
            action("Prepare", v -> showPrepare());
            action("Profile", v -> showProfileReview());
            if (model.parts != null && model.parts.length > 1) action("Parts", v -> showParts());
            action("Print plan", v -> showPrintPlan());
            action("Inspect", v -> showInspection());
            action(viewport.isToolpathOnly() ? "Model view" : "Path view", v -> {
                viewport.setToolpathOnly(!viewport.isToolpathOnly());
                status.setText(viewport.isToolpathOnly() ? "Inspect  ·  top-down toolpath" : "Inspect  ·  model view");
                refreshActions();
            });
            action("Layer −", v -> changeLayer(-1));
            action("Layer +", v -> changeLayer(1));
            if (lastBatch != null && !lastBatch.plates.isEmpty()) {
                Button batch = action("Export all plates", v -> exportBatchArchive());
                if (batchPrintable()) batch.setTextColor(GOLD);
            }
            if (printActive && activePrinterTarget != null) {
                PrinterJobStore.Job activeJob = printerJobStore.load();
                if (activeJob != null && activeJob.state == PrinterTransport.State.PAUSED) {
                    Button resume = action("Resume print", v -> resumePrint());
                    resume.setTextColor(GOLD);
                } else if (activeJob != null && activeJob.state == PrinterTransport.State.RUNNING) {
                    Button pause = action("Pause print", v -> pausePrint());
                    pause.setTextColor(GOLD);
                }
                Button cancel = action("Cancel print", v -> cancelPrint());
                cancel.setTextColor(RED);
            } else if (printerBusy) {
                Button busy = action("Uploading…", null);
                busy.setEnabled(false);
            } else {
                PrinterJobStore.Job previousJob = printerJobStore.load();
                if (previousJob != null && previousJob.state == PrinterTransport.State.RECOVERY_REQUIRED) {
                    Button review = action("Review printer job", v -> showPrinterStatus());
                    review.setTextColor(RED);
                } else if (hasUploadedPrinterArtifact()) {
                    addUploadedPrintAction();
                } else if (printerReadinessReport().canSend()) {
                    Button send = action("Send to printer", v -> sendToPrinter());
                    send.setTextColor(GOLD);
                }
            }
            boolean printable = canPrint(slice);
            Button export = action(printable ? "Export .3mf" : "Save to look at", v -> exportPackage());
            if (printable) export.setTextColor(GOLD);
            action("Share package", v -> sharePackage());
            action("Try Bambu Handy", v -> shareToBambuHandy());
        }
        if (arcNavigation != null) arcNavigation.setContextLabel(arcContextLabel());
        updateLayerInspector();
    }

    private String arcContextLabel() {
        if (projectTransferring) return "Saving project";
        if (batchTransferring) return "Saving plates";
        if (visualizing) return "Visualizing";
        if (importing) return "Importing";
        if (modeling) return "Modeling";
        if (repairingGeometry) return "Repairing";
        if (batchSlicing) return "Slicing plates";
        if (slicing) return "Slicing";
        if (packaging) return "Checking the file";
        if (printerBusy) return "Sending job";
        if (printActive) return "Printer status";
        if (model == null) return "Start a project";
        return slice == null ? "Prepare" : "Inspect";
    }

    /**
     * The upper arc is deliberately a single, state-specific action. It is
     * not a menu: this preserves the visual hierarchy of the two-level Hyle
     * navigation and means a tap always advances the print workflow.
     */
    private void openArcContext() {
        if (projectTransferring || batchTransferring || visualizing || importing || modeling
                || repairingGeometry || batchSlicing || slicing || packaging || printerBusy || printActive) {
            showActiveArcOperation();
            return;
        }
        if (model == null) {
            openModel();
            return;
        }
        if (slice == null) {
            showPrepare();
            return;
        }
        showInspection();
    }

    /** Surface a long-running operation without reopening the global action menu. */
    private void showActiveArcOperation() {
        String label = arcContextLabel();
        Button cancel = findAction("Cancel");
        AlertDialog.Builder builder = new AlertDialog.Builder(this)
                .setTitle(label)
                .setMessage(label + " is in progress. Alloy will keep this work on-device and preserve the current project.")
                .setNegativeButton("Keep working", null);
        if (cancel != null && cancel.isEnabled()) {
            builder.setPositiveButton("Cancel", (dialog, which) -> cancel.performClick());
        } else if (printActive) {
            builder.setPositiveButton("View printer", (dialog, which) -> showPrinterStatus());
        } else {
            builder.setPositiveButton("OK", null);
        }
        builder.show();
    }

    private Button findAction(String label) {
        if (actions == null) return null;
        for (int index = 0; index < actions.getChildCount(); index++) {
            View child = actions.getChildAt(index);
            if (child instanceof Button && label.equals(((Button) child).getText().toString())) {
                return (Button) child;
            }
        }
        return null;
    }

    /** The lower ellipsis is the explicit overflow route, never the upper action. */
    private void showMoreActions() {
        if (actions == null || actions.getChildCount() == 0) return;
        ArrayList<String> labels = new ArrayList<>();
        ArrayList<View> destinations = new ArrayList<>();
        for (int index = 0; index < actions.getChildCount(); index++) {
            View child = actions.getChildAt(index);
            if (!(child instanceof Button)) continue;
            Button button = (Button) child;
            String label = button.getText().toString();
            // Primary destinations already have dedicated controls in the
            // lower curve or are the upper curve's direct next action.
            if ("Import model".equals(label) || "Import another".equals(label)
                    || "Prepare".equals(label) || "Inspect".equals(label)
                    || "Library".equals(label) || "Model".equals(label)
                    || "History".equals(label)) continue;
            if (!button.isEnabled()) label += "  ·  working";
            labels.add(label);
            destinations.add(button);
        }
        if (labels.isEmpty()) return;
        new AlertDialog.Builder(this)
                .setTitle("More")
                .setItems(labels.toArray(new String[0]), (dialog, which) -> {
                    View target = destinations.get(which);
                    if (target.isEnabled()) target.performClick();
                })
                .setNegativeButton("Close", null)
                .show();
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
        layerInspectorLabel.setText(resultMark(slice) + ViewWords.layer(slice, selected));
    }

    private void addHistoryActions() {
        if (modelHistoryStore == null || model == null) return;
        boolean undo = modelHistoryStore.canUndo(activePlateIndex);
        boolean redo = modelHistoryStore.canRedo(activePlateIndex);
        if (undo) {
            Button button = action("Undo", v -> undoModel());
            button.setTextColor(GOLD);
        }
        if (redo) {
            Button button = action("Redo", v -> redoModel());
            button.setTextColor(GOLD);
        }
        if (undo || redo) action("History", v -> showModelHistory());
    }

    private void sendToPrinter() {
        PrinterReadiness.Report readiness = printerReadinessReport();
        if (!readiness.canSend()) {
            Toast.makeText(this, readiness.summary(), Toast.LENGTH_LONG).show();
            showPrinterReadiness();
            return;
        }
        PrinterCredentialStore.Credentials credentials = savedCredentials();
        if (credentials == null) {
            Toast.makeText(this, "Pair a printer and slice a validated artifact first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (!credentials.hasCertificatePin()) {
            Toast.makeText(this, "Add the printer's SHA-256 certificate pin before physical printing", Toast.LENGTH_LONG).show();
            showPrinterPairing();
            return;
        }
        PrinterJobStore.Job previousJob = printerJobStore.load();
        if (previousJob != null && previousJob.state == PrinterTransport.State.RECOVERY_REQUIRED) {
            Toast.makeText(this, "Review the unconfirmed printer job in Printer status first", Toast.LENGTH_LONG).show();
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
            Toast.makeText(this, "Pair a printer and slice a validated artifact first", Toast.LENGTH_SHORT).show();
            return;
        }
        // A slice can finish while nothing is on screen, so its package may still lack the picture a Bambu printer shows.
        withPackage("Printer  ·  checking the package…", "Printer preview staging failed", null, artifact -> {
            if (BuildConfig.PHYSICAL_PILOT_ENABLED) {
                follow(new AlertDialog.Builder(this)
                        .setTitle("Upload controlled pilot package?")
                        .setMessage("PILOT BUILD · This can upload only the pinned bundled A1 Mini PLA fixture with supports off. It collects acceptance evidence; it does not qualify ordinary direct printing.")
                        .setNegativeButton("Cancel", null)
                        .setPositiveButton("Upload pilot", (dialog, which) -> beginPrinterUpload(credentials))
                        .show(), OpenForms.About.SLICE);
                return;
            }
            beginPrinterUpload(credentials);
        });
    }

    private void beginPrinterUpload(PrinterCredentialStore.Credentials credentials) {
        PrinterReadiness.Report readiness = printerReadinessReport();
        if (!readiness.canSend() || credentials == null || stagedArtifact == null) {
            Toast.makeText(this, readiness.summary(), Toast.LENGTH_LONG).show();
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
            status.setText("Printer  ·  uploading artifact…");
            PrinterJobService.startUpload(this, jobId);
        } catch (Exception error) {
            try { printerJobStore.update(PrinterTransport.State.FAILED, "Printer upload could not start: " + error.getMessage(), ""); }
            catch (Exception ignored) { }
            activePrinterTarget = null;
            activePrinterJobId = null;
            printActive = false;
            printerBusy = false;
            refreshActions();
            Toast.makeText(this, "Printer upload could not start: " + error.getMessage(), Toast.LENGTH_LONG).show();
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
        if (BuildConfig.PHYSICAL_PILOT_ENABLED) {
            message.append("\nPILOT BUILD · This lane is only for collecting A1 Mini acceptance evidence with an immutable bundled fixture. It is excluded from production and does not qualify general direct printing.");
        } else {
            message.append("\nThis checklist is local and fail-closed. A1, A1 Mini and P1S are planning profiles; only the A1 Mini/N1 physical-pilot lane has an acceptance path. A green checklist still requires the target A1 Mini's physical acceptance evidence before this build can be promoted.");
        }
        AlertDialog.Builder dialog = new AlertDialog.Builder(this)
                .setTitle("Print readiness")
                .setMessage(message.toString())
                .setNegativeButton("Close", null);
        if (savedCredentials() == null) {
            dialog.setPositiveButton("Pair printer", (ignored, which) -> showPrinterPairing());
        } else {
            dialog.setPositiveButton("Printer status", (ignored, which) -> showPrinterStatus());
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
            Button review = action("Print readiness", v -> showPrinterReadiness());
            review.setTextColor(RED);
            return;
        }
        Button start = action("Start uploaded print", v -> showStartConfirmation(target,
                job.remotePath.length() == 0 ? "/" + recoveredArtifact.displayName : job.remotePath,
                recoveredArtifact, job.jobId));
        start.setTextColor(GOLD);
    }

    private void showStartConfirmation(PrinterTransport.PrinterTarget target, String remotePath,
                                       PrinterTransport.Artifact artifact, String jobId) {
        if (target == null || artifact == null || jobId == null) return;
        PrinterReadiness.Report readiness = printerReadinessReport(artifact);
        if (!readiness.canSend()) {
            Toast.makeText(this, readiness.summary(), Toast.LENGTH_LONG).show();
            showPrinterReadiness();
            return;
        }
        new AlertDialog.Builder(this)
                .setTitle("Start print?")
                .setMessage((BuildConfig.PHYSICAL_PILOT_ENABLED
                        ? "PILOT BUILD · This is an acceptance fixture, not a qualified direct-send job.\n\n" : "")
                        + "The artifact was uploaded to " + target.name + ". The printer must confirm PREPARE/RUNNING telemetry before Alloy reports a start.")
                .setNegativeButton("Keep uploaded", (dialog, which) -> {
                    if (!printerJobStore.updateIfMatches(jobId, target, artifact, PrinterTransport.State.UPLOADED,
                            "Artifact uploaded; start was not requested", remotePath)) return;
                    activePrinterTarget = null;
                    activePrinterJobId = null;
                    printerBusy = false;
                    refreshActions();
                })
                .setPositiveButton("Start", (dialog, which) -> {
                    PrinterJobStore.Job current = printerJobStore.load();
                    if (current == null || !jobId.equals(current.jobId) || current.state != PrinterTransport.State.UPLOADED) {
                        Toast.makeText(this, "This printer job is no longer active", Toast.LENGTH_LONG).show();
                        return;
                    }
                    PrinterReadiness.Report latest = printerReadinessReport(artifact);
                    if (!latest.canSend()) {
                        Toast.makeText(this, latest.summary(), Toast.LENGTH_LONG).show();
                        showPrinterReadiness();
                        return;
                    }
                    printActive = true;
                    printerBusy = true;
                    refreshActions();
                    status.setText("Printer  ·  requesting start…");
                    try {
                        PrinterJobService.startPrint(this, jobId);
                    } catch (Exception error) {
                        printActive = false;
                        printerBusy = false;
                        activePrinterTarget = null;
                        activePrinterJobId = null;
                        refreshActions();
                        Toast.makeText(this, "Print start could not begin: " + error.getMessage(), Toast.LENGTH_LONG).show();
                    }
                })
                .show();
    }

    private void cancelPrint() {
        if (!printActive || activePrinterTarget == null || activePrinterJobId == null) return;
        final String jobId = activePrinterJobId;
        status.setText("Printer  ·  requesting cancellation…");
        try {
            PrinterJobService.cancelPrint(this, jobId);
        } catch (Exception error) {
            Toast.makeText(this, "Cancellation could not begin: " + error.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void pausePrint() {
        if (!printActive || activePrinterTarget == null || activePrinterJobId == null) return;
        final String jobId = activePrinterJobId;
        status.setText("Printer  ·  requesting pause…");
        try {
            PrinterJobService.pausePrint(this, jobId);
        } catch (Exception error) {
            Toast.makeText(this, "Pause could not begin: " + error.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void resumePrint() {
        if (!printActive || activePrinterTarget == null || activePrinterJobId == null) return;
        final String jobId = activePrinterJobId;
        status.setText("Printer  ·  requesting resume…");
        try {
            PrinterJobService.resumePrint(this, jobId);
        } catch (Exception error) {
            Toast.makeText(this, "Resume could not begin: " + error.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void openModel() {
        if (printerBusy || slicing || batchSlicing || batchTransferring || profileImporting) {
            Toast.makeText(this, "Finish or cancel the active printer job first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (importing) {
            Toast.makeText(this, "Finish or cancel the current model import first", Toast.LENGTH_SHORT).show();
            return;
        }
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT); intent.addCategory(Intent.CATEGORY_OPENABLE); intent.setType("*/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        // No list of file types: phones disagree on what an .stl, .obj or .3mf is, and a type that is not on the list is greyed out.
        // What the file really is shows when it is opened.
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startActivityForResult(intent, REQUEST_OPEN);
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
        if (request == REQUEST_OPEN) {
            ArrayList<Uri> uris = new ArrayList<>();
            if (data.getClipData() != null) {
                for (int index = 0; index < data.getClipData().getItemCount(); index++)
                    uris.add(data.getClipData().getItemAt(index).getUri());
            } else if (data.getData() != null) {
                uris.add(data.getData());
            }
            if (uris.isEmpty()) return;
            for (Uri uri : uris) rememberUriPermission(uri, data.getFlags());
            whenRestored(() -> importUris(uris, null, null));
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
            Toast.makeText(this, "Finish the current operation first", Toast.LENGTH_SHORT).show();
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
        status.setText("Profile  ·  importing Bambu preset chain…");
        refreshActions();
        profileImportTimeoutRunnable = () -> {
            synchronized (MainActivity.this) {
                if (importId != activeProfileImportId || !profileImporting || isFinishing()) return;
            }
            cancelProfileImport();
            Toast.makeText(MainActivity.this,
                    "Profile import timed out. Check the selected files and try again.",
                    Toast.LENGTH_LONG).show();
        };
        mainHandler.postDelayed(profileImportTimeoutRunnable, 60_000L);
        activeProfileImport = importExecutor.submit(() -> {
            try {
                byte[][] documents = new byte[sources.size()][];
                for (int index = 0; index < sources.size(); index++) {
                    try (InputStream input = OtherApps.open(getContentResolver(), sources.get(index))) {
                        if (input == null) throw new IOException("A selected profile could not be opened");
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
                        status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
                        refreshActions();
                        showProfileImportFailure(error);
                        return;
                    }
                    useProfile(imported);
                    status.setText("Profile  ·  imported · review required");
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
                    status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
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
        status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
        refreshActions();
    }

    /** Persist a normalized profile with a same-directory temporary replacement. */
    private void writeImportedProfile(ProfileCatalog.Profile imported, byte[] normalized) throws IOException {
        if (imported == null || normalized == null || normalized.length == 0)
            throw new IOException("The imported profile is empty");
        java.io.File destination = new java.io.File(getFilesDir(), IMPORTED_PROFILE_FILE);
        java.io.File parent = destination.getParentFile();
        if (parent != null && !parent.isDirectory() && !parent.mkdirs() && !parent.isDirectory())
            throw new IOException("The private profile store could not be created");
        if (parent == null) throw new IOException("The private profile store has no parent");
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
            Toast.makeText(this, "Reset the imported profile before selecting a bundled planning profile", Toast.LENGTH_LONG).show();
            return;
        }
        try {
            List<ProfileCatalog.Profile> choices = ProfileCatalog.loadInitial(getAssets());
            String[] labels = new String[choices.size()];
            for (int index = 0; index < choices.size(); index++) {
                ProfileCatalog.Profile choice = choices.get(index);
                labels[index] = choice.name + "\nPlanning / inspection only · direct printing remains locked";
            }
            follow(new ListDialog(this, "Select planning printer", "This changes the build envelope and starter PLA recipe. It clears the current slice for review; it does not pair, send to, or qualify a physical printer.")
                    .setItems(labels, (ignored, which) -> applyBundledProfile(choices.get(which)))
                    .setNegativeButton("Cancel", null)
                    .show(), OpenForms.About.RECIPE);
        } catch (Exception error) {
            Toast.makeText(this, "Bundled profiles are unavailable: " + error.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void showMaterialRecipePicker() {
        if (profile == null) {
            Toast.makeText(this, "Select a planning printer first", Toast.LENGTH_LONG).show();
            return;
        }
        if (importedProfileActive()) {
            Toast.makeText(this, "Reset the imported preset before choosing a bundled recipe", Toast.LENGTH_LONG).show();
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
            follow(new ListDialog(this, printerName + " material recipe", materialRecipePickerGuidance(profile.printerId))
                    .setItems(labels, (ignored, which) -> {
                        if (which >= 0 && which < choices.size()) applyBundledProfile(choices.get(which));
                    })
                    .setNegativeButton("Cancel", null)
                    .show(), OpenForms.About.RECIPE);
        } catch (Exception error) {
            Toast.makeText(this, "Material recipes are unavailable: " + error.getMessage(), Toast.LENGTH_LONG).show();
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
        if (override.exists() && !override.delete()) throw new IOException("The private profile override could not be removed");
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
            modelMeta.setText(viewportDisplayName(model.displayName) + "\n" + profileShortLabel());
            details.setText(modelDetails(model));
        } else {
            modelMeta.setText("NEW PROJECT\n" + profileShortLabel());
            details.setText(emptyPlateDetails());
        }
        updateRecipeMarkers();
    }

    private void applyBundledProfile(ProfileCatalog.Profile selected) {
        if (selected == null || editsWait()) return;
        try {
            rememberProfile(selected);
        } catch (IOException error) {
            Toast.makeText(this, "The profile could not be selected: " + error.getMessage(), Toast.LENGTH_LONG).show();
            return;
        }
        useProfile(selected);
        status.setText("Prepare  ·  " + profilePrinterLabel() + " planning profile selected; re-slice to review");
        refreshActions();
        Toast.makeText(this, "Planning profile selected · direct printing remains locked", Toast.LENGTH_LONG).show();
    }

    private void showProfileReview() {
        if (profile == null) {
            new AlertDialog.Builder(this).setTitle("Active profile")
                    .setMessage("The bundled fallback profile is unavailable. Slicing and printing are blocked until a valid profile is loaded.")
                    .setPositiveButton("Done", null).show();
            return;
        }
        String statusLabel = profile.verified ? "verified" : "review required · source-backed";
        String message = profile.name
                + "\n\nPrinter envelope\n" + profile.buildVolumeLabel()
                + "\nNozzle " + String.format(Locale.US, "%.2f mm", profile.nozzle)
                + "\n\nMaterial\n" + profile.filamentName + " · " + profile.material
                + "\n\nProfile status\n" + statusLabel
                + "\nSource\n" + profile.provenanceSource
                + "\nRevision\n" + profile.provenanceRevision
                + "\n\nOnly allowlisted scalar settings are projected into the native engine. G-code templates and unknown settings stay out of the job package.";
        AlertDialog.Builder dialog = new AlertDialog.Builder(this)
                .setTitle("Active profile")
                .setMessage(message)
                .setNegativeButton("Close", null)
                .setPositiveButton("Export JSON", (ignored, which) -> openProfileExport());
        if (importedProfileActive()) {
            dialog.setNeutralButton("Reset to bundled", (ignored, which) -> resetImportedProfile());
        } else {
            dialog.setNeutralButton("Select planning printer", (ignored, which) -> showBundledProfilePicker());
        }
        follow(dialog.show(), OpenForms.About.RECIPE);
    }

    private void openProfileExport() {
        if (profile == null) {
            Toast.makeText(this, "There is no active profile to export", Toast.LENGTH_SHORT).show();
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
            nothingSaved(uri, "Profile export failed: " + JobFailure.reason(error));
            return;
        }
        saveTo(uri, data, "Exported normalized Alloy profile", "Profile export failed");
    }

    private void resetImportedProfile() {
        if (editsWait()) return;
        if (!importedProfileActive()) {
            Toast.makeText(this, "A bundled planning profile is already active", Toast.LENGTH_SHORT).show();
            return;
        }
        follow(new AlertDialog.Builder(this)
                .setTitle("Reset imported profile?")
                    .setMessage("This removes only Alloy's private imported-profile override and restores the selected bundled planning profile. Saved models, plates, project archives, and inventory remain unchanged. Any slice must be reviewed again.")
                .setNegativeButton("Keep it", null)
                .setPositiveButton("Reset profile", (ignored, which) -> {
                    try {
                        android.content.SharedPreferences profilePreferences = getPreferences(MODE_PRIVATE);
                        String bundledPrinterId = profilePreferences.getString(BUNDLED_PROFILE_PRINTER_ID, "bambu.a1-mini");
                        String bundledProfileId = profilePreferences.getString(BUNDLED_PROFILE_ID, "");
                        ProfileCatalog.Profile restored = bundledProfileId.isEmpty()
                                ? ProfileCatalog.loadInitialByPrinterId(getAssets(), bundledPrinterId)
                                : ProfileCatalog.loadPlanningById(getAssets(), bundledProfileId);
                        rememberProfile(restored);
                        useProfile(restored);
                        status.setText(model == null ? "Profile  ·  bundled planning profile restored" : "Prepare  ·  recipe reset, review model");
                        refreshActions();
                        Toast.makeText(this, "Bundled planning profile restored", Toast.LENGTH_LONG).show();
                    } catch (Exception error) {
                        Toast.makeText(this, "Profile reset failed: " + error.getMessage(), Toast.LENGTH_LONG).show();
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
        String leaving = current.names.size() > 1 ? current.names.size() + " models" : current.names.get(0);
        AlertDialog.Builder question = new AlertDialog.Builder(this)
                .setTitle("Replace what is on " + currentPlateLabel() + "?")
                .setMessage(arriving + " takes the place of " + leaving + ". Undo brings it back.")
                .setNegativeButton("Cancel", (dialog, which) -> incomingModels = null)
                .setOnCancelListener(dialog -> incomingModels = null)
                .setPositiveButton("Replace", (dialog, which) -> { if (!openingWaits()) loadUris(uris, names, false, pilotFixtureAssetPath); });
        if (plateStore.plates().size() < PlateStore.MAX_PLATES)
            question.setNeutralButton("Use a new plate", (dialog, which) -> {
                if (openingWaits()) return;
                // Without a new plate the model would land on the one it was meant to leave alone.
                if (createPlate()) loadUris(uris, names, false, pilotFixtureAssetPath);
                else incomingModels = null;
            });
        question.show();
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

    private void loadUris(ArrayList<Uri> uris, ArrayList<String> preferredNames, boolean restoreTransform,
                          String pilotFixtureAssetPath) {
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
        status.setText("Import  ·  reading model…");
        refreshActions();
        importTimeoutRunnable = () -> {
            synchronized (MainActivity.this) {
                if (importId != activeImportId || !importing || isFinishing()) return;
            }
            cancelImport();
            Toast.makeText(MainActivity.this,
                    "Model import timed out. Check the file provider or try a smaller model.",
                    Toast.LENGTH_LONG).show();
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
                if (uri == null) throw new IllegalArgumentException("A selected model URI is missing");
                String preferred = requestedNames != null && index < requestedNames.size() ? requestedNames.get(index) : null;
                String name = preferred == null || preferred.trim().length() == 0 ? displayName(uri) : preferred;
                try (InputStream raw = OtherApps.open(getContentResolver(), uri)) {
                    if (raw == null) throw new IllegalArgumentException("The selected file could not be opened");
                    java.io.BufferedInputStream probe = new java.io.BufferedInputStream(raw);
                    boolean direct3mf = ModelBundleExtractor.isOwnCopy(getFilesDir(), uri)
                            || ModelBundleExtractor.isDirect3mf(name, OtherApps.askFor(10_000L, "", () -> getContentResolver().getType(uri))) || isPackage3mf(probe, uri);
                    if (ModelBundleExtractor.isZip(probe) && !direct3mf) {
                        if (name.toLowerCase(Locale.US).endsWith(".alloy.zip"))
                            throw new IOException("This is an Alloy project archive; use Open project archive");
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
            String projectName = names.size() == 1 ? names.get(0) : "Project · " + names.size() + " models";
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
                    // A new import is a visual handoff as much as it is a
                    // preparation event. Land on the object-first surface so
                    // a supplied box, part, assembly or CAD conversion is
                    // immediately inspectable; restored projects still open
                    // in the normal workspace to preserve their task context.
                    final boolean study = !restoreTransform && !openingPrivateA1Study;
                    Runnable land = () -> {
                        if (study && !isFinishing() && model != null && !importing && !slicing && !batchSlicing) showImmersiveView();
                    };
                    if (restoreTransform || !reviewOpenedFile(review, land)) mainHandler.postDelayed(land, 120L);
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
                        status.setText("Prepare  ·  saved model needs review");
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
                    if (!back) status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
                    pruneModelCache();
                    refreshActions();
                    if (restoreTransform && model == null && !back) {
                        // Keep the saved URI/project intact for a later retry,
                        // but never strand a phone-only session on an empty
                        // workspace because a provider document disappeared.
                        loadShowcaseWithoutReplacingSavedProject();
                        status.setText("Prepare  ·  saved model needs review");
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
                status.setText("Prepare  ·  printer and recipe from the file");
                refreshActions();
            } catch (IOException error) {
                Toast.makeText(this, "The file's recipe could not be used: " + error.getMessage(), Toast.LENGTH_LONG).show();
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
        if (materialized == null) throw new IOException("Imported model is missing");
        if (!".step".equals(materialized.extension)) return materialized;
        return NativeStepImporter.convertTo3mf(getFilesDir(), materialized, importConfig, displayName);
    }

    private static void rejectUnsupportedMultiPlateBambuProject(java.io.File packageFile) throws IOException {
        if (BambuPlateAssignmentExtractor.hasMultiplePlates(packageFile))
            throw new IOException("This Bambu 3MF contains multiple plates. Alloy does not yet preserve "
                    + "per-plate object assignments. Export each plate as a separate 3MF and import them one at a time.");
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
            status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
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
        final int safeStep = Math.max(0, Math.min(4, step));
        final Dialog dialog = new Dialog(this);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout page = learnPage();
        TextView eyebrow = label("WELCOME TO ALLOY  ·  " + (safeStep + 1) + " / 5", 10, MUTED);
        eyebrow.setLetterSpacing(0.10f);
        page.addView(eyebrow, atLeast(eyebrow, -1, 26));

        String title;
        String body;
        if (safeStep == 0) {
            title = "Your print workshop, on your phone";
            body = "Import a model, arrange real geometry, prepare a plate and inspect the result without needing a desktop. Start with a small, familiar object and keep the printer in view for any physical work.";
        } else if (safeStep == 1) {
            title = "Pair later, or explore now";
            body = "You can use Library, 3D planning and Learn without pairing a printer. Pairing is only for a future qualified LAN route; Alloy will ask for printer details and notifications when there is a clear reason, never during this tour.";
        } else if (safeStep == 2) {
            title = "Match the physical setup";
            body = "A printer name is not enough. Before slicing, identify the printer, nozzle, build plate, material and feed route in front of you. The active profile changes the printable envelope, but it cannot verify the machine automatically.";
        } else if (safeStep == 3) {
            title = "Start with one understandable object";
            body = "Import a small model (" + ModelFormats.list(BuildConfig.NATIVE_ENGINE_ENABLED) + "), or choose a Library model. Place it inside the real plate boundary, then inspect the first layer, thin features, bridges and warnings after slicing.";
        } else {
            title = "Review before any physical step";
            body = "A recipe, estimate, preview and export are planning tools. A direct printer job stays locked until the exact printer, profile, native engine, package and physical evidence are qualified. A lock is a safety boundary, not an error to bypass.";
        }
        TextView heading = label(title, 25, TEXT);
        heading.setTypeface(null, android.graphics.Typeface.BOLD);
        heading.setLineSpacing(dp(3), 1f);
        page.addView(heading, new LinearLayout.LayoutParams(-1, -2));
        TextView intro = label(body, 14, MUTED);
        intro.setLineSpacing(dp(4), 1f);
        LinearLayout.LayoutParams introLp = new LinearLayout.LayoutParams(-1, -2);
        introLp.topMargin = dp(12);
        page.addView(intro, introLp);
        boolean feedArtwork = safeStep == 1 || safeStep == 2 || safeStep == 4;
        addLearnArtwork(page, feedArtwork ? "learn/material-feed-route-v1.png" : "learn/first-layer-hotend-v1.png",
                feedArtwork ? "Illustration of a spool and feed route" : "Illustration of a hotend placing a line");

        TextView boundary = label(safeStep == 4
                        ? "DIRECT PRINTING REMAINS FAIL-CLOSED UNTIL ITS SEPARATE EVIDENCE GATES PASS"
                        : "NO NOTIFICATIONS OR PRINTER PERMISSIONS ARE REQUESTED DURING ONBOARDING",
                10, safeStep == 4 ? RED : INK);
        boundary.setLetterSpacing(0.06f);
        boundary.setLineSpacing(dp(2), 1f);
        LinearLayout.LayoutParams boundaryLp = new LinearLayout.LayoutParams(-1, -2);
        boundaryLp.topMargin = dp(8);
        page.addView(boundary, boundaryLp);

        LinearLayout actions = new LinearLayout(this);
        actions.setGravity(Gravity.CENTER_VERTICAL);
        actions.setPadding(0, dp(18), 0, 0);
        Button skip = dialogButton(safeStep == 4 ? "Not now" : "Skip tour", v -> {
            finishFirstRunOnboarding();
            dialog.dismiss();
        });
        actions.addView(skip, atLeast(skip, 0, 50, 1f));
        Button next = dialogButton(safeStep == 4 ? "Open Library" : "Continue", v -> {
            if (safeStep < 4) {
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
        next.setTypeface(null, android.graphics.Typeface.BOLD);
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
            TextView eyebrow = label("LEARN · OFFLINE FIELD GUIDE", 10, MUTED);
            eyebrow.setLetterSpacing(0.10f);
            page.addView(eyebrow, atLeast(eyebrow, -1, 24));
            TextView title = label("A calm start, when you need it", 22, TEXT);
            title.setTypeface(null, android.graphics.Typeface.BOLD);
            page.addView(title, atLeast(title, -1, 38));
            TextView intro = label("Short, source-labelled guidance for preparing a model, choosing material and recognising when to stop. Learning never unlocks physical printing.", 13, MUTED);
            intro.setLineSpacing(dp(3), 1f);
            page.addView(intro, new LinearLayout.LayoutParams(-1, -2));
            addLearnArtwork(page, "learn/first-layer-hotend-v1.png", "Illustration of a hotend placing a first-layer line");

            addLearnButton(page, "Replay welcome", "A short, skippable tour of the safe phone-first route", v -> { dialog.dismiss(); showFirstRunOnboarding(0); });
            addLearnButton(page, "Start here", "A first-print checklist with no hidden promises", v -> showLearnArticles(dialog, catalog.ofKind("start"), "Start here"));
            addLearnButton(page, "Quick cheat sheet", "Plain-language layers, materials, supports and first-layer basics", v -> showLearnArticles(dialog, catalog.ofKind("cheatsheet"), "Quick cheat sheet"));
            addLearnButton(page, "FAQ · Common questions", "Clear answers about files, slicing, materials and sending", v -> showLearnArticles(dialog, catalog.ofKind("faq"), "FAQ"));
            addLearnButton(page, "Materials & compatibility", "A1 mini, A1 and P1S records; Bambu capability is separate from Alloy send approval", v -> showMaterials(dialog));
            addLearnButton(page, "Fix a symptom", "Search by what you see. Hard-stop guidance comes first.", v -> showTroubleshooting(dialog, catalog));
            TextView boundary = label("Safety boundary · Never remove a certificate, readiness gate or physical safeguard to continue. Use the printer and current manufacturer guidance as the source of truth during a fault.", 11, RED);
            boundary.setPadding(dp(4), dp(12), dp(4), dp(8));
            page.addView(boundary, new LinearLayout.LayoutParams(-1, -2));
            Button close = dialogButton("Done", v -> dialog.dismiss());
            page.addView(close, atLeast(close, -1, 48));
            setDialogPage(dialog, page);
        } catch (IOException error) {
            Toast.makeText(this, "Learn is unavailable: " + error.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private LinearLayout learnPage() {
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(20), dp(18), dp(20), dp(24));
        content.setBackgroundColor(BG);
        return content;
    }

    // Dialog accepts the content root directly; wrapping makes long articles
    // readable with large text and keeps the action rail off the content.
    private void setDialogPage(Dialog dialog, LinearLayout content) {
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(content, new ScrollView.LayoutParams(-1, -2));
        scroll.setBackgroundColor(BG);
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
        Button button = dialogButton(title + "\n" + detail, listener);
        button.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        button.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
        button.setTextSize(14);
        button.setPadding(dp(16), dp(8), dp(16), dp(8));
        button.setMinHeight(dp(68));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.topMargin = dp(10);
        page.addView(button, lp);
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
            image.setBackground(round(PANEL, Color.rgb(226, 222, 213), 1, 22));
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
        TextView eyebrow = label("LEARN · " + heading.toUpperCase(Locale.US), 10, MUTED);
        eyebrow.setLetterSpacing(0.10f); page.addView(eyebrow, atLeast(eyebrow, -1, 24));
        TextView title = label(heading, 22, TEXT); title.setTypeface(null, android.graphics.Typeface.BOLD);
        page.addView(title, atLeast(title, -1, 40));
        for (LearningCatalog.Article article : articles) addLearnArticle(page, article);
        Button back = dialogButton("Back to Learn", v -> { dialog.dismiss(); showLearnHub(); });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2); lp.topMargin = dp(12); page.addView(back, lp);
        setDialogPage(dialog, page);
    }

    private void addLearnArticle(LinearLayout page, LearningCatalog.Article article) {
        LinearLayout card = new LinearLayout(this); card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(14), dp(13), dp(14), dp(13)); card.setBackground(round(SURFACE, Color.rgb(226, 222, 213), 1, 18));
        TextView safety = label(article.safety.toUpperCase(Locale.US), 10, "Hard stop".equals(article.safety) ? RED : AMBER);
        safety.setLetterSpacing(0.10f); card.addView(safety);
        TextView title = label(article.title, 17, TEXT); title.setTypeface(null, android.graphics.Typeface.BOLD);
        title.setPadding(0, dp(4), 0, dp(5)); card.addView(title);
        TextView summary = label(article.summary, 13, MUTED); summary.setLineSpacing(dp(3), 1f); card.addView(summary);
        if (article.artwork.length() > 0) {
            addLearnArtwork(card, article.artwork, article.title + ". " + article.summary
                    + (article.visualNote.isEmpty() ? "" : ". " + article.visualNote));
            if (!article.visualNote.isEmpty()) {
                TextView visualNote = label(article.visualNote, 11, MUTED);
                visualNote.setLineSpacing(dp(2), 1f);
                visualNote.setPadding(dp(2), dp(2), dp(2), dp(2));
                card.addView(visualNote);
            }
        } else {
            addLearnDiagram(card, article);
        }
        TextView next = label("SAFE NEXT STEPS", 10, INK); next.setLetterSpacing(0.08f); next.setPadding(0, dp(10), 0, dp(2)); card.addView(next);
        for (int i = 0; i < article.steps.size(); i++) {
            TextView step = label((i + 1) + ". " + article.steps.get(i), 13, TEXT); step.setPadding(0, dp(3), 0, 0); step.setLineSpacing(dp(2), 1f); card.addView(step);
        }
        TextView scope = label("Scope · " + article.scope + "\nSource · " + article.source, 10, MUTED);
        scope.setPadding(0, dp(10), 0, 0); scope.setLineSpacing(dp(2), 1f); card.addView(scope);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2); lp.topMargin = dp(12); page.addView(card, lp);
    }

    /** Every text-only field-guide article gets an offline visual and accessible equivalent. */
    private void addLearnDiagram(LinearLayout page, LearningCatalog.Article article) {
        LearningIllustrationView illustration = new LearningIllustrationView(this, article.id,
                "Diagram for " + article.title + ". " + article.summary);
        illustration.setBackground(round(PANEL, Color.rgb(226, 222, 213), 1, 18));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, dp(144));
        lp.topMargin = dp(14); lp.bottomMargin = dp(4);
        page.addView(illustration, lp);
    }

    private void showTroubleshooting(Dialog parent, LearningCatalog catalog) {
        parent.dismiss();
        final Dialog dialog = new Dialog(this); dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout page = learnPage();
        TextView eyebrow = label("LEARN · SYMPTOM FIRST", 10, MUTED); eyebrow.setLetterSpacing(0.10f); page.addView(eyebrow, atLeast(eyebrow, -1, 24));
        TextView title = label("What are you seeing?", 22, TEXT); title.setTypeface(null, android.graphics.Typeface.BOLD); page.addView(title, atLeast(title, -1, 42));
        EditText search = new EditText(dialogContext()); search.setHint("Search: lifting, stringing, collision, pairing"); search.setTextColor(TEXT); search.setHintTextColor(MUTED); search.setSingleLine(true); search.setContentDescription("Search troubleshooting symptoms");
        search.setBackground(round(SURFACE, Color.rgb(226, 222, 213), 1, 14)); search.setPadding(dp(14), 0, dp(14), 0); page.addView(search, atLeast(search, -1, 52));
        TextView resultStatus = label("", 11, MUTED);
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
            status.setText("Safety stop checks · search to narrow by symptom");
        } else {
            status.setText(matches.size() + (matches.size() == 1 ? " matching guide" : " matching guides"));
        }
        for (LearningCatalog.Article article : matches) addLearnArticle(results, article);
        if (!trimmed.isEmpty() && matches.isEmpty()) {
            TextView empty = label("No exact offline match. If the printer is hot, moving, smoking, colliding, or has damaged wiring, stop and use current manufacturer support.", 13, RED);
            empty.setPadding(0, dp(14), 0, 0); results.addView(empty);
        }
    }

    private void showMaterials(Dialog parent) {
        parent.dismiss();
        try {
            PrinterCapabilityCatalog catalog = PrinterCapabilityCatalog.load(getAssets());
            final Dialog dialog = new Dialog(this); dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
            LinearLayout page = learnPage();
            TextView eyebrow = label("LEARN · MATERIALS & COMPATIBILITY", 10, MUTED); eyebrow.setLetterSpacing(0.10f); page.addView(eyebrow, atLeast(eyebrow, -1, 24));
            TextView title = label("Choose a known setup", 22, TEXT); title.setTypeface(null, android.graphics.Typeface.BOLD); page.addView(title, atLeast(title, -1, 42));
            TextView note = label("Bambu-published capability is not an Alloy direct-send approval. Every record below remains blocked until its printer, profile, native engine and physical evidence gates pass.", 13, RED); note.setLineSpacing(dp(3), 1f); page.addView(note, new LinearLayout.LayoutParams(-1, -2));
            addLearnArtwork(page, "learn/material-feed-route-v1.png", "Illustration of material spool and feed route");
            for (PrinterCapabilityCatalog.Printer printer : catalog.printers) addPrinterCapability(page, printer);
            Button back = dialogButton("Back to Learn", v -> { dialog.dismiss(); showLearnHub(); }); LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2); lp.topMargin = dp(12); page.addView(back, lp);
            setDialogPage(dialog, page);
        } catch (IOException error) { Toast.makeText(this, "Material catalog is unavailable: " + error.getMessage(), Toast.LENGTH_LONG).show(); }
    }

    private void addPrinterCapability(LinearLayout page, PrinterCapabilityCatalog.Printer printer) {
        LinearLayout card = new LinearLayout(this); card.setOrientation(LinearLayout.VERTICAL); card.setPadding(dp(14), dp(13), dp(14), dp(13)); card.setBackground(round(SURFACE, Color.rgb(226, 222, 213), 1, 18));
        TextView name = label(printer.name, 18, TEXT); name.setTypeface(null, android.graphics.Typeface.BOLD); card.addView(name);
        TextView facts = label(printer.buildVolume + " · " + printer.nozzle + " · Bed " + printer.bed, 12, MUTED); facts.setPadding(0, dp(3), 0, 0); card.addView(facts);
        TextView direct = label("ALLOY DIRECT SEND · " + printer.directSendState, 10, RED); direct.setLetterSpacing(0.07f); direct.setPadding(0, dp(10), 0, dp(4)); card.addView(direct);
        for (PrinterCapabilityCatalog.Material material : printer.materials) { TextView row = label(material.name + "\nBambu printer: " + material.bambuStatus + (material.amsLiteStatus.isEmpty() ? "" : " · AMS Lite: " + material.amsLiteStatus) + " · Alloy send: " + material.directSendState + "\n" + material.note, 12, TEXT); row.setPadding(0, dp(7), 0, 0); row.setLineSpacing(dp(2), 1f); card.addView(row); }
        String amsLiteSourceUrl = printer.materials.isEmpty() ? "" : printer.materials.get(0).amsLiteSourceUrl;
        if (!amsLiteSourceUrl.isEmpty()) {
            final String sourceUrl = amsLiteSourceUrl;
            TextView feedSource = label("AMS Lite handling is feeder guidance only; it does not override this printer's material rating.", 11, MUTED);
            feedSource.setPadding(0, dp(8), 0, 0); card.addView(feedSource);
            Button sourceButton = dialogButton("Open official AMS Lite material list", v -> openCapabilitySource(sourceUrl));
            LinearLayout.LayoutParams sourceLp = new LinearLayout.LayoutParams(-1, -2); sourceLp.topMargin = dp(6); card.addView(sourceButton, sourceLp);
        }
        TextView routes = label("SPOOL / FEED ROUTES", 10, INK); routes.setLetterSpacing(0.08f); routes.setPadding(0, dp(12), 0, dp(2)); card.addView(routes);
        for (PrinterCapabilityCatalog.FeedRoute route : printer.feedRoutes) {
            TextView row = label(route.title + " · " + route.state + "\n" + route.note, 12, TEXT);
            row.setPadding(0, dp(6), 0, 0); row.setLineSpacing(dp(2), 1f); card.addView(row);
            if (!route.sourceUrl.isEmpty()) {
                final String routeSourceUrl = route.sourceUrl;
                Button routeSourceButton = dialogButton("Open official " + route.title + " compatibility guidance",
                        v -> openCapabilitySource(routeSourceUrl));
                LinearLayout.LayoutParams routeSourceLp = new LinearLayout.LayoutParams(-1, -2);
                routeSourceLp.topMargin = dp(4); card.addView(routeSourceButton, routeSourceLp);
            }
        }
        TextView forms = label("SPOOL FORM & FIT", 10, INK); forms.setLetterSpacing(0.08f); forms.setPadding(0, dp(12), 0, dp(2)); card.addView(forms);
        for (PrinterCapabilityCatalog.SpoolForm form : printer.spoolForms) {
            TextView row = label(form.title + " · " + form.state + "\n"
                    + "Form: " + form.form + " · Routes: " + form.compatibleRoutes + "\n"
                    + "Fit: " + form.geometry + "\n" + form.note, 12, TEXT);
            row.setPadding(0, dp(6), 0, 0); row.setLineSpacing(dp(2), 1f); card.addView(row);
        }
        TextView spool = label("SPOOL CHECK", 10, INK); spool.setLetterSpacing(0.08f); spool.setPadding(0, dp(12), 0, dp(2)); card.addView(spool);
        for (String guidance : printer.spoolGuidance) { TextView row = label("• " + guidance, 12, TEXT); row.setPadding(0, dp(4), 0, 0); row.setLineSpacing(dp(2), 1f); card.addView(row); }
        TextView source = label("Source/scope · " + printer.source + " · reviewed " + printer.reviewed, 10, MUTED); source.setPadding(0, dp(10), 0, 0); source.setLineSpacing(dp(2), 1f); card.addView(source);
        Button openSource = dialogButton("Open official Bambu source", v -> openCapabilitySource(printer.sourceUrl));
        LinearLayout.LayoutParams sourceLp = new LinearLayout.LayoutParams(-1, -2); sourceLp.topMargin = dp(8); card.addView(openSource, sourceLp);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2); lp.topMargin = dp(12); page.addView(card, lp);
    }

    private void showModelLibrary() {
        if (printerBusy || slicing || batchSlicing || batchTransferring) {
            Toast.makeText(this, "Finish or cancel the active printer job first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (importing) {
            Toast.makeText(this, "Finish or cancel the current model import first", Toast.LENGTH_SHORT).show();
            return;
        }
        try {
            ArrayList<ModelCatalog.Entry> entries = ModelCatalog.load(getAssets());
            if (!BuildConfig.NATIVE_ENGINE_ENABLED) entries.removeIf(entry -> ModelFormats.isStep(entry.assetPath));
            final Dialog dialog = new Dialog(this);
            dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
            LinearLayout page = new LinearLayout(this);
            page.setOrientation(LinearLayout.VERTICAL);
            page.setBackgroundColor(BG);
            page.setPadding(dp(14), dp(12), dp(14), dp(12));
            // Everything above the buttons scrolls when it does not fit; on a tall screen the 3D view takes what is left.
            LinearLayout content = new LinearLayout(this);
            content.setOrientation(LinearLayout.VERTICAL);

            TextView eyebrow = label("LIBRARY", 11, MUTED);
            eyebrow.setLetterSpacing(0.16f);
            content.addView(eyebrow, atLeast(eyebrow, -1, 28));
            TextView title = label("Library", 24, TEXT);
            title.setTypeface(null, android.graphics.Typeface.BOLD);
            content.addView(title, atLeast(title, -1, 42));
            TextView subtitle = label("Saved models  /  Recently opened", 13, MUTED);
            content.addView(subtitle, atLeast(subtitle, -1, 34));

            // Make the supplied/user-owned geometry path obvious at the point
            // where a person is looking for models. The catalog remains
            // license-audited, while imported STL/OBJ/3MF files go through
            // the normal content-addressed cache and the same live renderer.
            HorizontalScrollView quickActionsScroll = new HorizontalScrollView(this);
            quickActionsScroll.setHorizontalScrollBarEnabled(false);
            LinearLayout quickActions = new LinearLayout(this);
            quickActions.setOrientation(LinearLayout.HORIZONTAL);
            Button import3d = dialogButton("Import 3D file", v -> {
                dialog.dismiss();
                openModel();
            });
            quickActions.addView(import3d, atLeast(import3d, -2, 46));
            Button create3d = dialogButton("Create / edit", v -> {
                dialog.dismiss();
                showModelWorkbench();
            });
            LinearLayout.LayoutParams createLp = new LinearLayout.LayoutParams(-2, -2);
            createLp.leftMargin = dp(8);
            quickActions.addView(create3d, createLp);
            Button printer3d = dialogButton("A1 Mini study", v -> {
                dialog.dismiss();
                showPrinterStudy();
            });
            LinearLayout.LayoutParams printerLp = new LinearLayout.LayoutParams(-2, -2);
            printerLp.leftMargin = dp(8);
            quickActions.addView(printer3d, printerLp);
            Button community = dialogButton("Community sources", v -> {
                dialog.dismiss();
                showCommunityModelSources();
            });
            LinearLayout.LayoutParams communityLp = new LinearLayout.LayoutParams(-2, -2);
            communityLp.leftMargin = dp(8);
            quickActions.addView(community, communityLp);
            quickActionsScroll.addView(quickActions, new HorizontalScrollView.LayoutParams(-2, -2));
            content.addView(quickActionsScroll, atLeast(quickActionsScroll, -1, 54));

            TextView recentTitle = label("RECENT ON THIS PHONE", 10, MUTED);
            recentTitle.setLetterSpacing(0.12f);
            recentTitle.setPadding(dp(2), dp(8), 0, 0);
            content.addView(recentTitle, atLeast(recentTitle, -1, 30));
            HorizontalScrollView recentScroll = new HorizontalScrollView(this);
            recentScroll.setHorizontalScrollBarEnabled(false);
            LinearLayout recent = new LinearLayout(this);
            recent.setOrientation(LinearLayout.HORIZONTAL);
            recent.setPadding(0, 0, dp(4), dp(6));
            ArrayList<ImportedModelStore.Entry> recentEntries = importedModelStore == null
                    ? new ArrayList<>() : importedModelStore.entries(getFilesDir());
            android.content.SharedPreferences favourites = getSharedPreferences("alloy_model_favourites", MODE_PRIVATE);
            ArrayList<View> libraryItems = new ArrayList<>();
            ArrayList<ModelCatalog.Entry> libraryCatalog = new ArrayList<>();
            final String[] activeFilter = {"All"};
            final String[] searchQuery = {""};
            final ArrayList<Button> filterButtons = new ArrayList<>();
            final Runnable[] refreshFilterCounts = {() -> {}};
            if (recentEntries.isEmpty()) {
                TextView emptyRecent = label("Import a model and it will stay here for offline reopen.", 11, MUTED);
                emptyRecent.setGravity(Gravity.CENTER_VERTICAL);
                recent.addView(emptyRecent, atLeast(emptyRecent, -1, 42));
            } else {
                for (ImportedModelStore.Entry entry : recentEntries) {
                    Button recentChip = dialogButton(galleryShortName(entry.name), null);
                    recentChip.setTextSize(11);
                    recentChip.setMinWidth(dp(126));
                    recentChip.setContentDescription("Open imported model " + entry.name);
                    recentChip.setTag("uri:" + entry.sha256);
                    recentChip.setOnClickListener(v -> {
                        dialog.dismiss();
                        ArrayList<Uri> sources = new ArrayList<>();
                        sources.add(entry.uri);
                        ArrayList<String> names = new ArrayList<>();
                        names.add(entry.name);
                        importUris(sources, names, null);
                    });
                    LinearLayout.LayoutParams recentLp = new LinearLayout.LayoutParams(-2, -2);
                    if (recent.getChildCount() > 0) recentLp.leftMargin = dp(6);
                    recent.addView(recentChip, recentLp);
                    libraryItems.add(recentChip);
                }
            }
            recentScroll.addView(recent, new HorizontalScrollView.LayoutParams(-2, -2));
            content.addView(recentScroll, atLeast(recentScroll, -1, 52));

            HorizontalScrollView chooserScroll = new HorizontalScrollView(this);
            chooserScroll.setHorizontalScrollBarEnabled(false);
            LinearLayout chooser = new LinearLayout(this);
            chooser.setOrientation(LinearLayout.HORIZONTAL);
            chooser.setPadding(0, dp(2), dp(4), dp(8));
            chooserScroll.addView(chooser, new HorizontalScrollView.LayoutParams(-2, -2));
            content.addView(chooserScroll, atLeast(chooserScroll, -1, 58));

            FrameLayout stage = new FrameLayout(this);
            stage.setBackground(round(SURFACE, Color.rgb(226, 222, 213), 2, 28));
            stage.setClipToOutline(true);
            ViewportView preview = new ViewportView(this);
            preview.setPresentationMode(false);
            preview.setCleanPresentation(true);
            stage.addView(preview, new FrameLayout.LayoutParams(-1, -1));
            View[] looks = addPresentationAppearanceControls(stage, preview, dp(14));
            View[] tags = {sceneTag("◇", "STUDY", "LIVE MODEL", Gravity.TOP | Gravity.START, dp(16), dp(18)),
                    sceneTag("01", "PLATE", "EXAMPLE", Gravity.BOTTOM | Gravity.START, dp(22), dp(18))};
            for (View tag : tags) stage.addView(tag);
            StagePills.keepClear(stage, looks, tags);
            LinearLayout.LayoutParams stageLp = new LinearLayout.LayoutParams(-1, dp(220));
            content.addView(stage, stageLp);

            TextView selectedName = label("", 16, TEXT);
            selectedName.setTypeface(null, android.graphics.Typeface.BOLD);
            selectedName.setPadding(dp(2), dp(10), dp(2), 0);
            LinearLayout selectedHeader = new LinearLayout(this);
            selectedHeader.setGravity(Gravity.CENTER_VERTICAL);
            selectedHeader.addView(selectedName, atLeast(selectedName, 0, 36, 1f));
            TextView favouriteToggle = label("♡", 26, INK);
            favouriteToggle.setGravity(Gravity.CENTER);
            favouriteToggle.setContentDescription("Add to favourites");
            favouriteToggle.setMinWidth(dp(TOUCH));
            selectedHeader.addView(favouriteToggle, atLeast(favouriteToggle, -2, TOUCH));
            content.addView(selectedHeader, atLeast(selectedHeader, -1, TOUCH));
            TextView selectedProvenance = label("", 11, MUTED);
            selectedProvenance.setLineSpacing(1, 1.0f);
            content.addView(selectedProvenance, atLeast(selectedProvenance, -1, 46));

            int initialIndex = 0;
            for (int index = 0; index < entries.size(); index++) {
                if (entries.get(index).name.toLowerCase(Locale.US).contains("assembly")) {
                    initialIndex = index;
                    break;
                }
            }
            final ModelCatalog.Entry[] selected = new ModelCatalog.Entry[]{entries.get(initialIndex)};
            Runnable refreshFavourite = () -> {
                boolean isFavourite = favourites.getBoolean("asset:" + selected[0].assetPath, false);
                favouriteToggle.setText(isFavourite ? "♥" : "♡");
                favouriteToggle.setTextColor(isFavourite ? GOLD : INK);
                favouriteToggle.setContentDescription(isFavourite ? "Remove from favourites" : "Add to favourites");
            };
            favouriteToggle.setOnClickListener(v -> {
                String key = "asset:" + selected[0].assetPath;
                favourites.edit().putBoolean(key, !favourites.getBoolean(key, false)).apply();
                refreshFavourite.run();
                filterLibraryItems(libraryItems, searchQuery[0], activeFilter[0], favourites);
                refreshFilterCounts[0].run();
            });
            for (int index = 0; index < entries.size(); index++) {
                ModelCatalog.Entry entry = entries.get(index);
                Button chip = dialogButton(galleryShortName(entry.name), null);
                chip.setTextSize(11);
                chip.setMinWidth(dp(108));
                chip.setTag("asset:" + entry.assetPath);
                chip.setContentDescription(entry.name);
                LinearLayout.LayoutParams chipLp = new LinearLayout.LayoutParams(-2, -2);
                if (index > 0) chipLp.leftMargin = dp(6);
                chooser.addView(chip, chipLp);
                libraryItems.add(chip);
                libraryCatalog.add(entry);
                final ModelCatalog.Entry chosen = entry;
                chip.setOnClickListener(v -> {
                    try {
                        ModelCatalog.verify(getAssets(), chosen);
                        try (InputStream input = getAssets().open(chosen.assetPath)) {
                            MeshModel parsed = MeshModel.read(chosen.name, input);
                            selected[0] = chosen;
                            preview.setModel(parsed);
                            selectedName.setText(chosen.name);
                            selectedProvenance.setText(chosen.provenanceLabel() + "  ·  checksum verified");
                            refreshFavourite.run();
                        }
                    } catch (Exception error) {
                        Toast.makeText(this, "Example rejected: " + error.getMessage(), Toast.LENGTH_LONG).show();
                    }
                });
            }

            EditText modelSearch = new EditText(dialogContext());
            modelSearch.setSingleLine(true);
            modelSearch.setTextSize(12);
            modelSearch.setHint("⌕ Search");
            modelSearch.setTextColor(TEXT);
            modelSearch.setHintTextColor(MUTED);
            modelSearch.setContentDescription("Search the library");
            modelSearch.setPadding(dp(10), 0, dp(8), 0);
            modelSearch.setBackground(round(SURFACE, Color.rgb(222, 216, 206), 1, 18));
            Button sort = dialogButton("☷  Sort", null);
            sort.setTextSize(11);
            LinearLayout.LayoutParams sortLp = new LinearLayout.LayoutParams(-2, -2);
            sortLp.leftMargin = dp(6);

            int favCount = 0;
            for (View item : libraryItems) if (favourites.getBoolean(String.valueOf(item.getTag()), false)) favCount++;
            HorizontalScrollView filterScroll = new HorizontalScrollView(this);
            filterScroll.setHorizontalScrollBarEnabled(false);
            LinearLayout filterRow = new LinearLayout(this);
            filterRow.setGravity(Gravity.CENTER_VERTICAL);
            filterRow.addView(modelSearch, atLeast(modelSearch, dp(98), 38));
            filterScroll.addView(filterRow, new HorizontalScrollView.LayoutParams(-2, -2));
            content.addView(filterScroll, atLeast(filterScroll, -1, 42));
            String[] filterLabels = {"All " + libraryItems.size(), "Favourites " + favCount, "Recent " + recentEntries.size()};
            for (String filterLabel : filterLabels) {
                Button filter = dialogButton(filterLabel, null);
                filter.setTextSize(11);
                LinearLayout.LayoutParams filterLp = new LinearLayout.LayoutParams(-2, -2);
                if (filterRow.getChildCount() > 0) filterLp.leftMargin = dp(6);
                filterRow.addView(filter, filterLp);
                filterButtons.add(filter);
                filter.setOnClickListener(v -> {
                    activeFilter[0] = filterLabel.startsWith("Favourites") ? "Favourites" : filterLabel.startsWith("Recent") ? "Recent" : "All";
                    filterLibraryItems(libraryItems, modelSearch.getText().toString(), activeFilter[0], favourites);
                    for (int i = 0; i < filterRow.getChildCount(); i++) filterRow.getChildAt(i).setAlpha(filterRow.getChildAt(i) == filter ? 1f : .7f);
                });
            }
            filterRow.addView(sort, sortLp);
            refreshFilterCounts[0] = () -> {
                int count = 0;
                for (View item : libraryItems) if (favourites.getBoolean(String.valueOf(item.getTag()), false)) count++;
                if (filterButtons.size() == 3) {
                    filterButtons.get(0).setText("All " + libraryItems.size());
                    filterButtons.get(1).setText("Favourites " + count);
                    filterButtons.get(2).setText("Recent " + recentEntries.size());
                }
            };
            refreshFilterCounts[0].run();
            modelSearch.addTextChangedListener(new android.text.TextWatcher() {
                @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
                @Override public void onTextChanged(CharSequence s, int start, int before, int count) {
                    searchQuery[0] = s.toString();
                    filterLibraryItems(libraryItems, s.toString(), activeFilter[0], favourites);
                }
                @Override public void afterTextChanged(android.text.Editable s) {}
            });
            sort.setOnClickListener(v -> {
                boolean ascending = !Boolean.TRUE.equals(sort.getTag());
                sort.setTag(ascending);
                sort.setText(ascending ? "☷  A–Z" : "☷  Z–A");
                java.util.Collections.sort(libraryCatalog, (left, right) -> {
                    int order = left.name.compareToIgnoreCase(right.name);
                    return ascending ? order : -order;
                });
                // Reorder existing views instead of relabeling them. Each click
                // listener captures its verified catalog entry; relabeling alone
                // would make a sorted chip open a different model than it names.
                ArrayList<View> sortedItems = new ArrayList<>();
                for (ModelCatalog.Entry entry : libraryCatalog) {
                    String expectedTag = "asset:" + entry.assetPath;
                    for (View item : libraryItems) {
                        if (expectedTag.equals(String.valueOf(item.getTag()))) {
                            sortedItems.add(item);
                            break;
                        }
                    }
                }
                chooser.removeAllViews();
                for (View item : sortedItems) {
                    LinearLayout.LayoutParams itemLp = new LinearLayout.LayoutParams(-2, -2);
                    if (chooser.getChildCount() > 0) itemLp.leftMargin = dp(6);
                    chooser.addView(item, itemLp);
                }
            });
            content.removeView(filterScroll);
            content.addView(filterScroll, 3);

            ScrollView contentScroll = new ScrollView(this);
            contentScroll.addView(content, new ScrollView.LayoutParams(-1, -2));
            contentScroll.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
                // On a low screen just enough to show the row of models and the model together.
                int leftOver = bottom - top - (content.getHeight() - stage.getHeight()), least = dp(bottom - top < dp(290) ? 166 : 220);
                int next = Math.max(least, leftOver);
                if (next != stageLp.height) view.post(() -> { stageLp.height = next; stage.setLayoutParams(stageLp); });
            });
            page.addView(contentScroll, new LinearLayout.LayoutParams(-1, 0, 1f));

            LinearLayout footer = new LinearLayout(this);
            footer.setGravity(Gravity.CENTER_VERTICAL);
            footer.setPadding(0, dp(8), 0, 0);
            Button open = dialogButton("Use & open 3D", v -> {
                dialog.dismiss();
                loadAssetModel(selected[0].assetPath, selected[0].name);
            });
            footer.addView(open, atLeast(open, 0, 50, 1f));
            Button close = dialogButton("Done", v -> dialog.dismiss());
            LinearLayout.LayoutParams closeLp = new LinearLayout.LayoutParams(-2, -2);
            closeLp.leftMargin = dp(8);
            footer.addView(close, closeLp);
            page.addView(footer, atLeast(footer, -1, 58));

            ArcNavigationBar libraryNavigation = new ArcNavigationBar(this);
            libraryNavigation.setContextLabel("Open in workshop");
            libraryNavigation.setSelectedDestination(1);
            libraryNavigation.setListener(new ArcNavigationBar.Listener() {
                @Override public void onContext() { dialog.dismiss(); loadAssetModel(selected[0].assetPath, selected[0].name); }
                @Override public void onSearch() { modelSearch.requestFocus(); }
                @Override public void onAlerts() { dialog.dismiss(); showPrinterReadiness(); }
                @Override public void onHome() { dialog.dismiss(); if (viewport != null) viewport.resetView(); }
                @Override public void onLibrary() { modelSearch.requestFocus(); }
                @Override public void onPrepare() { dialog.dismiss(); showPrepare(); }
                @Override public void onHistory() { dialog.dismiss(); showModelHistory(); }
                @Override public void onMore() { dialog.dismiss(); showMoreActions(); }
            });
            page.addView(libraryNavigation, new LinearLayout.LayoutParams(-1, dp(116)));
            // A phone held sideways has no height for the bar; the main screen, one tap away, has the same one.
            page.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
                boolean low = bottom - top < dp(480);
                if (low == (libraryNavigation.getVisibility() == View.GONE)) return;
                view.post(() -> libraryNavigation.setVisibility(low ? View.GONE : View.VISIBLE));
            });

            // Load only the first preview up front; the remaining surfaces are
            // parsed when selected, keeping the phone's initial memory cost
            // bounded while making every catalog entry visible in the atlas.
            try {
                ModelCatalog.Entry first = entries.get(initialIndex);
                ModelCatalog.verify(getAssets(), first);
                try (InputStream input = getAssets().open(first.assetPath)) {
                    preview.setModel(MeshModel.read(first.name, input));
                }
                selectedName.setText(first.name);
                selectedProvenance.setText(first.provenanceLabel() + "  ·  checksum verified");
                refreshFavourite.run();
            } catch (Exception error) {
                selectedName.setText("No preview available");
                selectedProvenance.setText(error.getMessage());
            }
            clearOfBars(page, true);
            dialog.setContentView(page);
            dialog.setOnDismissListener(ignored -> preview.onHostPause());
            dialog.show();
            filterLibraryItems(libraryItems, "", "All", favourites);
            Window window = dialog.getWindow();
            if (window != null) {
                window.setBackgroundDrawableResource(android.R.color.transparent);
                window.setLayout(-1, -1);
            }
        } catch (Exception error) {
            Toast.makeText(this, "Model library unavailable: " + error.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private String galleryShortName(String value) {
        if (value == null || value.trim().length() == 0) return "Model";
        int separator = value.indexOf(" · ");
        String shortName = separator > 0 ? value.substring(0, separator) : value;
        return shortName.length() > 18 ? shortName.substring(0, 18) + "…" : shortName;
    }

    private void filterLibraryItems(ArrayList<View> items, String query, String filter,
                                    android.content.SharedPreferences favourites) {
        String needle = query == null ? "" : query.trim().toLowerCase(Locale.US);
        for (View item : items) {
            String key = String.valueOf(item.getTag());
            String name = String.valueOf(item.getContentDescription()).toLowerCase(Locale.US);
            boolean isRecent = key.startsWith("uri:");
            boolean visible = "All".equals(filter)
                    || ("Favourites".equals(filter) && favourites.getBoolean(key, false))
                    || ("Recent".equals(filter) && isRecent);
            if (visible && !needle.isEmpty()) visible = name.contains(needle);
            item.setVisibility(visible ? View.VISIBLE : View.GONE);
        }
    }

    private void showCommunityModelSources() {
        List<CommunityModelCatalog.Entry> entries = CommunityModelCatalog.entries();
        String[] labels = new String[entries.size()];
        for (int index = 0; index < entries.size(); index++) labels[index] = entries.get(index).summary();
        new ListDialog(this, "Community model sources", "Open the original page to download a model. Alloy does not mirror these files; the source page remains the authority for license, attribution and revision terms.")
                .setItems(labels, (dialog, which) -> {
                    CommunityModelCatalog.Entry entry = entries.get(which);
                    new AlertDialog.Builder(this)
                            .setTitle(entry.name)
                            .setMessage(entry.details())
                            .setNegativeButton("Back", null)
                            .setPositiveButton("Open source", (info, open) -> {
                                try {
                                    startActivity(entry.browserIntent());
                                } catch (Exception error) {
                                    Toast.makeText(this, "No browser is available for this source", Toast.LENGTH_LONG).show();
                                }
                            })
                            .show();
                })
                .setNegativeButton("Close", null)
                .show();
    }

    /** Open the bounded primitive/assembly workbench. */
    private void showModelWorkbench() {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring || visualizing || modeling) {
            Toast.makeText(this, "Finish the current operation before modeling", Toast.LENGTH_SHORT).show();
            return;
        }
        ModelWorkbench.Primitive[] primitives = ModelWorkbench.Primitive.values();
        int customIndex = primitives.length;
        int booleanIndex = primitives.length + 1;
        int arrayIndex = model == null ? -1 : primitives.length + 2;
        int mirrorIndex = model == null ? -1 : primitives.length + 3;
        int layFlatIndex = model == null ? -1 : primitives.length + 4;
        int autoOrientIndex = model == null ? -1 : primitives.length + 5;
        String[] labels = new String[primitives.length + 2 + (model == null ? 0 : 4)];
        for (int index = 0; index < primitives.length; index++) labels[index] = primitives[index].label;
        labels[customIndex] = "Custom sketch  ·  extrude";
        labels[booleanIndex] = "Boolean with primitive  ·  native OCCT";
        if (arrayIndex >= 0) {
            labels[arrayIndex] = "Duplicate current model  ·  array";
            labels[mirrorIndex] = "Mirror current model  ·  X / Y";
            labels[layFlatIndex] = "Lay flat  ·  widest flat side";
            labels[autoOrientIndex] = "Auto orient  ·  axis-aligned";
        }
        final int[] selectedPrimitive = new int[]{0};
        follow(new ListDialog(this, "Model workbench", "Create a printable primitive, extrude a convex sketch, or use exact native union/subtract/intersect editing. Dimensions are bounded to the " + profilePrinterLabel() + " build volume.")
                .setSingleChoiceItems(labels, 0, (dialog, which) -> selectedPrimitive[0] = which)
                .setNegativeButton("Close", null)
                .setPositiveButton("Continue", (dialog, which) -> {
                    if (selectedPrimitive[0] == customIndex) showSketchExtrusion();
                    else if (selectedPrimitive[0] == booleanIndex) showBooleanOperation();
                    else if (selectedPrimitive[0] == arrayIndex) showModelArray();
                    else if (selectedPrimitive[0] == mirrorIndex) showMirrorModel();
                    else if (selectedPrimitive[0] == layFlatIndex) layCurrentModelFlat();
                    else if (selectedPrimitive[0] == autoOrientIndex) autoOrientCurrentModel();
                    else showPrimitiveDimensions(primitives[Math.max(0, selectedPrimitive[0])]);
                })
                .show(), OpenForms.About.MODEL, OpenForms.About.RECIPE);
    }

    private void layCurrentModelFlat() {
        if (model == null) {
            Toast.makeText(this, "Import or create a model before laying it flat", Toast.LENGTH_SHORT).show();
            return;
        }
        final MeshModel source = model;
        final String name = source.displayName + " · laid flat";
        generateModel("laying it flat", "Model could not be laid flat", name, "The model rests on its widest flat side. Check it before slicing.", () -> source.layFlat(name));
    }

    private void autoOrientCurrentModel() {
        if (model == null) {
            Toast.makeText(this, "Import or create a model before auto-orienting it", Toast.LENGTH_SHORT).show();
            return;
        }
        final MeshModel source = model;
        final String name = source.displayName + " · auto-oriented";
        generateModel("finding the best side", "Model could not be auto-oriented", name,
                "Best bounded axis-aligned orientation applied; review the bed and supports before slicing", () -> source.autoOrient(name));
    }

    private void showMirrorModel() {
        if (model == null) {
            Toast.makeText(this, "Import or create a model before mirroring it", Toast.LENGTH_SHORT).show();
            return;
        }
        RadioGroup axes = new RadioGroup(dialogContext());
        axes.setPadding(dp(24), dp(4), dp(24), 0);
        RadioButton x = new RadioButton(dialogContext());
        x.setId(View.generateViewId());
        x.setText("Mirror across X centreline"); x.setTextColor(TEXT); x.setTag(Boolean.TRUE);
        RadioButton y = new RadioButton(dialogContext());
        y.setId(View.generateViewId());
        y.setText("Mirror across Y centreline"); y.setTextColor(TEXT); y.setTag(Boolean.FALSE);
        axes.addView(x); axes.addView(y); axes.check(x.getId());
        TextView note = label("Mirrors the current printable mesh around the centre of its footprint, preserves named parts, and keeps the same bounds and bed placement. This is a geometry edit and can be undone from History.", 12, MUTED);
        note.setPadding(dp(24), dp(14), dp(24), 0);
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL); content.addView(axes); content.addView(note);
        follow(new AlertDialog.Builder(this).setTitle("Mirror current model").setView(scrolling(content))
                .setNegativeButton("Cancel", null)
                .setPositiveButton("Mirror", (dialog, which) -> {
                    if (model == null) return;
                    final boolean xAxis = Boolean.TRUE.equals(axes.findViewById(axes.getCheckedRadioButtonId()).getTag());
                    final MeshModel source = model;
                    final String name = source.displayName + " · mirror " + (xAxis ? "X" : "Y");
                    generateModel("mirroring", "Mirror could not be created", name, null, () -> ModelWorkbench.mirror(name, source, xAxis));
                }).show(), OpenForms.About.MODEL);
    }

    private void showModelArray() {
        if (model == null) {
            Toast.makeText(this, "Import or create a model before duplicating it", Toast.LENGTH_SHORT).show();
            return;
        }
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL); fields.setPadding(dp(24), dp(4), dp(24), 0);
        EditText copies = field("2", "Copies (2–32)");
        addField(fields, copies);
        TextView note = label("Creates repeated copies with a deterministic 5 mm clearance shelf pack. The result remains an editable named-part assembly and must fit the " + profileBuildVolumeLabel() + " " + profilePrinterLabel() + " envelope.", 12, MUTED);
        note.setPadding(0, 14, 0, 0); fields.addView(note);
        showForm(new AlertDialog.Builder(this).setTitle("Duplicate current model").setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Create array", "Array could not be created", () -> {
            int count = typedWhole(copies, 2, 32);
            final MeshModel source = model;
            final float bedX = activeBedX(), bedY = activeBedY(), bedZ = activeBedZ();
            generateModel("making copies", "Array could not be created", source.displayName + " · " + count + " copies", null,
                    () -> ModelWorkbench.createArray(source.displayName + " · array", source, count, bedX, bedY, bedZ));
        }, OpenForms.About.MODEL);
    }

    /** Configure a native exact-solid operation using the current model as the first operand. */
    private void showBooleanOperation() {
        if (!BuildConfig.NATIVE_ENGINE_ENABLED) {
            explainUnsupported("Exact solid modeling");
            return;
        }
        if (model == null) {
            Toast.makeText(this, "Import or create a model before boolean editing", Toast.LENGTH_SHORT).show();
            return;
        }
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL); fields.setPadding(dp(24), dp(4), dp(24), 0);

        TextView operationLabel = label("OPERATION", 10, GOLD);
        operationLabel.setTypeface(null, android.graphics.Typeface.BOLD);
        fields.addView(operationLabel);
        RadioGroup operations = new RadioGroup(dialogContext());
        String[] operationNames = {"Union  ·  add primitive", "Subtract  ·  cut primitive", "Intersect  ·  keep overlap"};
        for (int index = 0; index < operationNames.length; index++) {
            RadioButton option = new RadioButton(dialogContext());
            option.setId(View.generateViewId());
            option.setText(operationNames[index]); option.setTextColor(TEXT); option.setTag(index);
            operations.addView(option);
        }
        operations.check(operations.getChildAt(NativeGeometry.CUT).getId());
        fields.addView(operations);

        TextView primitiveLabel = label("TOOL PRIMITIVE", 10, GOLD);
        primitiveLabel.setTypeface(null, android.graphics.Typeface.BOLD);
        primitiveLabel.setPadding(0, 12, 0, 0); fields.addView(primitiveLabel);
        RadioGroup primitives = new RadioGroup(dialogContext());
        ModelWorkbench.Primitive[] available = ModelWorkbench.Primitive.values();
        for (int index = 0; index < available.length; index++) {
            RadioButton option = new RadioButton(dialogContext());
            option.setId(View.generateViewId());
            option.setText(available[index].label); option.setTextColor(TEXT); option.setTag(index);
            primitives.addView(option);
        }
        primitives.check(primitives.getChildAt(0).getId());
        fields.addView(primitives);

        EditText width = field("30", "Width / outer diameter (mm)");
        EditText depth = field("30", "Depth / outer diameter (mm)");
        EditText height = field("20", "Height (mm)");
        addField(fields, width); addField(fields, depth); addField(fields, height);
        TextView note = label("Uses the bundled OCCT solid kernel. Both inputs must be one watertight solid; the result is revalidated, cached and returned to the normal 3D/slicing path. Native runtime required.", 12, MUTED);
        note.setPadding(0, 14, 0, 0); fields.addView(note);
        showForm(new AlertDialog.Builder(this).setTitle("Exact solid edit").setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Apply", "Boolean edit could not start", () -> {
            int operation = (Integer) operations.findViewById(operations.getCheckedRadioButtonId()).getTag();
            int primitiveIndex = (Integer) primitives.findViewById(primitives.getCheckedRadioButtonId()).getTag();
            startNativeBoolean(operation, available[primitiveIndex], typedNumber(width, 0.5f, activeBedX()),
                    typedNumber(depth, 0.5f, activeBedY()), typedNumber(height, 0.5f, activeBedZ()));
        }, OpenForms.About.MODEL);
    }

    /** Says so, and gives true, while something else is at work on the model. */
    private boolean modelWaits() {
        if (!modeling && !importing && !repairingGeometry && !slicing && !batchSlicing) return false;
        Toast.makeText(this, "Finish or cancel the current operation first", Toast.LENGTH_SHORT).show();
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
                    if (error != null) Toast.makeText(this, failure + ": " + JobFailure.reason(error), Toast.LENGTH_LONG).show();
                    else then.run(result);
                } catch (Exception | OutOfMemoryError last) {
                    refreshActions();
                    Toast.makeText(this, failure + ": " + JobFailure.reason(last), Toast.LENGTH_LONG).show();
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
        if (mutation && !modeling) prepareModelMutation("Create  ·  " + name);
        modelWork(doing, failure, () -> {
            ModelStore.Materialized materialized = ModelStore.materializeGenerated(getFilesDir(), ModelWorkbench.toStoredStl(work.call()));
            try (InputStream input = getContentResolver().openInputStream(materialized.uri)) {
                if (input == null) throw new IOException("Generated model cache could not be opened");
                MeshModel parsed = MeshModel.read(ModelStore.parserName(name, materialized.extension), input);
                parsed.geometryReport();
                return new Generated(parsed, materialized.uri);
            }
        }, made -> {
            ArrayList<Uri> uris = new ArrayList<>(); uris.add(made.uri);
            ArrayList<String> names = new ArrayList<>(); names.add(name);
            applyLoadedModel(made.model, made.model, name, uris, names, 1f, 0f, 0f, 0f, false, false,
                    mutation ? HISTORY_MUTATION : HISTORY_RESET);
            if (mutation) finishModelMutation("Create  ·  " + name);
            if (said != null) Toast.makeText(this, said, Toast.LENGTH_LONG).show();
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
            modelMeta.setText(viewportDisplayName(model.displayName) + "\n" + profileShortLabel());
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
        if (!modeling) prepareModelMutation("Boolean  ·  " + label);
        modelWork(label.toLowerCase(Locale.US), "Boolean edit failed", () -> {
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
            finishModelMutation("Boolean  ·  " + label);
        });
    }

    private synchronized void cancelModeling() {
        activeModelingId = modelingIds.incrementAndGet();
        if (activeModeling != null) { activeModeling.cancel(true); activeModeling = null; }
        if (!modeling) return;
        modeling = false;
        status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
        refreshActions();
    }

    private void showSketchExtrusion() {
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL); fields.setPadding(dp(24), dp(4), dp(24), 0);
        EditText sketch = textField("-20,-15\n20,-15\n20,15\n-20,15", "One x,y point per line");
        severalLines(sketch);
        sketch.setMinLines(4); sketch.setGravity(android.view.Gravity.TOP | android.view.Gravity.START);
        EditText height = field("25", "Extrusion height (mm)");
        CheckBox addToAssembly = new CheckBox(dialogContext());
        addToAssembly.setText("Add to current assembly"); addToAssembly.setTextColor(TEXT);
        addToAssembly.setChecked(model != null); addToAssembly.setEnabled(model != null);
        addField(fields, sketch); addField(fields, height); fields.addView(addToAssembly);
        TextView note = label("Convex, consistently wound sketches only · 3–16 points · millimetres. The result is watertight and uses the same repair, cache, project and slicing gates as imported geometry.", 12, MUTED);
        note.setPadding(0, 14, 0, 0); fields.addView(note);
        showForm(new AlertDialog.Builder(this).setTitle("Extrude sketch").setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Create", "Sketch could not be created", () -> {
            float[][] points;
            try { points = parseSketchPoints(sketch.getText().toString()); }
            catch (IOException error) { throw new FormMistake(sketch, error.getMessage()); }
            float h = typedNumber(height, 0.5f, activeBedZ());
            MeshModel generated = ModelWorkbench.createExtrudedPolygon("Sketch extrusion", points, h);
            requireActiveBuildVolume(generated);
            addToPlate(generated, "Sketch extrusion  ·  " + points.length + " points", addToAssembly.isChecked(), "Sketch could not be created");
        }, OpenForms.About.MODEL);
    }

    private static float[][] parseSketchPoints(String text) throws IOException {
        if (text == null) throw new IOException("Sketch is empty");
        String[] rows = text.trim().split("(?:\\r?\\n|;)+");
        ArrayList<float[]> points = new ArrayList<>();
        for (String row : rows) {
            String[] pair = row.trim().split("[,\\s]+", 3);
            if (pair.length != 2) throw new IOException("Each sketch row must be x,y");
            try { points.add(new float[]{Float.parseFloat(pair[0]), Float.parseFloat(pair[1])}); }
            catch (NumberFormatException error) { throw new IOException("Sketch coordinates must be numbers", error); }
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
        EditText width = field(String.format(Locale.US, "%.1f", defaultWidth), "Width / outer diameter (mm)");
        EditText depth = field(String.format(Locale.US, "%.1f", defaultDepth), "Depth / outer diameter (mm)");
        EditText height = field(String.format(Locale.US, "%.1f", defaultHeight), "Height (mm)");
        addField(fields, width); addField(fields, depth); addField(fields, height);
        EditText bevel = null;
        EditText wall = null;
        EditText bottom = null;
        if (primitive == ModelWorkbench.Primitive.CHAMFERED_BOX) {
            bevel = field("4.8", "Corner chamfer (mm; max 24% of smaller side)");
            addField(fields, bevel);
        } else if (primitive == ModelWorkbench.Primitive.HOLLOW_BOX) {
            wall = field("2.0", "Wall thickness (mm; min 0.5)");
            bottom = field("2.0", "Floor thickness (mm; min 0.5)");
            addField(fields, wall); addField(fields, bottom);
        }
        final EditText bevelField = bevel;
        final EditText wallField = wall;
        final EditText bottomField = bottom;
        CheckBox addToAssembly = new CheckBox(dialogContext());
        addToAssembly.setText("Add to current assembly");
        addToAssembly.setTextColor(TEXT);
        addToAssembly.setChecked(model != null);
        addToAssembly.setEnabled(model != null);
        fields.addView(addToAssembly);
        TextView note = label(primitive == ModelWorkbench.Primitive.TUBE
                        ? "Tube uses a 55% inner-radius opening. Boolean cuts, fillets and freeform sculpting remain future workbench gates."
                        : primitive == ModelWorkbench.Primitive.CHAMFERED_BOX
                        ? "A deterministic eight-sided enclosure profile with a bounded, printable corner chamfer. Use native Boolean editing for openings and cut-outs."
                        : primitive == ModelWorkbench.Primitive.HOLLOW_BOX
                        ? "A watertight open-top enclosure with a printable floor, interior cavity and explicit wall thickness."
                        : "All dimensions are millimetres. The result is validated, cached as STL, and can be sliced like an imported model.",
                12, MUTED);
        note.setPadding(0, 14, 0, 0); fields.addView(note);
        showForm(new AlertDialog.Builder(this)
                .setTitle("Create " + primitive.label.toLowerCase(Locale.US))
                .setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Create", "Primitive could not be created", () -> {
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
        generateModel("adding it", failure, source == null ? name : "Assembly  ·  " + source.displayName, null, () -> {
            if (source == null) return body;
            ArrayList<MeshModel> sources = new ArrayList<>();
            sources.add(source); sources.add(body);
            MeshModel together = MeshModel.combine("Assembly", sources, null, bedX);
            requireActiveBuildVolume(together);
            return together;
        });
    }

    /** Let the user preview a bounded finish and environment locally without misrepresenting it as generative AI. */
    private void showOnDevicePreview(byte[] thumbnail) {
        StudioPreviewRenderer.Finish[] finishes = StudioPreviewRenderer.Finish.values();
        String[] labels = new String[finishes.length];
        for (int index = 0; index < finishes.length; index++) labels[index] = finishes[index].label;
        new ListDialog(this, "Local finish preview", "Choose a presentation finish. This stays on the phone and does not change printable geometry or material settings.")
                .setItems(labels, (dialog, which) -> showLocalEnvironmentPreview(thumbnail, finishes[which]))
                .setNegativeButton("Cancel", null)
                .show();
    }

    private void showLocalEnvironmentPreview(byte[] thumbnail, StudioPreviewRenderer.Finish finish) {
        StudioPreviewRenderer.Environment[] environments = StudioPreviewRenderer.Environment.values();
        String[] labels = new String[environments.length];
        for (int index = 0; index < environments.length; index++) labels[index] = environments[index].label;
        new ListDialog(this, "Local environment", "Choose the scene framing for the concept preview.")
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
            if (bitmap == null) throw new IOException("On-device preview returned an unsupported image");
            ImageView image = new ImageView(this);
            image.setAdjustViewBounds(true); image.setPadding(12, 12, 12, 12); image.setImageBitmap(bitmap);
            pendingVisualizationPng = result.imagePng.clone();
            new AlertDialog.Builder(this).setTitle("On-device studio preview")
                    .setMessage(result.providerLabel + " · " + finish.label + " · " + environment.label
                            + "\nGeometry, recipe and printer commands remain unchanged. This is not a generative AI result.")
                    .setView(image).setNegativeButton("Done", null)
                    .setPositiveButton("Save PNG", (dialog, which) -> openVisualizationExport()).show();
        } catch (Exception error) {
            Toast.makeText(this, "The local preview could not be rendered: " + error.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void showVisualization() {
        if (model == null || viewport == null) {
            Toast.makeText(this, "Create or import a model before visualizing it", Toast.LENGTH_SHORT).show();
            return;
        }
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring || visualizing || modeling) {
            Toast.makeText(this, "Finish the current operation before visualizing", Toast.LENGTH_SHORT).show();
            return;
        }
        final byte[] thumbnail = viewport.thumbnailPng(768);
        if (thumbnail == null) {
            Toast.makeText(this, "The 3D workspace is not ready for a reference image", Toast.LENGTH_SHORT).show();
            return;
        }
        VisualizationCredentialStore.Credentials current = null;
        try { current = visualizationCredentialStore.load(); } catch (Exception ignored) { }
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL); fields.setPadding(dp(24), dp(4), dp(24), 0);
        EditText endpoint = textField(current == null ? "" : current.endpoint, "HTTPS image-edit endpoint");
        EditText modelName = textField(current == null ? "" : current.model, "Cloud model name");
        EditText apiKey = textField("", current == null ? "BYOK API key" : "BYOK API key (blank uses the key saved for " + current.host() + ")");
        apiKey.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        String dimensions = String.format(Locale.US, "%.1f × %.1f × %.1f mm", model.maxX - model.minX, model.maxY - model.minY, model.maxZ - model.minZ);
        EditText prompt = textField("Show this 3D-printed model painted in a premium workshop environment; preserve its shape and proportions.", "Visualization prompt");
        severalLines(prompt);
        addField(fields, endpoint); addField(fields, modelName); addField(fields, apiKey); addField(fields, prompt);
        if (visualizationCredentialStore.isSaved()) {
            final Button remove = dialogButton("Remove saved key", null);
            remove.setTextColor(RED);
            remove.setOnClickListener(view -> new AlertDialog.Builder(this)
                    .setTitle("Remove the saved key?")
                    .setMessage("The key, its address and the model name are removed from this phone. The key itself keeps working; withdraw it with your provider if you no longer want it.")
                    .setNegativeButton("Keep it", null)
                    .setPositiveButton("Remove key", (dialog, which) -> {
                        try {
                            visualizationCredentialStore.clear();
                        } catch (IllegalStateException error) {
                            Toast.makeText(this, "The key is still saved. " + error.getMessage(), Toast.LENGTH_LONG).show();
                            return;
                        }
                        fields.removeView(remove);
                        apiKey.setHint("BYOK API key");
                        Toast.makeText(this, "The key is no longer saved on this phone", Toast.LENGTH_LONG).show();
                    }).show());
            fields.addView(remove);
        }
        TextView note = label("On-device visualization: " + new OnDeviceVisualizationProvider(getFilesDir()).availabilityLabel()
                + "\nBYOK sends only this bounded rendered thumbnail and your prompt to your HTTPS endpoint; it does not upload the STL, project, printer credentials or inventory.", 12, MUTED);
        note.setPadding(0, 14, 0, 0); fields.addView(note);
        showForm(new AlertDialog.Builder(this).setTitle("Visualize model")
                .setMessage("Model size: " + dimensions + "\nUse presets such as painted, assembled, workshop, installed, or product-photo.")
                .setView(scrolling(fields))
                .setNeutralButton("On-device preview", (dialog, which) -> showOnDevicePreview(thumbnail))
                .setNegativeButton("Cancel", null), "Visualize with BYOK", "BYOK visualization could not start", () -> {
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
            typedText(modelName, "the model name your endpoint uses");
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
        status.setText("Visualize  ·  sending bounded reference…"); refreshActions();
        activeVisualization = OtherApps.start(() -> {
            try {
                VisualizationProvider.Result result = new ByokVisualizationProvider(credentials).generate(request);
                mainHandler.post(() -> {
                    if (id != activeVisualizationId || isFinishing()) return;
                    visualizing = false; activeVisualization = null;
                    status.setText("Visualize  ·  result ready"); refreshActions(); showVisualizationResult(result);
                });
            } catch (Exception error) {
                mainHandler.post(() -> {
                    if (id != activeVisualizationId || isFinishing()) return;
                    visualizing = false; activeVisualization = null;
                    status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
                    refreshActions(); Toast.makeText(this, "Visualization failed: " + error.getMessage(), Toast.LENGTH_LONG).show();
                });
            }
        });
    }

    private void showVisualizationResult(VisualizationProvider.Result result) {
        if (result == null) return;
        Bitmap bitmap = BitmapFactory.decodeByteArray(result.imagePng, 0, result.imagePng.length);
        if (bitmap == null) {
            Toast.makeText(this, "Visualization returned an unsupported image", Toast.LENGTH_LONG).show();
            return;
        }
        ImageView image = new ImageView(this);
        image.setAdjustViewBounds(true); image.setPadding(12, 12, 12, 12); image.setImageBitmap(bitmap);
        ScrollView scroll = new ScrollView(this); scroll.addView(image);
        pendingVisualizationPng = result.imagePng.clone();
        new AlertDialog.Builder(this).setTitle("Visualization ready")
                .setMessage(result.providerLabel + " · reference geometry remains unchanged")
                .setView(scroll).setNegativeButton("Done", null)
                .setPositiveButton("Save PNG", (dialog, which) -> openVisualizationExport()).show();
    }

    private void openVisualizationExport() {
        if (pendingVisualizationPng == null || !VisualizationProvider.isBoundedPng(pendingVisualizationPng)) {
            Toast.makeText(this, "Visualization image is no longer available", Toast.LENGTH_SHORT).show();
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image/png");
        intent.putExtra(Intent.EXTRA_TITLE, "alloy-visualization.png");
        startActivityForResult(intent, REQUEST_VISUALIZATION_EXPORT);
    }

    private void writeVisualizationExport(Uri uri) {
        byte[] png = pendingVisualizationPng;
        pendingVisualizationPng = null;
        if (png == null || !VisualizationProvider.isBoundedPng(png)) {
            nothingSaved(uri, "Nothing was saved, because the picture is no longer open. Make it again, then save it.");
            return;
        }
        saveTo(uri, png, "Saved visualization PNG", "Visualization export failed");
    }

    private synchronized void cancelVisualization() {
        activeVisualizationId = visualizationIds.incrementAndGet();
        if (activeVisualization != null) { activeVisualization.cancel(true); activeVisualization = null; }
        if (!visualizing) return;
        visualizing = false;
        if (status != null) status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
        if (actions != null) refreshActions();
    }

    private void loadAssetModel(String assetPath, String name) {
        if (importing) {
            Toast.makeText(this, "Finish or cancel the current model import first", Toast.LENGTH_SHORT).show();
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
            Toast.makeText(this, "Example failed: " + e.getMessage(), Toast.LENGTH_LONG).show();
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
            Toast.makeText(this, "Finish or cancel the current model import first", Toast.LENGTH_SHORT).show();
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
            Toast.makeText(this, "Showcase failed: " + JobFailure.reason(error), Toast.LENGTH_LONG).show();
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
        modelMeta.setText(viewportDisplayName(name) + "\n" + profileShortLabel());
        status.setText("Prepare  ·  " + name);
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
            Toast.makeText(this, "Finish the current operation first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (sourceModel == null || model == null || model.parts == null || model.parts.length < 2) {
            Toast.makeText(this, "Arrange is available for assemblies with multiple parts", Toast.LENGTH_SHORT).show();
            return;
        }
        if (model.parts.length > PlateStore.MAX_PART_TRANSFORMS) {
            Toast.makeText(this, "Arrange works with up to " + PlateStore.MAX_PART_TRANSFORMS + " parts. This model has " + model.parts.length + ".", Toast.LENGTH_LONG).show();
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
        reshape("arranging the parts", "Auto-pack parts", "Parts could not be arranged", "parts packed on plate",
                () -> Shape.of(source, name, plate, PartPlacement.arranged(source, plate, parts, bedX, bedY, margin, noPrint)), null);
    }

    private void showPrepare() {
        if (printerBusy || batchSlicing || batchTransferring) {
            Toast.makeText(this, "Finish or cancel the active printer job first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (importing) {
            Toast.makeText(this, "Finish or cancel the current model import first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (model == null || sourceModel == null) {
            Toast.makeText(this, "Import a model before preparing it", Toast.LENGTH_SHORT).show();
            return;
        }
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL);
        fields.setPadding(dp(24), dp(4), dp(24), 0);
        final String shownScale = FieldValues.text(modelScale * 100f, 2), shownRotation = FieldValues.text(modelRotationDegrees, 2);
        final String shownTiltX = FieldValues.text(modelTiltXDegrees, 2), shownTiltY = FieldValues.text(modelTiltYDegrees, 2);
        EditText scale = field(shownScale, "Scale (%)");
        EditText rotation = field(shownRotation, "Rotate around Z (degrees)", true);
        EditText tiltX = field(shownTiltX, "Tilt around X (degrees)", true);
        EditText tiltY = field(shownTiltY, "Tilt around Y (degrees)", true);
        addField(fields, scale);
        addField(fields, rotation);
        addField(fields, tiltX);
        addField(fields, tiltY);
        Button scaleHelper = dialogButton("Scale to known dimension", null);
        scaleHelper.setContentDescription("Scale model to a known dimension");
        scaleHelper.setOnClickListener(v -> showScaleToKnownDimension(scale));
        fields.addView(scaleHelper);
        TextView note = label("The lowest point is placed on the bed. X/Y tilt and Z rotation apply before slicing; Alloy keeps the current model inside the selected build-volume gate.", 13, MUTED);
        note.setPadding(0, 18, 0, 0);
        fields.addView(note);
        final AlertDialog[] prepare = new AlertDialog[1];
        if (model.parts != null && model.parts.length > 1) {
            Button arrange = dialogButton("Auto-arrange parts", v -> {
                prepare[0].dismiss();
                autoArrangeParts();
            });
            fields.addView(arrange);
        }
        prepare[0] = showForm(new AlertDialog.Builder(this)
                .setTitle("Prepare model")
                .setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Apply", "The model could not be changed", () -> {
            float nextScale = scale.getText().toString().trim().equals(shownScale) ? modelScale
                    : typedNumber(scale, MeshModel.MIN_MODEL_SCALE * 100f, MeshModel.MAX_MODEL_SCALE * 100f) / 100f;
            transformModel(nextScale, typedNumber(rotation, shownRotation, modelRotationDegrees, -360f, 360f),
                    typedNumber(tiltX, shownTiltX, modelTiltXDegrees, -360f, 360f),
                    typedNumber(tiltY, shownTiltY, modelTiltYDegrees, -360f, 360f), "Prepare model", "model updated");
        }, OpenForms.About.MODEL);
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
            Toast.makeText(this, "Finish the current operation before scaling the model", Toast.LENGTH_SHORT).show();
            return;
        }
        final String[] axes = {"Width (X)", "Depth (Y)", "Height (Z)"};
        final RadioGroup axis = new RadioGroup(dialogContext());
        axis.setOrientation(RadioGroup.VERTICAL);
        for (String label : axes) {
            RadioButton button = new RadioButton(dialogContext());
            button.setText(label);
            button.setMinHeight(dp(48));
            button.setTextColor(TEXT);
            axis.addView(button, new RadioGroup.LayoutParams(-1, -2));
        }
        ((RadioButton) axis.getChildAt(0)).setChecked(true);
        EditText target = field(FieldValues.size(model.maxX - model.minX),
                "Target dimension (mm)");
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL);
        fields.setPadding(dp(24), dp(4), dp(24), 0);
        fields.addView(axis);
        addField(fields, target);
        String current = "Current size: " + FieldValues.size(model.maxX - model.minX) + " × " + FieldValues.size(model.maxY - model.minY)
                + " × " + FieldValues.size(model.maxZ - model.minZ) + " mm";
        TextView note = label(current + "\nEverything on the plate grows or shrinks together, and parts keep their places.\nAllowed scale: " + MeshModel.SCALE_RANGE + ".", 12, MUTED);
        note.setPadding(0, 12, 0, 0);
        fields.addView(note);
        showForm(new AlertDialog.Builder(this)
                .setTitle("Scale to known dimension")
                .setMessage("Use this for unitless STL/OBJ files when you know one real-world measurement.")
                .setView(scrolling(fields))
                .setNegativeButton("Cancel", null), scaleField == null ? "Apply" : "Use this scale", "Scale could not be applied", () -> {
            float targetMm = typedNumber(target, 0.001f, 10_000f);
            int selected = axis.indexOfChild(axis.findViewById(axis.getCheckedRadioButtonId()));
            float currentMm = selected == 1 ? model.maxY - model.minY
                    : selected == 2 ? model.maxZ - model.minZ : model.maxX - model.minX;
            if (!finite(currentMm) || currentMm <= 0f) throw new IOException("the model has no size in this direction");
            float nextScale = modelScale * targetMm / currentMm;
            if (!finite(nextScale) || nextScale < MeshModel.MIN_MODEL_SCALE || nextScale > MeshModel.MAX_MODEL_SCALE)
                throw new FormMistake(target, "That would be a scale outside " + MeshModel.SCALE_RANGE);
            if (scaleField != null) scaleField.setText(FieldValues.text(nextScale * 100f, 4));
            else transformModel(nextScale, modelRotationDegrees, modelTiltXDegrees, modelTiltYDegrees,
                    "Scale to known dimension", "model scaled to known dimension");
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
            Toast.makeText(this, "Finish or cancel the current model import first", Toast.LENGTH_SHORT).show();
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
                    .setTitle("Cannot slice yet")
                    .setMessage(preflight.message())
                    .setPositiveButton("Done", null)
                    .show(), OpenForms.About.MODEL, OpenForms.About.RECIPE);
            return;
        }
        if (!preflight.warnings.isEmpty()) {
            follow(new AlertDialog.Builder(this)
                    .setTitle("Review before slicing")
                    .setMessage(preflight.message())
                    .setNegativeButton("Cancel", null)
                    .setPositiveButton("Slice anyway", (dialog, which) -> requestNotificationPermissionIfNeeded(this::beginSlice))
                    .show(), OpenForms.About.MODEL, OpenForms.About.RECIPE);
            return;
        }
        requestNotificationPermissionIfNeeded(this::beginSlice);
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
                        status.setText("Slice  ·  preparing foreground job…");
                        showSliceProgressLoader(0, "Preparing the slice");
                        SliceJobService.start(this, jobId);
                    } catch (Exception error) {
                        sliceJobStore.fail(jobId, "Could not start slice: " + error.getMessage());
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
        status.setText("Prepare  ·  slice could not start");
        refreshActions();
        Toast.makeText(this, "Slice could not start: " + reason, Toast.LENGTH_LONG).show();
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
            status.setText("Prepare  ·  slice cancelled");
            refreshActions();
            return;
        }
        try {
            SliceJobService.cancel(this, jobId);
            status.setText("Slice  ·  cancelling…");
            // Preserve the head position while cancellation is acknowledged.
            // Snapping it back to zero would falsely suggest the durable job
            // restarted, even though SliceJobStore retains its last progress.
            SliceJobStore.Job current = sliceJobStore == null ? null : sliceJobStore.load();
            int visibleProgress = current == null ? 0 : current.progress;
            showSliceProgressLoader(visibleProgress, "Cancelling slice");
            refreshActions();
        } catch (Exception error) {
            Toast.makeText(this, "Slice cancellation failed: " + error.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void changeLayer(int delta) {
        if (slice == null || slice.layers.isEmpty()) return;
        int current = viewport.getSelectedLayer() < 0 ? slice.layers.size() - 1 : viewport.getSelectedLayer();
        int next = Math.max(0, Math.min(slice.layers.size() - 1, current + delta));
        viewport.setSelectedLayer(next);
        status.setText("Inspect  ·  " + ViewWords.layer(slice, next));
        updateLayerInspector();
    }

    private void showInspection() {
        if (importing) {
            Toast.makeText(this, "Finish or cancel the current model import first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (slice == null || slice.layers == null || slice.layers.isEmpty()) {
            Toast.makeText(this, "Slice the model before inspecting the toolpath", Toast.LENGTH_SHORT).show();
            return;
        }
        int selected = viewport.getSelectedLayer() < 0 ? slice.layers.size() - 1 : viewport.getSelectedLayer();
        Slicer.Layer layer = slice.layers.get(Math.max(0, Math.min(slice.layers.size() - 1, selected)));
        String time = PrintPlanEstimate.formatTime(slice);
        String engine = slice.engineId == null ? "Unknown" : slice.engineId;
        if (!slice.engineVerified) engine += " · unverified";
        String message = String.format(Locale.US,
                "Selected layer\n%d / %d  ·  Z %.2f mm  ·  %d segments\n\nFilament estimate\n%.1f mm\n\nPrint time estimate\n%s\n\nTravel\n%s\n\nWarnings\n%d\n\nEngine\n%s",
                layer.index + 1, slice.layers.size(), layer.z, layer.segments.size(), slice.filamentMm, time,
                slice.travelMm < 0f ? "Not reported" : String.format(Locale.US, "%.1f mm", slice.travelMm), slice.warnings, engine)
                + (slice.previewLayers < 0 ? "" : "\n\nPREVIEW\nThis file has more paths than fit in memory: " + ViewWords.previewEnd(slice) + ".")
                + engineLimits(slice);
        follow(new AlertDialog.Builder(this)
                .setTitle("Toolpath inspection")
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
            Toast.makeText(this, "Slice the model before opening its print plan", Toast.LENGTH_SHORT).show();
            return;
        }
        PrintPlanEstimate estimate = PrintPlanEstimate.from(slice, config);
        String orientation = String.format(Locale.US, "Z rotation %.0f°  ·  X tilt %.0f°  ·  Y tilt %.0f°  ·  scale %.0f%%",
                modelRotationDegrees, modelTiltXDegrees, modelTiltYDegrees, modelScale * 100f);
        String message = String.format(Locale.US,
                "%s\n%.0f mm  ·  about %.1f g of %s\n\nSUPPORT MATERIAL\n%s\n\nPRIME / PURGE / CLEANING\n%s\n\nPRINT TIME ESTIMATE\n%s\n\nCURRENT RECIPE\nNozzle %.0f°C (first layer %.0f°C)  ·  plate %.0f°C (first layer %.0f°C)\n%.2f mm layers  ·  %.0f%% infill  ·  %d walls\n\nORIENTATION\n%s\nUse Model → Lay flat or Auto orient, then review the first layer and supports before slicing again.\n\nPRINTER STATUS\nPlanning profile only  ·  no live printer temperature or idle/running telemetry has been verified.",
                estimate.filamentScope, estimate.reportedFilamentMm, estimate.approximateReportedFilamentGrams, config.filament,
                estimate.supportMaterial, estimate.primePurgeCleaning, estimate.time,
                config.nozzleTemperature, config.firstLayerNozzleTemperature,
                config.bedTemperature, config.firstLayerBedTemperature,
                config.layerHeight, config.infill * 100f, config.perimeters, orientation)
                + engineLimits(slice);
        follow(new AlertDialog.Builder(this)
                .setTitle("Print plan")
                .setMessage(message)
                .setNegativeButton("Inspect toolpath", (dialog, which) -> showInspection())
                .setNeutralButton("Orientation", (dialog, which) -> showModelWorkbench())
                .setPositiveButton("Done", null)
                .show(), OpenForms.About.SLICE);
    }

    /** What the file leaves out: places of this model, and recipe settings the engine that made it does not follow. */
    private String engineLimits(Slicer.Result result) {
        StringBuilder text = new StringBuilder();
        for (String note : Slicer.notes(result)) text.append(text.length() == 0 ? "\n\nIN THIS MODEL\n" : "\n").append(note);
        String heading = "\n\nNOT USED BY THIS ENGINE\nThe recipe has these settings, but the file does not follow them:";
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
            Toast.makeText(this, "Finish or cancel the current model import first", Toast.LENGTH_SHORT).show();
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
            Toast.makeText(this, "Slice a model before sharing a package", Toast.LENGTH_SHORT).show();
            return;
        }
        String handoffBlock = BambuHandyHandoff.validationBlockReason(
                true, slice.engineVerified, profile != null && profile.verified,
                SupportEngineStatus.physicalPrintReady(config, slice));
        if (handoffBlock != null) {
            new AlertDialog.Builder(this)
                    .setTitle(preferBambuHandy ? "Not ready for Bambu Handy" : "Package not ready to share")
                    .setMessage(handoffBlock + "\n\nAlloy will not share an unqualified print job to another app. You can save it to look at; its name says that it is not for printing.")
                    .setPositiveButton("Understood", null)
                    .show();
            return;
        }
        final Slicer.Config recipe = config.copy();
        withPackage("Share  ·  checking the package…", "The package was not shared", artifact -> {
            try {
                GcodePackageValidator.validateForPhysicalPrint(artifact.sourceFile, recipe);
            } catch (IOException notPrinterReady) {
                throw new IOException("it did not pass the print-readiness checks. " + notPrinterReady.getMessage()
                        + " You can save it to look at, but not to print.", notPrinterReady);
            }
        }, artifact -> openShareTarget(ArtifactShareProvider.uriFor(getPackageName(), artifact.displayName), preferBambuHandy));
    }

    private void openShareTarget(Uri uri, boolean preferBambuHandy) {
        Intent targeted = BambuHandyHandoff.targetedShare(uri);
        if (preferBambuHandy && BambuHandyHandoff.canHandle(getPackageManager(), targeted)) {
            try {
                startActivity(targeted);
                Toast.makeText(this,
                        "Bambu Handy opened. Confirm its import result; recipient compatibility is not yet verified.",
                        Toast.LENGTH_LONG).show();
                return;
            } catch (ActivityNotFoundException disappeared) {
                // Handy may be removed or updated between the question and the launch.
                Toast.makeText(this, "Bambu Handy is no longer available. Choose another recipient.", Toast.LENGTH_LONG).show();
            }
        } else if (preferBambuHandy) {
            Toast.makeText(this,
                    "Bambu Handy is unavailable for this package type. Choose a recipient manually.",
                    Toast.LENGTH_LONG).show();
        }
        startActivity(BambuHandyHandoff.chooserShare(uri));
    }

    private void openViewExport() {
        if (viewport == null) {
            Toast.makeText(this, "The 3D view is not ready", Toast.LENGTH_SHORT).show();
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
        Toast.makeText(this, why, Toast.LENGTH_LONG).show();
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
                Toast.makeText(this, printable ? "Exported .gcode.3mf" : PrintMark.SAVED, Toast.LENGTH_LONG).show());
    }

    private void showRecipe() {
        if (printerBusy || batchSlicing || batchTransferring) {
            Toast.makeText(this, "Finish or cancel the active printer job first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (importing) {
            Toast.makeText(this, "Finish or cancel the current model import first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (slicing || batchSlicing) {
            Toast.makeText(this, "Cancel the current slice before changing the recipe", Toast.LENGTH_SHORT).show();
            return;
        }
        LinearLayout fields = new LinearLayout(this);
        fields.setOrientation(LinearLayout.VERTICAL);
        fields.setPadding(dp(24), dp(4), dp(24), 0);
        EditText layer = field(FieldValues.text(config.layerHeight, 3), "Layer height (mm)");
        EditText firstLayer = field(FieldValues.text(config.firstLayerHeight, 3), "First layer height (mm)");
        EditText infill = field(FieldValues.text(config.infill * 100, 3), "Infill (%)");
        EditText perimeters = field(Integer.toString(config.perimeters), "Perimeters");
        EditText topLayers = field(Integer.toString(config.topLayers), "Top solid layers");
        EditText bottomLayers = field(Integer.toString(config.bottomLayers), "Bottom solid layers");
        EditText nozzleTemperature = field(FieldValues.text(config.nozzleTemperature, 3), "Nozzle temperature (°C)");
        EditText firstLayerNozzleTemperature = field(FieldValues.text(config.firstLayerNozzleTemperature, 3), "First layer nozzle temperature (°C)");
        String currentBuildPlate = nativeSetting(config, "curr_bed_type", BuildPlate.DEFAULT);
        float displayedBedTemperature = BuildPlate.temperature(config.nativeSettings, currentBuildPlate, false, config.bedTemperature);
        float displayedFirstLayerBedTemperature = BuildPlate.temperature(config.nativeSettings, currentBuildPlate, true, config.firstLayerBedTemperature);
        EditText bedTemperature = field(FieldValues.text(displayedBedTemperature, 3), "Selected plate temperature (°C)");
        EditText firstLayerBedTemperature = field(FieldValues.text(displayedFirstLayerBedTemperature, 3), "Selected plate first-layer temperature (°C)");
        EditText extrusionMultiplier = field(FieldValues.text(config.extrusionMultiplier, 3), "Flow / extrusion multiplier");
        EditText maxVolumetricSpeed = field(FieldValues.text(config.maxVolumetricSpeed, 3), "Max volumetric speed (mm³/s)");
        EditText travelSpeed = field(FieldValues.text(config.travelSpeed, 3), "Travel speed (mm/s)");
        EditText outerWallSpeed = field(FieldValues.text(config.outerWallSpeed, 3), "Outer wall speed (mm/s)");
        EditText innerWallSpeed = field(FieldValues.text(config.innerWallSpeed, 3), "Inner wall speed (mm/s)");
        EditText infillSpeed = field(FieldValues.text(config.infillSpeed, 3), "Infill speed (mm/s)");
        EditText initialLayerSpeed = field(FieldValues.text(config.initialLayerSpeed, 3), "Initial layer speed (mm/s)");
        EditText fanMin = field(FieldValues.text(config.fanMinPercent, 3), "Minimum fan (%)");
        EditText fanMax = field(FieldValues.text(config.fanMaxPercent, 3), "Maximum fan (%)");
        EditText threshold = field(FieldValues.text(config.supportAngle(), 3), "Support overhang threshold (degrees)");
        RadioGroup buildPlateTypes = choiceGroup(new String[][]{
                {"Cool Plate", "Cool Plate"},
                {"Textured Cool Plate", "Textured Cool Plate"},
                {"Engineering Plate", "Engineering Plate"},
                {"Textured PEI Plate", "Textured PEI Plate"},
                {"SuperTack Plate", "SuperTack Plate", "Cool Plate SuperTack", "Cool Plate (SuperTack)"},
                {"Hot Plate", BuildPlate.DEFAULT, "High Temp Plate", "Smooth PEI Plate / High Temp Plate"}
        }, currentBuildPlate);
        // Every plate wants a temperature of its own. Choosing another plate brings along what the recipe has for it, or asks.
        TextView plateNote = label("The bed is heated to the temperatures below. Check that this plate is on the printer.", 12, MUTED);
        plateNote.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        String plateWords = plateNote.getText().toString();
        if (BuildPlate.borrowed(config.nativeSettings)) plateNote.setText(BuildPlate.ask(currentBuildPlate));
        Map<String, String[]> plateTemperatures = new HashMap<>();
        String[] displayedPlate = {selectedChoice(buildPlateTypes, currentBuildPlate)};
        buildPlateTypes.setOnCheckedChangeListener((group, checkedId) -> {
            String plate = selectedChoice(buildPlateTypes, currentBuildPlate);
            if (plate.equals(displayedPlate[0])) return;
            plateTemperatures.put(displayedPlate[0], new String[]{bedTemperature.getText().toString(), firstLayerBedTemperature.getText().toString()});
            displayedPlate[0] = plate;
            String[] shown = plateTemperatures.getOrDefault(plate, new String[]{
                    BuildPlate.shown(config.nativeSettings, plate, false, currentBuildPlate, config.bedTemperature),
                    BuildPlate.shown(config.nativeSettings, plate, true, currentBuildPlate, config.firstLayerBedTemperature)});
            bedTemperature.setText(shown[0]);
            firstLayerBedTemperature.setText(shown[1]);
            plateNote.setText(shown[0].isEmpty() || shown[1].isEmpty() ? BuildPlate.ask(plate) : plateWords);
        });
        RadioGroup topSurfacePatterns = choiceGroup(new String[][]{
                {"Monotonic", "monotoniclines", "monotonicline"}, {"Rectilinear", "rectilinear"}, {"Concentric", "concentric"}
        }, nativeSetting(config, "top_fill_pattern", "monotoniclines"));
        RadioGroup bottomSurfacePatterns = choiceGroup(new String[][]{
                {"Monotonic", "monotonic"}, {"Rectilinear", "rectilinear"}, {"Concentric", "concentric"}
        }, nativeSetting(config, "bottom_fill_pattern", "monotonic"));
        RadioGroup seamPositions = choiceGroup(new String[][]{
                {"Aligned", "aligned", "aligned_back"}, {"Nearest", "nearest"}, {"Rear", "back", "rear"}, {"Random", "random"}
        }, nativeSetting(config, "seam_position", "aligned"));
        CheckBox ironing = new CheckBox(dialogContext());
        ironing.setText("Iron top surfaces");
        ironing.setTextColor(TEXT);
        ironing.setChecked(!"no ironing".equals(EngineChoices.used("ironing", config.nativeSettings.get("ironing"))));
        EditText ironingFlow = field(RecipeNumber.IRONING_FLOW.shown(config.nativeSettings), "Ironing flow (%)");
        EditText bridgeSpeed = field(RecipeNumber.BRIDGE_SPEED.shown(config.nativeSettings), "Bridge speed (mm/s)");
        EditText defaultAcceleration = field(RecipeNumber.DEFAULT_ACCELERATION.shown(config.nativeSettings), "Default acceleration (mm/s²)");
        CheckBox supports = new CheckBox(dialogContext());
        supports.setText("Generate automatic supports");
        supports.setTextColor(TEXT);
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
        RadioGroup supportStyles = BuildConfig.NATIVE_ENGINE_ENABLED
                ? choiceGroup(new String[][]{{"Organic tree", "organic"}, {"Slim tree", "tree"}, {"Grid", "grid"}}, supportStyleValue)
                : choiceGroup(new String[][]{{"Grid (offline fallback)", "grid"}}, "grid");
        EditText supportTopLayers = field(RecipeNumber.SUPPORT_TOP_LAYERS.shown(config.nativeSettings), "Top interface layers (0–20)");
        EditText supportBottomLayers = field(RecipeNumber.SUPPORT_BOTTOM_LAYERS.shown(config.nativeSettings), "Bottom interface layers (0–20)");
        EditText supportXyDistance = field(RecipeNumber.SUPPORT_XY_DISTANCE.shown(config.nativeSettings), "Support XY distance (mm)");
        EditText supportContactDistance = field(RecipeNumber.SUPPORT_TOP_GAP.shown(config.nativeSettings), "Top contact gap (mm)");
        EditText supportBottomContactDistance = field(RecipeNumber.SUPPORT_BOTTOM_GAP.shown(config.nativeSettings), "Bottom contact gap (mm)");
        EditText supportSpacing = field(RecipeNumber.SUPPORT_SPACING.shown(config.nativeSettings), "Support spacing (mm)");
        EditText supportSpeed = field(RecipeNumber.SUPPORT_SPEED.shown(config.nativeSettings), "Support speed (mm/s)");
        EditText supportInterfaceSpeed = field(RecipeNumber.SUPPORT_INTERFACE_SPEED.shown(config.nativeSettings), "Interface speed (mm/s)");
        EditText treeAngle = field(RecipeNumber.TREE_ANGLE.shown(config.nativeSettings), "Tree branch angle (degrees)");
        EditText treeDistance = field(RecipeNumber.treeDistance(supportStyleValue).shown(config.nativeSettings), "Tree branch distance (mm)");
        EditText treeDiameter = field(RecipeNumber.treeDiameter(supportStyleValue).shown(config.nativeSettings), "Tree branch diameter (mm)");
        Map<String, String> treeGeometryValues = new HashMap<>();
        String[] displayedTreeStyle = {supportStyleValue};
        treeGeometryValues.put(supportStyleValue + ":distance", treeDistance.getText().toString());
        treeGeometryValues.put(supportStyleValue + ":diameter", treeDiameter.getText().toString());
        supportStyles.setOnCheckedChangeListener((group, checkedId) -> {
            RadioButton selected = group.findViewById(checkedId);
            if (selected == null) return;
            String nextStyle = String.valueOf(selected.getTag());
            String previousStyle = displayedTreeStyle[0];
            if (nextStyle.equals(previousStyle)) return;
            treeGeometryValues.put(previousStyle + ":distance", treeDistance.getText().toString());
            treeGeometryValues.put(previousStyle + ":diameter", treeDiameter.getText().toString());
            treeDistance.setText(treeGeometryValues.getOrDefault(nextStyle + ":distance",
                    RecipeNumber.treeDistance(nextStyle).shown(config.nativeSettings)));
            treeDiameter.setText(treeGeometryValues.getOrDefault(nextStyle + ":diameter",
                    RecipeNumber.treeDiameter(nextStyle).shown(config.nativeSettings)));
            displayedTreeStyle[0] = nextStyle;
        });
        EditText treeDiameterAngle = field(RecipeNumber.TREE_THICKENING.shown(config.nativeSettings), "Branch thickening angle (degrees)");
        EditText treeWallCount = field(RecipeNumber.TREE_WALLS.shown(config.nativeSettings), "Tree wall mode (0–4, or -1 for automatic)", true);
        fields.addView(sectionLabel("QUALITY"));
        addField(fields, layer); addField(fields, firstLayer); addField(fields, infill);
        addField(fields, perimeters); addField(fields, topLayers); addField(fields, bottomLayers);
        fields.addView(sectionLabel("MATERIAL"));
        Button materialScope = dialogButton("Review material, feed route & spool fit", v -> showMaterialScopeReview());
        materialScope.setContentDescription("Review material compatibility, feed route and spool fit for the active planning printer");
        fields.addView(materialScope, atLeast(materialScope, -1, 48));
        TextView materialScopeNote = label("The active recipe stays profile-locked. This review explains compatible material and spool forms; it never changes temperatures or qualifies a printer send.", 12, MUTED);
        materialScopeNote.setPadding(0, dp(4), 0, dp(8));
        materialScopeNote.setLineSpacing(dp(2), 1f);
        fields.addView(materialScopeNote);
        addField(fields, nozzleTemperature); addField(fields, firstLayerNozzleTemperature);
        fields.addView(label("BUILD PLATE", 10, GOLD)); fields.addView(buildPlateTypes);
        fields.addView(plateNote);
        addField(fields, bedTemperature); addField(fields, firstLayerBedTemperature);
        addField(fields, extrusionMultiplier); addField(fields, maxVolumetricSpeed);
        fields.addView(sectionLabel("MOTION & COOLING"));
        addField(fields, travelSpeed); addField(fields, outerWallSpeed); addField(fields, innerWallSpeed);
        addField(fields, infillSpeed); addField(fields, initialLayerSpeed); addField(fields, fanMin); addField(fields, fanMax);
        fields.addView(sectionLabel("SURFACES & PATH"));
        fields.addView(label("TOP SURFACE", 10, GOLD)); fields.addView(topSurfacePatterns);
        fields.addView(label("BOTTOM SURFACE", 10, GOLD)); fields.addView(bottomSurfacePatterns);
        fields.addView(label("SEAM", 10, GOLD)); fields.addView(seamPositions);
        fields.addView(ironing); addField(fields, ironingFlow); addField(fields, bridgeSpeed); addField(fields, defaultAcceleration);
        fields.addView(sectionLabel("SUPPORTS"));
        fields.addView(supports); addField(fields, threshold);
        fields.addView(label("STYLE", 10, GOLD));
        fields.addView(supportStyles);
        addField(fields, supportTopLayers); addField(fields, supportBottomLayers);
        addField(fields, supportXyDistance); addField(fields, supportContactDistance); addField(fields, supportBottomContactDistance);
        addField(fields, supportSpacing); addField(fields, supportSpeed); addField(fields, supportInterfaceSpeed);
        fields.addView(label("TREE GEOMETRY", 10, GOLD));
        addField(fields, treeAngle); addField(fields, treeDistance); addField(fields, treeDiameter);
        addField(fields, treeDiameterAngle); addField(fields, treeWallCount);
        String profileNote = (profile == null ? "A1 Mini · 0.4 mm nozzle · PLA" : profile.name)
                + "\nTyped values are loaded from the pinned profile snapshot. Native engine parity is still a documented gate.";
        if (supports.isChecked()) {
            profileNote += BuildConfig.NATIVE_ENGINE_ENABLED
                    ? "\nNative support output uses the integrated Orca TreeSupport3D path; Bambu tree(auto) parity is still not available for production printing."
                    : "\nOffline fallback uses conservative grid supports for simple overhangs; native engine support remains required for production printing.";
        }
        if (profile == null || !profile.verified) profileNote += "\nThis profile is not approved for physical printing.";
        TextView note = label(profileNote, 13, MUTED); note.setPadding(0, 18, 0, 0); fields.addView(note);
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(fields);
        final Slicer.Config opened = config.copy();
        final String plateShown = selectedChoice(buildPlateTypes, currentBuildPlate);
        final String topShown = selectedChoice(topSurfacePatterns, ""), bottomShown = selectedChoice(bottomSurfacePatterns, "");
        final String seamShown = selectedChoice(seamPositions, "");
        final boolean ironingShown = ironing.isChecked();
        showForm(new AlertDialog.Builder(this).setTitle("Print recipe").setView(scroll).setNegativeButton("Cancel", null),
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
            String plate = selectedChoice(buildPlateTypes, plateShown);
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
            if (next.fanMaxPercent < next.fanMinPercent) throw new FormMistake(fanMax, "The maximum fan cannot be below the minimum fan");
            next.supports = supports.isChecked();
            // 0 is automatic in presets and would hold up nothing here.
            next.supportThresholdDegrees = typedNumber(threshold, FieldValues.text(opened.supportAngle(), 3), opened.supportAngle(), 1f, 90f);
            String top = selectedChoice(topSurfacePatterns, topShown), bottom = selectedChoice(bottomSurfacePatterns, bottomShown);
            String seam = selectedChoice(seamPositions, seamShown);
            if (!top.equals(topShown)) next.nativeSettings.put("top_fill_pattern", top);
            if (!bottom.equals(bottomShown)) next.nativeSettings.put("bottom_fill_pattern", bottom);
            if (!seam.equals(seamShown)) next.nativeSettings.put("seam_position", seam);
            if (ironing.isChecked() != ironingShown) next.nativeSettings.put("ironing", ironing.isChecked() ? "1" : "0");
            // The offline engine has one kind of support, so there the profile's own choice of style stays as it is.
            String style = BuildConfig.NATIVE_ENGINE_ENABLED ? selectedChoice(supportStyles, supportStyleValue) : supportStyleValue;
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
            details.setText("Recipe applied · " + profilePrinterLabel() + " · " + String.format(Locale.US, "%.2f mm layer · %.0f%% infill · %d walls · supports %s", config.layerHeight, config.infill * 100, config.perimeters, config.supports ? "on" : "off"));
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
        if (profile == null) {
            Toast.makeText(this, "Load a planning profile before reviewing materials", Toast.LENGTH_SHORT).show();
            return;
        }
        try {
            PrinterCapabilityCatalog catalog = PrinterCapabilityCatalog.load(getAssets());
            PrinterCapabilityCatalog.Printer printer = catalog.forProfile(profile);
            if (printer == null) {
                Toast.makeText(this, "No bounded material catalog is available for this profile", Toast.LENGTH_LONG).show();
                return;
            }
            LinearLayout page = new LinearLayout(this);
            page.setOrientation(LinearLayout.VERTICAL);
            page.setPadding(dp(22), dp(8), dp(22), dp(4));
            TextView active = label("ACTIVE PROFILE\n" + profile.name + "\n" + profile.filamentName
                    + " · " + profile.material + " · " + String.format(Locale.US, "%.2f mm", profile.filamentDiameter), 14, TEXT);
            active.setLineSpacing(dp(2), 1f);
            page.addView(active);
            TextView boundary = label("Compatibility is not a recipe. To change filament, select or import a source-backed material profile, then re-slice and review. Direct send remains " + printer.directSendState + ".", 12, RED);
            boundary.setPadding(0, dp(10), 0, dp(6)); boundary.setLineSpacing(dp(2), 1f);
            page.addView(boundary);
            Button recipeButton = dialogButton("Choose material recipe", v -> showMaterialRecipePicker());
            LinearLayout.LayoutParams recipeLp = new LinearLayout.LayoutParams(-1, -2);
            recipeLp.topMargin = dp(6); page.addView(recipeButton, recipeLp);
            Button importButton = dialogButton("Import a reviewed Bambu preset", v -> openBambuProfile());
            LinearLayout.LayoutParams importLp = new LinearLayout.LayoutParams(-1, -2);
            importLp.topMargin = dp(6); page.addView(importButton, importLp);
            TextView materials = label("MATERIAL SCOPE", 10, GOLD); materials.setLetterSpacing(0.08f);
            materials.setPadding(0, dp(8), 0, 0); page.addView(materials);
            for (PrinterCapabilityCatalog.Material material : printer.materials) {
                TextView row = label(material.name + "\nBambu printer: " + material.bambuStatus
                        + (material.amsLiteStatus.isEmpty() ? "" : " · AMS Lite: " + material.amsLiteStatus)
                        + " · Alloy send: " + material.directSendState + "\n" + material.note, 12, TEXT);
                row.setPadding(0, dp(7), 0, 0); row.setLineSpacing(dp(2), 1f); page.addView(row);
            }
            String amsLiteSourceUrl = printer.materials.isEmpty() ? "" : printer.materials.get(0).amsLiteSourceUrl;
            if (!amsLiteSourceUrl.isEmpty()) {
                final String sourceUrl = amsLiteSourceUrl;
                Button sourceButton = dialogButton("Open official AMS Lite material list", v -> openCapabilitySource(sourceUrl));
                LinearLayout.LayoutParams sourceLp = new LinearLayout.LayoutParams(-1, -2); sourceLp.topMargin = dp(6); page.addView(sourceButton, sourceLp);
            }
            TextView routes = label("FEED ROUTES", 10, GOLD); routes.setLetterSpacing(0.08f);
            routes.setPadding(0, dp(12), 0, 0); page.addView(routes);
            for (PrinterCapabilityCatalog.FeedRoute route : printer.feedRoutes) {
                TextView row = label(route.title + " · " + route.state + "\n" + route.note, 12, TEXT);
                row.setPadding(0, dp(7), 0, 0); row.setLineSpacing(dp(2), 1f); page.addView(row);
            }
            TextView forms = label("SPOOL FORM & FIT", 10, GOLD); forms.setLetterSpacing(0.08f);
            forms.setPadding(0, dp(12), 0, 0); page.addView(forms);
            for (PrinterCapabilityCatalog.SpoolForm form : printer.spoolForms) {
                TextView row = label(form.title + " · " + form.state + "\n"
                        + "Form: " + form.form + "\nRoutes: " + form.compatibleRoutes
                        + "\nFit: " + form.geometry + "\n" + form.note, 12, TEXT);
                row.setPadding(0, dp(7), 0, 0); row.setLineSpacing(dp(2), 1f); page.addView(row);
            }
            TextView source = label("Source/scope · " + printer.source + " · reviewed " + printer.reviewed, 10, MUTED);
            source.setPadding(0, dp(12), 0, 0); source.setLineSpacing(dp(2), 1f); page.addView(source);
            Button openSource = dialogButton("Open official Bambu source", v -> openCapabilitySource(printer.sourceUrl));
            LinearLayout.LayoutParams sourceLp = new LinearLayout.LayoutParams(-1, -2); sourceLp.topMargin = dp(8); page.addView(openSource, sourceLp);
            ScrollView scroll = new ScrollView(this); scroll.setFillViewport(true); scroll.addView(page);
            follow(new AlertDialog.Builder(this)
                    .setTitle("Material & spool review")
                    .setView(scroll)
                    .setPositiveButton("Done", null)
                    .show(), OpenForms.About.RECIPE);
        } catch (IOException error) {
            Toast.makeText(this, "Material catalog is unavailable: " + error.getMessage(), Toast.LENGTH_LONG).show();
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
            Toast.makeText(this, "Could not open the official source: " + error.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void showPlates() {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            Toast.makeText(this, "Finish the current import, slice, or printer job first", Toast.LENGTH_SHORT).show();
            return;
        }
        saveCurrentPlate();
        ArrayList<PlateStore.Plate> entries = plateStore.plates();
        if (entries.isEmpty()) {
            saveCurrentPlate();
            entries = plateStore.plates();
        }
        String[] labels = new String[entries.size()];
        int checked = -1;
        for (int index = 0; index < entries.size(); index++) {
            PlateStore.Plate plate = entries.get(index);
            labels[index] = plate.summary();
            if (plate.index == activePlateIndex) checked = index;
        }
        final ArrayList<PlateStore.Plate> choices = entries;
        final boolean batchReady = lastBatch != null && !lastBatch.plates.isEmpty();
        final int populatedPlates = populatedPlateCount(entries);
        String batchAction = batchReady ? "Export batch" : "Slice all";
        follow(new ListDialog(this, "Print plates", "Keep separate model sets for boxes, lids, parts, and future assemblies. Alloy stores up to " + PlateStore.MAX_PLATES
                        + " local plate snapshots. " + populatedPlates + " plate" + (populatedPlates == 1 ? " is" : "s are")
                        + " populated.")
                .setSingleChoiceItems(labels, checked, (dialog, which) -> {
                    dialog.dismiss();
                    switchPlate(choices.get(which).index);
                })
                .setPositiveButton(batchAction, (dialog, which) -> {
                    if (batchReady) exportBatchArchive();
                    else beginBatchSlice();
                })
                .setNeutralButton("New plate", (dialog, which) -> createPlate())
                .setNegativeButton("Close", null)
                .show(), OpenForms.About.MODEL);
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
            Toast.makeText(this, "Finish the current operation first", Toast.LENGTH_SHORT).show();
            return;
        }
        saveCurrentPlate();
        final ArrayList<PlateStore.Plate> plates = plateStore.plates();
        if (populatedPlateCount(plates) == 0) {
            Toast.makeText(this, "Add a model to at least one plate first", Toast.LENGTH_SHORT).show();
            return;
        }
        final String jobId = BatchSliceRequestStore.newJobId();
        final Slicer.Config recipe = config.copy();
        final ProfileCatalog.Profile reviewed = profile;
        batchSlicing = true;
        activeBatchSliceJobId = jobId;
        status.setText("Batch  ·  checking the plates…");
        refreshActions();
        activeBatchSnapshot = importExecutor.submit(() -> {
            try {
                PreparationValidator.Report review = BatchReview.check(plates, recipe, reviewed,
                        plate -> BatchSliceJobController.loadPlate(getContentResolver(), getFilesDir(), plate, recipe));
                mainHandler.post(() -> {
                    if (!jobId.equals(activeBatchSliceJobId) || isFinishing()) return;
                    stopBatchPreparation(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
                    if (!review.isReady()) {
                        follow(new AlertDialog.Builder(this)
                                .setTitle("Cannot slice yet")
                                .setMessage(review.message())
                                .setPositiveButton("Done", null)
                                .show(), OpenForms.About.MODEL, OpenForms.About.RECIPE);
                    } else if (!review.warnings.isEmpty()) {
                        follow(new AlertDialog.Builder(this)
                                .setTitle("Review before slicing")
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
                    Toast.makeText(this, "The plates could not be checked: " + reason, Toast.LENGTH_LONG).show();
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
        status.setText("Batch  ·  saving an offline request…");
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
                        batchSliceJobStore.fail(jobId, "Could not start batch slice: " + error.getMessage());
                        activeBatchSliceJobId = null;
                        batchSlicing = false;
                        status.setText(model == null ? "Import a model to begin" : "Prepare  ·  batch slice could not start");
                        refreshActions();
                        Toast.makeText(this, "Batch slice could not start: " + error.getMessage(), Toast.LENGTH_LONG).show();
                    }
                });
            } catch (Exception error) {
                mainHandler.post(() -> {
                    if (!jobId.equals(activeBatchSliceJobId) || isFinishing()) return;
                    activeBatchSnapshot = null;
                    activeBatchSliceJobId = null;
                    batchSlicing = false;
                    status.setText(model == null ? "Import a model to begin" : "Prepare  ·  batch request could not be saved");
                    refreshActions();
                    Toast.makeText(this, "Batch request could not be saved: " + error.getMessage(), Toast.LENGTH_LONG).show();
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
                status.setText("Batch  ·  cancelling…");
                refreshActions();
            } catch (Exception error) {
                Toast.makeText(this, "Batch cancellation failed: " + error.getMessage(), Toast.LENGTH_LONG).show();
            }
            return;
        }
        if (activeBatchSnapshot != null) activeBatchSnapshot.cancel(true);
        if (jobId != null && batchSliceJobStore != null) batchSliceJobStore.cancel(jobId, "Batch slice cancelled");
        activeBatchSnapshot = null;
        activeBatchSliceJobId = null;
        batchSlicing = false;
        lastBatch = null;
        status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
        refreshActions();
    }

    private void showBatchSummary(BatchSliceJobController.BatchResult result) {
        if (result == null || result.plates.isEmpty()) return;
        StringBuilder message = new StringBuilder("Each plate is an independent validated artifact. Choose one plate in Print plates before sending it to a printer.\n\n");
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
                .setPositiveButton("Export batch", (dialog, which) -> exportBatchArchive())
                .show(), OpenForms.About.SLICE);
    }

    private static ArrayList<PlateStore.Plate> slicedPlates(BatchSliceJobController.BatchResult batch) {
        ArrayList<PlateStore.Plate> plates = new ArrayList<>();
        for (BatchSliceJobController.PlateResult plate : batch.plates) plates.add(plate.plate);
        return plates;
    }

    private void exportBatchArchive() {
        if (lastBatch == null || lastBatch.plates.isEmpty()) {
            Toast.makeText(this, "Slice the populated plates first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            Toast.makeText(this, "Finish the current operation first", Toast.LENGTH_SHORT).show();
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
        status.setText("Batch  ·  validating portable archive…");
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
                    status.setText("Batch  ·  portable archive saved");
                    refreshActions();
                    Toast.makeText(this, batchPrintable() ? "Exported all plates" : PrintMark.SAVED, Toast.LENGTH_LONG).show();
                });
            } catch (Exception | OutOfMemoryError error) {
                mainHandler.post(() -> {
                    if (transferId != activeBatchTransferId || isFinishing()) return;
                    batchTransferring = false;
                    activeBatchTransfer = null;
                    transferTo = null;
                    status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
                    refreshActions();
                    nothingSaved(destination, "Batch export failed: " + JobFailure.reason(error));
                });
            } finally {
                if (temporary.exists() && !temporary.delete()) temporary.deleteOnExit();
            }
        });
    }

    /** Opens a new empty plate; false when there is none. */
    private boolean createPlate() {
        if (printerBusy || importing || slicing || batchSlicing || batchTransferring) {
            Toast.makeText(this, "Finish the current import, slice, or printer job first", Toast.LENGTH_SHORT).show();
            return false;
        }
        try {
            saveCurrentPlate();
            PlateStore.Plate created = plateStore.createNext();
            switchPlate(created.index);
            return activePlateIndex == created.index;
        } catch (Exception error) {
            Toast.makeText(this, "New plate could not be created: " + error.getMessage(), Toast.LENGTH_LONG).show();
            return false;
        }
    }

    private void switchPlate(int index) {
        if (index < 0 || index >= PlateStore.MAX_PLATES || printerBusy || importing || slicing || batchSlicing || batchTransferring) return;
        if (index == activePlateIndex && model != null) return;
        if (modeling || repairingGeometry)
            Toast.makeText(this, "The change to " + currentPlateLabel() + " was stopped, because another plate was opened", Toast.LENGTH_LONG).show();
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
        status.setText(model == null ? currentPlateLabel() + "  ·  Import a model to begin" : "Prepare  ·  " + model.displayName);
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
            Toast.makeText(this, "Edit history unavailable: " + error.getMessage(), Toast.LENGTH_LONG).show();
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
            Toast.makeText(this, "Edit completed, but history could not be saved: " + error.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void resetModelHistory(String label) {
        if (modelHistoryStore == null || plateStore == null || plateChange.underWay()) return;
        try {
            modelHistoryStore.resetDocument(activePlateIndex, currentPlateSnapshot(), label);
            pruneModelCache();
        } catch (RuntimeException error) {
            Toast.makeText(this, "Model history could not be initialized: " + error.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void updateHistoryActions() {
        if (actions != null) refreshActions();
    }

    private void undoModel() {
        if (!canMutateModel()) return;
        PlateStore.Plate target;
        try { target = modelHistoryStore.undo(activePlateIndex); }
        catch (RuntimeException error) {
            Toast.makeText(this, "Undo history is invalid: " + error.getMessage(), Toast.LENGTH_LONG).show();
            return;
        }
        if (target == null) {
            Toast.makeText(this, "Nothing to undo", Toast.LENGTH_SHORT).show();
            return;
        }
        restoreHistorySnapshot(target, "Undo");
    }

    private void redoModel() {
        if (!canMutateModel()) return;
        PlateStore.Plate target;
        try { target = modelHistoryStore.redo(activePlateIndex); }
        catch (RuntimeException error) {
            Toast.makeText(this, "Redo history is invalid: " + error.getMessage(), Toast.LENGTH_LONG).show();
            return;
        }
        if (target == null) {
            Toast.makeText(this, "Nothing to redo", Toast.LENGTH_SHORT).show();
            return;
        }
        restoreHistorySnapshot(target, "Redo");
    }

    private boolean canMutateModel() {
        if (modelHistoryStore == null || model == null || printerBusy || importing || slicing || batchSlicing
                || projectTransferring || batchTransferring || visualizing || modeling || repairingGeometry) {
            Toast.makeText(this, "Finish the current operation before changing model history", Toast.LENGTH_SHORT).show();
            return false;
        }
        return true;
    }

    private void restoreHistorySnapshot(PlateStore.Plate target, String action) {
        if (target == null || target.index != activePlateIndex) return;
        saveCurrentPlate();
        PlateStore.Plate onScreen = plateStore.plateAt(activePlateIndex);
        discardResults(OpenForms.About.MODEL);
        plateStore.save(target);
        if (target.uris.isEmpty()) {
            clearLoadedModelForPlate();
            plateStore.save(target);
            modelHistoryStore.ensureCurrent(activePlateIndex, target, action + " state");
            status.setText(currentPlateLabel() + "  ·  " + action.toLowerCase(Locale.US) + " complete");
            pruneModelCache();
            return;
        }
        plateChange.begin(onScreen, target, "Undo".equals(action) ? -1 : 1);
        status.setText(action + "  ·  restoring model…");
        refreshActions();
        loadUris(target.uris, target.names, true);
    }

    private void showModelHistory() {
        if (modelHistoryStore == null) return;
        ArrayList<String> labels = modelHistoryStore.labels(activePlateIndex);
        if (labels.isEmpty()) {
            new AlertDialog.Builder(this).setTitle("Model edit history")
                    .setMessage("Edits to this plate will appear here. Undo and redo retain bounded model snapshots locally on this phone.")
                    .setPositiveButton("Done", null).show();
            return;
        }
        CharSequence[] entries = labels.toArray(new CharSequence[0]);
        follow(new ListDialog(this, "Model edit history", currentPlateLabel() + "  ·  " + modelHistoryStore.summary(activePlateIndex))
                .setItems(entries, null)
                .setPositiveButton("Done", null)
                .show(), OpenForms.About.MODEL);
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
        modelMeta.setText("NEW PLATE\n" + profileShortLabel());
        status.setText(currentPlateLabel() + "  ·  Import a model to begin");
        details.setText(emptyPlateDetails());
        updatePlateMarker();
        refreshActions();
    }

    private void saveProjectArchive() {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            Toast.makeText(this, "Finish the current operation first", Toast.LENGTH_SHORT).show();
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
            Toast.makeText(this, "Finish the current operation first", Toast.LENGTH_SHORT).show();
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
                    Toast.makeText(this, leftBehind == 0 ? "Saved .alloy.zip project"
                            : "Saved without the " + leftBehind + " oldest undo steps, which did not fit", Toast.LENGTH_LONG).show();
                });
            } catch (Exception | OutOfMemoryError error) {
                mainHandler.post(() -> {
                    if (transferId != activeProjectTransferId || isFinishing()) return;
                    projectTransferring = false;
                    activeProjectTransfer = null;
                    transferTo = null;
                    status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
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
        status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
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
                Toast.makeText(this, "Finish the current operation first", Toast.LENGTH_SHORT).show();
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
                    status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
                    refreshActions();
                    offerImportedProject(imported, historyName, source);
                });
            } catch (Exception | OutOfMemoryError error) {
                mainHandler.post(() -> {
                    if (transferId != activeProjectTransferId || isFinishing()) return;
                    projectTransferring = false;
                    activeProjectTransfer = null;
                    transferTo = null;
                    status.setText(model == null ? "Import a model to begin" : "Prepare  ·  " + model.displayName);
                    refreshActions();
                    Toast.makeText(this, "Project open failed: " + JobFailure.reason(error), Toast.LENGTH_LONG).show();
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
                        + "Bring back previous project, in the Project menu, returns them." + keptProjectWarning()
                        : "This project was saved with a workshop inventory of its own.");
        final CheckBox inventory = new CheckBox(dialogContext());
        if (otherInventory) {
            inventory.setText("Also replace the workshop inventory on this phone with the one in the project");
            inventory.setTextColor(TEXT);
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
            Toast.makeText(this, source == null ? "Brought back " + name : "Opened portable Alloy project", Toast.LENGTH_LONG).show();
        } catch (Exception | OutOfMemoryError error) {
            forgetOffer(imported);
            Toast.makeText(this, "Project could not be opened: " + JobFailure.reason(error), Toast.LENGTH_LONG).show();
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
            Toast.makeText(this, "Nothing was changed, because the open project could not be kept: " + error.getMessage(), Toast.LENGTH_LONG).show();
            return false;
        }
    }

    private void bringBackPreviousProject() {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            Toast.makeText(this, "Finish the current operation first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (!previousProject.exists()) {
            Toast.makeText(this, "There is no previous project yet. One is kept here when you start or open another.", Toast.LENGTH_LONG).show();
            return;
        }
        final ProjectArchive.ImportedProject previous;
        final String name = previousProject.name();
        try {
            previous = previousProject.load();
        } catch (Exception error) {
            Toast.makeText(this, "The previous project could not be read: " + error.getMessage(), Toast.LENGTH_LONG).show();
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
            modelMeta.setText("NEW PLATE\n" + profileShortLabel());
            status.setText(currentPlateLabel() + "  ·  Import a model to begin");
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
        new AlertDialog.Builder(this)
                .setTitle("Project")
                .setItems(new String[]{"New project", "Bring back previous project", "Print plates", "Open model atlas", "A1 Mini 3D study", "Save current 3D view (PNG)", "Review active profile", "Import Bambu profile(s)", "Export active profile", "Reset imported profile", "Save project archive", "Open project archive", "Project history", "Forget saved model"}, (dialog, which) -> {
                    if (which == 0) resetProject();
                    if (which == 1) bringBackPreviousProject();
                    if (which == 2) showPlates();
                    if (which == 3) showModelLibrary();
                    if (which == 4) showPrinterStudy();
                    if (which == 5) openViewExport();
                    if (which == 6) showProfileReview();
                    if (which == 7) openBambuProfile();
                    if (which == 8) openProfileExport();
                    if (which == 9) resetImportedProfile();
                    if (which == 10) saveProjectArchive();
                    if (which == 11) openProjectArchive();
                    if (which == 12) showProjectHistory();
                    if (which == 13) forgetSavedModel();
                })
                .setNegativeButton("Close", null)
                .show();
    }

    private void showProjectHistory() {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            Toast.makeText(this, "Finish the current operation first", Toast.LENGTH_SHORT).show();
            return;
        }
        ArrayList<ProjectHistoryStore.Record> records = projectHistoryStore.records();
        if (records.isEmpty()) {
            new AlertDialog.Builder(this).setTitle("Project history")
                    .setMessage("Saved and opened portable projects will appear here.")
                    .setPositiveButton("Done", null).show();
            return;
        }
        String[] labels = new String[records.size()];
        for (int index = 0; index < records.size(); index++) labels[index] = records.get(index).summary();
        new ListDialog(this, "Project history", "Recent portable projects · stored locally on this phone")
                .setItems(labels, (dialog, which) -> {
                    ProjectHistoryStore.Record record = records.get(which);
                    if (record.archiveUri.length() == 0) {
                        Toast.makeText(this, "This history record has no portable archive to reopen", Toast.LENGTH_LONG).show();
                        return;
                    }
                    Uri archive = Uri.parse(record.archiveUri);
                    rememberUriPermission(archive, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    readProjectArchive(archive);
                })
                .setNeutralButton("Clear", (dialog, which) -> {
                    projectHistoryStore.clear();
                    Toast.makeText(this, "Project history cleared", Toast.LENGTH_SHORT).show();
                })
                .setNegativeButton("Close", null).show();
    }

    private void forgetSavedModel() {
        if (importing) {
            Toast.makeText(this, "Finish or cancel the current model import first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (printerBusy || slicing || batchSlicing || batchTransferring) {
            Toast.makeText(this, "Finish or cancel the active printer job first", Toast.LENGTH_SHORT).show();
            return;
        }
        saveCurrentPlate();
        if (!PreviousProject.isWork(plateStore.plateAt(activePlateIndex), modelHistoryStore)) {
            forgetPlate();
            return;
        }
        follow(new AlertDialog.Builder(this)
                .setTitle("Forget what is on " + currentPlateLabel() + "?")
                .setMessage("The model and its undo steps leave the plate. Bring back previous project, in the Project menu, returns the project as it is now." + keptProjectWarning())
                .setNegativeButton("Cancel", null)
                .setPositiveButton("Forget", (dialog, which) -> { if (putProjectAway(false)) forgetPlate(); })
                .show(), OpenForms.About.MODEL);
    }

    private String keptProjectWarning() {
        return previousProject.exists() ? "\n\nOnly one project is kept there, so " + previousProject.name() + " goes for good." : "";
    }

    private void forgetPlate() {
        if (modelHistoryStore != null) modelHistoryStore.clearDocument(activePlateIndex);
        clearLoadedModelForPlate();
        Toast.makeText(this, "Saved model forgotten", Toast.LENGTH_SHORT).show();
    }

    private void resetProject() {
        if (importing) {
            Toast.makeText(this, "Finish or cancel the current model import first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (printerBusy || slicing || batchSlicing || batchTransferring) {
            Toast.makeText(this, "Finish or cancel the active printer job first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (!projectHasWork()) {
            clearProject();
            return;
        }
        new AlertDialog.Builder(this)
                .setTitle("Start a new project?")
                .setMessage("All plates and their undo steps leave the screen. Bring back previous project, in the Project menu, returns them."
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
        modelMeta.setText("NEW PROJECT\n" + profileShortLabel());
        status.setText(currentPlateLabel() + "  ·  Import a model to begin");
        details.setText(emptyPlateDetails());
        updatePlateMarker();
        refreshActions();
    }

    /** The dialogs' own light theme, for what goes into them: the window's theme draws light marks that vanish there. */
    private android.content.Context dialogContext() {
        if (dialogContext == null) dialogContext = new android.view.ContextThemeWrapper(this, R.style.AlloyDialog);
        return dialogContext;
    }

    /** A box with its name above it, where it can still be read once the box is filled. */
    private void addField(LinearLayout page, EditText field) {
        TextView name = label(String.valueOf(field.getHint()), 12, MUTED);
        name.setPadding(dp(4), dp(10), dp(4), 0);
        field.setId(View.generateViewId());
        field.setHint(null);
        field.setMinHeight(dp(48));
        name.setLabelFor(field.getId());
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
                mistake.field.setError(mistake.getMessage());
                mistake.field.requestFocus();
            } catch (Exception | OutOfMemoryError error) {
                Toast.makeText(this, failure + ": " + JobFailure.reason(error), Toast.LENGTH_LONG).show();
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
        field.setTextColor(TEXT);
        field.setHintTextColor(MUTED);
        field.setInputType(android.text.InputType.TYPE_CLASS_TEXT);
        return field;
    }

    /** Lets a field break its lines and take a new one; every other text field is one line, in which Enter goes on to the next field. */
    private static void severalLines(EditText field) {
        field.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE);
    }

    private TextView sectionLabel(String text) {
        TextView view = label(text, 10, GOLD);
        view.setTypeface(null, android.graphics.Typeface.BOLD);
        view.setLetterSpacing(0.12f);
        view.setPadding(0, 18, 0, 2);
        return view;
    }

    private EditText field(String value, String hint) { return field(value, hint, false); }
    private EditText field(String value, String hint, boolean signed) { EditText field = new EditText(dialogContext()); field.setText(value); field.setHint(hint); field.setTextColor(TEXT); field.setHintTextColor(MUTED); field.setInputType(android.text.InputType.TYPE_CLASS_NUMBER | android.text.InputType.TYPE_NUMBER_FLAG_DECIMAL | (signed ? android.text.InputType.TYPE_NUMBER_FLAG_SIGNED : 0)); return field; }
    private static String nativeSetting(Slicer.Config config, String key, String fallback) {
        if (config == null || key == null) return fallback;
        String value = config.nativeSettings.get(key);
        return value == null || value.trim().length() == 0 ? fallback : value;
    }
    /** Options are a label, the value, and other names for it. A value that is none of them stays a choice of its own. */
    private RadioGroup choiceGroup(String[][] options, String selected) {
        RadioGroup group = new RadioGroup(dialogContext());
        int selectedIndex = FieldValues.choice(options, selected);
        for (int index = 0; index < options.length; index++)
            group.addView(choice(options[index][0], index == selectedIndex ? selected : options[index][1]));
        if (selectedIndex < 0) {
            selectedIndex = options.length;
            group.addView(choice("As in the profile  ·  " + selected, selected));
        }
        group.check(group.getChildAt(selectedIndex).getId());
        return group;
    }

    private RadioButton choice(String text, String value) {
        RadioButton option = new RadioButton(dialogContext());
        option.setId(View.generateViewId());
        option.setText(text);
        option.setTextColor(TEXT);
        option.setTag(value);
        return option;
    }

    private static String selectedChoice(RadioGroup group, String fallback) {
        if (group == null) return fallback;
        View selected = group.findViewById(group.getCheckedRadioButtonId());
        Object tag = selected == null ? null : selected.getTag();
        return tag == null ? fallback : String.valueOf(tag);
    }
    private static boolean nativeBoolean(Slicer.Config config, String key, boolean fallback) {
        String value = nativeSetting(config, key, fallback ? "1" : "0").trim();
        return "1".equals(value) || "true".equalsIgnoreCase(value) || "yes".equalsIgnoreCase(value);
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
        if (projectTransferring || batchTransferring) {
            cancelTransfer();
            return;
        }
        if (batchSlicing) {
            cancelBatchSlice();
            return;
        }
        if (slicing) {
            cancelSlice();
            return;
        }
        if (printerBusy) {
            Toast.makeText(this, "Finish or cancel the active printer job first", Toast.LENGTH_SHORT).show();
            return;
        }
        if (packaging) {
            cancelPackage();
            status.setText("Inspect  ·  " + (slice == null ? "" : slice.layers.size() + " layers"));
            refreshActions();
            return;
        }
        if (slice != null && viewport.isToolpathOnly()) {
            viewport.setToolpathOnly(false);
            status.setText("Inspect  ·  model view");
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
