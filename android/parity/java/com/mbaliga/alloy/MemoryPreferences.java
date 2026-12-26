package com.mbaliga.alloy;

import android.content.SharedPreferences;

import java.util.HashMap;
import java.util.Map;

/** Saved settings held in memory, for checks on a desktop Java. */
final class MemoryPreferences implements SharedPreferences {
    final HashMap<String, Object> values = new HashMap<>();

    @SuppressWarnings("unchecked")
    private <T> T get(String key, T fallback) { return values.containsKey(key) ? (T) values.get(key) : fallback; }
    @Override public String getString(String key, String fallback) { return get(key, fallback); }
    @Override public int getInt(String key, int fallback) { return get(key, fallback); }
    @Override public long getLong(String key, long fallback) { return get(key, fallback); }
    @Override public float getFloat(String key, float fallback) { return get(key, fallback); }
    @Override public boolean getBoolean(String key, boolean fallback) { return get(key, fallback); }
    @Override public boolean contains(String key) { return values.containsKey(key); }

    @Override public Editor edit() {
        return new Editor() {
            private final HashMap<String, Object> changed = new HashMap<>();
            private boolean clear;
            private Editor put(String key, Object value) { changed.put(key, value); return this; }
            @Override public Editor putString(String key, String value) { return put(key, value); }
            @Override public Editor putInt(String key, int value) { return put(key, value); }
            @Override public Editor putLong(String key, long value) { return put(key, value); }
            @Override public Editor putFloat(String key, float value) { return put(key, value); }
            @Override public Editor putBoolean(String key, boolean value) { return put(key, value); }
            @Override public Editor remove(String key) { return put(key, null); }
            @Override public Editor clear() { clear = true; return this; }
            @Override public boolean commit() { apply(); return true; }
            // As on a phone: clear comes first, whatever the order of the calls.
            @Override public void apply() {
                if (clear) values.clear();
                for (Map.Entry<String, Object> change : changed.entrySet())
                    if (change.getValue() == null) values.remove(change.getKey()); else values.put(change.getKey(), change.getValue());
            }
        };
    }
}
