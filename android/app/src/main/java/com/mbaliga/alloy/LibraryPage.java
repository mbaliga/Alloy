package com.mbaliga.alloy;

import android.app.Activity;
import android.app.Dialog;
import android.content.SharedPreferences;
import android.graphics.drawable.Drawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.File;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** The models that come with the app and those opened on this phone: find one, turn it, open it. */
final class LibraryPage extends Dialog {
    /** What the page does with a choice; it is closed by then. */
    interface Host {
        void open(ModelCatalog.Entry example);
        void open(ImportedModelStore.Entry saved);
        void addFile();
    }

    private enum Shown { ALL("All"), FAVOURITES("Favourites"), RECENT("Yours"); final String words; Shown(String words) { this.words = words; } }

    /** A larger file takes too long to show before it is wanted; it still opens. */
    private static final long LARGEST_SHOWN = 24L * 1024L * 1024L;

    private final class One {
        final ModelCatalog.Entry example;
        final ImportedModelStore.Entry saved;
        final String name, key;
        Button chip;

        One(ModelCatalog.Entry example, ImportedModelStore.Entry saved) {
            this.example = example;
            this.saved = saved;
            name = example != null ? example.name : saved.name;
            key = example != null ? "asset:" + example.assetPath : "uri:" + saved.sha256;
        }

        MeshModel read() throws Exception {
            if (example != null) {
                ModelCatalog.verify(activity.getAssets(), example);
                try (InputStream input = activity.getAssets().open(example.assetPath)) { return MeshModel.read(name, input); }
            }
            if (ModelFormats.isStep(saved.uri.getPath()) || saved.sizeBytes > LARGEST_SHOWN) return null;
            try (InputStream input = new java.io.FileInputStream(new File(saved.uri.getPath()))) { return MeshModel.read(new File(saved.uri.getPath()).getName(), input); }
        }
    }

    private final Activity activity;
    private final Look look;
    private final SharedPreferences favourites;
    private final ArrayList<One> all = new ArrayList<>();
    private final LinearLayout chips;
    private final TextView nothing, name, about, heart;
    private final LinearLayout below;
    private final Button[] filters = new Button[Shown.values().length];
    private final ViewportView preview;
    private final EditText search;
    private Button open;
    private Shown shown = Shown.ALL;
    private boolean byName;
    private One chosen;
    private int asked;
    /** The search found nothing, so nothing stands on the stage. */
    private boolean emptied;

