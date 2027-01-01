package android.app;

import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.ScrollView;
import android.widget.TextView;

/** Desktop stand-in: a title, a message that scrolls or a list, a view of the app, and up to three buttons that go below each other where they do not fit. */
public class AlertDialog extends Dialog {
    private final Button[] buttons = new Button[3];
    private ListView list;

    protected AlertDialog(android.content.Context c) { super(c); }
    public Button getButton(int which) { return which >= -3 && which <= -1 ? buttons[-1 - which] : null; }
    public ListView getListView() { return list; }

    public static class Builder {
        private final AlertDialog made;
        private CharSequence title, message;
        private View view, head;
        private android.widget.ListAdapter items;
        private final CharSequence[] words = new CharSequence[3];
        private final OnClickListener[] actions = new OnClickListener[3];

        public Builder(android.content.Context c) { made = new AlertDialog(c); }
        public android.content.Context getContext() { return made.getContext(); }
        public Builder setTitle(CharSequence s) { title = s; return this; }
        public Builder setMessage(CharSequence s) { message = s; return this; }
        public Builder setView(View v) { view = v; return this; }
        public Builder setCustomTitle(View v) { head = v; return this; }
        public Builder setCancelable(boolean b) { return this; }
        private Builder button(int index, CharSequence s, OnClickListener l) { words[index] = s; actions[index] = l; return this; }
        public Builder setPositiveButton(CharSequence s, OnClickListener l) { return button(0, s, l); }
        public Builder setNegativeButton(CharSequence s, OnClickListener l) { return button(1, s, l); }
        public Builder setNeutralButton(CharSequence s, OnClickListener l) { return button(2, s, l); }
        public Builder setItems(CharSequence[] i, OnClickListener l) { return setAdapter(new android.widget.ArrayAdapter<>(getContext(), 0, i), l); }
        public Builder setSingleChoiceItems(CharSequence[] i, int c, OnClickListener l) { return setItems(i, l); }
        public Builder setAdapter(android.widget.ListAdapter a, OnClickListener l) { items = a; return this; }
        public Builder setOnCancelListener(OnCancelListener l) { made.setOnCancelListener(l); return this; }
        public Builder setOnDismissListener(OnDismissListener l) { made.setOnDismissListener(l); return this; }

        public AlertDialog create() {
            android.content.Context c = getContext();
            float dp = c.getResources().getDisplayMetrics().density;
            LinearLayout all = new LinearLayout(c);
            all.setOrientation(LinearLayout.VERTICAL);
            if (head != null) all.addView(head);
            else if (title != null) all.addView(words(c, title, 20, dp));
            if (message != null) {
                ScrollView scroll = new ScrollView(c);
                scroll.addView(words(c, message, 16, dp));
                all.addView(scroll, view == null ? new LinearLayout.LayoutParams(-1, -2) : new LinearLayout.LayoutParams(-1, -2));
            }
            if (items != null) { made.list = new ListView(c); made.list.setAdapter(items); all.addView(made.list); }
            if (view != null) all.addView(view);
            boolean any = false;
            Bar bar = new Bar(c);
            for (int index : new int[]{2, 1, 0}) {
                if (words[index] == null) { if (index == 2) bar.addView(new View(c), new LinearLayout.LayoutParams(0, 0, 1)); continue; }
                any = true;
                Button button = made.buttons[index] = new Button(c);
                button.setText(words[index]);
                final int which = -1 - index;
                final OnClickListener action = actions[index];
                button.setOnClickListener(v -> { if (action != null) action.onClick(made, which); made.dismiss(); });
                bar.addView(button, new LinearLayout.LayoutParams(-2, -2));
                if (index == 2) bar.addView(new View(c), new LinearLayout.LayoutParams(0, 0, 1));
            }
            made.setContentView(all);
            made.bar = any ? bar : null;
            return made;
        }
        public AlertDialog show() { create().show(); return made; }

        private static TextView words(android.content.Context c, CharSequence text, float size, float dp) {
            TextView view = new TextView(c);
            view.setText(text);
            view.setTextSize(size);
            view.setTextColor(android.content.res.Resources.night ? 0xffffffff : 0xff202124);
            view.setPadding(Math.round(24 * dp), Math.round(18 * dp), Math.round(24 * dp), 0);
            return view;
        }
    }

    /** Side by side at the right, the neutral one at the left, and below each other where they do not fit. */
    private static final class Bar extends LinearLayout {
        Bar(android.content.Context c) { super(c); }
        @Override protected void onMeasure(int w, int h) {
            int wanted = getPaddingLeft() + getPaddingRight();
            for (int index = 0; index < getChildCount(); index++) { getChildAt(index).measure(0, 0); wanted += getChildAt(index).getMeasuredWidth(); }
            boolean below = wanted > MeasureSpec.getSize(w);
            setOrientation(below ? VERTICAL : HORIZONTAL);
            setGravity(below ? android.view.Gravity.RIGHT : android.view.Gravity.BOTTOM);
            super.onMeasure(w, h);
        }
    }

    /** The buttons, which always keep their place at the lower edge. */
    public View bar;
}
