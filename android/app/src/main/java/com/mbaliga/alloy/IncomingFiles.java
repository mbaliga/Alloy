package com.mbaliga.alloy;

import android.net.Uri;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;

/** The files another app hands over: one that it opens here, one that it shares, or a selection of them. */
final class IncomingFiles {
    private IncomingFiles() { }

    /** Each file once, in the order they were chosen. The stream is what a share brings, a file or a list of them. */
    static ArrayList<Uri> of(Uri opened, Object stream) {
        LinkedHashSet<Uri> files = new LinkedHashSet<>();
        if (opened != null) files.add(opened);
        else if (stream instanceof List) { for (Object item : (List<?>) stream) if (item instanceof Uri) files.add((Uri) item); }
        else if (stream instanceof Uri) files.add((Uri) stream);
        return new ArrayList<>(files);
    }

    /** As they are kept while Android puts the screen away. */
    static ArrayList<String> texts(List<Uri> files) {
        ArrayList<String> texts = new ArrayList<>();
        for (Uri file : files) texts.add(file.toString());
        return texts;
    }

    static ArrayList<Uri> parse(List<String> texts) {
        ArrayList<Uri> files = new ArrayList<>();
        if (texts != null) for (String text : texts) files.add(Uri.parse(text));
        return files;
    }
}