    LibraryPage(Activity activity, Look look, List<ModelCatalog.Entry> examples, List<ImportedModelStore.Entry> saved, SharedPreferences favourites, Host host) {
        super(activity);
        this.activity = activity;
        this.look = look;
        this.favourites = favourites;
        for (ImportedModelStore.Entry each : saved) all.add(new One(null, each));
        for (ModelCatalog.Entry each : examples) all.add(new One(each, null));
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        android.content.res.Configuration screen = activity.getResources().getConfiguration();
        final boolean wide = screen.screenWidthDp >= Look.WIDEST && screen.fontScale < 1.5f;
        LinearLayout page = column();
        page.setBackgroundColor(look.ground);
        page.setPadding(look.dp(Look.EDGE), look.dp(8), look.dp(Look.EDGE), look.dp(14));
        page.addView(look.head("Library", R.drawable.ic_close, "Close", "Close the Library", this::dismiss), new LinearLayout.LayoutParams(-1, -2));

        // Everything between the name and the buttons scrolls when it does not fit; on a tall screen the 3D view takes what is left.
        LinearLayout content = column();
        search = new EditText(activity);
        look.field(search);
        search.setSingleLine(true);
        search.setHint("Find a model");
        search.setContentDescription("Find a model by its name");
        Drawable glass = look.icon(R.drawable.ic_search, look.dim);
        glass.setBounds(0, 0, look.dp(18), look.dp(18));
        search.setCompoundDrawables(glass, null, null, null);
        search.setCompoundDrawablePadding(look.dp(10));
        search.addTextChangedListener(new android.text.TextWatcher() {
            @Override public void beforeTextChanged(CharSequence text, int start, int count, int after) { }
            @Override public void onTextChanged(CharSequence text, int start, int before, int count) { filter(); }
            @Override public void afterTextChanged(android.text.Editable text) { }
        });
        content.addView(search, new LinearLayout.LayoutParams(wide ? look.dp(408) : -1, -2));

        LinearLayout ways = new LinearLayout(activity);
        for (Shown each : Shown.values()) {
            Button button = filters[each.ordinal()] = look.button("", view -> { shown = each; filter(); });
            ways.addView(button, beside(ways));
        }
        Button sort = look.button("A to Z", null);
        look.choose(sort, false, 0);
        sort.setOnClickListener(view -> {
            byName = !byName;
            look.choose(sort, byName, 0);
            order();
        });
        ways.addView(sort, beside(ways));
        content.addView(aside(ways), top(8));

        chips = new LinearLayout(activity);
        for (One each : all) {
            each.chip = look.button(each.name, view -> choose(each));
            each.chip.setSingleLine(true);
            each.chip.setEllipsize(TextUtils.TruncateAt.END);
            each.chip.setMaxWidth(look.dp(wide ? 260 : 200));
            each.chip.setContentDescription(each.name + (each.saved == null ? "" : ", opened on this phone"));
        }
        nothing = look.words("", look.dim);
        nothing.setPadding(0, look.dp(14), 0, look.dp(14));
        nothing.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        content.addView(aside(chips), top(8));
        content.addView(nothing, new LinearLayout.LayoutParams(-1, -2));

        FrameLayout stage = new FrameLayout(activity);
        stage.setBackground(look.card());
        stage.setClipToOutline(true);
        preview = new ViewportView(activity);
        preview.setNightStage(look.dark);
        preview.setPresentationMode(false);
        preview.setCleanPresentation(true);
        stage.addView(preview, new FrameLayout.LayoutParams(-1, -1));
        LinearLayout.LayoutParams stagePlace = new LinearLayout.LayoutParams(-1, look.dp(220));
        stagePlace.topMargin = look.dp(12);
        content.addView(stage, stagePlace);

        below = new LinearLayout(activity);
        below.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout words = column();
        name = look.title("", Look.NAME);
        about = look.text("", Look.SMALL, look.dim);
        words.addView(name);
        words.addView(about);
        below.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        heart = look.control(R.drawable.ic_heart, "Keep", "Add to favourites", view -> {
            favourites.edit().putBoolean(chosen.key, !favourite(chosen)).apply();
            showHeart();
            filter();
        });
        below.addView(heart, new LinearLayout.LayoutParams(-2, -2));
        content.addView(below, top(8));

        ScrollView scroll = new ScrollView(activity);
        scroll.addView(content, new ScrollView.LayoutParams(-1, -2));
        scroll.addOnLayoutChangeListener((view, left, upper, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
            int rest = bottom - upper - (content.getHeight() - stage.getHeight()), next = Math.max(look.dp(bottom - upper < look.dp(290) ? 166 : 220), rest);
            if (next != stagePlace.height) view.post(() -> { stagePlace.height = next; stage.setLayoutParams(stagePlace); });
        });
        LinearLayout.LayoutParams scrollPlace = new LinearLayout.LayoutParams(-1, 0, 1);
        scrollPlace.topMargin = look.dp(8);
        page.addView(scroll, scrollPlace);

        LinearLayout foot = new LinearLayout(activity);
        foot.setGravity(Gravity.END);
        // Two halves on a phone; on a wide screen buttons of an ordinary size at the end.
        int width = wide ? look.dp(200) : 0, share = wide ? 0 : 1;
        foot.addView(look.button("Add a file", view -> { dismiss(); host.addFile(); }), new LinearLayout.LayoutParams(width, -2, share));
        open = look.main("Open", view -> {
            One one = chosen;
            dismiss();
            if (one.example != null) host.open(one.example); else host.open(one.saved);
        });
        LinearLayout.LayoutParams openPlace = new LinearLayout.LayoutParams(width, -2, share);
        openPlace.leftMargin = look.dp(Look.GAP);
        foot.addView(open, openPlace);
        page.addView(foot, top(12));
        MainActivity.clearOfBars(page, true);
        setContentView(page);
        setOnDismissListener(closed -> { asked++; preview.onHostPause(); });
        order();
        One first = null;
        for (One each : all) if (first == null || first.saved != null && each.example != null) first = each;
        if (first != null) choose(first); else open.setEnabled(false);
    }

    private LinearLayout column() {
        LinearLayout column = new LinearLayout(activity);
        column.setOrientation(LinearLayout.VERTICAL);
        return column;
    }

    private HorizontalScrollView aside(LinearLayout row) {
        HorizontalScrollView scroll = new HorizontalScrollView(activity);
        scroll.setHorizontalScrollBarEnabled(false);
        scroll.addView(row, new HorizontalScrollView.LayoutParams(-2, -2));
        return scroll;
    }

