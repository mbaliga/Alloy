package com.mbaliga.alloy;

import java.util.Locale;

/** Names of model files that have to fit in a list or a project. */
final class FileNames {
    private static final String[] ENDINGS = {".3mf", ".stl", ".obj", ".step", ".stp"};

    private FileNames() { }

    /** A long name loses its middle, never its ending: the ending says what the file is. */
    static String shortened(String name, int limit) {
        if (name.length() <= limit) return name;
        String lower = name.toLowerCase(Locale.US);
        for (String ending : ENDINGS) if (lower.endsWith(ending)) {
            String tail = name.substring(name.length() - ending.length());
            return cut(name, limit - ending.length()) + tail;
        }
        return cut(name, limit);
    }

    /** Never half of a letter that takes two places. */
    private static String cut(String name, int length) {
        return name.substring(0, Character.isHighSurrogate(name.charAt(length - 1)) ? length - 1 : length);
    }
}
