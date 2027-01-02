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
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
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
    private static final int REQUEST_MODEL_EXPORT = 52;
    private static final int REQUEST_PARTS_EXPORT = 53;
    private static final String IMPORTED_PROFILE_FILE = "profiles/imported-bambu.json";
    private static final String BUNDLED_PROFILE_PRINTER_ID = "bundled_profile_printer_id";
    private static final String BUNDLED_PROFILE_ID = "bundled_profile_id";
    private static final String OPENING_SLICE = "Opening the slice…", READY = "Ready to slice", READING_SLICE = "Reading the slice…", BY_A_MEASURE = "Size by a measure", SPREAD = "Put the rest on new plates";
    private static final String STATE_INCOMING_MODELS = "incoming_models";
    private static final String NOTES_READ = "slice_notes_read";
    private static final int HISTORY_RESET = 0;
    private static final int HISTORY_RESTORE = 1;
    private static final int HISTORY_MUTATION = 2;
    private static final String NOTIFICATION_PERMISSION_PROMPTED = "notification_permission_prompted";
    private static final String IMMERSIVE_INTRO_SHOWN = "immersive_intro_shown";
    private static final String STEPS_TAKEN = "steps_taken";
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
    /** What an empty plate says in the middle of the view, and whether the plate is known to be empty. */
    private LinearLayout emptyHint;
    private boolean plateIsEmpty;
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
    /** Whether the parts are numbered as an earlier version did, see {@link PlateStore.Plate#piecesApart}. */
    private boolean piecesApart;
    private boolean geometryRepairEnabled;
    /** The width the files on this plate were laid out in; it stays when another printer is chosen, and so do the parts. */
    private float packingWidth = 180f;
    private boolean repairingGeometry;
    private Slicer.Result slice;
    private boolean slicing;
    private boolean batchSlicing;
    private BatchSliceJobController.BatchResult lastBatch;
    private String lastBatchJobId;
    /** While a plate that was sliced by itself is put beside them, what that is going to be called. */
    private String joiningJobId;
    private final Slicer.Config config = new Slicer.Config();
    private InventoryStore inventoryStore;
    private ImportedModelStore importedModelStore;
    private ProjectStore projectStore;
    private PreviousProject previousProject;
    private PlateHeat plateHeat;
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
    /** The plates whose slices it may still bring back. */
    private final java.util.HashSet<Integer> awaited = new java.util.HashSet<>();
    private boolean importing;
    private boolean projectTransferring;
    private boolean batchTransferring;
    private boolean profileImporting;
    private boolean visualizing;
    private boolean openingPrivateA1Study;
    private boolean modeling;
    private PlateChange plateChange;
    /** A plate that can come back while its project is open, with its steps and its recipe. */
    private static final class DeletedPlate {
        final PlateStore.Plate plate;
        final ModelHistoryStore.Timeline steps;
        final PlateRecipes.Recipe recipe;
        DeletedPlate(PlateStore.Plate plate, ModelHistoryStore.Timeline steps, PlateRecipes.Recipe recipe) { this.plate = plate; this.steps = steps; this.recipe = recipe; }
    }
    private ArrayList<DeletedPlate> deletedPlates = new ArrayList<>();
    /** The one whose neighbour is still on its way to the screen; should that not come, this one stays. */
    private DeletedPlate leavingPlate;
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
    /** The picture that was made last, and what it is. */
    private byte[] picturePng;
    private String pictureWords;
    /** The rows of the inventory while it is open. */
    private LinearLayout inventoryRows;
    private Look inventoryLook;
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
    /** The plate the profile is read for, and what the status said before. */
    private int profileImportPlate;
    private CharSequence profileImportBefore;
    private static final String READING_PROFILE = "Reading the profile…";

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
        plateHeat = new PlateHeat(getSharedPreferences("alloy_plate_heat", MODE_PRIVATE));
        ArrayList<DeletedPlate> before = deletedBefore();
        if (before != null) deletedPlates = before;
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
            profile.startIn(config);
        } catch (Exception ignored) {
            // Keep the conservative in-code defaults if the packaged profile is unavailable.
        }
        projectStore.restoreRecipe(config);
        try {
            plateStore.fillPackingWidth(PlateStore.packingWidthBefore(config));
            modelHistoryStore.fillPackingWidth(PlateStore.packingWidthBefore(config));
            plateStore.fillRecipes(recipeInUse());
        } catch (RuntimeException full) {
            // No room for it on the phone: the plates open as they always did, and the next start tries again.
            android.util.Log.w("Alloy", "The layout of older plates could not be kept", full);
        }
        PlateRecipes.Recipe open = recipeOf(activePlateIndex);
        profile = open.profile;
        copyConfig(open.config, config);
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
            // Someone who left an empty plate open finds it empty; the first model is for an app that was never used.
            if (!plateStore.plates().isEmpty()) sayPlateIsEmpty();
            else openFirstModel();
        }
        if (incoming.isEmpty()) scheduleFirstRunOnboarding();
    }

    /** The screen starts anew for another theme or size of letters, and the plates that were deleted can still come back after that. */
    @SuppressWarnings("deprecation")
    @Override public Object onRetainNonConfigurationInstance() { return deletedPlates; }

    @SuppressWarnings({"deprecation", "unchecked"})
    private ArrayList<DeletedPlate> deletedBefore() { return (ArrayList<DeletedPlate>) getLastNonConfigurationInstance(); }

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
        stepsTaken = getPreferences(MODE_PRIVATE).getInt(STEPS_TAKEN, 0);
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
                projectStore.savedSelectedPart(), projectStore.savedPartTransforms(PlateStore.MAX_PART_TRANSFORMS), projectStore.savedPiecesApart(), projectStore.savedGeometryRepair(), 0f));
        loadUris(saved.uris, saved.names, true);
        return true;
    }

    private void openIncoming(ArrayList<Uri> sources) {
        incomingModels = sources;
        whenRestored(() -> openFiles(sources, () -> importUris(sources, null, null)));
    }

    /** What a picker or another app hands over: a project opens as one, and everything else goes on the plate. */
    private void openFiles(ArrayList<Uri> files, Runnable models) {
        if (files.size() != 1) { models.run(); return; }
        if (openingWaits()) return;
        final Uri file = files.get(0);
        final CharSequence before = status.getText();
        final long id = importIds.incrementAndGet();
        activeImportId = id;
        importing = true;
        status.setText("Opening the file…");
        refreshActions();
        stopWaitingFor(id);
        activeImport = importExecutor.submit(() -> {
            boolean found = false;
            try (InputStream raw = OtherApps.open(getContentResolver(), file)) {
                found = raw != null && ProjectArchive.isProject(new java.io.BufferedInputStream(raw));
            } catch (Exception | OutOfMemoryError unreadable) {
                // Opening it as a model says what is wrong with it.
            }
            final boolean project = found;
            mainHandler.post(() -> {
                if (!importEnded(id)) return;
                status.setText(before);
                refreshActions();
                if (project) {
                    incomingModels = null;
                    readProjectArchive(file);
                } else models.run();
                runAfterRestore();
            });
        });
    }

    /** Ends an import, unless it has been given up or replaced. */
    private synchronized boolean importEnded(long id) {
        if (id != activeImportId || !importing || isFinishing()) return false;
        importing = false;
        activeImport = null;
        if (importTimeoutRunnable != null) {
            mainHandler.removeCallbacks(importTimeoutRunnable);
            importTimeoutRunnable = null;
        }
        return true;
    }

    /** Gives up an import whose file never comes. */
    private void stopWaitingFor(long id) {
        importTimeoutRunnable = () -> {
            synchronized (MainActivity.this) {
                if (id != activeImportId || !importing || isFinishing()) return;
            }
            cancelImport();
            say.stays("The file did not open: the app it is kept in gave no answer for a minute and a half. Try again, or copy the file to this phone first.");
        };
        mainHandler.postDelayed(importTimeoutRunnable, 90_000L);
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
            restoreForegroundBatchAsync(true);
            status.setText("Reading the sliced plates…");
            return;
        } else if (state == BatchSliceJobStore.State.CANCELLED) {
            activeBatchSliceJobId = null;
            batchSlicing = false;
            status.setText(model == null ? "Add a model to begin" : ready() + "  ·  stopped");
            openFinishedSlice(true, false);
        } else if (state == BatchSliceJobStore.State.RECOVERY_REQUIRED) {
            activeBatchSliceJobId = null;
            batchSlicing = false;
            status.setText(model == null ? "Add a model to begin" : ready() + "  ·  slice the plates again");
            openFinishedSlice(true, false);
        } else if (state == BatchSliceJobStore.State.FAILED) {
            activeBatchSliceJobId = null;
            batchSlicing = false;
            status.setText(model == null ? "Add a model to begin" : JobNotice.onScreen(detail, true));
        }
        refreshActions();
    }

    private void refreshBatchSliceUi() {
        if (batchSliceJobStore == null || status == null) return;
        // Also when a later one was stopped, or the phone closed the app under it.
        String kept = batchSliceJobStore.kept();
        if (kept != null && !kept.equals(lastBatchJobId)) restoreForegroundBatchAsync(false);
        BatchSliceJobStore.Job job = batchSliceJobStore.load();
        if (job == null) return;
        if ((job.state == BatchSliceJobStore.State.QUEUED || job.state == BatchSliceJobStore.State.RUNNING)
                && BatchSliceJobService.ownsJob(job.jobId)) {
            activeBatchSliceJobId = job.jobId;
            batchSlicing = true;
            status.setText("All plates  ·  " + (job.progress > 0 ? job.progress + "%  ·  " : "") + job.phase);
        } else if (job.state == BatchSliceJobStore.State.FAILED && !batchSlicing && model != null && slice == null) {
            status.setText(JobNotice.onScreen(job.detail, true));
        } else if (job.state == BatchSliceJobStore.State.RECOVERY_REQUIRED && !batchSlicing && slice == null) {
            status.setText(model == null ? "Add a model to begin" : ready() + "  ·  slice the plates again");
        }
        refreshActions();
    }

    /** Brings back what a finished batch has of the plates that are still as they were then, the open one first. */
    private void restoreForegroundBatchAsync(boolean showSummary) {
        if (batchRestoring || batchSliceJobStore == null || model == null) return;
        final String jobId = batchSliceJobStore.kept();
        if (jobId == null) return;
        final ArrayList<PlateStore.Plate> currentPlates = plateStore.plates();
        final PlateRecipes recipes = recipesOfPlates();
        final int open = activePlateIndex;
        batchRestoring = true;
        awaited.clear();
        for (PlateStore.Plate plate : currentPlates) if (!plate.uris.isEmpty()) awaited.add(plate.index);
        refreshActions();
        activeBatchSnapshot = importExecutor.submit(() -> {
            try {
                BatchSliceRequestStore.Request request = BatchSliceRequestStore.read(getFilesDir(), jobId);
                final java.util.HashSet<Integer> same = new java.util.HashSet<>();
                for (PlateStore.Plate plate : currentPlates)
                    if (!plate.uris.isEmpty() && BatchSliceRequestStore.identity(plate, recipes.config(plate.index)).equals(request.identity(plate.index))) same.add(plate.index);
                if (same.isEmpty() && !showSummary) {
                    // Edited since: nothing to restore, and nothing anyone has to know.
                    mainHandler.post(this::batchRestored);
                    return;
                }
                if (same.isEmpty())
                    throw new IOException("the plates or the recipe have changed since");
                final java.util.HashSet<Integer> others = new java.util.HashSet<>(same);
                final boolean first = others.remove(open) && !others.isEmpty();
                mainHandler.post(() -> { if (batchRestoring) { awaited.retainAll(same); refreshActions(); } });
                if (first) {
                    BatchSliceJobController.BatchResult found = null;
                    try { found = readBatch(request, jobId, java.util.Collections.singleton(open)); }
                    catch (CancellationException stopped) { throw stopped; }
                    catch (Exception unreadable) { android.util.Log.w("Alloy", "The slice of the open plate could not be read", unreadable); }
                    final BatchSliceJobController.BatchResult restored = found;
                    mainHandler.post(() -> {
                        if (!batchRestoring || !jobId.equals(batchSliceJobStore.kept()) || isFinishing()) return;
                        awaited.remove(open);
                        // One file that is gone takes no other along.
                        lastBatch = restored;
                        lastBatchJobId = restored == null ? null : jobId;
                        if (restored != null) openFinishedSlice(true, false);
                        refreshActions();
                    });
                }
                BatchSliceJobController.BatchResult rest = readBatch(request, jobId, first ? others : same);
                mainHandler.post(() -> {
                    batchRestored();
                    if (!jobId.equals(batchSliceJobStore.kept()) || isFinishing()) return;
                    // What was read first is in the last batch by now, unless its file turned out to be damaged.
                    ArrayList<BatchSliceJobController.PlateResult> all = new ArrayList<>(rest.plates);
                    if (first && lastBatch != null && jobId.equals(lastBatchJobId)) all.addAll(lastBatch.plates);
                    all.sort(java.util.Comparator.comparingInt(plate -> plate.plate.index));
                    final BatchSliceJobController.BatchResult restored = new BatchSliceJobController.BatchResult(all);
                    lastBatch = restored;
                    lastBatchJobId = jobId;
                    openFinishedSlice(true, false);
                    // One plate says itself what it came to.
                    if (batchSlicing || restored.plates.size() < 2 && !showSummary || wholeBatch() == null) {
                        if (showSummary) status.setText(standing());
                        refreshActions();
                        return;
                    }
                    status.setText("Sliced  ·  " + restored.plates.size() + " plates ready");
                    details.setText(String.format(Locale.US, "%d plates  ·  %d layers  ·  %.1f m of filament  ·  %s",
                            restored.plates.size(), restored.totalLayers(), restored.totalFilamentMm() / 1000f,
                            restored.totalPrintTimeSeconds() > 0f ? formatDuration(restored.totalPrintTimeSeconds()) : "time not known"));
                    refreshActions();
                    if (showSummary) showBatchSummary(restored);
                });
            } catch (Exception | OutOfMemoryError error) {
                mainHandler.post(() -> {
                    batchRestored();
                    if (isFinishing()) return;
                    if (slice == null) status.setText(ready() + "  ·  slice the plates again");
                    refreshActions();
                    say.stays("The sliced plates cannot be used: " + JobFailure.reason(error));
                });
            }
        });
    }

    private BatchSliceJobController.BatchResult readBatch(BatchSliceRequestStore.Request request, String jobId, java.util.Set<Integer> plates) throws Exception {
        return BatchSliceResultStore.readKept(getFilesDir(), getContentResolver(), request, BatchSliceRequestStore.jobDirectory(getFilesDir(), jobId), plates);
    }

    private void batchRestored() {
        batchRestoring = false;
        activeBatchSnapshot = null;
        awaited.clear();
        runAfterRestore();
        if (!isFinishing()) refreshActions();
    }

    /** Whether a finished slice of the open plate may still come, so that slicing it now could be for nothing. */
    private boolean sliceIsComing() { return slice == null && (awaited.contains(activePlateIndex) || shownSlice.isReading()); }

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
            status.setText(model == null ? "Add a model to begin" : ready() + "  ·  stopped");
        } else if (state == SliceJobStore.State.RECOVERY_REQUIRED) {
            activeSliceJobId = null;
            slicing = false;
            dismissSliceProgressLoader();
            status.setText(model == null ? "Add a model to begin" : ready() + "  ·  slice again");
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
        final boolean inBatch = !showingRecoveryModel && slicedInBatch(plateStore.plateAt(plate)) != null;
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
                sliceRead(ticket, result, sayWhenMissing, batchJob == null ? -1 : plate);
                runAfterRestore();
                if (batchJob == null && result != null && slice == result.slice) joinPlates(result, job.jobId);
            });
        });
    }

    /** What the last batch made of a plate, for as long as neither the plate nor its recipe is another one than then; else null. */
    private BatchSliceJobController.PlateResult slicedInBatch(PlateStore.Plate plate) {
        if (lastBatch == null || plate.uris.isEmpty()) return null;
        for (BatchSliceJobController.PlateResult result : lastBatch.plates) if (result.plate.index == plate.index) {
            try { return BatchSliceRequestStore.identity(plate, recipeNow(plate.index).config).equals(result.identity) ? result : null; }
            catch (IOException unreadable) { return null; }
        }
        return null;
    }

    /** The plates with a model that the last batch has no slice of, as they are now. */
    private ArrayList<Integer> missingInBatch() {
        saveCurrentPlate();
        ArrayList<Integer> missing = new ArrayList<>();
        for (PlateStore.Plate plate : plateStore.plates()) if (!plate.uris.isEmpty() && slicedInBatch(plate) == null) missing.add(plate.index + 1);
        return missing;
    }

    /** The slices of all plates that hold a model, or null while one is missing. */
    private BatchSliceJobController.BatchResult wholeBatch() {
        if (lastBatch == null || !missingInBatch().isEmpty()) return null;
        ArrayList<BatchSliceJobController.PlateResult> all = new ArrayList<>();
        for (PlateStore.Plate plate : plateStore.plates()) if (!plate.uris.isEmpty()) all.add(slicedInBatch(plate));
        return all.isEmpty() ? null : new BatchSliceJobController.BatchResult(all);
    }

    /** Its files cannot be read any more, so it is sliced again like a plate that has changed. */
    private void forgetInBatch(int plate) {
        if (lastBatch == null) return;
        ArrayList<BatchSliceJobController.PlateResult> left = new ArrayList<>(lastBatch.plates);
        left.removeIf(result -> result.plate.index == plate);
        lastBatch = left.isEmpty() ? null : new BatchSliceJobController.BatchResult(left);
    }

    /** @param inBatch the plate whose part of the last batch was read, or -1 */
    private void sliceRead(long ticket, SliceRestore.Found found, boolean sayWhenMissing, int inBatch) {
        if (isFinishing()) return;
        if (found == null) {
            if (!shownSlice.failed(ticket)) return;
            if (inBatch >= 0) forgetInBatch(inBatch);
            refreshActions();
            // The end of a slice may have announced a result that somebody else was already reading.
            if (!sayWhenMissing && !OPENING_SLICE.contentEquals(status.getText())) return;
            status.setText(ready() + "  ·  slice again");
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
        // Only what can be read: a tap on the line opens the print plan, which begins with these.
        int warnings = Slicer.notes(slice).size();
        details.setText(String.format(Locale.US, resultMark(slice) + "%.1f m of filament  ·  %s%s", slice.filamentMm / 1000f,
                slice.printTimeSeconds < 0f ? "time not known" : formatDuration(slice.printTimeSeconds), warnings == 0 ? "" : "  ·  " + warnings + (warnings == 1 ? " warning" : " warnings")));
        refreshActions();
    }

    /** A plate that was sliced by itself counts for all plates as well, and keeps its slice when the next one is sliced. */
    private void joinPlates(SliceRestore.Found found, String single) {
        // While what was sliced before is still being read, nobody knows whether it is there already.
        if (batchRestoring) { whenRestored(() -> { if (slice == found.slice) joinPlates(found, single); }); return; }
        if (batchSliceJobStore == null || showingRecoveryModel) return;
        saveCurrentPlate();
        final PlateStore.Plate plate = plateStore.plateAt(activePlateIndex);
        if (plate.uris.isEmpty() || slicedInBatch(plate) != null) return;
        final Slicer.Config recipe = config.copy();
        final String earlier = batchSliceJobStore.kept(), jobId = joiningJobId = BatchSliceRequestStore.newJobId();
        importExecutor.submit(() -> {
            try {
                final BatchSliceJobController.PlateResult result = BatchSliceResultStore.join(getFilesDir(), getContentResolver(), earlier, jobId, plate, recipe, found);
                mainHandler.post(() -> {
                    if (!jobId.equals(joiningJobId) || isFinishing()) return;
                    joiningJobId = null;
                    // All plates were sliced in the meantime.
                    if (!java.util.Objects.equals(earlier, batchSliceJobStore.kept())) return;
                    batchSliceJobStore.keep(jobId);
                    ArrayList<BatchSliceJobController.PlateResult> all = new ArrayList<>();
                    if (lastBatch != null) for (BatchSliceJobController.PlateResult other : lastBatch.plates) if (other.plate.index != plate.index) all.add(other);
                    all.add(result);
                    lastBatch = new BatchSliceJobController.BatchResult(all);
                    shownSlice.renamed(single, jobId + "/" + plate.index);
                    for (BatchSliceJobController.PlateResult other : all) shownSlice.renamed(earlier + "/" + other.plate.index, jobId + "/" + other.plate.index);
                    lastBatchJobId = jobId;
                    refreshActions();
                });
            } catch (Exception | OutOfMemoryError error) {
                // The slice itself is there. It only has to be made again when all plates are exported.
                android.util.Log.w("Alloy", "The slice could not be put beside those of the other plates", error);
                mainHandler.post(() -> { if (jobId.equals(joiningJobId)) joiningJobId = null; });
            }
        });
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
        needed.add(batchSliceJobStore == null ? null : batchSliceJobStore.kept());
        needed.add(joiningJobId);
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

        emptyHint = look.empty("Nothing on this plate", "Open a file, or take a model from the Library.", "Open the Library", v -> showModelLibrary());
        emptyHint.setVisibility(View.GONE);
        workspace.addView(emptyHint, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
        // The pills need the whole of a low stage.
        workspace.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            if (bottom - top != oldBottom - oldTop) view.post(this::showEmptyHint);
        });

        inventoryView = buildInventoryStrip();

        details = label(emptyPlateDetails(), 12, look.dim);
        details.setGravity(Gravity.CENTER_VERTICAL);
        details.setPadding(dp(2), dp(4), dp(2), dp(4));
        details.setOnClickListener(v -> { if (slice == null) showParts(); else showPrintPlan(); });

        arcNavigation = new ArcNavigationBar(this);
        arcNavigation.setListener(new ArcNavigationBar.Listener() {
            @Override public void onContext() { openArcContext(); }
            @Override public void onSearch() { showModelLibrary(); }
            @Override public void onAlerts() { showPrinterReadiness(); }
            @Override public void onHome() {
                if (viewport != null) viewport.resetView();
                if (underWay() == null) status.setText(standing());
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
        look.dress(button, 0, look.ink);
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
        scene.setNoPrintArea(Slicer.noPrintArea(config));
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


    private String profilePrinterLabel() { return profilePrinterLabel(profile); }

    private static String profilePrinterLabel(ProfileCatalog.Profile profile) { return MaterialWords.printer(profile == null ? null : profile.name); }

    private String profileMaterialLabel() { return profile == null ? "PLA Basic" : MaterialWords.name(profile.filamentName); }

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
        viewport.setNoPrintArea(Slicer.noPrintArea(config));
    }

    private void showPrinterStatus() {
        PrinterCredentialStore.Credentials credentials = savedCredentials();
        Facts facts = new Facts(this, look);
        if (credentials == null) facts.say("No printer is connected.");
        else facts.add(credentials.name, credentials.host)
                .add("Model code", credentials.model.length() == 0 ? "Not known" : credentials.model)
                .add("Certificate", credentials.certificateFingerprint.length() > 0 ? "Saved on this phone" : "Not saved yet");
        PrinterJobStore.Job previousJob = printerJobStore.load();
        final boolean unanswered = previousJob != null && previousJob.state == PrinterTransport.State.RECOVERY_REQUIRED;
        if (unanswered) facts.group("A job without an answer").say(previousJob.summary() + "\n" + previousJob.detail)
                .say((recoveredArtifact == null
                        ? "The file that was sent is no longer on this phone, so nothing can be sent."
                        : "The file that was sent is still on this phone and has not changed.")
                        + " Look at the printer itself, or in its own app, before you dismiss this.");
        facts.add("Profile", profile == null ? "Built in, with careful values" : profilePrinterLabel() + "  ·  " + FieldValues.text(profile.nozzle, 2) + " mm  ·  " + profileMaterialLabel())
                .add("Approved for printing", profile != null && profile.verified ? "Yes" : "Not yet");
        AlertDialog.Builder dialog = new Sheet(this, look)
                .setTitle(profilePrinterLabel())
                .tip("About the status", "Reading the status only asks the printer how it is. It does not start a print.")
                .setView(facts.scrolling())
                .setNegativeButton("Close", null)
                .setPositiveButton(credentials == null ? "Connect a printer" : "Read the status", (ignored, which) -> {
                    if (credentials == null) showPrinterPairing();
                    else refreshPrinterStatus();
                });
        if (credentials != null && !unanswered) dialog.setNeutralButton("Change", (ignored, which) -> showPrinterPairing());
        if (unanswered) {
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
            say.stays("The status could not be read: " + JobFailure.reason(error));
        }
    }

    private void showPrinterPairing() {
        if (printerBusy || slicing || batchSlicing || batchTransferring) {
            sayWait();
            return;
        }
        LinearLayout fields = form();
        PrinterCredentialStore.Credentials current = savedCredentials();
        EditText name = textField(current == null ? profilePrinterLabel() : current.name, "Printer name");
        EditText host = textField(current == null ? "" : current.host, "Address, like 192.168.1.20");
        EditText serial = textField(current == null ? "" : current.serial, "Serial number");
        EditText modelCode = textField(current == null ? "" : current.model,
                "Model code, N1 for an A1 mini");
        EditText accessCode = textField(current == null ? "" : current.accessCode, "Access code, from the printer's screen");
        accessCode.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        EditText fingerprint = textField(current == null ? "" : current.certificateFingerprint, "Certificate fingerprint");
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
                        say.stays("The Wi-Fi could not be searched: " + JobFailure.reason(error));
                    });
                }
            });
        });
        fields.addView(findPrinter, below(Look.GAP));
        addField(fields, name); addField(fields, host); addFields(fields, 140, serial, modelCode);
        addField(fields, accessCode); addField(fields, fingerprint);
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
                        say.stays("The certificate could not be read: " + JobFailure.reason(error));
                    });
                }
            });
        });
        fields.addView(inspectCertificate, below(Look.GAP));
        if (credentialStore.isSaved()) {
            fields.addView(takesAway("Forget this printer", view -> forgetPrinter(pairingDialogRef[0])), below(Look.GAP));
        }
        AlertDialog pairingDialog = showForm(new Sheet(this, look)
                .setTitle("Connect a printer")
                .tip("About connecting a printer", "The access code stays on this phone, encrypted, and is never sent out while looking for a printer. Finding one only listens, and fills in its name, address, serial number and model code.\n\n"
                        + "Reading the certificate is the one step without a check, so compare it when you can. After that Alloy talks only to the printer with exactly this certificate.\n\n"
                        + "Sending is not approved for printing yet. The pilot version sends to an A1 mini only.")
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
        Choices found = new Choices(this, look, "Found on your Wi-Fi");
        for (BambuPrinterDiscovery.Printer printer : printers) {
            found.add(printer.name, printer.host + (printer.isLanMode() ? "" : "  ·  LAN mode is off") + (printer.isA1Mini() ? "" : "  ·  check its profile"), look.ink, () -> {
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
            });
        }
        found.show("Cancel");
    }

    /** Takes the access code and the other pairing details off this phone. */
    private void forgetPrinter(AlertDialog pairing) {
        if (printerBusy || printActive || hasPrinterRecovery()) {
            say.stays("Alloy is still following a print on this printer. Finish it, or dismiss it under Printer, first.");
            return;
        }
        new Sheet(this, look)
                .setTitle("Forget this printer?").danger(AlertDialog.BUTTON_POSITIVE)
                .setMessage("Its address, access code and certificate fingerprint are removed from this phone. Nothing changes on the printer. To use it again, pair it again.")
                .setNegativeButton("Keep it", null)
                .setPositiveButton("Forget printer", (dialog, which) -> {
                    try {
                        credentialStore.clear();
                    } catch (IllegalStateException error) {
                        say.stays("The printer is still saved. " + JobFailure.reason(error));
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
        LinearLayout rows = new LinearLayout(this);
        rows.setOrientation(LinearLayout.VERTICAL);
        rows.setPadding(dp(Look.EDGE - Look.ROW), 0, dp(Look.EDGE - Look.ROW), dp(Look.GAP));
        inventoryRows = rows;
        inventoryLook = look;
        fillInventoryRows();
        new Sheet(this, look)
                .setTitle("Inventory")
                .tip("About the inventory", "Tools, spares and spools you have. It is kept on this phone only. Alloy cannot see what is on your shelf or on the printer, so an amount is unknown until you count it, and a service counts only once you have noted it.")
                .setView(scrolling(rows))
                .setNegativeButton("Close", null)
                .setOnDismissListener(closed -> { if (inventoryRows == rows) inventoryRows = null; })
                .show();
    }

    private void fillInventoryRows() {
        if (inventoryRows == null) return;
        inLook(inventoryLook, () -> {
            inventoryRows.removeAllViews();
            inventoryRows.addView(look.row("Add something", null, look.accent, null, v -> showAddInventoryItem()), new LinearLayout.LayoutParams(-1, -2));
            for (InventoryStore.Item item : InventoryStore.orderedForAttention(inventoryStore.items())) inventoryRows.addView(inventoryRow(item), new LinearLayout.LayoutParams(-1, -2));
        });
    }

    /** Fills a window in the colours it was opened with: the phone may have changed its theme since. */
    private void inLook(Look of, Runnable fill) {
        Look now = look;
        look = of;
        try { fill.run(); }
        finally { look = now; }
    }

    private void showAddInventoryItem() {
        LinearLayout fields = form();
        EditText name = textField("", "Item name");
        EditText category = textField("Tool", "Kind, like tool or spool");
        EditText unit = textField("each", "Counted in, like g");
        EditText quantity = field("", "How many you have");
        EditText minimum = field("0", "Say when below");
        EditText interval = field("0", "Days between services, 0 for none");
        EditText care = textField("", "Care");
        addField(fields, name);
        addFields(fields, 130, category, unit);
        addFields(fields, 130, quantity, minimum);
        addField(fields, interval); addField(fields, care);
        showForm(new Sheet(this, look)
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
        String usage = item.usageLabel(), state = item.statusLabel();
        // What was never counted says so once, in the line below the name.
        boolean known = item.quantityConfirmed || item.needsServiceAttention();
        TextView end = known ? label(state, Look.SMALL, inventoryStatusColor(item)) : null;
        // With large letters the state stands under the name, which needs the width.
        boolean large = getResources().getConfiguration().fontScale > 1.4f;
        String beside = item.quantityLabel() + (usage.length() == 0 ? "" : "  ·  " + usage) + (item.needsServiceAttention() ? "  ·  " + item.serviceLabel() : "") + (known && large ? "\n" + state : "");
        LinearLayout row = look.row(item.name, beside, look.ink, large ? null : end, v -> showInventoryItem(item));
        row.setContentDescription(item.name + ". " + state + ". " + item.quantityLabel());
        return row;
    }

    private int inventoryStatusColor(InventoryStore.Item item) {
        if (item.needsReorder()) return look.bad;
        if (item.needsServiceAttention()) return look.warn;
        if (!item.quantityConfirmed || !item.serviceHistoryConfirmed) return look.dim;
        return look.ok;
    }

    private void showInventoryItem(InventoryStore.Item item) {
        final boolean grams = item.usesGrams();
        Facts facts = new Facts(this, look).add(item.category, item.quantityLabel() + (item.usageLabel().length() == 0 ? "" : "  ·  " + item.usageLabel()));
        if (item.care.length() > 0) facts.add("Care", item.care);
        facts.add("Service", item.serviceLabel());
        final AlertDialog[] page = new AlertDialog[1];
        LinearLayout todo = new LinearLayout(this);
        todo.setOrientation(LinearLayout.VERTICAL);
        todo.setPadding(dp(Look.EDGE - Look.ROW), dp(Look.GAP), dp(Look.EDGE - Look.ROW), 0);
        addStep(todo, page, item.quantityConfirmed ? "Set the amount" : "Count it", look.ink, () -> showSetInventoryQuantity(item));
        if (item.quantityConfirmed) {
            addStep(todo, page, grams ? "Add 100 g" : "Add one", look.ink, () -> { if (grams) inventoryStore.addQuantity(item, 100); else inventoryStore.addOne(item); sayStock(item); });
            addStep(todo, page, grams ? "Use 100 g" : "Use one", look.ink, () -> { if (grams) inventoryStore.useQuantity(item, 100); else inventoryStore.useOne(item); sayStock(item); });
        }
        addStep(todo, page, item.serviceHistoryConfirmed ? "Serviced today" : "Note a service", look.ink, () -> { inventoryStore.markServiced(item); sayStock(item); });
        if (item.isCustom()) addStep(todo, page, "Remove item", look.bad, () -> follow(new Sheet(this, look)
                .setTitle("Remove " + item.name + "?").danger(AlertDialog.BUTTON_POSITIVE)
                .setMessage("It leaves the inventory on this phone.")
                .setNegativeButton("Keep", null)
                .setPositiveButton("Remove", (ignored, confirmed) -> {
                    inventoryStore.delete(item);
                    updateInventorySummary();
                    say.briefly(item.name + " removed");
                })
                .show(), OpenForms.About.STOCK));
        LinearLayout both = new LinearLayout(this);
        both.setOrientation(LinearLayout.VERTICAL);
        both.addView(facts, new LinearLayout.LayoutParams(-1, -2));
        both.addView(todo, new LinearLayout.LayoutParams(-1, -2));
        page[0] = follow(new Sheet(this, look).setTitle(item.name).setView(scrolling(both)).setNegativeButton("Close", null).show(), OpenForms.About.STOCK);
    }

    /** One thing to do on a page that also tells something; the page closes for it. */
    private void addStep(LinearLayout page, AlertDialog[] window, String words, int color, Runnable step) {
        page.addView(look.row(words, null, color, null, v -> { window[0].dismiss(); step.run(); }), new LinearLayout.LayoutParams(-1, -2));
    }

    private void sayStock(InventoryStore.Item item) {
        updateInventorySummary();
        InventoryStore.Item now = item;
        for (InventoryStore.Item other : inventoryStore.items()) if (other.id.equals(item.id)) now = other;
        say.briefly(item.name + "  ·  " + now.quantityLabel());
    }

    private void showSetInventoryQuantity(InventoryStore.Item item) {
        EditText quantity = field(item.quantityConfirmed ? String.valueOf(item.quantity) : "",
                item.unit.equalsIgnoreCase("g") ? "Grams left" : "How many, in " + item.unit);
        quantity.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
        LinearLayout form = form();
        addField(form, quantity);
        showForm(new Sheet(this, look)
                .setTitle(item.quantityConfirmed ? "Set the amount" : "Count it")
                .setMessage("Type what you counted.")
                .setView(scrolling(form))
                .setNegativeButton("Cancel", null), "Save", "The amount could not be saved", () -> {
            inventoryStore.setExactQuantity(item, typedWhole(quantity, 0, InventoryStore.MAX_QUANTITY));
            updateInventorySummary();
        }, OpenForms.About.STOCK);
    }

    private static final int MOST_PART_ROWS = 200;

    private void showParts() {
        if (importing) {
            sayWait();
            return;
        }
        if (model == null || model.parts == null || model.parts.length == 0) {
            say.briefly("Add a model first");
            return;
        }
        Choices parts = new Choices(this, look, "Parts");
        for (int index = 0; index < Math.min(model.parts.length, MOST_PART_ROWS); index++) {
            final int part = index;
            MeshModel.PartBounds bounds = model.partBounds(index);
            parts.add(model.parts[index].name, FieldValues.sizes(bounds.width(), bounds.depth(), bounds.height()) + " mm", look.ink, () -> showPart(part));
        }
        if (model.parts.length > MOST_PART_ROWS) parts.note("And " + (model.parts.length - MOST_PART_ROWS) + " more. Tap a part in the 3D view to choose it.");
        String found = model.geometryReport().summary();
        parts.group("The whole model").add(geometryRepairEnabled ? "Undo the repair" : "Repair the model",
                geometryRepairEnabled ? "This is the repaired model" : Character.toUpperCase(found.charAt(0)) + found.substring(1), look.ink, geometryRepairEnabled ? this::restoreOriginalGeometry : this::repairGeometry);
        follow(parts.show(), OpenForms.About.MODEL);
    }

    private void choosePart(int part) {
        viewport.setSelectedPart(part);
        if (!modelUris.isEmpty()) projectStore.saveSelectedPart(part);
        saveCurrentPlate();
        status.setText(part < 0 ? standing() : "Prepare  ·  " + model.parts[part].name + " is chosen");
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
        generateModel("removing " + source.parts[part].name, "The part could not be removed", name, "Removed  ·  " + source.parts[part].name, null, () -> PlateParts.without(name, source, part));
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
        LinearLayout fields = form();
        final String shownScale = FieldValues.text(current.scale * 100f, 2), shownRotation = FieldValues.text(current.rotationDegrees, 2);
        final String shownTiltX = FieldValues.text(current.tiltXDegrees, 2), shownTiltY = FieldValues.text(current.tiltYDegrees, 2);
        final String shownOffsetX = FieldValues.text(current.offsetX, 2), shownOffsetY = FieldValues.text(current.offsetY, 2);
        EditText scale = field(shownScale, "Size (%)");
        EditText rotation = field(shownRotation, "Turn (°)", true);
        EditText tiltX = field(shownTiltX, "Tilt forwards (°)", true);
        EditText tiltY = field(shownTiltY, "Tilt sideways (°)", true);
        EditText offsetX = field(shownOffsetX, "Move right (mm)", true);
        EditText offsetY = field(shownOffsetY, "Move back (mm)", true);
        addFields(fields, 130, scale, rotation); addFields(fields, 130, tiltX, tiltY);
        // One part alone always ends up in the middle of the plate, so there is nothing to type where it goes.
        final boolean movable = PartPlacement.canMove(model);
        if (movable) addFields(fields, 130, offsetX, offsetY);
        final boolean piece = PartBodies.pieces(PartBodies.of(sourceModel), partIndex) > 1;
        showForm(new Sheet(this, look)
                .setTitle(model.parts[partIndex].name)
                .tip("What moves", (piece ? "This part is a piece of a solid that is made of several parts, and turns around the middle of that solid. Changed by itself it comes loose, and the solid is open there.\n\n" : "")
                        + (movable ? "The other parts stay as they are. A part with nothing under it comes down to the plate."
                        : "The part is printed in the middle of the plate, wherever its file has it.") + " What was sliced before is put away.")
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
            // Nothing was changed, so what was sliced is still right.
            if (next.sameAs(current)) return;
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

    /** After any change to the model or the recipe of this plate: what was sliced before is not what would be printed now. The other plates keep theirs. */
    private void discardResults(OpenForms.About... changed) {
        changes++;
        // What is still being read was made from it as it was.
        awaited.remove(activePlateIndex);
        closeForms(changed);
        hideResult();
        status.setText(standing());
        // The reason an earlier slice failed belonged to what has just been changed.
        SliceJobStore.Job job = sliceJobStore == null ? null : sliceJobStore.load();
        if (job != null && job.state == SliceJobStore.State.FAILED) sliceJobStore.clear();
        BatchSliceJobStore.Job batch = batchSliceJobStore == null ? null : batchSliceJobStore.load();
        if (batch != null && batch.state == BatchSliceJobStore.State.FAILED) batchSliceJobStore.clear();
    }

    /** Closes what is on screen about something that has just changed. */
    private void closeForms(OpenForms.About... changed) {
        if (openForms.changed(activePlateIndex, changed)) say.stays((changed[0] == OpenForms.About.RECIPE ? "The recipe" : changed[0] == OpenForms.About.MODEL ? "The model" : "The stock")
                + " has changed, so the form that was open is closed without what you entered. Open it again to go on from here.");
    }

    /** Another plate is the open one from now on. What was open about the one before goes with it; what was asked about its file waits. */
    private void closeFormsOfOtherPlate() {
        if (openForms.changed(OpenForms.About.RECIPE, OpenForms.About.MODEL, OpenForms.About.SLICE))
            say.stays("Another plate is open now, so the form for the one before is closed without what you entered.");
    }

    /** The project has other plates now: nothing that was asked, read or sliced for those before belongs to them. */
    private void forgetPlates() {
        for (int plate = 0; plate < PlateStore.MAX_PLATES; plate++) openForms.changedElsewhere(plate, OpenForms.About.RECIPE, OpenForms.About.FILE);
        cancelProfileImport();
        forgetBatch();
        if (batchSliceJobStore != null) batchSliceJobStore.forget();
        lastBatch = null;
        lastBatchJobId = joiningJobId = null;
    }

    /** What is so on the open plate, for the status line when something ended that left it as it was. */
    private String standing() {
        return model == null ? "Add a model to begin" : slice == null ? ready() : "Sliced  ·  " + slice.layers.size() + " layers";
    }

    /** What a model that is not sliced waits for: the slice, or a plate it fits on, which the same button leads to. */
    private String ready() {
        return model != null && (model.maxX - model.minX > config.bedX || model.maxY - model.minY > config.bedY || model.maxZ - model.minZ > config.bedZ) ? "Larger than the plate" : READY;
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
        status.setText(ready());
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
    private void saveTo(Uri document, java.util.concurrent.Callable<byte[]> made, String saved, String failure) { saveTo(document, made, saved, failure, () -> { }); }

    /** @param lost what to do when it was not saved, before that is said */
    private void saveTo(Uri document, java.util.concurrent.Callable<byte[]> made, String saved, String failure, Runnable lost) {
        OtherApps.start(() -> {
            String problem = null;
            try {
                final byte[] data = made.call();
                OtherApps.save(getContentResolver(), document, output -> output.write(data));
            } catch (Exception | OutOfMemoryError error) {
                problem = failure + ": " + JobFailure.reason(error);
            }
            final String why = problem;
            mainHandler.post(() -> {
                if (why == null) { say.briefly(saved); return; }
                lost.run();
                nothingSaved(document, why);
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
                boolean same = !result.report.repaired(input.geometryReport(), result.mesh.geometryReport());
                String said = result.report.said(input.geometryReport(), result.mesh.geometryReport());
                boolean whole = result.mesh.geometryReport().isWatertight() || !result.mesh.geometryReport().topologyChecked;
                Shape repaired = Shape.of(result.mesh, name, plate, parts);
                mainHandler.post(() -> {
                    if (repairId != activeGeometryRepairId || !repairingGeometry || isFinishing()) return;
                    repairingGeometry = false;
                    activeGeometryRepair = null;
                    if (!stillOpen(onScreen, openPlate)) { refreshActions(); return; }
                    if (same) {
                        status.setText(standing());
                        refreshActions();
                        if (whole) say.briefly(said); else say.stays(said);
                        return;
                    }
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
                        if (whole) say.briefly(said); else say.stays(said);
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
                    status.setText(standing());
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
        if (status != null) status.setText(standing());
        refreshActions();
    }

    private MeshModel.PartTransform partTransformAt(int index) {
        return index >= 0 && index < partTransforms.size()
                ? partTransforms.get(index) : MeshModel.PartTransform.identity();
    }

    private String modelDetails(MeshModel value) {
        int parts = value.parts == null ? 1 : value.parts.length;
        return String.format(Locale.US, "%s mm  ·  %d %s  ·  %s", FieldValues.sizes(value.maxX - value.minX, value.maxY - value.minY, value.maxZ - value.minZ),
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
        // It is not ready to be sliced while the slice it has is on its way.
        if (status != null && sliceIsComing() && ready().contentEquals(status.getText())) status.setText(READING_SLICE);
        else if (status != null && !sliceIsComing() && READING_SLICE.contentEquals(status.getText())) status.setText(standing());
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
        else if (profileImporting) action("", "Cancel", this::cancelProfileImport);
        else {
            action("Model", model == null ? "Add a model" : "Open another model", this::openModel);
            if (model != null) action("Model", "Add to this plate", this::addModel);
            action("Model", model == null ? "Draw a model" : "Edit model", this::showModelWorkbench);
            if (model != null) {
                action("Model", "Parts", this::showParts);
                if (several) action("Model", "Arrange parts", this::autoArrangeParts);
                action("Model", "Full view", this::showImmersiveView);
                action("Model", "Make a picture", this::showVisualization);
                action("Model", "Save the model", this::openModelExport);
            }
            action("Slice", "Recipe", () -> showRecipe(null));
            if (model != null && slice == null) {
                if (!sliceIsComing()) action("Slice", "Slice", this::startSlice);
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
                if (lastBatch != null && populatedPlateCount(plateStore.plates()) > 1) action("File", "Export all plates", this::exportBatchArchive);
                if (shareBlock() == null) {
                    action("File", "Share", this::sharePackage);
                    action("File", "Try Bambu Handy", this::shareToBambuHandy);
                } else actions.cannot("File", "Share", "Only files that are approved for printing go to another app");
            }
            addPrinterActions();
        }
        String why = underWay();
        if (arcNavigation != null) arcNavigation.setContextLabel(nextStep(), why == null && !(model != null && sliceIsComing()));
        if (headerView != null) headerView.steps(why == null && modelHistoryStore.canUndo(activePlateIndex), why == null && modelHistoryStore.canRedo(activePlateIndex));
        // Every percent of a long job would be read out; what the job comes to is.
        if (status != null) status.setAccessibilityLiveRegion(why == null ? View.ACCESSIBILITY_LIVE_REGION_POLITE : View.ACCESSIBILITY_LIVE_REGION_NONE);
        if (why == null && stopQuestion != null) { stopQuestion.dismiss(); stopQuestion = null; }
        updateLayerInspector();
        showEmptyHint();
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
        if (model == null) return plateIsNotOpen() ? "Open plate " + (activePlateIndex + 1) : "Add a model";
        return sliceIsComing() ? "Reading…" : slice == null ? "Slice" : "Export";
    }

    /** The middle of the bar always does the next step: a model, its slice, its file. While something runs it shows that. */
    private void openArcContext() {
        if (underWay() != null) showActiveArcOperation();
        else if (plateIsNotOpen()) restoreSavedPlate();
        else if (model == null) openModel();
        else if (slice == null) startSlice();
        else exportPackage();
    }

    /** What is running, and the way to stop it. */
    private void showActiveArcOperation() {
        final String why = underWay();
        if (why == null) return;
        Actions.One cancel = actions.find("Cancel");
        AlertDialog.Builder builder = new Sheet(this, look).setTitle(why)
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
        stopQuestion = new Sheet(this, look).setTitle("Stop this?").danger(AlertDialog.BUTTON_NEGATIVE)
                .setMessage(why + ". What is done so far is not kept; the plate stays as it is.")
                .setPositiveButton("Keep going", null)
                .setNegativeButton("Stop", (dialog, which) -> { if (underWay() != null) stop.run(); })
                .show();
    }

    private void stopPackage() {
        cancelPackage();
        status.setText(standing());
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
            else more.add(one.words, one.why, one.color, one.run);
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
                follow(new Sheet(this, look)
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
            try { printerJobStore.update(PrinterTransport.State.FAILED, "The file could not be sent: " + JobFailure.reason(error), ""); }
            catch (Exception ignored) { }
            activePrinterTarget = null;
            activePrinterJobId = null;
            printActive = false;
            printerBusy = false;
            refreshActions();
            say.stays("The file could not be sent: " + JobFailure.reason(error));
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
                SupportEngineStatus.detail(config, slice),
                profile == null || isA1MiniPhysicalScope() ? null : profilePrinterLabel());
    }

    private void showPrinterReadiness() {
        PrinterReadiness.Report report = printerReadinessReport();
        Facts facts = new Facts(this, look).say(report.summary());
        // What is missing comes first.
        for (int round = 0; round < 2; round++) for (PrinterReadiness.Check check : report.checks()) if (check.passed() == (round > 0)) facts.check(check.passed(), check.label, check.detail);
        AlertDialog.Builder dialog = new Sheet(this, look)
                .setTitle("Printer check")
                .tip("About sending", BuildConfig.PHYSICAL_PILOT_ENABLED
                        ? "This is a pilot version. It is only for test prints of the pilot models on an A1 mini, and it does not approve anything else for printing."
                        : "No printer is approved for sending from Alloy yet. The profiles for the A1 mini, A1 and P1S are for planning. Until test prints have passed, sending stays locked, even when everything here is ready.")
                .setView(facts.scrolling())
                .setNegativeButton("Close", null);
        // Connecting one would not help a plate that is for a printer Alloy does not send to.
        if (savedCredentials() != null) dialog.setPositiveButton("Printer", (ignored, which) -> showPrinterStatus());
        else if (profile == null || isA1MiniPhysicalScope()) dialog.setPositiveButton("Connect a printer", (ignored, which) -> showPrinterPairing());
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
        new Sheet(this, look)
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
                        say.stays("The print could not be started: " + JobFailure.reason(error));
                    }
                })
                .show();
    }

    private void askToCancelPrint() {
        new Sheet(this, look).setTitle("Cancel the print?").danger(AlertDialog.BUTTON_NEGATIVE)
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
            say.stays("The print could not be stopped: " + JobFailure.reason(error));
        }
    }

    private void pausePrint() {
        if (!printActive || activePrinterTarget == null || activePrinterJobId == null) return;
        final String jobId = activePrinterJobId;
        status.setText("Printer  ·  asking it to pause…");
        try {
            PrinterJobService.pausePrint(this, jobId);
        } catch (Exception error) {
            say.stays("The print could not be paused: " + JobFailure.reason(error));
        }
    }

    private void resumePrint() {
        if (!printActive || activePrinterTarget == null || activePrinterJobId == null) return;
        final String jobId = activePrinterJobId;
        status.setText("Printer  ·  asking it to go on…");
        try {
            PrinterJobService.resumePrint(this, jobId);
        } catch (Exception error) {
            say.stays("The print could not go on: " + JobFailure.reason(error));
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
        if (request == REQUEST_PARTS_EXPORT && (resultCode != RESULT_OK || data == null || data.getData() == null)) sayPartsOver();
        if (request == REQUEST_VISUALIZATION_EXPORT && (resultCode != RESULT_OK || data == null || data.getData() == null)) showPictureAgain();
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
                if (request == REQUEST_ADD) openFiles(uris, () -> addUris(uris, null));
                else openFiles(uris, () -> importUris(uris, null, null));
            });
        }
        final Uri chosen = data.getData();
        if (chosen == null) return;
        if (request == REQUEST_PROFILE_EXPORT) whenRestored(() -> writeProfileExport(chosen));
        if (request == REQUEST_PARTS_EXPORT) whenRestored(() -> writePartsExport(chosen));
        if (request == REQUEST_MODEL_EXPORT) whenRestored(() -> writeModelExport(chosen));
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

    /** Reads a recipe from files for the plate that is open now. Another one may be open when they are there. */
    private void importBambuProfiles(ArrayList<Uri> sources) {
        if (sources == null || sources.isEmpty()) return;
        final int plate = activePlateIndex;
        final long importId = profileImportIds.incrementAndGet();
        activeProfileImportId = importId;
        profileImporting = true;
        profileImportPlate = plate;
        profileImportBefore = status.getText();
        status.setText(READING_PROFILE);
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
                String[] names = {"This file"};
                if (documents.length > 1) { names = new String[documents.length]; for (int index = 0; index < names.length; index++) names[index] = "“" + displayName(sources.get(index)) + "”"; }
                final String[] called = names;
                for (int index = 0; index < sources.size(); index++) {
                    try (InputStream input = OtherApps.open(getContentResolver(), sources.get(index))) {
                        if (input == null) throw new IOException(called[Math.min(index, called.length - 1)] + " could not be opened");
                        documents[index] = ProfileCatalog.readProfileDocument(input);
                    }
                }
                mainHandler.post(() -> makeImportedRecipe(importId, plate, documents, called));
            } catch (Exception error) {
                mainHandler.post(() -> { if (profileImportEnded(importId)) showProfileImportFailure(error); });
            }
        });
    }

    /** Works the recipe out from the files and from what the plate has. When that is changed in the meantime, it is worked out again. */
    private void makeImportedRecipe(long importId, int plate, byte[][] documents, String[] called) {
        if (importId != activeProfileImportId || !profileImporting || isFinishing()) return;
        final PlateRecipes.Recipe from = recipeNow(plate);
        activeProfileImport = importExecutor.submit(() -> {
            try {
                final ProfileCatalog.Imported recipe = ProfileCatalog.importPresets(from.profile, from.config, documents, BundledPresets.load(getAssets()), called);
                mainHandler.post(() -> {
                    if (importId != activeProfileImportId || !profileImporting || isFinishing()) return;
                    if (!recipeNow(plate).same(from)) makeImportedRecipe(importId, plate, documents, called);
                    else if (profileImportEnded(importId)) offerImportedRecipe(plate, recipe);
                });
            } catch (Exception error) {
                mainHandler.post(() -> { if (profileImportEnded(importId)) showProfileImportFailure(error); });
            }
        });
    }

    /** Ends the reading of a profile, unless it has been given up or replaced. */
    private synchronized boolean profileImportEnded(long importId) {
        if (importId != activeProfileImportId || !profileImporting || isFinishing()) return false;
        cancelProfileImport();
        return true;
    }

    /** Takes a recipe from a file for the plate it was opened for, and asks first where it would replace something a person set. */
    private void offerImportedRecipe(int plate, ProfileCatalog.Imported recipe) {
        PlateRecipes.Recipe now = recipeNow(plate);
        Slicer.Config next = now.config.copy();
        recipe.set.startIn(next);
        List<String> gone = RecipeChange.gone(now.profile, now.config, next);
        String printer = RecipeChange.otherPrinter(now.profile, recipe.profile);
        StringBuilder text = new StringBuilder("For plate " + (plate + 1) + ":\n" + recipe.profile.name);
        for (String note : recipe.notes) text.append("\n\n").append(note);
        String heat = BuildPlate.trouble(next.nativeSettings);
        if (heat != null) text.append("\n\n").append(heat);
        if (gone.isEmpty() && printer == null) {
            if (useImportedRecipe(plate, recipe)) new Sheet(this, look).setTitle("Recipe imported")
                    .setMessage(text.append("\n\nLook the recipe over before you slice."))
                    .setNegativeButton("Done", null).show();
            return;
        }
        if (printer != null) text.append("\n\n").append(printer);
        if (!gone.isEmpty()) text.append("\n\nIt replaces what you set yourself: ").append(MeshModel.leftOutText(gone)).append(".");
        follow(plate, new Sheet(this, look).setTitle("Use this recipe?")
                .setMessage(text)
                .setNegativeButton("Keep mine", null)
                .setPositiveButton("Use it", (dialog, which) -> { if (plate != activePlateIndex || !editsWait()) useImportedRecipe(plate, recipe); }).show(), OpenForms.About.RECIPE);
    }

    private boolean useImportedRecipe(int plate, ProfileCatalog.Imported imported) {
        try {
            giveRecipe(plate, imported.profile, imported.set, profilePrinterLabel(imported.profile) + ", " + MaterialWords.name(imported.profile.filamentName));
        } catch (IOException error) {
            showProfileImportFailure(error);
            return false;
        }
        return true;
    }

    /** In a window and not a passing note: it may name a preset to look for. */
    private void showProfileImportFailure(Exception error) {
        new Sheet(this, look).setTitle("The recipe could not be imported")
                .setMessage(JobFailure.reason(error) + "\n\nYour recipe stays as it is.").setNegativeButton("Done", null).show();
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
        // A slice that was on screen still is.
        if (READING_PROFILE.contentEquals(status.getText())) status.setText(profileImportBefore);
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

    private void showBundledProfilePicker() { showBundledProfilePicker(() -> { }); }

    /** @param done runs once another printer is in use. */
    private void showBundledProfilePicker(Runnable done) {
        try {
            List<ProfileCatalog.Profile> choices = ProfileCatalog.loadInitial(getAssets());
            ProfileCatalog.Profile now = ProfileCatalog.printerOf(getAssets(), profile);
            Choices printers = new Choices(this, look, "Printer").tip("About the printer",
                    "The plate takes the size of this printer. Your material stays where the printer has a recipe for it, and so do layers, infill, walls, supports and build plate. Temperatures and speeds come with the printer.\n\nThe recipes are for planning and not approved for printing.");
            if (profile != null && now == null) printers.now(profilePrinterLabel(), sizeAndNozzle(profile) + "  ·  from a file", () -> { });
            for (ProfileCatalog.Profile choice : choices) {
                if (now != null && choice.printerId.equals(now.printerId)) printers.now(MaterialWords.printer(choice.name), sizeAndNozzle(profile), () -> { });
                else printers.add(MaterialWords.printer(choice.name), sizeAndNozzle(choice), look.ink, () -> choosePrinter(choice, done));
            }
            follow(printers.show("Cancel"), OpenForms.About.RECIPE);
        } catch (Exception error) {
            say.stays("The profiles cannot be opened: " + JobFailure.reason(error));
        }
    }

    private static String sizeAndNozzle(ProfileCatalog.Profile printer) { return printer.buildVolumeLabel() + "  ·  " + FieldValues.text(printer.nozzle, 2) + " mm nozzle"; }

    /** Another printer with the material in use. Where it has no recipe for that, another material takes its place only after a yes. */
    private void choosePrinter(ProfileCatalog.Profile printer, Runnable done) {
        try {
            ProfileCatalog.Profile next = forPrinter(printer, profile);
            changeProfile(profile, config, next, anotherMaterial(profile, next), change -> {
                applyBundledProfile(change);
                done.run();
                lookForRoom();
                offerPrinterToOtherPlates(printer);
            });
        } catch (IOException error) {
            say.stays("The materials cannot be opened: " + JobFailure.reason(error));
        }
    }

    /** Says what can be done about a model that is too large for the printer it is on now. */
    private void lookForRoom() {
        if (model == null || ready().equals(READY) || modeling || importing || repairingGeometry || slicing || batchSlicing) return;
        final int asked = changes;
        room(room -> { if (asked == changes && room.words != null) sayTooLarge(room); });
    }

    /** What can be done so that the model finds room on the plate. */
    private void room(ModelStep<PlateRoom> then) {
        final MeshModel placed = model;
        final Slicer.Config recipe = config.copy();
        final String printer = profilePrinterLabel();
        final int free = freePlates();
        modelWork("looking for room", "There is no telling whether it fits", () -> PlateRoom.of(placed, recipe, printer, ProfileCatalog.loadInitial(getAssets()), free), then);
    }

    /** How many plates the project can still have. */
    private int freePlates() { return PlateStore.MAX_PLATES - plateStore.plates().size(); }

    /** The recipe of a printer for the material in use, or its first one where it has none for that. */
    private ProfileCatalog.Profile forPrinter(ProfileCatalog.Profile printer, ProfileCatalog.Profile now) throws IOException {
        ProfileCatalog.Profile same = RecipeChange.material(ProfileCatalog.loadMaterialProfiles(getAssets(), printer.printerId), now);
        return same == null ? printer : same;
    }

    private static String anotherMaterial(ProfileCatalog.Profile from, ProfileCatalog.Profile next) {
        String was = from == null ? null : MaterialWords.name(from.filamentName), now = MaterialWords.name(next.filamentName);
        return was == null || was.equals(now) ? null : "There is no recipe for " + was + " on the " + MaterialWords.printer(next.name) + ". It takes the one for " + now + ".";
    }

    /** Somebody with another printer has it for all plates, and somebody with two has not: the plates that are for another one are asked about. */
    private void offerPrinterToOtherPlates(ProfileCatalog.Profile printer) throws IOException {
        if (profile == null || !printer.printerId.equals(profile.printerId)) return;
        final java.util.TreeMap<Integer, RecipeChange> changes = new java.util.TreeMap<>();
        ArrayList<Integer> numbers = new ArrayList<>();
        java.util.LinkedHashSet<String> from = new java.util.LinkedHashSet<>();
        StringBuilder each = new StringBuilder();
        for (PlateStore.Plate plate : plateStore.plates()) {
            PlateRecipes.Recipe own = recipeOf(plate.index);
            if (plate.index == activePlateIndex || own.profile == null || printer.printerId.equals(own.profile.printerId)) continue;
            plateHeat.keep(own.profile, own.config.nativeSettings);
            ProfileCatalog.Profile next = forPrinter(printer, own.profile);
            RecipeChange change = new RecipeChange(own.profile, own.config, next, plateHeat);
            changes.put(plate.index, change);
            if (plate.uris.isEmpty()) continue;
            numbers.add(plate.index + 1);
            from.add(MaterialWords.printer(own.profile.name));
            for (String said : new String[]{anotherMaterial(own.profile, next), fromFile(own.profile, next), change.lost()})
                if (said != null) each.append("\n\nPlate ").append(plate.index + 1).append(": ").append(said);
        }
        if (changes.isEmpty()) return;
        Runnable change = () -> {
            if (editsWait()) return;
            for (java.util.Map.Entry<Integer, RecipeChange> plate : changes.entrySet())
                saveRecipeOf(plate.getKey(), new PlateRecipes.Recipe(plate.getValue().config, plate.getValue().profile));
            refreshActions();
        };
        // An empty plate is for whatever printer there is.
        if (numbers.isEmpty()) { change.run(); return; }
        boolean one = numbers.size() == 1;
        follow(new Sheet(this, look).setTitle(one ? "The other plate too?" : "The other plates too?")
                .setMessage(BatchReview.plates(numbers) + (one ? " is still for the " : " are still for the ") + MeshModel.leftOutText(from) + "." + each)
                .setNegativeButton(one ? "Leave it" : "Leave them", null)
                .setPositiveButton(one ? "Change it" : "Change them", (dialog, which) -> change.run()).show(), OpenForms.About.RECIPE);
    }

    private interface Changed { void to(RecipeChange change) throws IOException; }

    /** What to know before a recipe that came with a file gives way to one of the app, or null. */
    private static String fromFile(ProfileCatalog.Profile from, ProfileCatalog.Profile next) {
        if (!ProfileCatalog.isImported(from)) return null;
        return "This recipe came with a file. To have it back, open that file again."
                + (from.nozzle == next.nozzle ? "" : " The new one is for a " + FieldValues.text(next.nozzle, 2) + " mm nozzle, not " + FieldValues.text(from.nozzle, 2) + " mm.");
    }

    /** Works out the recipe for another profile, and asks first where something a person set or chose would go. */
    private void changeProfile(ProfileCatalog.Profile from, Slicer.Config now, ProfileCatalog.Profile next, String first, Changed then) {
        plateHeat.keep(from, now.nativeSettings);
        RecipeChange change = new RecipeChange(from, now, next, plateHeat);
        StringBuilder said = new StringBuilder();
        for (String line : new String[]{first, fromFile(from, next), change.lost()}) if (line != null) said.append(said.length() == 0 ? "" : "\n\n").append(line);
        if (said.length() == 0) { changed(change, then); return; }
        String material = MaterialWords.name(next.filamentName), printer = MaterialWords.printer(next.name);
        boolean samePlastic = from != null && material.equals(MaterialWords.name(from.filamentName)), samePrinter = from != null && printer.equals(MaterialWords.printer(from.name));
        follow(new Sheet(this, look).setTitle(!samePlastic ? "Change to " + material + "?" : samePrinter ? "Use the built-in recipe?" : "Change to the " + printer + "?").setMessage(said)
                .setNegativeButton("Keep mine", null)
                .setPositiveButton("Change", (dialog, which) -> changed(change, then)).show(), OpenForms.About.RECIPE);
    }

    private void changed(RecipeChange change, Changed then) {
        try { then.to(change); }
        catch (IOException error) { say.stays("The profile could not be used: " + JobFailure.reason(error)); }
    }

    private void showMaterialRecipePicker() { chooseMaterial(profile, config, this::applyBundledProfile); }

    /** The materials of a printer. The one in use only closes the list. */
    private void chooseMaterial(ProfileCatalog.Profile profile, Slicer.Config config, Changed then) {
        if (profile == null) {
            say.stays("Choose a printer first");
            return;
        }
        try {
            ProfileCatalog.Profile printer = ProfileCatalog.printerOf(getAssets(), profile);
            String printerName = MaterialWords.printer(profile.name);
            Choices materials = new Choices(this, look, "Material");
            if (ProfileCatalog.isImported(profile)) materials.now(MaterialWords.name(profile.filamentName), "From a file", () -> { });
            if (printer == null) {
                follow(materials.note("Alloy has no recipes of its own for the " + printerName + ". Import a filament preset under Printer profile, or choose another printer there.").show("Cancel"), OpenForms.About.RECIPE);
                return;
            }
            materials.tip("Materials for the " + printerName, MaterialWords.guidance(printer.printerId));
            List<ProfileCatalog.Profile> choices = ProfileCatalog.loadMaterialProfiles(getAssets(), printer.printerId);
            for (ProfileCatalog.Profile choice : choices) {
                String name = MaterialWords.name(choice.filamentName), feeding = MaterialWords.feeding(choice.printerId, choice.material, choice.filamentName);
                if (choice.id.equals(profile.id)) materials.now(name, feeding, () -> { });
                else materials.add(name, feeding, look.ink, () -> changeProfile(profile, config, choice, null, then));
            }
            follow(materials.show("Cancel"), OpenForms.About.RECIPE);
        } catch (Exception error) {
            say.stays("The materials cannot be opened: " + JobFailure.reason(error));
        }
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

    /** Puts a profile to work on the open plate, with the values of {@code set}: the same profile, or what somebody made of it. */
    private void useProfile(ProfileCatalog.Profile next, ProfileCatalog.Profile set) {
        Slicer.Config fresh = config.copy();
        set.startIn(fresh);
        useRecipe(next, fresh);
    }

    // Every plate has a recipe of its own; the one in use is that of the open plate.

    /** Puts a recipe from a file to work on the plate it came for, which need not be the open one.
     *  @param set the same profile, or what somebody made of it
     *  @param said what it is, in a few words */
    private void giveRecipe(int plate, ProfileCatalog.Profile next, ProfileCatalog.Profile set, String said) throws IOException {
        if (plate == activePlateIndex) {
            rememberProfile(next);
            useProfile(next, set);
            status.setText(standing() + "  ·  " + said);
        } else {
            Slicer.Config fresh = recipeOf(plate).config.copy();
            set.startIn(fresh);
            saveRecipeOf(plate, new PlateRecipes.Recipe(fresh, next));
            say.briefly("Plate " + (plate + 1) + "  ·  " + said);
        }
        refreshActions();
    }

    /** Another recipe for a plate that is not the open one. */
    private void saveRecipeOf(int plate, PlateRecipes.Recipe recipe) {
        plateStore.saveRecipe(plate, recipe);
        openForms.changedElsewhere(plate, OpenForms.About.RECIPE);
    }

    /** The recipe a plate has at this moment. */
    private PlateRecipes.Recipe recipeNow(int plate) { return plate == activePlateIndex ? recipeInUse() : recipeOf(plate); }

    private PlateRecipes.Recipe recipeInUse() { return new PlateRecipes.Recipe(config, profile); }

    private void keepRecipe() {
        projectStore.saveRecipe(config);
        plateStore.saveRecipe(activePlateIndex, recipeInUse());
    }

    /** The recipe of a plate. One that has none yet, like a new plate, goes by the one in use. */
    private PlateRecipes.Recipe recipeOf(int plate) {
        PlateRecipes.Recipe own = plateStore.recipe(plate);
        if (own == null) return recipeInUse();
        if (own.profile == null) return new PlateRecipes.Recipe(own.config, profile);
        if (ProfileCatalog.isImported(own.profile)) return own;
        try {
            // A profile of the app is always the one of this version.
            ProfileCatalog.Profile known = profile != null && profile.id.equals(own.profile.id) ? profile : ProfileCatalog.bundled(getAssets(), own.profile.id);
            return known == null ? own : new PlateRecipes.Recipe(own.config, known);
        } catch (IOException unreadable) { return own; }
    }

    private PlateRecipes recipesOfPlates() {
        keepRecipe();
        PlateRecipes all = new PlateRecipes(recipeInUse());
        for (PlateStore.Plate plate : plateStore.plates()) all.put(plate.index, recipeOf(plate.index));
        return all;
    }

    /** Another plate is the open one now, and so its recipe is the one in use. */
    private void takeRecipeOfPlate() {
        PlateRecipes.Recipe own = recipeOf(activePlateIndex);
        try {
            if (own.profile != null) rememberProfile(own.profile);
        } catch (IOException error) {
            say.stays("The recipe of this plate will not be remembered: " + JobFailure.reason(error));
        }
        profile = own.profile;
        copyConfig(own.config, config);
        recipeIsNewest = false;
        keepRecipe();
        closeFormsOfOtherPlate();
        updateRecipeMarkers();
    }

    private void useRecipe(ProfileCatalog.Profile next, Slicer.Config recipe) {
        profile = next;
        recipeIsNewest |= !SliceRestore.sameConfig(recipe, config);
        copyConfig(recipe, config);
        keepRecipe();
        discardResults(OpenForms.About.RECIPE);
        if (model != null) {
            headerView.show(model.displayName);
            details.setText(modelDetails(model));
        } else {
            headerView.show("New project");
            details.setText(emptyPlateDetails());
        }
        updateRecipeMarkers();
        // A recipe that is as it was before has its slice back.
        openFinishedSlice(false, false);
    }

    private void applyBundledProfile(RecipeChange change) {
        if (editsWait()) return;
        try {
            rememberProfile(change.profile);
        } catch (IOException error) {
            say.stays("The profile could not be used: " + JobFailure.reason(error));
            return;
        }
        useRecipe(change.profile, change.config);
        status.setText(standing() + "  ·  " + profilePrinterLabel() + ", " + profileMaterialLabel());
        refreshActions();
        String plate = BuildPlate.trouble(config.nativeSettings);
        if (plate != null) follow(new Sheet(this, look).setTitle(BuildPlate.unfit(config.nativeSettings) ? "Another plate is needed" : "How warm is the plate?").setMessage(plate)
                .setNegativeButton("Later", null).setPositiveButton("Open the recipe", (dialog, which) -> showRecipe(RecipeSection.MATERIAL)).show(), OpenForms.About.RECIPE);
    }

    private void showProfileReview() {
        if (profile == null) {
            say.stays("No printer profile can be opened, so nothing can be sliced. Install Alloy again to get its profiles back.");
            return;
        }
        boolean imported = importedProfileActive();
        Choices page = new Choices(this, look, ofThisPlate("Printer profile"))
                .add("Printer", profilePrinterLabel() + "  ·  " + FieldValues.text(profile.nozzle, 2) + " mm nozzle", look.ink, this::showBundledProfilePicker)
                .add("Material", profileMaterialLabel(), look.ink, this::showMaterialRecipePicker)
                .add("What fits this printer", "Materials, feeders and spools", look.ink, this::showMaterialScopeReview)
                .group("Files")
                .add("Import a profile", "From Bambu Studio or Alloy", look.ink, this::openBambuProfile)
                .add("Export this profile", this::openProfileExport);
        if (imported) page.add("Back to the built-in profile", null, look.bad, this::resetImportedProfile);
        page.tip("About this profile", (profile.verified ? "Approved for printing." : "For planning. Not approved for printing yet.") + "\n\nFrom " + profile.sourceName()
                + ". Scripts and unknown settings of a profile are never used.");
        follow(page.show(), OpenForms.About.RECIPE);
    }

    /** The title of a window about the open plate, which names it where there are others. */
    private String ofThisPlate(String title) { return plateStore.plates().size() < 2 ? title : title + "  ·  plate " + (activePlateIndex + 1); }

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
            data = ProfileCatalog.serialize(profile.with(config));
        } catch (Exception error) {
            nothingSaved(uri, "The profile was not saved: " + JobFailure.reason(error));
            return;
        }
        saveTo(uri, () -> data, "Profile saved", "The profile was not saved");
    }

    private void resetImportedProfile() {
        if (editsWait()) return;
        if (!importedProfileActive()) {
            say.briefly("The built-in profile is in use already");
            return;
        }
        try {
            ProfileCatalog.Profile printer = ProfileCatalog.printerOf(getAssets(), profile);
            String none = printer != null ? null : "Alloy has no recipes of its own for the " + profilePrinterLabel() + ".";
            if (printer == null) printer = ProfileCatalog.loadInitialByPrinterId(getAssets(), getPreferences(MODE_PRIVATE).getString(BUNDLED_PROFILE_PRINTER_ID, "bambu.a1-mini"));
            ProfileCatalog.Profile next = forPrinter(printer, profile);
            String first = none == null ? null : none + " This one is for the " + MaterialWords.printer(next.name) + " and " + MaterialWords.name(next.filamentName) + ".";
            changeProfile(profile, config, next, first, this::applyBundledProfile);
        } catch (IOException error) {
            say.stays("The built-in profile could not be opened: " + JobFailure.reason(error));
        }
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
        // What was cleared comes back with Undo, so nothing has to be asked.
        if (current.uris.isEmpty() || !PreviousProject.isWork(current, modelHistoryStore)) {
            loadUris(uris, names, false, pilotFixtureAssetPath);
            return;
        }
        final int plate = activePlateIndex;
        String arriving = uris.size() > 1 ? uris.size() + " files"
                : names != null && !names.isEmpty() ? names.get(0) : displayName(uris.get(0), 300L, "The file");
        Choices question = new Choices(this, look, arriving).otherwise(() -> incomingModels = null);
        // While the plate is coming back there is nothing on screen yet to put it beside.
        if (model != null) question.add("Add to this plate", "Beside what is there", look.ink, () -> {
            // Another file can have opened another plate since, and that one was not asked about.
            if (plate == activePlateIndex) addUris(uris, names);
            else importUris(uris, names, pilotFixtureAssetPath);
        });
        if (plateStore.plates().size() < PlateStore.MAX_PLATES) question.add("Put it on a new plate", "This plate stays as it is", look.ink, () -> {
            if (openingWaits()) return;
            // Without a new plate the model would land on the one it was meant to leave alone.
            if (createPlate()) loadUris(uris, names, false, pilotFixtureAssetPath);
            else incomingModels = null;
        });
        question.add("Replace what is there", "Undo brings it back", look.ink, () -> {
            if (plate != activePlateIndex) importUris(uris, names, pilotFixtureAssetPath);
            else if (!openingWaits()) loadUris(uris, names, false, pilotFixtureAssetPath);
        });
        question.show();
    }

    /** Opens files beside what is on the plate, as one more step that can be undone. */
    private void addUris(ArrayList<Uri> uris, ArrayList<String> names) {
        if (openingWaits()) return;
        if (model == null) importUris(uris, names, null);
        else loadUris(uris, names, false, null, true);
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
        final ProfileCatalog.Profile inUse = profile;
        final boolean restoreGeometryRepair = restoreTransform && projectStore.savedGeometryRepair();
        final boolean restorePiecesApart = restoreTransform && projectStore.savedPiecesApart();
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
        stopWaitingFor(importId);
        activeImport = importExecutor.submit(() -> {
            try {
            OpenedFiles opened = new OpenedFiles(getFilesDir(), getContentResolver(), importConfig, !restoreTransform);
            opened.piecesApart = restorePiecesApart;
            for (int index = 0; index < requestedUris.size(); index++) {
                if (Thread.currentThread().isInterrupted()) throw new CancellationException("Import cancelled");
                Uri uri = requestedUris.get(index);
                if (uri == null) throw new IllegalArgumentException("one of the files is missing");
                String preferred = requestedNames != null && index < requestedNames.size() ? requestedNames.get(index) : null;
                String name = preferred == null || preferred.trim().length() == 0 ? displayName(uri) : preferred;
                // A plate comes back whole or not at all; a file on its own says what is wrong with it.
                if (restoreTransform || requestedUris.size() == 1) opened.add(uri, name);
                else opened.addIfReadable(uri, name);
            }
            opened.orFail();
            final ArrayList<MeshModel> pristineLoaded = opened.models;
            final ArrayList<String> names = opened.names;
            String projectName = names.size() == 1 ? names.get(0) : names.size() + " models";
            MeshModel pristineCombined = PlateModel.together(projectName, pristineLoaded, names, false, layoutWidth);
            MeshModel combined = restoreGeometryRepair ? PlateModel.together(projectName, pristineLoaded, names, true, layoutWidth) : pristineCombined;
            float scale = restoreTransform ? projectStore.savedScale() : 1f;
            float rotation = restoreTransform ? projectStore.savedRotation() : 0f;
            float tiltX = restoreTransform ? projectStore.savedTiltX() : 0f;
            float tiltY = restoreTransform ? projectStore.savedTiltY() : 0f;
            combined.geometryReport();
            final ArrayList<Uri> importedUris = new ArrayList<>(opened.uris);
            final ArrayList<String> importedNames = new ArrayList<>(names);
            final ImportReview review = opened.tell(opened.recipe.review(inUse, importConfig, combined.leftOut, combined.painted));
            mainHandler.post(() -> {
                if (!importEnded(importId)) return;
                try {
                    if (!restoreTransform) incomingModels = null;
                    if (beside && model != null) {
                        status.setText(standing());
                        importedModelStore.remember(getFilesDir(), importedUris, importedNames);
                        if (addToPlate(pristineLoaded, projectName, "It was not added", left -> {
                            ArrayList<Uri> theirs = new ArrayList<>();
                            ArrayList<String> theirNames = new ArrayList<>();
                            for (int index : left) { theirs.add(importedUris.get(index)); theirNames.add(importedNames.get(index)); }
                            loadUris(theirs, theirNames, false);
                        }))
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
                        backTo(kept);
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
                    if (!importEnded(importId)) return;
                    if (!restoreTransform) incomingModels = null;
                    boolean back = returnToPlate();
                    if (!back) status.setText(standing());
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
        String current = profile == null ? "the built-in recipe" : profile.name;
        List<String> differs = new ArrayList<>(), gone = new ArrayList<>();
        if (review.profile != null) {
            Slicer.Config theirs = config.copy();
            review.set.startIn(theirs);
            if (SliceRestore.sameConfig(theirs, config)) review = review.withoutProfile();
            else {
                differs = RecipeChange.between(theirs, config, review.profile.name.equals(current));
                gone = RecipeChange.gone(profile, config, theirs);
            }
        }
        if (review.isEmpty()) return false;
        final ProfileCatalog.Profile offered = review.profile, set = review.set;
        final int plate = activePlateIndex;
        AlertDialog.Builder question = new Sheet(this, look).setTitle(review.title())
                .setMessage(review.message(current, plate + 1, differs, gone))
                .setOnDismissListener(dialog -> then.run());
        if (offered == null) question.setNegativeButton("Done", null);
        else question.setNegativeButton("Keep mine", null).setPositiveButton("Use the file's", (dialog, which) -> {
            try { giveRecipe(plate, offered, set, "printer and recipe from the file"); }
            catch (IOException error) { say.stays("The file's recipe could not be used: " + JobFailure.reason(error)); }
        });
        follow(plate, question.show(), OpenForms.About.FILE, OpenForms.About.RECIPE);
        return true;
    }

    /** Says what went wrong and what to do about it, for as long as it takes to read. */
    private void showImportFailure(Throwable error) {
        String reason = JobFailure.sentence(error);
        new Sheet(this, look)
                .setTitle(reason.contains("\n") ? "Nothing could be opened" : "The file could not be opened")
                .setMessage(reason)
                .setNegativeButton("Done", null)
                .show();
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
            if (plateChange.isAlone()) sayPlateIsNotOpen();
            else status.setText(standing());
            refreshActions();
        }
        runAfterRestore();
    }

    /** The plate that was open last, or that of a project, did not come. It is still there, and the next step opens it. */
    private void sayPlateIsNotOpen() {
        PlateStore.Plate plate = plateStore.activePlate();
        headerView.show(plate.names.isEmpty() ? currentPlateLabel() : plate.names.get(0));
        status.setText(currentPlateLabel() + " is not open yet");
    }

    private boolean plateIsNotOpen() { return model == null && !importing && plateChange != null && plateChange.isAlone(); }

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
        LinearLayout page = new Column(this, look);
        page.addView(look.mark("Welcome  ·  " + (safeStep + 1) + " of " + (last + 1)));
        String title = safeStep == 0 ? "From a model to a sliced file, on your phone"
                : safeStep == 1 ? "Tell Alloy what you have" : "Look first, print later";
        String body = safeStep == 0 ? "Open a file (" + ModelFormats.list(BuildConfig.NATIVE_ENGINE_ENABLED) + ") or take a model from the Library. Turn it, put it on the plate, and tap Slice. Everything stays on this phone."
                : safeStep == 1 ? "Alloy slices for the " + profilePrinterLabel() + " until you choose another printer here. Choose the plate and the filament in the recipe. Alloy cannot see them, so what you choose is what it slices for."
                : "Sliced files are for planning and for looking through the layers. They are not approved for printing yet, and sending to a printer stays locked until they are.";
        TextView heading = look.title(title, 26);
        heading.setPadding(0, dp(8), 0, 0);
        Look.heading(heading);
        page.addView(heading, new LinearLayout.LayoutParams(-1, -2));
        TextView intro = label(body, Look.NAME, look.dim);
        intro.setLineSpacing(dp(4), 1f);
        LinearLayout.LayoutParams introLp = new LinearLayout.LayoutParams(-1, -2);
        introLp.topMargin = dp(12);
        page.addView(intro, introLp);
        addLearnArtwork(page, safeStep == 1 ? FEED_PICTURE : LINE_PICTURE,
                safeStep == 1 ? "A spool and the way of its filament to the printer" : "A nozzle laying down a line");

        if (safeStep == 1) {
            LinearLayout.LayoutParams wide = Column.wide(look);
            wide.topMargin = dp(Look.GROUP);
            page.addView(look.opens("Choose your printer", profilePrinterLabel(), v -> showBundledProfilePicker(() -> {
                if (!dialog.isShowing()) return;
                dialog.dismiss();
                showFirstRunOnboarding(safeStep);
            })), wide);
        }
        LinearLayout actions = new LinearLayout(this);
        actions.setGravity(Gravity.CENTER_VERTICAL);
        actions.setPadding(0, dp(18), 0, 0);
        Button skip = dialogButton(safeStep == last ? "Done" : "Skip", v -> {
            finishFirstRunOnboarding();
            dialog.dismiss();
        });
        actions.addView(skip, new LinearLayout.LayoutParams(0, -2, 1));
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
        // The buttons stand where a thumb is, whatever is above them.
        page.addView(new View(this), new LinearLayout.LayoutParams(-1, 0, 1));
        page.addView(actions, new LinearLayout.LayoutParams(-1, -2));
        setDialogPage(dialog, page);
    }

    /** Offline, data-driven field guide. It deliberately has no print-control affordance. */
    private void showLearnHub() {
        try {
            LearningCatalog catalog = LearningCatalog.load(getAssets());
            final Dialog dialog = new Dialog(this);
            dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
            LinearLayout page = new Column(this, look);
            page.addView(look.head("Learn", R.drawable.ic_close, "Close", "Close Learn", dialog::dismiss));
            addLearnArtwork(page, LINE_PICTURE, "A nozzle laying down a line");
            LinearLayout.LayoutParams first = Column.wide(look);
            first.topMargin = dp(Look.GAP);
            page.addView(look.opens("Start here", "What to check before the first print", v -> showLearnArticles(catalog.ofKind("start"), "Start here")), first);
            page.addView(look.opens("The basics", "Layers, materials, supports", v -> showLearnArticles(catalog.ofKind("cheatsheet"), "The basics")), Column.wide(look));
            page.addView(look.opens("Questions", "Files, slicing and sending", v -> showLearnArticles(catalog.ofKind("faq"), "Questions")), Column.wide(look));
            page.addView(look.opens("Materials", "What each printer takes", v -> showMaterials()), Column.wide(look));
            page.addView(look.opens("Something went wrong", "Find it by what you see", v -> showTroubleshooting(catalog)), Column.wide(look));
            page.addView(look.opens("The welcome", "Three short pages", v -> { dialog.dismiss(); showFirstRunOnboarding(0); }), Column.wide(look));
            TextView boundary = look.words("If a printer smokes, grinds or smells burnt, switch it off at the wall first.", look.bad);
            boundary.setPadding(0, dp(Look.GROUP), 0, 0);
            page.addView(boundary, new LinearLayout.LayoutParams(-1, -2));
            setDialogPage(dialog, page);
        } catch (IOException error) {
            say.stays("Learn cannot be opened: " + JobFailure.reason(error));
        }
    }

    private static final String LINE_PICTURE = "learn/first-layer-hotend-v1.webp", FEED_PICTURE = "learn/material-feed-route-v1.webp";

    /** A page that opens over another one; Back and its own button both return there. */
    private LinearLayout pageOver(Dialog dialog, String name) {
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout page = new Column(this, look);
        page.addView(look.head(name, R.drawable.ic_back, "Back", "Back from " + name, dialog::dismiss));
        return page;
    }

    // Dialog accepts the content root directly; wrapping makes long articles
    // readable with large text and keeps the action rail off the content.
    private void setDialogPage(Dialog dialog, LinearLayout content) {
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(content, new ScrollView.LayoutParams(-1, -2, Gravity.CENTER_HORIZONTAL));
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

    private void showLearnArticles(List<LearningCatalog.Article> articles, String heading) {
        final Dialog dialog = new Dialog(this);
        LinearLayout page = pageOver(dialog, heading);
        for (LearningCatalog.Article article : articles) addLearnArticle(page, article);
        setDialogPage(dialog, page);
    }

    private void addLearnArticle(LinearLayout page, LearningCatalog.Article article) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        // Only where it matters: a word above every page would be read on none.
        if ("Hard stop".equals(article.safety)) {
            TextView safety = look.mark("Stop first");
            safety.setTextColor(look.bad);
            card.addView(safety);
        }
        TextView title = look.title(article.title, 18);
        title.setPadding(0, dp(4), 0, 0);
        Look.heading(title);
        card.addView(title);
        addFact(card, article.summary);
        if (article.artwork.length() > 0) {
            addLearnArtwork(card, article.artwork, article.title + ". " + article.summary
                    + (article.visualNote.isEmpty() ? "" : ". " + article.visualNote));
            if (!article.visualNote.isEmpty()) addFact(card, article.visualNote);
        } else addLearnDiagram(card, article);
        card.addView(sectionLabel("What to do"));
        for (int i = 0; i < article.steps.size(); i++) {
            TextView step = look.words((i + 1) + ". " + article.steps.get(i), look.ink);
            step.setPadding(0, dp(Look.GAP), 0, 0);
            card.addView(step);
        }
        TextView scope = label(article.scope + (article.source.startsWith("Alloy") ? "" : "\nFrom " + article.source), Look.SMALL, look.dim);
        scope.setPadding(0, dp(14), 0, 0);
        scope.setLineSpacing(dp(2), 1f);
        card.addView(scope);
        LinearLayout.LayoutParams place = new LinearLayout.LayoutParams(-1, -2);
        place.topMargin = dp(page.getChildCount() < 2 ? Look.GAP : 2 * Look.GROUP);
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

    private void showTroubleshooting(LearningCatalog catalog) {
        final Dialog dialog = new Dialog(this);
        LinearLayout page = pageOver(dialog, "What do you see?");
        EditText search = new EditText(this);
        look.field(search);
        search.setSingleLine(true);
        search.setHint("Like lifting, strings, noise");
        search.setContentDescription("Find help by what you see");
        page.addView(search, atLeast(search, -1, Look.TOUCH));
        TextView resultStatus = label("", Look.SMALL, look.dim);
        resultStatus.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        resultStatus.setPadding(dp(2), dp(10), dp(2), dp(2));
        page.addView(resultStatus, new LinearLayout.LayoutParams(-1, -2));
        LinearLayout results = new LinearLayout(this); results.setOrientation(LinearLayout.VERTICAL); page.addView(results, new LinearLayout.LayoutParams(-1, -2));
        final java.util.function.Consumer<String> ask = search::setText;
        renderTroubleshootingResults(results, resultStatus, catalog, "", ask);
        final Look opened = look;
        search.addTextChangedListener(new android.text.TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) { }
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {
                inLook(opened, () -> renderTroubleshootingResults(results, resultStatus, catalog, s.toString(), ask));
            }
            @Override public void afterTextChanged(android.text.Editable editable) { }
        });
        setDialogPage(dialog, page);
    }

    private void renderTroubleshootingResults(LinearLayout results, TextView status,
                                             LearningCatalog catalog, String query, java.util.function.Consumer<String> ask) {
        results.removeAllViews();
        List<LearningCatalog.Article> matches = catalog.searchTroubleshooting(query);
        String trimmed = query == null ? "" : query.trim();
        if (trimmed.isEmpty()) {
            status.setText("First, when to stop at once");
        } else {
            status.setText(matches.isEmpty() ? "No page has all of these words. Try one of these:" : matches.size() + (matches.size() == 1 ? " answer" : " answers"));
        }
        for (LearningCatalog.Article article : matches) addLearnArticle(results, article);
        if (!trimmed.isEmpty() && matches.isEmpty()) {
            for (LearningCatalog.Article near : catalog.nearest(trimmed, 5)) results.addView(look.opens(near.title, null, v -> ask.accept(near.title)), Column.wide(look));
        }
    }

    private void showMaterials() {
        try {
            PrinterCapabilityCatalog catalog = PrinterCapabilityCatalog.load(getAssets());
            final Dialog dialog = new Dialog(this);
            LinearLayout page = pageOver(dialog, "Materials");
            addLearnArtwork(page, FEED_PICTURE, "A spool and the way of its filament to the printer");
            WhatFits fits = new WhatFits(this, look, page, this::openCapabilitySource);
            for (PrinterCapabilityCatalog.Printer printer : catalog.printers) fits.add(printer, printerSize(printer), true);
            setDialogPage(dialog, page);
        } catch (IOException error) { say.stays("The list of materials cannot be opened: " + JobFailure.reason(error)); }
    }

    private void addFact(LinearLayout page, String text) {
        TextView words = look.words(text, look.dim);
        words.setPadding(0, dp(6), 0, 0);
        page.addView(words);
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
        final String name = source.displayName;
        generateModel("laying it flat", "The model could not be laid flat", name, "Laid flat", "Laid flat. Check it before slicing.", () -> source.layFlat(name));
    }

    private void autoOrientCurrentModel() {
        if (model == null) {
            say.briefly("Add a model first");
            return;
        }
        final MeshModel source = model;
        final String name = source.displayName;
        generateModel("finding the best side", "No better side was found", name, "Best side down", "Best side down. Check it before slicing.", () -> source.autoOrient(name));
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
        generateModel("mirroring", "The model could not be mirrored", name, leftToRight ? "Mirrored left to right" : "Mirrored front to back", null, () -> ModelWorkbench.mirror(name, source, leftToRight));
    }

    private void showModelArray() {
        if (model == null) {
            say.briefly("Add a model first");
            return;
        }
        LinearLayout fields = form();
        EditText copies = field("2", "How many, 2 to 32");
        addField(fields, copies);
        addNote(fields, "They stand 5 mm apart and have to fit on the plate, " + profileBuildVolumeLabel() + ".");
        showForm(new Sheet(this, look).setTitle("Copies in rows").setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Make copies", "The copies could not be made", () -> {
            int count = typedWhole(copies, 2, 32);
            final MeshModel source = model;
            final float bedX = activeBedX(), bedY = activeBedY(), bedZ = activeBedZ();
            final NoPrintArea noPrint = Slicer.noPrintArea(config);
            generateModel("making copies", "The copies could not be made", source.displayName, count + " copies", null,
                    () -> ModelWorkbench.createArray(source.parts.length == 1 ? source.parts[0].name : source.displayName, source, count, bedX, bedY, bedZ, noPrint));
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
        LinearLayout fields = form();

        Pick operations = choiceGroup(new String[][]{{"Cut the shape out", String.valueOf(NativeGeometry.CUT)}, {"Add the shape", "0"}, {"Keep only what both share", "2"}}, String.valueOf(NativeGeometry.CUT));
        addPick(fields, "What to do", operations);
        ModelWorkbench.Primitive[] available = ModelWorkbench.Primitive.values();
        String[][] shapes = new String[available.length][];
        for (int index = 0; index < available.length; index++) shapes[index] = new String[]{available[index].label, String.valueOf(index)};
        Pick primitives = choiceGroup(shapes, "0");
        addPick(fields, "Shape", primitives);
        EditText width = field("30", "Width (mm)");
        EditText depth = field("30", "Depth (mm)");
        EditText height = field("20", "Height (mm)");
        addFields(fields, 80, width, depth, height);
        addNote(fields, "The model has to be one closed solid for this. Undo brings it back.");
        showForm(new Sheet(this, look).setTitle("Join or cut").setView(scrolling(fields))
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
        final String name;
        Generated(MeshModel model, Uri uri, String name) { this.model = model; this.uri = uri; this.name = name; }
    }

    /** @param step what the history calls it */
    private void generateModel(String doing, String failure, String name, String step, String said, java.util.concurrent.Callable<MeshModel> work) {
        generateModel(doing, failure, name, step, said, work, null);
    }

    /** @param after what follows once the model is on the plate, or null */
    private void generateModel(String doing, String failure, String name, String step, String said, java.util.concurrent.Callable<MeshModel> work, Runnable after) {
        // What is on the plate now goes into the history first. That also clears unused files, so it has to come before the new one is written.
        final boolean mutation = model != null;
        if (mutation && !modeling) prepareModelMutation(step);
        modelWork(doing, failure, kept(name, work), made -> {
            ArrayList<Uri> uris = new ArrayList<>(); uris.add(made.uri);
            ArrayList<String> names = new ArrayList<>(); names.add(name);
            applyLoadedModel(made.model, made.model, name, uris, names, 1f, 0f, 0f, 0f, false, false,
                    mutation ? HISTORY_MUTATION : HISTORY_RESET);
            if (mutation) finishModelMutation(step);
            if (said != null) say.briefly(said);
            if (after != null) after.run();
        });
    }

    /** The work of making a model, keeping it in a file of its own and reading it back. */
    private java.util.concurrent.Callable<Generated> kept(String name, java.util.concurrent.Callable<MeshModel> work) {
        return () -> {
            ModelStore.Materialized materialized = ModelStore.materializeGenerated(getFilesDir(), ModelWorkbench.toStoredStl(work.call()));
            try (InputStream input = getContentResolver().openInputStream(materialized.uri)) {
                if (input == null) throw new IOException("the finished model could not be read back");
                MeshModel parsed = MeshModel.read(ModelStore.parserName(name, materialized.extension), input);
                parsed.geometryReport();
                return new Generated(parsed, materialized.uri, name);
            }
        };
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
        reshape(doing, step, failure, done, work, also, null);
    }

    /** @param after what follows once it stands like that, or null */
    private void reshape(String doing, String step, String failure, String done, java.util.concurrent.Callable<Shape> work, Runnable also, Runnable after) {
        if (!modeling) prepareModelMutation(step);
        modelWork(doing, failure, work, shape -> {
            int selectedPart = viewport.getSelectedPart();
            // Saving refuses what it could not read back, so it comes before anything on screen changes.
            projectStore.savePartTransforms(shape.parts, piecesApart);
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
            if (after != null) after.run();
        });
    }

    private void startNativeBoolean(int operation, ModelWorkbench.Primitive primitive,
                                    float width, float depth, float height) {
        if (model == null || primitive == null) return;
        final MeshModel source = model;
        final String label = NativeGeometry.label(operation), resultName = model.displayName;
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
                return new Generated(result, resultFile.uri, resultName);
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
        status.setText(standing());
        refreshActions();
    }

    private void showSketchExtrusion() {
        LinearLayout fields = form();
        EditText sketch = textField("-20,-15\n20,-15\n20,15\n-20,15", "Corners, one x,y in mm on each line");
        severalLines(sketch);
        sketch.setMinLines(4); sketch.setGravity(android.view.Gravity.TOP | android.view.Gravity.START);
        EditText height = field("25", "Height (mm)");
        Disc addToAssembly = look.toggle("Put it beside what is there", model != null);
        addField(fields, sketch);
        addNote(fields, "3 to 16 corners in order around the shape, without dents.");
        addField(fields, height);
        if (model != null) fields.addView(addToAssembly, below(Look.GAP));
        showForm(new Sheet(this, look).setTitle("From a drawn outline").setView(scrolling(fields))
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
        LinearLayout fields = form();
        EditText width = field(String.format(Locale.US, "%.1f", defaultWidth), "Width (mm)");
        EditText depth = field(String.format(Locale.US, "%.1f", defaultDepth), "Depth (mm)");
        EditText height = field(String.format(Locale.US, "%.1f", defaultHeight), "Height (mm)");
        addFields(fields, 80, width, depth, height);
        EditText bevel = null;
        EditText wall = null;
        EditText bottom = null;
        if (primitive == ModelWorkbench.Primitive.CHAMFERED_BOX) {
            bevel = field("4.8", "Cut corners by (mm)");
            addField(fields, bevel);
        } else if (primitive == ModelWorkbench.Primitive.HOLLOW_BOX) {
            wall = field("2.0", "Walls (mm)");
            bottom = field("2.0", "Floor (mm)");
            addFields(fields, 80, wall, bottom);
        }
        final EditText bevelField = bevel;
        final EditText wallField = wall;
        final EditText bottomField = bottom;
        Disc addToAssembly = look.toggle("Put it beside what is there", model != null);
        if (model != null) fields.addView(addToAssembly, below(Look.GAP));
        if (primitive == ModelWorkbench.Primitive.TUBE) addNote(fields, "The hole is a little over half as wide as the tube.");
        if (primitive == ModelWorkbench.Primitive.HOLLOW_BOX) addNote(fields, "Open at the top.");
        showForm(new Sheet(this, look)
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
            addToPlate(generated, primitive.label + "  ·  " + FieldValues.size(w) + " × " + FieldValues.size(d) + " × " + FieldValues.size(h) + " mm", addToAssembly.isChecked(),
                    "The shape could not be added");
        }, OpenForms.About.MODEL);
    }

    private void addToPlate(MeshModel body, String name, boolean beside, String failure) throws IOException {
        final MeshModel shape = PlateParts.named(body, name);
        if (!beside || model == null) generateModel("adding it", failure, name, "Added  ·  " + name, null, () -> shape);
        else addToPlate(java.util.Collections.singletonList(shape), name, failure,
                left -> generateModel("adding it", failure, name, "Added  ·  " + name, null, () -> shape));
    }

    /**
     * Puts new models on the plate, each where there is room beside what is there. What has none is named and can go on a plate of its own.
     * @param name what they are called together
     * @param elsewhere puts those with these numbers on the plate that is open then
     * @return false when there was room for none
     */
    private boolean addToPlate(List<MeshModel> bodies, String name, String failure, java.util.function.Consumer<List<Integer>> elsewhere) {
        final MeshModel source = model;
        // Room beside the others is no use to what is too tall.
        final ArrayList<MeshModel> low = new ArrayList<>(bodies);
        low.removeIf(body -> body.maxZ - body.minZ > activeBedZ());
        final ArrayList<float[]> places = PlateParts.rooms(source, low, activeBedX(), activeBedY(), Slicer.noPrintArea(config));
        for (int index = 0; index < bodies.size(); index++) if (bodies.get(index).maxZ - bodies.get(index).minZ > activeBedZ()) places.add(index, null);
        final ArrayList<Integer> left = new ArrayList<>();
        int parts = source.parts.length;
        String last = name;
        for (int index = 0; index < bodies.size(); index++) {
            if (places.get(index) == null) { left.add(index); continue; }
            parts += bodies.get(index).parts.length;
            if (bodies.size() > 1) last = bodies.get(index).displayName;
        }
        final int added = bodies.size() - left.size();
        final boolean tooLarge = bodies.size() == 1 && !fitsThePrinter(bodies.get(0));
        if (tooLarge && !PlateRoom.fitsTurned(bodies.get(0), config)) {
            say.stays(failure + ": it is larger than the plate, " + profileBuildVolumeLabel());
            return false;
        }
        final boolean several = source.parts.length > 1;
        final Runnable noRoom = left.isEmpty() ? null : () -> sayNoRoom(bodies, left, tooLarge ? " It fits only turned, on a plate of its own." : several ? " Arrange parts, under Prepare, can make room." : "", elsewhere);
        if (added == 0) { noRoom.run(); return false; }
        final String together = parts == 2 ? source.displayName + " and " + last : parts + " parts";
        generateModel("adding " + (bodies.size() == 1 ? "it" : "them"), failure, together, "Added  ·  " + (added == 1 ? last : added + " models"), null, () -> {
            MeshModel made = source;
            for (int index = 0; index < bodies.size(); index++) if (places.get(index) != null) made = PlateParts.with(together, made, bodies.get(index), places.get(index));
            requireActiveBuildVolume(made);
            return made;
        }, noRoom);
        return true;
    }

    private void sayNoRoom(List<MeshModel> bodies, List<Integer> left, String hint, java.util.function.Consumer<List<Integer>> elsewhere) {
        final boolean one = left.size() == 1;
        ArrayList<String> names = new ArrayList<>();
        for (int index : left.subList(0, left.size() > 5 ? 4 : left.size())) names.add("“" + bodies.get(index).displayName + "”");
        if (names.size() < left.size()) names.add(left.size() - names.size() + " more");
        AlertDialog.Builder full = new Sheet(this, look).setTitle(left.size() == bodies.size() ? "There is no room left on this plate" : "There is no room for all of them")
                .setMessage(MeshModel.leftOutText(names) + (one ? " was" : " were") + " not added." + hint)
                .setNegativeButton("Cancel", null);
        if (plateStore.plates().size() < PlateStore.MAX_PLATES)
            full.setPositiveButton("Put " + (one ? "it" : "them") + " on a new plate", (dialog, which) -> { if (!openingWaits() && createPlate()) elsewhere.accept(left); });
        follow(full.show(), OpenForms.About.MODEL);
    }

    /** Whether it would fit on a plate of its own, as it stands or turned by a quarter. */
    private boolean fitsThePrinter(MeshModel body) {
        float width = body.maxX - body.minX, depth = body.maxY - body.minY;
        return body.maxZ - body.minZ <= activeBedZ() && (width <= activeBedX() && depth <= activeBedY() || depth <= activeBedX() && width <= activeBedY());
    }

    /** Let the user preview a bounded finish and environment locally without misrepresenting it as generative AI. */
    private void showOnDevicePreview(byte[] thumbnail) {
        StudioPreviewRenderer.Finish[] finishes = StudioPreviewRenderer.Finish.values();
        Choices menu = new Choices(this, look, "Finish").tip("About the finish", "Only the picture changes, not the model.");
        for (StudioPreviewRenderer.Finish finish : finishes) menu.add(finish.label, () -> showLocalEnvironmentPreview(thumbnail, finish));
        menu.show("Cancel");
    }

    private void showLocalEnvironmentPreview(byte[] thumbnail, StudioPreviewRenderer.Finish finish) {
        StudioPreviewRenderer.Environment[] environments = StudioPreviewRenderer.Environment.values();
        Choices menu = new Choices(this, look, "Scene").tip("About the scene", "What stands around the model in the picture.");
        for (StudioPreviewRenderer.Environment environment : environments) menu.add(environment.label, () -> showStyledLocalPreview(thumbnail, finish, environment));
        menu.show("Cancel");
    }

    private void showStyledLocalPreview(byte[] thumbnail, StudioPreviewRenderer.Finish finish,
                                        StudioPreviewRenderer.Environment environment) {
        try {
            VisualizationProvider.Result result = new OnDeviceVisualizationProvider(getFilesDir()).generate(
                    new VisualizationProvider.Request(thumbnail, finish.label + " in a " + environment.label + " scene"));
            if (!showPicture(result.imagePng, finish.label + "  ·  " + environment.label + "\nMade on this phone from the model itself."))
                throw new IOException("the picture is damaged");
        } catch (Exception error) {
            say.stays("The picture could not be made: " + JobFailure.reason(error));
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
        LinearLayout fields = form();
        EditText endpoint = textField(current == null ? "" : current.endpoint, "Address of your image service");
        EditText modelName = textField(current == null ? "" : current.model, "Name of its image model");
        EditText apiKey = textField("", current == null ? "Your key for it" : "Your key, empty for the one saved for " + current.host());
        apiKey.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
        EditText prompt = textField("Show this 3D-printed model painted, on a workbench, and keep its shape and proportions.", "What the picture should show");
        severalLines(prompt);
        addField(fields, endpoint); addField(fields, modelName); addField(fields, apiKey); addField(fields, prompt);
        if (visualizationCredentialStore.isSaved()) {
            final Button remove = takesAway("Remove saved key", null);
            remove.setOnClickListener(view -> new Sheet(this, look)
                    .setTitle("Remove the saved key?").danger(AlertDialog.BUTTON_POSITIVE)
                    .setMessage("The key, its address and the model name are removed from this phone. The key itself keeps working; withdraw it with your provider if you no longer want it.")
                    .setNegativeButton("Keep it", null)
                    .setPositiveButton("Remove key", (dialog, which) -> {
                        try {
                            visualizationCredentialStore.clear();
                        } catch (IllegalStateException error) {
                            say.stays("The key is still saved. " + JobFailure.reason(error));
                            return;
                        }
                        fields.removeView(remove);
                        
                        say.briefly("The key is removed");
                    }).show());
            fields.addView(remove, below(Look.GAP));
        }
        showForm(new Sheet(this, look).setTitle("Make a picture")
                .tip("What is sent", "One small picture of the model and your words go to the address you type, and to nobody else. Your key stays on this phone. The model, the project, the printer and the inventory are never sent.\n\n"
                        + "A picture made on this phone needs no key and sends nothing.")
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
                    status.setText(standing()); refreshActions(); showVisualizationResult(result);
                });
            } catch (Exception error) {
                mainHandler.post(() -> {
                    if (id != activeVisualizationId || isFinishing()) return;
                    visualizing = false; activeVisualization = null;
                    status.setText(standing());
                    refreshActions(); say.stays("The picture could not be made: " + JobFailure.reason(error));
                });
            }
        });
    }

    private void showVisualizationResult(VisualizationProvider.Result result) {
        if (result == null) return;
        if (!showPicture(result.imagePng, "From " + result.providerLabel + ". It can differ from the model."))
            say.stays("The service sent something that is not a picture.");
    }

    /** False when it is none. */
    private boolean showPicture(byte[] png, String words) {
        Bitmap bitmap = BitmapFactory.decodeByteArray(png, 0, png.length);
        if (bitmap == null) return false;
        ImageView image = new ImageView(this);
        image.setAdjustViewBounds(true); image.setPadding(dp(Look.EDGE), dp(Look.GAP), dp(Look.EDGE), dp(Look.GAP)); image.setImageBitmap(bitmap);
        picturePng = png;
        pictureWords = words;
        new Sheet(this, look).setTitle("Picture").setMessage(words)
                .setView(scrolling(image)).setNegativeButton("Done", null)
                .setPositiveButton("Save", (dialog, which) -> openVisualizationExport()).show();
        return true;
    }

    /** It may have been paid for, so a save that came to nothing leads back to it. */
    private void showPictureAgain() { if (picturePng != null) showPicture(picturePng, pictureWords); }

    private void openVisualizationExport() {
        if (picturePng == null || !VisualizationProvider.isBoundedPng(picturePng)) {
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
        final byte[] png = picturePng;
        if (png == null || !VisualizationProvider.isBoundedPng(png)) {
            nothingSaved(uri, "Nothing was saved, because the picture is no longer open. Make it again, then save it.");
            return;
        }
        saveTo(uri, () -> png, "Picture saved", "The picture was not saved", this::showPictureAgain);
    }

    private synchronized void cancelVisualization() {
        activeVisualizationId = visualizationIds.incrementAndGet();
        if (activeVisualization != null) { activeVisualization.cancel(true); activeVisualization = null; }
        if (!visualizing) return;
        visualizing = false;
        if (status != null) status.setText(standing());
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
            say.stays("The model could not be opened: " + JobFailure.reason(e));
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
            projectStore.savePartTransforms(savedPlate.partTransforms, savedPlate.piecesApart);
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
                && (PreviousProject.isWork(replaced, modelHistoryStore) || replaced.uris.isEmpty() && modelHistoryStore.canUndo(activePlateIndex));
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
        piecesApart = restoreTransform && projectStore.savedPiecesApart();
        if (restoreTransform) partTransforms.addAll(projectStore.savedPartTransforms(loaded.parts.length));
        else projectStore.savePartTransforms(partTransforms);
        model = rebuildModel(name);
        modelUris.clear();
        if (uris != null) modelUris.addAll(uris);
        if (restoreTransform) { closeForms(OpenForms.About.MODEL); hideResult(); }
        else discardResults(OpenForms.About.MODEL);
        if (historyMode == HISTORY_RESET) closeForms(OpenForms.About.FILE);
        viewport.setModel(model);
        viewport.setSelectedPart(restoreTransform ? projectStore.savedSelectedPart() : -1);
        if (!modelUris.isEmpty()) {
            projectStore.saveModels(modelUris, names);
            projectStore.saveTransform(modelScale, modelRotationDegrees, modelTiltXDegrees, modelTiltYDegrees);
            if (!restoreTransform) projectStore.saveSelectedPart(-1);
        }
        plateChange.arrived();
        leavingPlate = null;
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
            if (historyMode == HISTORY_RESTORE) otherPlatesFollow();
            else stepsTaken(0);
            pruneModelCache();
        }
        headerView.show(name);
        status.setText(ready());
        details.setText(modelDetails(model));
        refreshActions();
        sayStep();
        openFinishedSlice(false, false);
        refreshSliceUi();
        refreshBatchSliceUi();
        refreshActions();
    }

    private MeshModel rebuildModel(String name) throws Exception {
        if (sourceModel == null) throw new IllegalStateException("there is no model on the plate");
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
        final float bedX = config.bedX, bedY = config.bedY, margin = PreparationValidator.arrangeMargin(config);
        final NoPrintArea noPrint = Slicer.noPrintArea(config);
        room(room -> {
            if (room.plates == null ? room.words != null : room.plates.size() > 1) { sayTooLarge(room); return; }
            final MeshModel source = sourceModel;
            final String name = model.displayName;
            final float[] plate = plateTransform();
            final ArrayList<MeshModel.PartTransform> parts = new ArrayList<>(partTransforms);
            // Packing only chooses a reversible 0°/90° XY rotation. It must not be presented as an orientation recommendation: tilt and
            // first-contact decisions can change supports, strength and surface quality and remain visible user choices.
            reshape("arranging the parts", "Arranged", "The parts could not be arranged", "parts arranged",
                    () -> Shape.of(source, name, plate, PartPlacement.arranged(source, plate, parts, bedX, bedY, margin, noPrint)), null);
        });
    }

    private void sayTooLarge(PlateRoom room) {
        if (room.plates != null && room.plates.size() > 1) { offerNewPlates(room.plates); return; }
        AlertDialog.Builder stop = new Sheet(this, look).setTitle(room.plates != null ? "The parts need arranging" : room.rest == null ? "This does not fit" : "Not every part fits").setMessage(room.words).setNegativeButton("Done", null);
        offerWays(stop, room.way, room);
        follow(stop.show(), OpenForms.About.MODEL, OpenForms.About.RECIPE);
    }

    /** Puts the best way on where it is the next thing to do, and another one beside it. */
    private void offerWays(AlertDialog.Builder question, PlateRoom.Way way, PlateRoom room) {
        if (way != PlateRoom.Way.NONE) question.setPositiveButton(wayWords(way, room), (dialog, which) -> takeWay(way, room));
        if (room != null && way == room.way && room.other != PlateRoom.Way.NONE) question.setNeutralButton(wayWords(room.other, room), (dialog, which) -> takeWay(room.other, room));
    }

    private String wayWords(PlateRoom.Way way, PlateRoom room) {
        switch (way) {
            case ARRANGE: return "Arrange parts";
            case SPREAD: return spreadButton(room.plates);
            case TURN: return room.turnWords();
            case PRINTER: return "Choose another printer";
            case LEAVE_OUT: return room.left.size() == 1 ? "Leave it out" : "Leave them out";
            case MEASURE: return BY_A_MEASURE;
            default: return null;
        }
    }

    private void takeWay(PlateRoom.Way way, PlateRoom room) {
        switch (way) {
            case ARRANGE: autoArrangeParts(); break;
            case SPREAD: spreadParts(null); break;
            case TURN: turnToFit(room); break;
            case PRINTER: showBundledProfilePicker(); break;
            case LEAVE_OUT: spreadParts(room); break;
            case MEASURE: showScaleToKnownDimension(null); break;
            default: break;
        }
    }

    /** Turns the model, or the parts of it that are too large the way they stand. Those take another room then, so the parts are laid out anew. */
    private void turnToFit(PlateRoom room) {
        if (editsWait() || model == null) return;
        final String step = room.stepWords();
        if (room.rest == null) {
            float[] to = PartPlacement.then(new float[]{modelRotationDegrees, modelTiltXDegrees, modelTiltYDegrees}, room.poses.get(0));
            transformModel(modelScale, to[0], to[1], to[2], step, step.startsWith("Laid") ? "laid down" : "turned");
            return;
        }
        final MeshModel source = sourceModel;
        final String name = model.displayName, which = room.poses.size() == 1 ? model.parts[room.poses.firstKey()].name : room.poses.size() + " parts";
        final float[] plate = plateTransform();
        final Slicer.Config recipe = config.copy();
        final MeshModel placed = model;
        final ArrayList<MeshModel.PartTransform> now = new ArrayList<>(partTransforms);
        final ArrayList<List<Integer>> plates = new ArrayList<>();
        reshape("turning " + (room.poses.size() == 1 ? "it" : "them"), step + "  ·  " + which, "That could not be turned", which + (step.startsWith("Laid") ? " laid down" : " turned"), () -> {
            ArrayList<MeshModel.PartTransform> parts = PlateRoom.turned(placed, room.poses, now);
            Shape turned = Shape.of(source, name, plate, parts);
            try { plates.addAll(PlateRoom.plates(turned.model, recipe)); }
            catch (IOException tooMany) { return turned; }
            return plates.size() > 1 ? turned : Shape.of(source, name, plate, PartPlacement.arranged(source, plate, parts, recipe.bedX, recipe.bedY, PreparationValidator.arrangeMargin(recipe), Slicer.noPrintArea(recipe)));
        }, null, () -> { if (plates.size() > 1) offerNewPlates(plates); });
    }

    private void offerNewPlates(List<List<Integer>> plates) {
        final int free = freePlates(), over = PlateRoom.over(plates, free);
        AlertDialog.Builder offer = new Sheet(this, look).setTitle("There is no room for all of them")
                .setMessage(PlateRoom.spreadWords(plates, free) + (free == 0 ? "" : over > 0 ? " You can save " + (over == 1 ? "it" : "them") + " as a file for another project." : " They get this recipe, and are arranged there."))
                .setNegativeButton(free == 0 ? "OK" : "Cancel", null);
        if (free > 0) offer.setPositiveButton(spreadButton(plates), (dialog, which) -> spreadParts(null));
        follow(offer.show(), OpenForms.About.MODEL, OpenForms.About.RECIPE);
    }

    private String spreadButton(List<List<Integer>> plates) {
        int free = freePlates();
        return PlateRoom.over(plates, free) == 0 ? SPREAD : free == 1 ? "Fill another plate" : "Fill " + free + " more plates";
    }

    /** Parts on plates of their own, and those that no plate was left for. */
    private static final class Spread {
        final ArrayList<Generated> made = new ArrayList<>();
        MeshModel over;
    }

    /**
     * Keeps as many parts as this plate holds and puts the others on new ones, as many as the project can have, each plate arranged and
     * with the recipe of this one.
     * @param without what is known of the parts that are left out, or null for none
     */
    private void spreadParts(PlateRoom without) {
        if (editsWait() || model == null) return;
        final MeshModel placed = model;
        final Slicer.Config recipe = config.copy();
        final float bedX = config.bedX, bedY = config.bedY, margin = PreparationValidator.arrangeMargin(config);
        final NoPrintArea noPrint = Slicer.noPrintArea(config);
        final int free = freePlates();
        final String failure = "The parts stay as they are", left = without == null ? null : MeshModel.leftOutText(without.left);
        final String step = left == null ? "Spread over plates" : "Left out  ·  " + left;
        if (!modeling) prepareModelMutation(step);
        modelWork(left == null ? "putting the rest on new plates" : "leaving it out", failure, () -> {
            MeshModel chosen = without == null ? placed : PlateRoom.staying(placed, without.poses, without.rest);
            List<List<Integer>> plates = null;
            try { plates = PlateRoom.plates(chosen, recipe); }
            catch (IOException tooMany) { if (without == null) throw tooMany; }
            Spread spread = new Spread();
            if (plates == null || free == 0 && plates.size() > 1) {
                // They stay together on this plate, too many as before.
                spread.made.add(kept(placed.displayName, () -> chosen.leveledOnBed(placed.displayName)).call());
                return spread;
            }
            ArrayList<Integer> over = new ArrayList<>();
            for (List<Integer> numbers : plates) {
                if (spread.made.size() > free) { over.addAll(numbers); continue; }
                String name = PlateParts.called(chosen, numbers);
                spread.made.add(kept(name, () -> PartPlacement.laidOut(PlateParts.only(name, chosen, numbers), bedX, bedY, margin, noPrint)).call());
            }
            if (!over.isEmpty()) spread.over = PlateParts.only(PlateParts.called(chosen, over), chosen, over);
            return spread;
        }, spread -> {
            final int here = activePlateIndex;
            ArrayList<Integer> others = new ArrayList<>();
            ArrayList<PlateStore.Plate> created = new ArrayList<>();
            for (Generated rest : spread.made.subList(1, spread.made.size())) {
                ArrayList<Uri> uris = new ArrayList<>(); uris.add(rest.uri);
                ArrayList<String> names = new ArrayList<>(); names.add(rest.name);
                int index = plateStore.createNext().index;
                created.add(putPlate(new PlateStore.Plate(index, "Plate " + (index + 1) + "  ·  " + rest.name, uris, names, 1f, 0f, 0f, 0f, -1, new ArrayList<>(), false, packingWidth), step));
                others.add(index + 1);
            }
            plateStore.setActiveIndex(here);
            // This plate comes last: what is opened on it clears away files that no plate has.
            Generated first = spread.made.get(0);
            ArrayList<Uri> uris = new ArrayList<>(); uris.add(first.uri);
            ArrayList<String> names = new ArrayList<>(); names.add(first.name);
            applyLoadedModel(first.model, first.model, first.name, uris, names, 1f, 0f, 0f, 0f, false, false, HISTORY_MUTATION);
            // Undo and Redo then say so as well.
            finishModelMutation(spread.over == null ? step : step + "  ·  " + spread.over.parts.length + (spread.over.parts.length == 1 ? " part left over" : " parts left over"));
            modelHistoryStore.setMade(here, modelHistoryStore.current(here), created);
            partsOver = spread.over;
            if (partsOver != null) { sayPartsOver(); return; }
            say.briefly((left == null ? "" : left + (without.left.size() == 1 ? " is" : " are") + " left out. ")
                    + (others.isEmpty() ? "" : "The rest is on " + BatchReview.plates(others).toLowerCase(Locale.US)));
        });
    }

    /** What had no room on the plates of this project, for as long as it can still be saved. */
    private MeshModel partsOver;

    private void sayPartsOver() {
        if (partsOver == null) return;
        ArrayList<String> names = new ArrayList<>();
        for (MeshModel.Part part : partsOver.parts) names.add("“" + part.name + "”");
        final boolean one = names.size() == 1;
        new Sheet(this, look).setTitle(one ? "One part is left over" : names.size() + " parts are left over")
                .setMessage("No plate had room for " + MeshModel.leftOutText(names) + ". Save " + (one ? "it" : "them")
                        + " as one file, and open that in a new project. Undo brings all parts back to this plate.")
                .setNegativeButton("Done", (dialog, which) -> partsOver = null)
                .setPositiveButton(one ? "Save it" : "Save them", (dialog, which) -> openPartsExport()).show();
    }

    private void openPartsExport() {
        if (partsOver == null) return;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/octet-stream");
        intent.putExtra(Intent.EXTRA_TITLE, FileNames.forSaving(partsOver.displayName) + ".stl");
        startActivityForResult(intent, REQUEST_PARTS_EXPORT);
    }

    private void writePartsExport(Uri uri) {
        final MeshModel over = partsOver;
        if (over == null) {
            nothingSaved(uri, "Nothing was saved, because the app was closed in between. Undo brings the parts back; then fill the plates again.");
            return;
        }
        // With the names of the parts, which Alloy reads back.
        saveTo(uri, () -> ModelWorkbench.toStoredStl(over), "The parts are saved", "The parts were not saved", this::sayPartsOver);
    }

    /** A plate that a step makes, with the recipe of the open one and a history that begins there. */
    private PlateStore.Plate putPlate(PlateStore.Plate plate, String step) {
        plateStore.save(plate);
        plateStore.saveRecipe(plate.index, recipeInUse());
        PlateStore.Plate saved = plateStore.plateAt(plate.index);
        modelHistoryStore.resetDocument(plate.index, saved, step);
        return saved.madeWith(printOf(recipeInUse()));
    }

    private static String printOf(PlateRecipes.Recipe recipe) {
        try { return BatchSliceRequestStore.fingerprint(recipe); }
        catch (IOException unknown) { return null; }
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
        LinearLayout fields = form();
        final AlertDialog[] prepare = new AlertDialog[1];
        final String shownScale = FieldValues.text(modelScale * 100f, 2), shownRotation = FieldValues.text(modelRotationDegrees, 2);
        final String shownTiltX = FieldValues.text(modelTiltXDegrees, 2), shownTiltY = FieldValues.text(modelTiltYDegrees, 2);
        EditText scale = field(shownScale, "Size (%)");
        EditText rotation = field(shownRotation, "Turn (°)", true);
        EditText tiltX = field(shownTiltX, "Tilt forwards (°)", true);
        EditText tiltY = field(shownTiltY, "Tilt sideways (°)", true);
        ArrayList<View> quick = new ArrayList<>();
        quick.add(quickStep(prepare, "Lay flat", this::layCurrentModelFlat));
        quick.add(quickStep(prepare, "Best side down", this::autoOrientCurrentModel));
        if (model.parts != null && model.parts.length > 1) quick.add(quickStep(prepare, "Arrange parts", this::autoArrangeParts));
        quick.add(dialogButton("Size by a measure", v -> showScaleToKnownDimension(scale)));
        addBeside(fields, 130, Look.GAP, quick.toArray(new View[0]));
        addFields(fields, 130, scale, rotation);
        addFields(fields, 130, tiltX, tiltY);
        prepare[0] = showForm(new Sheet(this, look)
                .setTitle("Prepare")
                .tip("How the model stands", "Whatever you turn, the model always stands on the plate, in its middle.\n\nLay flat puts it on its widest flat side. Best side down finds the side that needs the least support.")
                .setView(scrolling(fields))
                .setNegativeButton("Cancel", null), "Apply", "The model could not be changed", () -> {
            float nextScale = scale.getText().toString().trim().equals(shownScale) ? modelScale
                    : typedNumber(scale, MeshModel.MIN_MODEL_SCALE * 100f, MeshModel.MAX_MODEL_SCALE * 100f) / 100f;
            transformModel(nextScale, typedNumber(rotation, shownRotation, modelRotationDegrees, -360f, 360f),
                    typedNumber(tiltX, shownTiltX, modelTiltXDegrees, -360f, 360f),
                    typedNumber(tiltY, shownTiltY, modelTiltYDegrees, -360f, 360f), "Sized or turned", "model changed");
        }, OpenForms.About.MODEL);
    }

    /** A step that needs no typing. It closes the form, which would show the sizes from before. */
    private Button quickStep(AlertDialog[] form, String words, Runnable step) {
        return look.button(words, v -> { form[0].dismiss(); step.run(); });
    }

    /** Scales and turns the whole model. When that cannot be done the model stays as it was. */
    private void transformModel(float scale, float rotation, float tiltX, float tiltY, String step, String done) {
        final MeshModel source = sourceModel;
        final String name = model.displayName;
        final float[] from = plateTransform(), to = {scale, rotation, tiltX, tiltY};
        // Nothing was changed, so what was sliced is still right.
        if (java.util.Arrays.equals(from, to)) return;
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
        final Pick axis = choiceGroup(new String[][]{{"Width", "0"}, {"Depth", "1"}, {"Height", "2"}}, "0");
        EditText target = field(FieldValues.size(model.maxX - model.minX),
                "Real size (mm)");
        LinearLayout fields = form();
        addPick(fields, "Which side", axis);
        addField(fields, target);
        String current = "Now " + FieldValues.sizes(model.maxX - model.minX, model.maxY - model.minY, model.maxZ - model.minZ) + " mm";
        addNote(fields, current + ". Everything on the plate grows or shrinks together.");
        showForm(new Sheet(this, look)
                .setTitle(BY_A_MEASURE)
                .setView(scrolling(fields))
                .setNegativeButton("Cancel", null), scaleField == null ? "Apply" : "Use this", "The size could not be changed", () -> {
            float targetMm = typedNumber(target, 0.001f, 10_000f);
            int selected = Integer.parseInt(axis.value());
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
        if (sliceIsComing()) {
            say.briefly("The slice of this plate is still being read");
            return;
        }
        final MeshModel checked = model;
        final Slicer.Config recipe = config.copy();
        final ProfileCatalog.Profile from = profile;
        final int asked = changes, free = freePlates();
        modelWork("checking it", "The model could not be checked", () -> PreparationValidator.validate(checked, recipe, from, ProfileCatalog.loadInitial(getAssets()), free), report -> {
            // The recipe can still be changed while the model is looked at.
            if (asked == changes) reviewBeforeSlicing(report);
            else startSlice();
        });
    }

    private void reviewBeforeSlicing(PreparationValidator.Report preflight) {
        final int plate = activePlateIndex, asked = changes;
        // The phone may ask about notifications in between, and what was reviewed is this plate as it is now.
        reviewBefore(preflight, () -> requestNotificationPermissionIfNeeded(() -> { if (plate == activePlateIndex && asked == changes) beginSlice(); else startSlice(); }));
    }

    /** What is wrong stops a slice, a warning is asked about each time, and what is only good to know is said once. */
    private void reviewBefore(PreparationValidator.Report preflight, Runnable slice) {
        if (!preflight.isReady()) {
            AlertDialog.Builder stop = new Sheet(this, look)
                    .setTitle("This cannot be sliced yet")
                    .setMessage(preflight.message())
                    .setNegativeButton("Done", null);
            offerWays(stop, preflight.way, preflight.room);
            follow(stop.show(), OpenForms.About.MODEL, OpenForms.About.RECIPE);
            return;
        }
        // What is the same for every model of this recipe is said once. That files are not for printing is said again on the result and at every export.
        boolean unread = rememberNotes(preflight), warned = !preflight.warnings.isEmpty();
        if (!warned && !unread) {
            slice.run();
            return;
        }
        AlertDialog.Builder first = new Sheet(this, look)
                .setTitle(warned ? "Look at this first" : "Good to know")
                .setMessage(preflight.message())
                .setNegativeButton("Cancel", null)
                .setPositiveButton(warned ? "Slice anyway" : "Slice", (dialog, which) -> slice.run());
        if (preflight.way != PlateRoom.Way.NONE) first.setNeutralButton(wayWords(preflight.way, preflight.room), (dialog, which) -> takeWay(preflight.way, preflight.room));
        follow(first.show(), OpenForms.About.MODEL, OpenForms.About.RECIPE);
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
        // What a finished batch has of the other plates stays theirs.
        BatchSliceJobStore.Job batch = batchSliceJobStore == null ? null : batchSliceJobStore.load();
        if (batch != null && batch.state != BatchSliceJobStore.State.COMPLETED) forgetBatch();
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
            sliceCouldNotStart(jobId, error);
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
                        sliceJobStore.fail(jobId, "Slicing could not start: " + JobFailure.reason(error));
                        sliceCouldNotStart(jobId, error);
                    }
                });
            } catch (CancellationException cancelled) {
                // Cancel has already put the screen back.
            } catch (Exception | OutOfMemoryError error) {
                mainHandler.post(() -> sliceCouldNotStart(jobId, error));
            }
        });
    }

    private void sliceCouldNotStart(String jobId, Throwable error) {
        if (!jobId.equals(activeSliceJobId) || isFinishing()) return;
        activeSliceRequest = null;
        activeSliceJobId = null;
        slicing = false;
        dismissSliceProgressLoader();
        status.setText(ready());
        refreshActions();
        say.stays("Slicing could not start: " + (error instanceof OutOfMemoryError ? MeshModel.tooLarge(0) : JobFailure.reason(error)));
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
            status.setText(ready() + "  ·  stopped");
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
            say.stays("Slicing could not be stopped: " + JobFailure.reason(error));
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
        String[] time = PrintPlanEstimate.formatTime(slice).split("  ·  ", 2);
        String[] where = ViewWords.layer(slice, selected).split("  ·  ", 2);
        Facts facts = new Facts(this, look).first(where[0], (where.length > 1 ? where[1] + "  ·  " : "") + layer.segments.size() + " lines");
        addWarnings(facts);
        facts.group("Whole print")
                .add("Time", time.length > 1 ? time[0] + ", " + time[1] : time[0])
                .add("Filament", String.format(Locale.US, "%.1f m", slice.filamentMm / 1000f))
                .add("Way without printing", slice.travelMm < 0f ? "Not known" : String.format(Locale.US, "%.1f m", slice.travelMm / 1000f));
        if (!slice.engineVerified) facts.note("The engine that made this is not approved for printing.");
        follow(new Sheet(this, look)
                .setTitle("About this layer")
                .setView(facts.scrolling())
                .setNegativeButton("Close", null)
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
        String[] time = estimate.time.split("  ·  ", 2);
        Facts facts = new Facts(this, look).first(time[0], time.length > 1 ? Character.toUpperCase(time[1].charAt(0)) + time[1].substring(1) : null);
        if (addWarnings(facts)) facts.group("Whole print");
        facts.add(estimate.filamentScope, String.format(Locale.US, "%.1f m, about %.0f g of %s", estimate.reportedFilamentMm / 1000f, estimate.approximateReportedFilamentGrams, config.filament))
                .add("Supports", estimate.supportMaterial)
                .add("Start and cleaning", estimate.primePurgeCleaning)
                .group("Recipe")
                .add("Nozzle", String.format(Locale.US, "%.0f °C, first layer %.0f °C", config.nozzleTemperature, config.firstLayerNozzleTemperature))
                .add("Plate", String.format(Locale.US, "%.0f °C, first layer %.0f °C", config.bedTemperature, config.firstLayerBedTemperature))
                .add("Layers", String.format(Locale.US, "%s mm, %.0f%% infill, %d walls", FieldValues.text(config.layerHeight, 3), config.infill * 100f, config.perimeters));
        if (!canPrint(slice)) facts.group(PrintMark.RESULT).say("This is a plan to look at. The file is not approved for printing.");
        addEngineLimits(facts);
        follow(new Sheet(this, look)
                .setTitle("Print plan")
                .setView(facts.scrolling())
                .setNeutralButton("Turn the model", (dialog, which) -> showPrepare())
                .setNegativeButton("Close", null)
                .show(), OpenForms.About.SLICE);
    }

    /** The places of this model that do not come out as they are, one line for each warning that is counted under the 3D view. */
    private boolean addWarnings(Facts facts) {
        List<String> notes = Slicer.notes(slice);
        if (!notes.isEmpty()) facts.group(notes.size() == 1 ? "1 warning" : notes.size() + " warnings");
        for (String note : notes) facts.say(note);
        return !notes.isEmpty();
    }

    /** The recipe settings that the engine which made the file does not follow. */
    private void addEngineLimits(Facts facts) {
        List<String> unused = Slicer.unusedSettings(config, slice);
        if (unused.isEmpty()) return;
        Fold list = new Fold(this, look, unused.size() == 1 ? "1 recipe setting is not followed" : unused.size() + " recipe settings are not followed", "Hide the settings");
        for (String setting : unused) {
            TextView line = look.words(setting, look.dim);
            line.setPadding(0, dp(Look.GAP), 0, 0);
            list.inside.addView(line);
        }
        facts.fold(list);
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

    private boolean batchPrintable(BatchSliceJobController.BatchResult batch) {
        if (batch == null || batch.plates.isEmpty()) return false;
        for (BatchSliceJobController.PlateResult plate : batch.plates) {
            PlateRecipes.Recipe recipe = recipeOf(plate.plate.index);
            if (!PrintMark.printable(recipe.config, plate.slice, recipe.profile != null && recipe.profile.verified)) return false;
        }
        return true;
    }

    /** Goes on at once with a file that may be printed; says what the other kind is before it is saved. */
    private void askIfNotPrintable(boolean printable, Runnable save) {
        if (printable) { save.run(); return; }
        follow(new Sheet(this, look)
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

    /** Why this slice may not leave for another app, or null. */
    private String shareBlock() {
        return BambuHandyHandoff.validationBlockReason(
                true, slice.engineVerified, profile != null && profile.verified,
                SupportEngineStatus.physicalPrintReady(config, slice));
    }

    private void sharePackage(boolean preferBambuHandy) {
        if (importing || model == null || slice == null) {
            say.briefly("Slice the model first");
            return;
        }
        String handoffBlock = shareBlock();
        if (handoffBlock != null) {
            new Sheet(this, look)
                    .setTitle(preferBambuHandy ? "Not ready for Bambu Handy" : "Not ready to share")
                    .setMessage(handoffBlock + "\n\nAlloy does not hand a file that is not approved for printing to another app. You can save it to look at; its name then says that it is not for printing.")
                    .setNegativeButton("Close", null)
                    .show();
            return;
        }
        final Slicer.Config recipe = config.copy();
        withPackage("Share  ·  checking the file…", "The file was not shared", artifact -> {
            try {
                GcodePackageValidator.validateForPhysicalPrint(artifact.sourceFile, recipe);
            } catch (IOException notPrinterReady) {
                android.util.Log.w("Alloy", "The package is not ready for a printer", notPrinterReady);
                throw new IOException("it did not pass the checks for printing. You can save it to look at, but not to print.");
            }
        }, artifact -> openShareTarget(ArtifactShareProvider.uriFor(getPackageName(), artifact.displayName), preferBambuHandy));
    }

    private void openShareTarget(Uri uri, boolean preferBambuHandy) {
        Intent targeted = BambuHandyHandoff.targetedShare(uri);
        if (preferBambuHandy && BambuHandyHandoff.canHandle(getPackageManager(), targeted)) {
            try {
                startActivity(targeted);
                say.stays("Bambu Handy is open. Check there that the file arrived: Alloy cannot see it.");
                return;
            } catch (ActivityNotFoundException disappeared) {
                // Handy may be removed or updated between the question and the launch.
                say.stays("Bambu Handy is no longer on this phone. Choose another app.");
            }
        } else if (preferBambuHandy) {
            say.stays("Bambu Handy does not take this file here. Choose another app.");
        }
        startActivity(BambuHandyHandoff.chooserShare(uri));
    }

    /** The plate as it stands, for any other program. */
    private void openModelExport() {
        if (model == null) {
            say.briefly("Add a model first");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/octet-stream");
        intent.putExtra(Intent.EXTRA_TITLE, FileNames.forSaving(model.displayName) + ".stl");
        startActivityForResult(intent, REQUEST_MODEL_EXPORT);
    }

    private void writeModelExport(Uri uri) {
        final MeshModel saved = model;
        if (saved == null) {
            nothingSaved(uri, "The model was not saved: there is none on this plate.");
            return;
        }
        saveTo(uri, () -> ModelWorkbench.toBinaryStl(saved), "Model saved as STL", "The model was not saved");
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
                nothingSaved(uri, "The picture could not be taken. Try again.");
                return;
            }
            saveTo(uri, () -> png, "Picture saved", "The picture was not saved", this::showPictureAgain);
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
            nothingSaved(uri, "Nothing was saved, because another file is still being written. Try again when that is done.");
            return;
        }
        if (model == null || slice == null) {
            nothingSaved(uri, "Nothing was saved, because this slice is no longer open. Slice again, then export.");
            return;
        }
        final boolean printable = canPrint(slice);
        exportingTo = uri;
        withPackage("Checking and saving the file…", "The file was not saved", artifact ->
                OtherApps.save(getContentResolver(), uri, output -> PackageFile.copy(artifact, output)), artifact ->
                say.briefly(printable ? "File saved" : PrintMark.SAVED));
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
        recipeForm(section, null);
    }

    /** What stands in the recipe form. While another material is chosen, a plate temperature may still be missing. */
    private interface Recipe { Slicer.Config typed(boolean choosing) throws Exception; }

    /** @param draft the recipe after another material was chosen in this form, which counts only once Apply is tapped; else null. */
    private void recipeForm(RecipeSection section, RecipeChange draft) {
        final ProfileCatalog.Profile profile = draft == null ? this.profile : draft.profile;
        final Slicer.Config config = draft == null ? this.config : draft.config;
        final String printerName = MaterialWords.printer(profile == null ? null : profile.name), materialName = profile == null ? "PLA Basic" : MaterialWords.name(profile.filamentName);
        LinearLayout fields = form();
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
        EditText threshold = field(FieldValues.text(config.supportAngle(), 3), "Support what hangs lower than (°)");
        Pick buildPlateTypes = choiceGroup(new String[][]{
                {"Cool Plate", "Cool Plate"},
                {"Textured Cool Plate", "Textured Cool Plate"},
                {"Engineering Plate", "Engineering Plate"},
                {"Textured PEI Plate", "Textured PEI Plate"},
                {"SuperTack Plate", "SuperTack Plate", "Cool Plate SuperTack", "Cool Plate (SuperTack)"},
                {"High Temp Plate", BuildPlate.DEFAULT, "High Temp Plate", "Smooth PEI Plate / High Temp Plate"}
        }, currentBuildPlate);
        final Map<String, String> plateHeats = new HashMap<>(config.nativeSettings);
        if (profile != null) plateHeat.addTo(profile, plateHeats);
        // Every plate wants a temperature of its own. Choosing another plate brings along what the recipe has for it, or asks.
        final boolean oneHeat = BuildPlate.onlyForTheDefault(plateHeats), heatIsMissing = BuildPlate.borrowed(config.nativeSettings);
        TextView plateNote = label(oneHeat ? "The recipe has a temperature for this plate only. Choose the plate that is on your printer." : "Check that this plate is on the printer.", Look.SMALL, look.dim);
        plateNote.setPadding(0, dp(6), 0, 0);
        plateNote.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        String plateWords = plateNote.getText().toString();
        if (BuildPlate.trouble(config.nativeSettings) != null) plateNote.setText(BuildPlate.trouble(config.nativeSettings));
        if (heatIsMissing) {
            // The value of another plate would read like an answer.
            bedTemperature.setText("");
            firstLayerBedTemperature.setText("");
        }
        Map<String, String[]> plateTemperatures = new HashMap<>();
        String[] displayedPlate = {buildPlateTypes.value()};
        buildPlateTypes.onChange(plate -> {
            plateTemperatures.put(displayedPlate[0], new String[]{bedTemperature.getText().toString(), firstLayerBedTemperature.getText().toString()});
            displayedPlate[0] = plate;
            String[] shown = plateTemperatures.getOrDefault(plate, new String[]{
                    BuildPlate.shown(plateHeats, plate, false, currentBuildPlate, config.bedTemperature),
                    BuildPlate.shown(plateHeats, plate, true, currentBuildPlate, config.firstLayerBedTemperature)});
            bedTemperature.setText(shown[0]);
            firstLayerBedTemperature.setText(shown[1]);
            plateNote.setText(shown[0].isEmpty() || shown[1].isEmpty() ? BuildPlate.ask(plate) : shown[0].equals("0") ? BuildPlate.notFor(plate) : plate.equals(currentBuildPlate) ? plateWords : "Check that this plate is on the printer.");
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
        Disc ironing = look.toggle("Iron the top", !"no ironing".equals(EngineChoices.used("ironing", config.nativeSettings.get("ironing"))));
        EditText ironingFlow = field(RecipeNumber.IRONING_FLOW.shown(config.nativeSettings), "Ironing flow (%)");
        EditText bridgeSpeed = field(RecipeNumber.BRIDGE_SPEED.shown(config.nativeSettings), "Bridge speed (mm/s)");
        EditText defaultAcceleration = field(RecipeNumber.DEFAULT_ACCELERATION.shown(config.nativeSettings), "Acceleration (mm/s²)");
        Disc supports = look.toggle("Hold up what hangs over", config.supports);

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
        EditText treeAngle = field(RecipeNumber.TREE_ANGLE.shown(config.nativeSettings), "Branch angle (°)");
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
        EditText treeDiameterAngle = field(RecipeNumber.TREE_THICKENING.shown(config.nativeSettings), "Branches widen by (°)");
        EditText treeWallCount = field(RecipeNumber.TREE_WALLS.shown(config.nativeSettings), "Branch walls, 0 to 4, or -1 to let Alloy choose", true);
        // What most prints need stands open; the rest is one tap away. Settings that the engine of this version does not follow are not
        // offered: the recipe keeps them as they are.
        final boolean all = BuildConfig.NATIVE_ENGINE_ENABLED;
        final TextView quality = sectionLabel("Quality"), material = sectionLabel("Material"), supportsHead = sectionLabel("Supports");
        quality.setPadding(0, dp(Look.GAP), 0, 0);
        fields.addView(quality);
        addFields(fields, 80, layer, infill, perimeters);
        fields.addView(material);
        final AlertDialog[] shownForm = new AlertDialog[1];
        final Recipe[] typed = new Recipe[1];
        // What is typed here goes along to the other material, and nothing counts before Apply.
        LinearLayout change = look.opens(materialName, "For the " + printerName, v -> {
            final Slicer.Config now;
            try { now = typed[0].typed(true); }
            catch (FormMistake mistake) { mistake.show(); return; }
            catch (Exception error) { say.stays("The recipe could not be read: " + JobFailure.reason(error)); return; }
            chooseMaterial(profile, now, next -> {
                shownForm[0].dismiss();
                recipeForm(RecipeSection.MATERIAL, next);
            });
        });
        change.setBackground(look.tappable(look.control, Look.CONTROL));
        fields.addView(change, below(Look.GAP));
        addPick(fields, "Build plate", buildPlateTypes);
        fields.addView(plateNote);
        addFields(fields, 130, nozzleTemperature, bedTemperature);
        fields.addView(supportsHead);
        fields.addView(supports, new LinearLayout.LayoutParams(-1, -2));
        addField(fields, threshold);
        Fold more = new Fold(this, look, "All settings", "Fewer settings");
        fields.addView(more, below(Look.GROUP));
        LinearLayout rest = more.inside;
        rest.addView(sectionLabel("First layer"));
        addFields(rest, 130, firstLayer, initialLayerSpeed);
        addFields(rest, 130, firstLayerNozzleTemperature, firstLayerBedTemperature);
        rest.addView(sectionLabel("Surfaces"));
        addFields(rest, 130, topLayers, bottomLayers);
        if (all) {
            addPick(rest, "Pattern at the top", topSurfacePatterns);
            addPick(rest, "Pattern at the bottom", bottomSurfacePatterns);
            addPick(rest, "Seam", seamPositions);
            rest.addView(ironing, new LinearLayout.LayoutParams(-1, -2)); addField(rest, ironingFlow);
        }
        rest.addView(sectionLabel("Speed"));
        addFields(rest, 130, outerWallSpeed, innerWallSpeed);
        addFields(rest, 130, infillSpeed, travelSpeed);
        if (all) addFields(rest, 130, bridgeSpeed, defaultAcceleration);
        rest.addView(sectionLabel("Plastic and fan"));
        addFields(rest, 130, extrusionMultiplier, maxVolumetricSpeed);
        if (all) addFields(rest, 130, fanMin, fanMax); else addField(rest, fanMax);
        if (all) {
            rest.addView(sectionLabel("How supports are built"));
            addPick(rest, "Kind", supportStyles);
            addFields(rest, 130, supportTopLayers, supportBottomLayers);
            addField(rest, supportXyDistance);
            addFields(rest, 130, supportContactDistance, supportBottomContactDistance);
            addFields(rest, 130, supportSpacing, supportSpeed);
            addField(rest, supportInterfaceSpeed);
            addFields(rest, 130, treeAngle, treeDistance);
            addFields(rest, 130, treeDiameter, treeDiameterAngle);
            addField(rest, treeWallCount);
        }
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(fields);
        if (section != null) scroll.post(() -> scroll.scrollTo(0, (section == RecipeSection.MATERIAL ? material : section == RecipeSection.SUPPORTS ? supportsHead : quality).getTop()));
        final Slicer.Config opened = config.copy();
        final String plateShown = buildPlateTypes.value();
        final String topShown = topSurfacePatterns.value(), bottomShown = bottomSurfacePatterns.value();
        final String seamShown = seamPositions.value();
        final boolean ironingShown = ironing.isChecked();
        final Recipe read = choosing -> {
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
            String plate = buildPlateTypes.value();
            // A plate that was asked about and got no answer stays without one, and the check before slicing says so again.
            boolean unanswered = bedTemperature.getText().toString().trim().isEmpty() && firstLayerBedTemperature.getText().toString().trim().isEmpty()
                    && (heatIsMissing && plate.equals(plateShown) || choosing);
            // The box for the first layer is folded away, so one answer does for both.
            if (firstLayerBedTemperature.getText().toString().trim().isEmpty()) firstLayerBedTemperature.setText(bedTemperature.getText());
            if (!unanswered) {
                next.bedTemperature = typedNumber(bedTemperature, 0f, hottestBed);
                next.firstLayerBedTemperature = typedNumber(firstLayerBedTemperature, 0f, hottestBed);
            }
            if (!plate.equals(plateShown)) BuildPlate.change(next.nativeSettings, plateShown, opened.bedTemperature, opened.firstLayerBedTemperature, plate);
            if (!unanswered) {
                BuildPlate.keep(next.nativeSettings, plate, false, next.bedTemperature);
                BuildPlate.keep(next.nativeSettings, plate, true, next.firstLayerBedTemperature);
            }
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
            return next;
        };
        typed[0] = read;
        shownForm[0] = showForm(new Sheet(this, look).setTitle(ofThisPlate("Recipe"))
                .tip("About this recipe", (profile == null ? "The built-in recipe is for an A1 mini with a 0.4 mm nozzle and PLA." : "It is for this plate. Every plate has one of its own.\n\nIt starts from the profile of the " + printerName + " for " + materialName + ". Another material brings its own temperatures and speeds.")
                        + (all ? "\n\nTree supports are made by this engine's own method, not by Bambu Studio's."
                        : "\n\nThis version slices on the phone with a simple engine. Supports are straight lines under simple overhangs. Surface patterns, the seam, ironing, bridge speed, acceleration and the lowest fan speed are not offered, because it does not follow them. If your profile sets them, they stay in it, and the print plan lists them after slicing.")
                        + (profile == null || !profile.verified ? "\n\nThis recipe is for planning. It is not approved for printing yet." : ""))
                .setView(scroll).setNegativeButton("Cancel", null),
                "Apply", "The recipe could not be applied", () -> {
            Slicer.Config next = read.typed(false);
            // The same material chosen again is the same profile, read a second time.
            final boolean otherProfile = profile != null && (this.profile == null || !profile.id.equals(this.profile.id));
            if (!otherProfile && SliceRestore.sameConfig(next, this.config)) return;
            if (otherProfile) rememberProfile(profile);
            projectStore.saveRecipe(next);
            plateHeat.keep(profile, next.nativeSettings);
            recipeIsNewest = true;
            copyConfig(next, this.config);
            this.profile = profile;
            keepRecipe();
            discardResults(OpenForms.About.RECIPE);
            updateRecipeMarkers();
            if (otherProfile) status.setText(standing() + "  ·  " + profilePrinterLabel() + ", " + profileMaterialLabel());
            details.setText(String.format(Locale.US, "%s mm layers  ·  %.0f%% infill  ·  %d walls  ·  supports %s", FieldValues.text(next.layerHeight, 3), next.infill * 100, next.perimeters, next.supports ? "on" : "off"));
            refreshActions();
            openFinishedSlice(false, false);
        }, draft != null, OpenForms.About.RECIPE);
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
            LinearLayout page = pageOver(dialog, "What fits the " + profilePrinterLabel());
            new WhatFits(this, look, page, this::openCapabilitySource).add(printer, printerSize(printer), false);
            setDialogPage(dialog, page);
        } catch (IOException error) {
            say.stays("The list of materials cannot be opened: " + JobFailure.reason(error));
        }
    }

    /** The room Alloy slices for, which can be a little lower than what the maker prints on the box. */
    private String printerSize(PrinterCapabilityCatalog.Printer printer) throws IOException {
        for (ProfileCatalog.Profile each : ProfileCatalog.loadInitial(getAssets())) if (each.printerId.equals("bambu." + printer.id)) return each.buildVolumeLabel();
        return printer.buildVolume;
    }

    private void openCapabilitySource(String sourceUrl) {
        try {
            Uri uri = Uri.parse(sourceUrl);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                    || !(uri.getHost().equalsIgnoreCase("bambulab.com")
                    || uri.getHost().toLowerCase(Locale.US).endsWith(".bambulab.com")))
                throw new IllegalArgumentException("the address is not one of Bambu Lab's");
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (Exception error) {
            say.stays("The page could not be opened: " + JobFailure.reason(error));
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
        final boolean printers = differentPrinters(entries);
        for (PlateStore.Plate plate : entries) {
            int files = plate.uris.size();
            PlateRecipes.Recipe recipe = recipeNow(plate.index);
            String beside = files == 0 || recipe.profile == null ? null : (files > 1 ? files + " models  ·  " : "") + (printers ? recipe.printer() + "  ·  " : "") + MaterialWords.name(recipe.profile.filamentName);
            if (plate.index == activePlateIndex) menu.now(plate.summary(), beside, () -> switchPlate(plate.index));
            else menu.add(plate.summary(), beside, look.ink, () -> switchPlate(plate.index));
        }
        final int models = populatedPlateCount(entries);
        boolean full = entries.size() >= PlateStore.MAX_PLATES, filled = models > 0;
        ArrayList<Integer> missing = missingInBatch();
        if (batchRestoring) filled = false;
        String only = missing.isEmpty() || missing.size() == models ? null : "Only " + BatchReview.plates(missing).toLowerCase(Locale.US) + (missing.size() == 1 ? " has" : " have") + " to be sliced";
        menu.group("Change")
                .add("New plate", full ? "A project holds up to " + PlateStore.MAX_PLATES : null, look.ink, full ? null : this::createPlate)
                .add("Slice all plates", filled ? only : batchRestoring ? "What is sliced is still being read" : "All plates are empty", look.ink, filled ? this::beginBatchSlice : null);
        if (models > 1 && batchRestoring) menu.add("Export all plates", "What is sliced is still being read", look.ink, null);
        else if (models > 1 && missing.isEmpty()) menu.add("Export all plates", this::exportBatchArchive);
        for (DeletedPlate gone : deletedPlates)
            menu.add("Bring back plate " + (gone.plate.index + 1), full ? "A project holds up to " + PlateStore.MAX_PLATES : gone.plate.summary(), look.ink, full ? null : () -> bringBackPlate(gone));
        menu.add(entries.size() > 1 ? "Delete this plate" : "Clear this plate", entries.size() > 1 ? "You can bring it back here for now" : "Undo brings it back",
                look.bad, entries.size() > 1 ? this::deletePlate : this::clearPlate);
        follow(menu.show(), OpenForms.About.MODEL);
    }

    /** Whether the plates with a model are for more than one printer, so that each has to say which. */
    private boolean differentPrinters(List<PlateStore.Plate> plates) {
        java.util.HashSet<String> printers = new java.util.HashSet<>();
        for (PlateStore.Plate plate : plates) if (!plate.uris.isEmpty()) printers.add(recipeNow(plate.index).printer());
        return printers.size() > 1;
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
        DeletedPlate deleted = new DeletedPlate(plateStore.plateAt(gone), stepsOf(gone), recipeInUse());
        boolean empty = !PreviousProject.isWork(deleted.plate, modelHistoryStore) && deleted.plate.uris.isEmpty();
        // Its files have to stay while the next plate opens.
        deletedPlates.add(deleted);
        switchPlate(next);
        if (empty || activePlateIndex != next) deletedPlates.remove(deleted);
        if (activePlateIndex != next) return;
        leavingPlate = plateChange.underWay() ? deleted : null;
        forgetPlate(gone);
        say.briefly("Plate " + (gone + 1) + " deleted");
    }

    /** To its own place where that is free, else to the first one that is. */
    private void bringBackPlate(DeletedPlate deleted) {
        if (editsWait()) return;
        java.util.HashSet<Integer> taken = new java.util.HashSet<>();
        for (PlateStore.Plate plate : plateStore.plates()) taken.add(plate.index);
        int place = deleted.plate.index;
        for (int index = 0; taken.contains(place) && index < PlateStore.MAX_PLATES; index++) if (!taken.contains(index)) place = index;
        if (taken.contains(place)) return;
        plateStore.save(deleted.plate.at(place));
        bringBackRest(deleted, place);
        switchPlate(place);
    }

    private void bringBackRest(DeletedPlate deleted, int place) {
        plateStore.saveRecipe(place, deleted.recipe);
        if (deleted.steps != null) {
            ArrayList<ModelHistoryStore.Timeline> steps = modelHistoryStore.exportTimelines();
            steps.removeIf(each -> each.plateIndex == place);
            steps.add(deleted.steps.at(place));
            modelHistoryStore.importTimelines(steps);
        }
        deletedPlates.remove(deleted);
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
        final PlateRecipes recipes = recipesOfPlates();
        batchSlicing = true;
        activeBatchSliceJobId = jobId;
        status.setText("Checking the plates…");
        refreshActions();
        activeBatchSnapshot = importExecutor.submit(() -> {
            try {
                PreparationValidator.Report review = BatchReview.check(plates, recipes,
                        plate -> BatchSliceJobController.loadPlate(getContentResolver(), getFilesDir(), plate, recipes.config(plate.index)), ProfileCatalog.loadInitial(getAssets()));
                mainHandler.post(() -> {
                    if (!jobId.equals(activeBatchSliceJobId) || isFinishing()) return;
                    stopBatchPreparation(standing());
                    reviewBefore(review, () -> saveBatchRequest(plates, recipes));
                });
            } catch (CancellationException cancelled) {
                // Cancel has already put the screen back.
            } catch (Exception | OutOfMemoryError error) {
                String reason = error instanceof OutOfMemoryError ? MeshModel.tooLarge(0) : JobFailure.reason(error);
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
    private void saveBatchRequest(ArrayList<PlateStore.Plate> plates, PlateRecipes recipes) {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) return;
        discardResults();
        final String earlier = lastBatch == null ? null : lastBatchJobId;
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
                BatchSliceRequestStore.write(getFilesDir(), getContentResolver(), jobId, plates, recipes, displayName);
                // Only what has changed since is sliced.
                if (earlier != null) BatchSliceResultStore.takeOver(getFilesDir(), earlier, jobId);
                batchSliceJobStore.clear();
                if (!batchSliceJobStore.begin(jobId, displayName, populated)) return;
                mainHandler.post(() -> {
                    if (!jobId.equals(activeBatchSliceJobId) || isFinishing()) return;
                    activeBatchSnapshot = null;
                    try {
                        BatchSliceJobService.start(this, jobId);
                    } catch (Exception error) {
                        batchSliceJobStore.fail(jobId, "The plates could not be sliced: " + JobFailure.reason(error));
                        activeBatchSliceJobId = null;
                        batchSlicing = false;
                        status.setText(model == null ? "Add a model to begin" : "Prepare  ·  the plates could not be sliced");
                        refreshActions();
                        say.stays("The plates could not be sliced: " + JobFailure.reason(error));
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
                    say.stays("The plates could not be sliced: " + JobFailure.reason(error));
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
                say.stays("It could not be stopped: " + JobFailure.reason(error));
            }
            return;
        }
        if (activeBatchSnapshot != null) activeBatchSnapshot.cancel(true);
        if (jobId != null && batchSliceJobStore != null) batchSliceJobStore.cancel(jobId, "Stopped");
        activeBatchSnapshot = null;
        activeBatchSliceJobId = null;
        batchSlicing = false;
        status.setText(standing());
        refreshActions();
        openFinishedSlice(true, false);
    }

    private void showBatchSummary(BatchSliceJobController.BatchResult result) {
        if (result == null || result.plates.isEmpty()) return;
        Facts facts = new Facts(this, look);
        if (!batchPrintable(result)) facts.say("These files are not for printing.");
        final boolean printers = differentPrinters(slicedPlates(result));
        for (BatchSliceJobController.PlateResult plate : result.plates)
            facts.add(plate.plate.name, plate.layers + " layers  ·  " + String.format(Locale.US, "%.1f m", plate.slice.filamentMm / 1000f)
                    + (plate.slice.printTimeSeconds >= 0f ? "  ·  " + formatDuration(plate.slice.printTimeSeconds) : "") + "\n" + PlateRecipes.words(recipeNow(plate.plate.index), printers));
        follow(new Sheet(this, look)
                .setTitle("All plates are sliced")
                .setView(facts.scrolling())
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
        if (lastBatch == null) {
            say.briefly("Slice the plates first");
            return;
        }
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            sayWait();
            return;
        }
        if (batchRestoring) {
            say.briefly("What is sliced is still being read");
            return;
        }
        final BatchSliceJobController.BatchResult batch = wholeBatch();
        if (batch == null) {
            ArrayList<Integer> missing = missingInBatch();
            boolean one = missing.size() == 1;
            follow(new Sheet(this, look).setTitle("Not all plates are sliced")
                    .setMessage(missing.isEmpty() ? "All plates are empty." : BatchReview.plates(missing) + (one ? " is" : " are") + " not sliced the way " + (one ? "it is" : "they are") + " now. Slices that still fit are kept.")
                    .setNegativeButton("Cancel", null)
                    .setPositiveButton("Slice what is missing", (dialog, which) -> beginBatchSlice()).show(), OpenForms.About.MODEL, OpenForms.About.RECIPE);
            return;
        }
        boolean printable = batchPrintable(batch);
        askIfNotPrintable(printable, () -> {
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType(BatchArtifactArchive.MIME_TYPE);
            intent.putExtra(Intent.EXTRA_TITLE, PrintMark.fileName(FileNames.forProject(slicedPlates(batch)), ".alloy-batch.zip", printable));
            startActivityForResult(intent, REQUEST_BATCH_EXPORT);
        });
    }

    private void writeBatchArchive(Uri destination) {
        if (destination == null) return;
        final BatchSliceJobController.BatchResult batch = wholeBatch();
        if (batchTransferring || batch == null) {
            nothingSaved(destination, batchTransferring ? "Nothing was saved, because another file is still being written. Try again when that is done."
                    : "Nothing was saved, because the plates have changed since. Slice all plates again, then export.");
            return;
        }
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
                    say.briefly(batchPrintable(batch) ? "All plates saved" : PrintMark.SAVED);
                });
            } catch (Exception | OutOfMemoryError error) {
                mainHandler.post(() -> {
                    if (transferId != activeBatchTransferId || isFinishing()) return;
                    batchTransferring = false;
                    activeBatchTransfer = null;
                    transferTo = null;
                    status.setText(standing());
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
            say.stays("There is no new plate: " + JobFailure.reason(error));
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
        keepRecipe();
        activePlateIndex = index;
        plateStore.setActiveIndex(index);
        takeRecipeOfPlate();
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
        stepDone = null;
        PlateStore.Plate kept = plateChange.goBack();
        if (kept == null) return false;
        backTo(kept);
        status.setText(model == null ? currentPlateLabel() + "  ·  Add a model to begin" : standing());
        refreshActions();
        openFinishedSlice(false, false);
        return true;
    }

    /** The plate before this one is the open one again, with its recipe. Where it was being deleted it stays, and so do its steps. */
    private void backTo(PlateStore.Plate kept) {
        stepsTaken(0);
        activePlateIndex = kept.index;
        if (leavingPlate != null && leavingPlate.plate.index == kept.index) bringBackRest(leavingPlate, kept.index);
        leavingPlate = null;
        takeRecipeOfPlate();
        updatePlateMarker();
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
                modelTiltXDegrees, modelTiltYDegrees, selectedPart, new ArrayList<>(partTransforms), piecesApart,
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
                new ArrayList<>(partTransforms), piecesApart, geometryRepairEnabled, packingWidth);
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
        for (DeletedPlate deleted : deletedPlates) {
            if (history == null) history = new ArrayList<>();
            history.add(deleted.plate);
            if (deleted.steps != null) for (ModelHistoryStore.HistoryEntry step : deleted.steps.entries) { history.add(step.plate); history.addAll(step.made); }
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
            say.stays("This step cannot be undone later: " + JobFailure.reason(error));
        }
    }

    private void finishModelMutation(String label) {
        if (modelHistoryStore == null || plateStore == null || plateChange.underWay()) return;
        try {
            saveCurrentPlate();
            modelHistoryStore.append(activePlateIndex, currentPlateSnapshot(), label);
            recipeIsNewest = false;
            pruneModelCache();
            updateHistoryActions();
        } catch (RuntimeException error) {
            say.stays("The change is made, but it cannot be undone: " + JobFailure.reason(error));
        }
    }

    private void updateHistoryActions() {
        refreshActions();
    }

    private void undoModel() {
        if (!canMutateModel()) return;
        PlateStore.Plate target;
        String done = stepName();
        try { target = modelHistoryStore.undo(activePlateIndex); }
        catch (RuntimeException error) {
            say.stays("This step cannot be undone: " + JobFailure.reason(error));
            return;
        }
        if (target == null) {
            say.briefly("Nothing to undo");
            return;
        }
        // The recipe has no steps of its own, so a person who just changed it has to hear that this was not it.
        stepDone = "Undone: " + done + (recipeIsNewest ? "\n\nSteps are changes to the model. The recipe stays as it is; change it back in the recipe." : "");
        recipeIsNewest = false;
        restoreHistorySnapshot(target, "Undo", -1);
    }

    private void redoModel() {
        if (!canMutateModel()) return;
        if (!roomForPlatesOf(modelHistoryStore.current(activePlateIndex) + 1)) return;
        PlateStore.Plate target;
        try { target = modelHistoryStore.redo(activePlateIndex); }
        catch (RuntimeException error) {
            say.stays("This step cannot be done again: " + JobFailure.reason(error));
            return;
        }
        if (target == null) {
            say.briefly("Nothing to redo");
            return;
        }
        stepDone = "Done again: " + stepName();
        restoreHistorySnapshot(target, "Redo", 1);
    }

    /** What Undo or Redo did, to be said once the model is back. */
    private String stepDone;
    /** How far back or forth the history went, until the model of that step is there. An app that is closed before that goes on from here. */
    private int stepsTaken;
    /** Whether the recipe was changed after the last step of the model. */
    private boolean recipeIsNewest;

    private void stepsTaken(int steps) {
        if (steps == stepsTaken) return;
        stepsTaken = steps;
        getPreferences(MODE_PRIVATE).edit().putInt(STEPS_TAKEN, steps).apply();
    }

    private String stepName() {
        ArrayList<String> labels = modelHistoryStore.labels(activePlateIndex);
        int now = modelHistoryStore.current(activePlateIndex);
        return now < 0 || now >= labels.size() ? "the last step" : labels.get(now);
    }

    /** Whether the plates that the steps up to this one made can come back; says so where they cannot. */
    private boolean roomForPlatesOf(int step) {
        int missing = 0;
        for (int each = modelHistoryStore.current(activePlateIndex) + 1; each <= step; each++)
            for (PlateStore.Plate plate : modelHistoryStore.made(activePlateIndex, each)) if (!isThere(plate)) missing++;
        int now = plateStore.plates().size(), tooMany = missing - (PlateStore.MAX_PLATES - now);
        if (tooMany <= 0) return true;
        say.stays("This step needs " + (missing == 1 ? "another plate" : missing + " more plates") + ". A project holds up to " + PlateStore.MAX_PLATES + " plates, and this one has " + now
                + ". Delete " + (tooMany == 1 ? "a plate" : tooMany + " plates") + " first.");
        return false;
    }

    /** Whether the plate that a step made is still in the project, whatever was done to it since. Another one may have its number by now. */
    private boolean isThere(PlateStore.Plate made) {
        PlateStore.Plate now = plateStore.plateAt(made.index);
        if (made.index == activePlateIndex || now.uris.isEmpty()) return false;
        for (PlateStore.Plate step : modelHistoryStore.steps(made.index)) if (step.uris.contains(made.uris.get(0))) return true;
        return now.uris.contains(made.uris.get(0));
    }

    /** A step that made plates takes them along: Undo takes those away again that nobody has changed, and Redo brings them back. */
    private void otherPlatesFollow() {
        int now = modelHistoryStore.current(activePlateIndex), from = now - stepsTaken;
        boolean back = stepsTaken < 0;
        stepsTaken(0);
        ArrayList<Integer> changed = new ArrayList<>();
        for (int step = back ? from : from + 1; back ? step > now : step <= now; step += back ? -1 : 1) {
            ArrayList<PlateStore.Plate> made = modelHistoryStore.made(activePlateIndex, step), next = new ArrayList<>();
            for (PlateStore.Plate plate : made) {
                if (!back) { next.add(isThere(plate) ? plate : bringBackMade(plate, modelHistoryStore.labels(activePlateIndex).get(step))); continue; }
                // A plate that stays still belongs to the step: Redo finds it there, or brings it back, and the next Undo asks again.
                next.add(plate);
                if (!isThere(plate)) continue;
                if (plate.standsLike(plateStore.plateAt(plate.index)) && hasItsRecipe(plate)) forgetPlate(plate.index);
                else changed.add(plate.index);
            }
            if (!made.isEmpty()) modelHistoryStore.setMade(activePlateIndex, step, next);
        }
        if (changed.isEmpty()) return;
        stepDone = null;
        sayStillThere(changed);
    }

    /** Whether a plate has the recipe that the step gave it, or the one of this plate, which both may have got since. */
    private boolean hasItsRecipe(PlateStore.Plate made) {
        PlateRecipes.Recipe now = recipeOf(made.index);
        return made.madeWith != null && made.madeWith.equals(printOf(now)) || now.same(recipeInUse());
    }

    private void sayStillThere(List<Integer> changed) {
        ArrayList<Integer> numbers = new ArrayList<>();
        for (int plate : changed) numbers.add(plate + 1);
        final boolean one = numbers.size() == 1;
        final String which = BatchReview.plates(numbers);
        follow(new Sheet(this, look).setTitle(which + (one ? " is" : " are") + " still there").danger(AlertDialog.BUTTON_POSITIVE)
                .setMessage("You changed " + (one ? "it" : "them") + " since, so the step back left " + (one ? "it" : "them") + " alone. The parts that were put there are on this plate again.")
                .setNegativeButton("Keep " + (one ? "it" : "them"), null)
                .setPositiveButton("Delete " + which.toLowerCase(Locale.US), (dialog, pressed) -> deleteOthers(changed)).show(), OpenForms.About.MODEL);
    }

    private PlateStore.Plate bringBackMade(PlateStore.Plate plate, String step) {
        java.util.HashSet<Integer> taken = new java.util.HashSet<>();
        for (PlateStore.Plate each : plateStore.plates()) taken.add(each.index);
        int place = plate.index;
        for (int index = 0; taken.contains(place) && index < PlateStore.MAX_PLATES; index++) if (!taken.contains(index)) place = index;
        return putPlate(plate.at(place), step);
    }

    /** They can come back from the menu of the plates, like any other. */
    private void deleteOthers(List<Integer> plates) {
        if (editsWait()) return;
        for (int plate : plates) {
            if (plate == activePlateIndex || plateStore.plateAt(plate).uris.isEmpty()) continue;
            deletedPlates.add(new DeletedPlate(plateStore.plateAt(plate), stepsOf(plate), recipeOf(plate)));
            forgetPlate(plate);
        }
        refreshActions();
    }

    private ModelHistoryStore.Timeline stepsOf(int plate) {
        for (ModelHistoryStore.Timeline each : modelHistoryStore.exportTimelines()) if (each.plateIndex == plate) return each;
        return null;
    }

    /** Takes a plate that is not open out of the project. */
    private void forgetPlate(int plate) {
        plateStore.remove(plate);
        modelHistoryStore.clearDocument(plate);
        openForms.changedElsewhere(plate, OpenForms.About.RECIPE, OpenForms.About.FILE);
        if (profileImporting && profileImportPlate == plate) cancelProfileImport();
    }

    private void sayStep() {
        String done = stepDone;
        stepDone = null;
        if (done == null) return;
        if (done.indexOf('\n') < 0) say.briefly(done);
        else say.stays(done);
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
        stepsTaken(step);
        if (target.uris.isEmpty()) {
            clearLoadedModelForPlate();
            plateStore.save(target);
            modelHistoryStore.ensureCurrent(activePlateIndex, target, action + " state");
            status.setText(action + "  ·  the plate is empty");
            otherPlatesFollow();
            pruneModelCache();
            sayStep();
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
            if (index == now) steps.now(labels.get(index), null, () -> { });
            else steps.add(labels.get(index), index > now ? "Undone" : null, index > now ? look.dim : look.ink, () -> goToStep(step));
        }
        if (labels.size() < 2) steps.note("Every step on this plate is listed here. Tap one to go back to it.");
        follow(steps.show(), OpenForms.About.MODEL);
    }

    private void goToStep(int step) {
        if (!canMutateModel()) return;
        int from = modelHistoryStore.current(activePlateIndex);
        if (!roomForPlatesOf(step)) return;
        PlateStore.Plate target;
        try { target = modelHistoryStore.goTo(activePlateIndex, step); }
        catch (RuntimeException error) {
            say.stays("This step cannot be opened: " + JobFailure.reason(error));
            return;
        }
        if (target != null) restoreHistorySnapshot(target, "History", step - from);
    }

    /** The model of this plate is gone, and with it every result that was made with it. */
    private void clearLoadedModelForPlate() {
        if (batchSliceJobs != null) batchSliceJobs.cancel();
        discardResults(OpenForms.About.MODEL);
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

    private void showEmptyHint() {
        if (emptyHint == null) return;
        boolean room = workspace.getHeight() >= dp(380 * Math.max(1f, getResources().getConfiguration().fontScale)) && workspace.getWidth() >= dp(300);
        int shown = plateIsEmpty && model == null && underWay() == null && room ? View.VISIBLE : View.GONE;
        if (emptyHint.getVisibility() != shown) emptyHint.setVisibility(shown);
    }

    private void sayPlateIsEmpty() {
        plateIsEmpty = true;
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
            nothingSaved(destination, "Nothing was saved, because another file is still being written. Save the project again when that is done.");
            return;
        }
        saveCurrentPlate();
        final ArrayList<PlateStore.Plate> plates = plateStore.plates();
        final PlateRecipes recipes = recipesOfPlates();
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
        status.setText("Saving the project…");
        refreshActions();
        activeProjectTransfer = importExecutor.submit(() -> {
            // Built on the phone first: a save that fails halfway leaves the file that was there as it was.
            java.io.File built = null;
            try {
                byte[] thumbnail = viewport == null ? null : viewport.thumbnailPng(512);
                built = java.io.File.createTempFile("project", ".alloy.zip", getCacheDir());
                int droppedSteps;
                try (java.io.OutputStream output = new java.io.BufferedOutputStream(new java.io.FileOutputStream(built))) {
                    droppedSteps = ProjectArchive.write(output, active, plates, recipes,
                            uri -> OtherApps.open(getContentResolver(), uri), inventoryStore.snapshot(), thumbnail,
                            modelHistory);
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
                    status.setText("Project saved");
                    refreshActions();
                    if (leftBehind == 0) say.briefly("Project saved");
                    else say.stays("The project is saved, without its " + leftBehind + " oldest undo steps: they did not fit.");
                });
            } catch (Exception | OutOfMemoryError error) {
                mainHandler.post(() -> {
                    if (transferId != activeProjectTransferId || isFinishing()) return;
                    projectTransferring = false;
                    activeProjectTransfer = null;
                    transferTo = null;
                    status.setText(standing());
                    refreshActions();
                    nothingSaved(destination, "The project was not saved: " + JobFailure.reason(error));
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
        status.setText(standing());
        refreshActions();
    }

    private InputStream openArchive(Uri source) throws IOException {
        try {
            return OtherApps.open(getContentResolver(), source);
        } catch (SecurityException error) {
            throw new IOException("Alloy may no longer read this file. Choose it again with Open a project, in the menu.", error);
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
        status.setText("Opening the project…");
        refreshActions();
        activeProjectTransfer = importExecutor.submit(() -> {
            try (InputStream input = openArchive(source)) {
                if (input == null) throw new IllegalArgumentException(JobFailure.GONE);
                ProjectArchive.ImportedProject imported = ProjectArchive.read(input, getFilesDir());
                final String historyName = displayName(source);
                mainHandler.post(() -> {
                    if (transferId != activeProjectTransferId || isFinishing()) return;
                    projectTransferring = false;
                    activeProjectTransfer = null;
                    transferTo = null;
                    status.setText(standing());
                    refreshActions();
                    offerImportedProject(imported, historyName, source);
                });
            } catch (Exception | OutOfMemoryError error) {
                mainHandler.post(() -> {
                    if (transferId != activeProjectTransferId || isFinishing()) return;
                    projectTransferring = false;
                    activeProjectTransfer = null;
                    transferTo = null;
                    status.setText(standing());
                    refreshActions();
                    say.stays("The project could not be opened: " + JobFailure.reason(error));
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
        AlertDialog.Builder question = new Sheet(this, look)
                .setTitle("Open " + name + "?")
                .setMessage(work ? "It takes the place of all plates, the printer and recipe, and the undo steps that are open now. "
                        + "Bring back the previous project, in the menu, returns them." + keptProjectWarning()
                        : "This project was saved with a workshop inventory of its own.");
        final Disc inventory = look.toggle("Replace the inventory on this phone with the project's", !inventoryHasRecords());
        if (otherInventory) {
            // Counts someone made on this phone stay unless they ask; a phone without any has nothing to lose.
            LinearLayout page = new LinearLayout(this);
            page.setPadding(dp(Look.EDGE), dp(4), dp(Look.EDGE), 0);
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
            say.briefly(source == null ? "The previous project is back" : "Project opened");
        } catch (Exception | OutOfMemoryError error) {
            forgetOffer(imported);
            say.stays("The project could not be opened: " + JobFailure.reason(error));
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
            previousProject.keep(model == null ? currentPlateLabel() : model.displayName, plateStore, modelHistoryStore, recipesOfPlates(),
                    withInventory ? inventoryStore.snapshot() : null);
            return true;
        } catch (Exception error) {
            say.stays("Nothing was changed, because the open project could not be kept: " + JobFailure.reason(error));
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
            say.stays("The previous project could not be read: " + JobFailure.reason(error));
            return;
        }
        final boolean withInventory = previous.inventorySnapshot != null;
        new Sheet(this, look)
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
        PlateRecipes recipes = new PlateRecipes(null);
        for (PlateStore.Plate plate : imported.plates) {
            PlateRecipes.Recipe own = imported.recipes.of(plate.index);
            recipes.put(plate.index, new PlateRecipes.Recipe(own.config, ProfileCatalog.forProject(getAssets(), own.profile, own.config)));
        }
        rememberProfile(recipes.of(imported.activePlateIndex).profile);
        profile = recipes.of(imported.activePlateIndex).profile;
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
        forgetPlates();
        plateChange.arrived();
        showingRecoveryModel = false;
        projectStore.clearModel();
        if (modelHistoryStore != null) modelHistoryStore.clearAll();
        plateStore.clear();
        deletedPlates.clear();
        for (PlateStore.Plate plate : imported.plates) {
            plateStore.save(plate);
            plateStore.saveRecipe(plate.index, recipes.of(plate.index));
        }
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
            sayPlateIsEmpty();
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
        for (ThemeChoice choice : ThemeChoice.values()) {
            if (choice == ThemeChoice.of(this)) menu.now(choice.words, null, () -> { });
            else menu.add(choice.words, () -> {
                choice.keep(this);
                recreate();
            });
        }
        menu.show();
    }

    private void showProjectHistory() {
        if (printerBusy || importing || slicing || batchSlicing || projectTransferring || batchTransferring) {
            sayWait();
            return;
        }
        ArrayList<ProjectHistoryStore.Record> records = projectHistoryStore.records();
        Choices recent = new Choices(this, look, "Recent projects");
        if (records.isEmpty()) recent.note("Projects you save or open are listed here.");
        for (ProjectHistoryStore.Record record : records) {
            String[] words = record.summary().split("\n", 2);
            // One that was never saved to a file cannot be opened again.
            boolean saved = record.archiveUri.length() > 0;
            recent.add(words[0], (words.length > 1 ? words[1] : "") + (saved ? "" : "  ·  not saved to a file"), look.ink, !saved ? null : () -> {
                Uri archive = Uri.parse(record.archiveUri);
                rememberUriPermission(archive, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                readProjectArchive(archive);
            });
        }
        if (!records.isEmpty()) recent.group("List").add("Clear the list", null, look.bad, () -> {
            projectHistoryStore.clear();
            say.briefly("List cleared");
        });
        recent.show();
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
        new Sheet(this, look)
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
        forgetPlates();
        slicing = false;
        plateChange.arrived();
        showingRecoveryModel = false;
        if (modelHistoryStore != null) modelHistoryStore.clearAll();
        projectStore.clearModel();
        plateStore.clear();
        activePlateIndex = 0;
        plateStore.save(PlateStore.Plate.empty(activePlateIndex));
        keepRecipe();
        deletedPlates.clear();
        pruneModelCache();
        viewport.setModel(null);
        viewport.setResult(null);
        plateIsEmpty = true;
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

    /** What goes into a form, below each other. */
    private LinearLayout form() {
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(Look.EDGE), 0, dp(Look.EDGE), dp(Look.GAP));
        return page;
    }

    /** A box with its name above it, where it can still be read once the box is filled. */
    private void addField(LinearLayout page, EditText field) { page.addView(named(field), below(14)); }

    private LinearLayout named(EditText field) {
        LinearLayout both = new LinearLayout(this);
        both.setOrientation(LinearLayout.VERTICAL);
        TextView name = label(String.valueOf(field.getHint()), Look.SMALL, look.dim);
        name.setPadding(0, 0, 0, dp(6));
        field.setId(View.generateViewId());
        field.setHint(null);
        name.setLabelFor(field.getId());
        look.field(field);
        both.addView(name, new LinearLayout.LayoutParams(-1, -2));
        both.addView(field, new LinearLayout.LayoutParams(-1, -2));
        return both;
    }

    /** Boxes for numbers that belong together, side by side where each has this much room in dp. */
    private void addFields(LinearLayout page, int least, EditText... fields) {
        View[] named = new View[fields.length];
        for (int index = 0; index < fields.length; index++) named[index] = named(fields[index]);
        addBeside(page, least, 14, named);
    }

    /** As many beside each other as fit; the others go below, in the same columns. */
    private void addBeside(LinearLayout page, int least, int gap, View... views) {
        android.content.res.Configuration screen = getResources().getConfiguration();
        // The platform gives a window most of an upright screen and two thirds of one that lies on its side.
        float room = screen.screenWidthDp * (screen.screenWidthDp < screen.screenHeightDp ? 0.95f : 0.65f) - 32 - 2 * Look.EDGE;
        int columns = Math.max(1, Math.min(views.length == 4 ? 2 : views.length, (int) ((room + Look.GAP) / (least * screen.fontScale + Look.GAP))));
        for (int first = 0; first < views.length; first += columns) {
            LinearLayout row = new LinearLayout(this);
            row.setGravity(Gravity.BOTTOM);
            // A name of two lines pushes its box down; the boxes still stand on one line.
            row.setBaselineAligned(false);
            for (int index = first; index < first + columns; index++) {
                LinearLayout.LayoutParams place = new LinearLayout.LayoutParams(0, index < views.length ? -2 : 0, 1);
                if (index > first) place.leftMargin = dp(Look.GAP);
                row.addView(index < views.length ? views[index] : new View(this), place);
            }
            page.addView(row, below(first == 0 ? gap : least > 100 && gap > Look.GAP ? gap : Look.GAP));
        }
    }

    /** A few words below the boxes of a form, for what somebody has to know to fill it in. */
    private void addNote(LinearLayout page, String words) { page.addView(label(words, Look.SMALL, look.dim), below(Look.GAP)); }

    /** A button that removes something: words alone, in the colour for that. */
    private Button takesAway(String words, View.OnClickListener tapped) {
        Button button = look.button(words, tapped);
        look.dress(button, 0, look.bad);
        return button;
    }

    /** What a form's button does. It may say which box is wrong. */
    private interface FormStep { void run() throws Exception; }

    private static final class FormMistake extends Exception {
        final EditText field;

        FormMistake(EditText field, String message) {
            super(message);
            this.field = field;
        }

        void show() {
            Fold.reveal(field);
            field.setError(getMessage());
            field.requestFocus();
        }
    }

    /** Shows a form that stays open, with everything typed into it, until its button has done its work. */
    private AlertDialog showForm(AlertDialog.Builder form, String button, String failure, FormStep step, OpenForms.About... about) {
        return showForm(form, button, failure, step, false, about);
    }

    /** @param changed whether the form holds something new already when it opens, which is asked about before it goes */
    private AlertDialog showForm(AlertDialog.Builder form, String button, String failure, FormStep step, boolean changed, OpenForms.About... about) {
        AlertDialog dialog = form.setPositiveButton(button, null).create();
        // A tap beside a long form is a slip of the hand, and Back is one often enough to ask.
        dialog.setCanceledOnTouchOutside(false);
        dialog.show();
        final String opened = changed ? "" : entered(dialog.getWindow().getDecorView());
        final OpenForms.Window window = new OpenForms.Window() {
            @Override public boolean isOpen() { return dialog.isShowing(); }
            @Override public boolean hasEntries() { return !entered(dialog.getWindow().getDecorView()).equals(opened); }
            @Override public void close() { dialog.dismiss(); }
        };
        openForms.opened(window, about);
        dialog.setOnCancelListener(cancelled -> {
            if (isFinishing() || entered(dialog.getWindow().getDecorView()).equals(opened)) return;
            dialog.show();
            follow(new Sheet(this, look).setTitle("Leave without your changes?").setMessage("What you entered here is not kept.")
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
                mistake.show();
            } catch (Exception | OutOfMemoryError error) {
                say.stays(failure + ": " + JobFailure.reason(error));
            } finally {
                openForms.works(window, false);
            }
        });
        return dialog;
    }

    /** For a dialog without boxes to fill in: it closes when what it shows, or what its buttons were made for, changes. */
    private AlertDialog follow(AlertDialog dialog, OpenForms.About... about) { return follow(OpenForms.OPEN, dialog, about); }

    /** @param plate the plate it is about, also while another one is open */
    private AlertDialog follow(int plate, AlertDialog dialog, OpenForms.About... about) {
        openForms.opened(plate, new OpenForms.Window() {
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
        field.setInputType(android.text.InputType.TYPE_CLASS_TEXT);
        return field;
    }

    /** Lets a field break its lines and take a new one; every other text field is one line, in which Enter goes on to the next field. */
    private static void severalLines(EditText field) {
        field.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE);
    }

    private TextView sectionLabel(String text) {
        TextView view = look.mark(text);
        view.setPadding(0, dp(Look.GROUP), 0, 0);
        Look.heading(view);
        return view;
    }

    private EditText field(String value, String hint) { return field(value, hint, false); }
    private EditText field(String value, String hint, boolean signed) {
        EditText field = new EditText(dialogContext());
        field.setText(value);
        field.setHint(hint);
        int type = android.text.InputType.TYPE_CLASS_NUMBER | android.text.InputType.TYPE_NUMBER_FLAG_DECIMAL | (signed ? android.text.InputType.TYPE_NUMBER_FLAG_SIGNED : 0);
        field.setInputType(type);
        // By itself a number field drops the comma that many keyboards have for a point, and 0,12 would turn into 012.
        field.setKeyListener(android.text.method.DigitsKeyListener.getInstance(signed ? "0123456789.,-" : "0123456789.,"));
        field.setRawInputType(type);
        return field;
    }
    private static String nativeSetting(Slicer.Config config, String key, String fallback) {
        if (config == null || key == null) return fallback;
        String value = config.nativeSettings.get(key);
        return value == null || value.trim().length() == 0 ? fallback : value;
    }
    /** Options are a label, the value, and other names for it. A value that is none of them stays a choice of its own. */
    private Pick choiceGroup(String[][] options, String selected) { return new Pick(this, look, options, selected); }

    private void addPick(LinearLayout page, String name, Pick pick) {
        TextView words = label(name, Look.SMALL, look.dim);
        words.setPadding(0, 0, 0, dp(6));
        words.setLabelFor(pick.labelled());
        pick.called(name);
        page.addView(words, below(14));
        page.addView(pick, new LinearLayout.LayoutParams(-1, -2));
    }

    private static String number(float value) { return String.format(Locale.US, "%.5f", value); }
    private static float clamp(float value, float min, float max) { return Math.max(min, Math.min(max, value)); }
    private static boolean finite(float value) { return !Float.isNaN(value) && !Float.isInfinite(value); }
    @Override public void onBackPressed() {
        // Nothing has been done yet: Back leaves the app, as on any first page, and the plate opens next time.
        if (importing && model == null && plateChange.isAlone()) {
            super.onBackPressed();
            return;
        }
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