    private LinearLayout.LayoutParams top(int margin) {
        LinearLayout.LayoutParams place = new LinearLayout.LayoutParams(-1, -2);
        place.topMargin = look.dp(margin);
        return place;
    }

    private LinearLayout.LayoutParams beside(LinearLayout row) {
        LinearLayout.LayoutParams place = new LinearLayout.LayoutParams(-2, -2);
        if (row.getChildCount() > 0) place.leftMargin = look.dp(6);
        return place;
    }

    void open() {
        show();
        Window window = getWindow();
        if (window == null) return;
        window.setBackgroundDrawableResource(android.R.color.transparent);
        window.setLayout(-1, -1);
    }

    private boolean favourite(One one) { return favourites.getBoolean(one.key, false); }

    /** Last opened first, then those that come with the app; or all by name. */
    private void order() {
        ArrayList<One> sorted = new ArrayList<>(all);
        if (byName) sorted.sort((one, other) -> one.name.compareToIgnoreCase(other.name));
        chips.removeAllViews();
        for (One each : sorted) chips.addView(each.chip, beside(chips));
        filter();
    }

    private boolean belongs(One one, Shown where) { return where == Shown.ALL || (where == Shown.RECENT ? one.saved != null : favourite(one)); }

    private void filter() {
        if (nothing == null) return;
        String wanted = search.getText().toString().trim().toLowerCase(Locale.ROOT);
        int found = 0;
        for (One each : all) {
            boolean fits = belongs(each, shown) && each.name.toLowerCase(Locale.ROOT).contains(wanted);
            each.chip.setVisibility(fits ? View.VISIBLE : View.GONE);
            if (fits) found++;
        }
        for (Shown each : Shown.values()) {
            int count = 0;
            for (One one : all) if (belongs(one, each)) count++;
            Button button = filters[each.ordinal()];
            button.setText(each.words + " " + count);
            look.choose(button, each == shown, 0);
        }
        nothing.setVisibility(found == 0 ? View.VISIBLE : View.GONE);
        nothing.setText(found > 0 ? "" : !wanted.isEmpty() ? "No model is called “" + search.getText().toString().trim() + "”" + (shown == Shown.ALL ? ". Try fewer letters." : " here. Look under All.")
                : shown == Shown.FAVOURITES ? "No favourites yet. Choose a model and tap Keep." : "Models you open from a file stay here.");
        keepInSight(found > 0);
    }

    /** What is chosen is always among what is shown, because Open opens it. */
    private void keepInSight(boolean any) {
        if (chosen == null) return;
        below.setVisibility(any ? View.VISIBLE : View.GONE);
        if (!any) {
            asked++;
            emptied = true;
            preview.setModel(null);
            open.setEnabled(false);
            return;
        }
        One next = chosen.chip.getVisibility() == View.VISIBLE ? chosen : null;
        for (int index = 0; next == null && index < chips.getChildCount(); index++)
            for (One each : all) if (each.chip == chips.getChildAt(index) && each.chip.getVisibility() == View.VISIBLE) next = each;
        if (next != null && (next != chosen || emptied)) choose(next);
        emptied = false;
    }

    private void showHeart() {
        boolean on = favourite(chosen);
        heart.setSelected(on);
        Drawable icon = look.icon(on ? R.drawable.ic_heart_filled : R.drawable.ic_heart, on ? look.accent : look.ink);
        icon.setBounds(0, 0, look.dp(20), look.dp(20));
        heart.setCompoundDrawables(null, icon, null, null);
        heart.setText(on ? "Kept" : "Keep");
        heart.setContentDescription(on ? "Remove from favourites" : "Add to favourites");
    }

    private void choose(One one) {
        chosen = one;
        for (One each : all) look.choose(each.chip, each == one);
        name.setText(one.name);
        about.setText("Opening…");
        open.setEnabled(true);
        showHeart();
        final int ticket = ++asked;
        OtherApps.start(() -> {
            MeshModel read = null;
            String why = null;
            try { read = one.read(); }
            catch (Exception | OutOfMemoryError error) { why = JobFailure.reason(error); }
            final MeshModel model = read;
            final String problem = why;
            activity.runOnUiThread(() -> {
                if (ticket != asked || activity.isFinishing()) return;
                preview.setModel(model);
                open.setEnabled(problem == null);
                about.setText(problem != null ? "This one cannot be opened: " + problem
                        : model == null ? "Opens without a picture here" : one.example != null ? one.example.author + "  ·  " + one.example.license : "Opened on this phone");
            });
        });
    }
}
