package com.mbaliga.alloy;

import android.content.Context;
import android.content.res.Configuration;

/** Light or dark, as the phone has it or as it was chosen in the menu. */
enum ThemeChoice {
    PHONE("As the phone", 0), LIGHT("Light", Configuration.UI_MODE_NIGHT_NO), DARK("Dark", Configuration.UI_MODE_NIGHT_YES);

    private static final String FILE = "alloy_look", KEY = "theme";
    final String words;
    private final int night;

    ThemeChoice(String words, int night) {
        this.words = words;
        this.night = night;
    }

    static ThemeChoice of(Context context) {
        String kept = context.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString(KEY, "");
        for (ThemeChoice choice : values()) if (choice.name().equals(kept)) return choice;
        return PHONE;
    }

    static String words(Context context) { return of(context).words; }

    void keep(Context context) { context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().putString(KEY, name()).apply(); }

    /** What an activity stands on, with the chosen theme and everything else as the phone has it. */
    static Context applied(Context base) {
        ThemeChoice choice = of(base);
        if (choice == PHONE) return base;
        Configuration only = new Configuration();
        only.fontScale = 0f;
        only.uiMode = base.getResources().getConfiguration().uiMode & ~Configuration.UI_MODE_NIGHT_MASK | choice.night;
        return base.createConfigurationContext(only);
    }
}
