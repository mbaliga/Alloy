package com.mbaliga.alloy;

import java.util.ArrayList;
import java.util.Arrays;

/**
 * The forms and lists on screen that show the recipe, the model, a slice or the stock, or will change it. One rule holds for all of them: when that
 * changes underneath, they close, so that no button is left that would write back what was there before.
 */
final class OpenForms {
    enum About { RECIPE, MODEL, SLICE, STOCK }

    /** What is needed of a window. */
    interface Window {
        boolean isOpen();
        /** Whether something was entered that is lost when it closes. */
        boolean hasEntries();
        void close();
    }

    private static final class Form {
        final Window window;
        final java.util.List<About> about;
        boolean working;

        Form(Window window, About... about) { this.window = window; this.about = Arrays.asList(about); }
    }

    private final ArrayList<Form> forms = new ArrayList<>();

    void opened(Window window, About... about) {
        forms.removeIf(form -> !form.window.isOpen());
        forms.add(new Form(window, about));
    }

    /** While a form does its work, the change is its own. */
    void works(Window window, boolean working) {
        for (Form form : forms) if (form.window == window) form.working = working;
    }

    /** Closes what was opened for the state that is gone now. Gives whether something that was entered went with it. */
    boolean changed(About... what) {
        boolean lost = false;
        // The newest first: a question lies over its form.
        for (int index = forms.size() - 1; index >= 0; index--) {
            Form form = forms.get(index);
            if (form.working || java.util.Collections.disjoint(form.about, Arrays.asList(what))) continue;
            forms.remove(index);
            if (!form.window.isOpen()) continue;
            lost |= form.window.hasEntries();
            form.window.close();
        }
        return lost;
    }
}
