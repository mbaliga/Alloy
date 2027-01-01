package com.mbaliga.alloy;

import android.app.Activity;
import android.app.Dialog;
import android.os.Build;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** A page for looking at one thing in 3D: its name, a way out, and a row of ways to look at it. Nothing here changes the model. */
final class StudyPage extends Dialog {
    private static final String[] FINISHES = {"Natural PLA", "Matte black", "Arctic white", "Safety orange", "Metallic"};
    private final Look look;
    private final ViewportView scene;
    private final LinearLayout ways;

    StudyPage(Activity activity, Look look, ViewportView scene, String name, String about) {
        super(activity);
        this.look = look;
        this.scene = scene;
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout page = new LinearLayout(activity);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setBackgroundColor(look.ground);
        MainActivity.clearOfBars(page, false);
        FrameLayout stage = new FrameLayout(activity);
        scene.setNightStage(look.dark);
        stage.addView(scene, new FrameLayout.LayoutParams(-1, -1));

        LinearLayout top = new LinearLayout(activity);
        top.setPadding(look.dp(Look.EDGE), look.dp(14), look.dp(14), 0);
        LinearLayout words = new LinearLayout(activity);
        words.setOrientation(LinearLayout.VERTICAL);
        TextView title = look.title(name, 18);
        title.setMaxLines(2);
        title.setEllipsize(TextUtils.TruncateAt.END);
        Look.heading(title);
        words.addView(title);
        TextView caption = look.text(about, Look.SMALL, look.dim);
        caption.setMaxLines(2);
        caption.setEllipsize(TextUtils.TruncateAt.END);
        words.addView(caption);
        words.setPadding(0, look.dp(4), look.dp(12), 0);
        top.addView(words, new LinearLayout.LayoutParams(0, -2, 1));
        LinearLayout tools = new LinearLayout(activity);
        tools.setBackground(look.glass());
        tools.addView(look.control(R.drawable.ic_fit, "Fit", "Fit in view", view -> scene.fitModel()), new LinearLayout.LayoutParams(-2, -2));
        tools.addView(look.control(R.drawable.ic_close, "Close", "Close this view", view -> dismiss()), new LinearLayout.LayoutParams(-2, -2));
        top.addView(tools, new LinearLayout.LayoutParams(-2, -2));
        stage.addView(top, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));
        page.addView(stage, new LinearLayout.LayoutParams(-1, 0, 1));

        ways = new LinearLayout(activity);
        ways.setPadding(look.dp(Look.EDGE), look.dp(8), look.dp(Look.EDGE - 8), look.dp(14));
        HorizontalScrollView aside = new HorizontalScrollView(activity);
        aside.setHorizontalScrollBarEnabled(false);
        aside.addView(ways, new HorizontalScrollView.LayoutParams(-2, -2));
        page.addView(aside, new LinearLayout.LayoutParams(-1, -2));
        Button finish = way("", null);
        finish.setOnClickListener(view -> { scene.setFinishMode((scene.getFinishMode() + 1) % FINISHES.length); sayFinish(finish); });
        sayFinish(finish);
        Button stageLight = way("", null);
        stageLight.setOnClickListener(view -> { scene.setNightStage(!scene.isNightStage()); sayStage(stageLight); });
        sayStage(stageLight);
        setContentView(page);
        setOnDismissListener(closed -> scene.onHostPause());
    }

    private void sayFinish(Button button) { button.setText("Finish: " + FINISHES[scene.getFinishMode() % FINISHES.length]); }

    private void sayStage(Button button) { button.setText(scene.isNightStage() ? "Backdrop: dark" : "Backdrop: light"); }

    /** One more way to look at it. */
    Button way(String words, View.OnClickListener tapped) {
        Button button = look.button(words, tapped);
        LinearLayout.LayoutParams place = new LinearLayout.LayoutParams(-2, -2);
        place.rightMargin = look.dp(8);
        ways.addView(button, place);
        return button;
    }

    /** Opens over the whole screen, without the phone's own bars. */
    void open() {
        show();
        Window window = getWindow();
        if (window == null) return;
        window.setBackgroundDrawableResource(android.R.color.transparent);
        window.setLayout(-1, -1);
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_FULLSCREEN);
        if (Build.VERSION.SDK_INT >= 30) {
            window.setDecorFitsSystemWindows(false);
            android.view.WindowInsetsController bars = window.getInsetsController();
            if (bars == null) return;
            bars.hide(WindowInsets.Type.systemBars());
            bars.setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        } else window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
    }
}
