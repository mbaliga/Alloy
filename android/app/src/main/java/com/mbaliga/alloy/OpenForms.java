package com.mbaliga.alloy;

import java.util.ArrayList;
import java.util.Arrays;

/**
 * The forms and lists on screen that show the recipe, the model, a slice or the stock, or will change it. One rule holds for all of them: when that
 * changes underneath, they close, so that no button is left that would write back what was there before. Most are about the open plate and go
 * with it. A question about what came with a file belongs to the plate the file was opened on, and waits there for its answer.
 */
final class OpenForms {
    enum About { RECIPE, MODEL, SLICE, STOCK, FILE }

    /** The plate of a form that goes with whichever plate is open. */
    static final int OPEN = -1;

    /** What is needed of a window. */
    interface Window {
        boolean isOpen();
        /** Whether something was entered that is lost when it closes. */
        boolean hasEntries();
        void close();
    }

    private static final class Form {
        final Window window;
        final int plate;
        final java.util.List<About> about;
        boolean working;

        Form(int plate, Window window, About... about) { this.plate = plate; this.window = window; this.about = Arrays.asList(about); }
    }

    private final ArrayList<Form> forms = new ArrayList<>();

    void opened(Window window, About... about) { opened(OPEN, window, about); }

    /** @param plate the one plate it is about, whichever is open */
    void opened(int plate, Window window, About... about) {
        forms.removeIf(form -> !form.window.isOpen());
        forms.add(new Form(plate, window, about));
    }

    /** While a form does its work, the change is its own. */
    void works(Window window, boolean working) {
        for (Form form : forms) if (form.window == window) form.working = working;
    }

    /** Closes what was opened for the state of the open plate that is gone now. Gives whether something that was entered went with it. */
    boolean changed(About... what) { return changed(OPEN, what); }

    /** As above, and what is about this plate alone goes with it.
     *  @param plate the plate that has changed, or is gone; {@link #OPEN} for none in particular */
    boolean changed(int plate, About... what) { return close(form -> form.plate == OPEN || form.plate == plate, what); }

    /** As above for a plate that is not the open one. */
    void changedElsewhere(int plate, About... what) { close(form -> form.plate == plate, what); }

    private boolean close(java.util.function.Predicate<Form> which, About... what) {
        boolean lost = false;
        // The newest first: a question lies over its form.
        for (int index = forms.size() - 1; index >= 0; index--) {
            Form form = forms.get(index);
            if (form.working || !which.test(form) || java.util.Collections.disjoint(form.about, Arrays.asList(what))) continue;
            forms.remove(index);
            if (!form.window.isOpen()) continue;
            lost |= form.window.hasEntries();
            form.window.close();
        }
        return lost;
    }
}
