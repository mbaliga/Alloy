package org.json;

import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;

/** Desktop stand-in with the parts of Android's JSONObject the app uses, and its rules for wrong types. */
public class JSONObject {
    public static final Object NULL = new Object() { @Override public String toString() { return "null"; } };
    private final LinkedHashMap<String, Object> values = new LinkedHashMap<>();

    public JSONObject() { }
    public JSONObject(String text) throws JSONException {
        Object value = new JSONText(text).document();
        if (!(value instanceof JSONObject)) throw new JSONException("not an object");
        values.putAll(((JSONObject) value).values);
    }

    public JSONObject put(String key, Object value) throws JSONException {
        if (key == null) throw new JSONException("null key");
        if (value == null) { values.remove(key); return this; }
        if (value instanceof Number && !Double.isFinite(((Number) value).doubleValue())) throw new JSONException("not a finite number");
        values.put(key, value);
        return this;
    }
    public JSONObject put(String key, boolean value) throws JSONException { return put(key, (Object) value); }
    public JSONObject put(String key, int value) throws JSONException { return put(key, (Object) value); }
    public JSONObject put(String key, long value) throws JSONException { return put(key, (Object) value); }
    public JSONObject put(String key, double value) throws JSONException { return put(key, (Object) value); }

    public Object opt(String key) { return values.get(key); }
    public Object get(String key) throws JSONException {
        Object value = values.get(key);
        if (value == null) throw new JSONException("no value for " + key);
        return value;
    }
    public Object remove(String key) { return values.remove(key); }
    public boolean has(String key) { return values.containsKey(key); }
    public boolean isNull(String key) { return values.get(key) == null || values.get(key) == NULL; }
    public int length() { return values.size(); }
    public Iterator<String> keys() { return values.keySet().iterator(); }

    public String getString(String key) throws JSONException { return String.valueOf(get(key)); }
    public String optString(String key) { return optString(key, ""); }
    public String optString(String key, String fallback) { Object value = opt(key); return value == null ? fallback : String.valueOf(value); }
    public JSONObject getJSONObject(String key) throws JSONException { return wanted(optJSONObject(key), key); }
    public JSONObject optJSONObject(String key) { Object value = opt(key); return value instanceof JSONObject ? (JSONObject) value : null; }
    public JSONArray getJSONArray(String key) throws JSONException { return wanted(optJSONArray(key), key); }
    public JSONArray optJSONArray(String key) { Object value = opt(key); return value instanceof JSONArray ? (JSONArray) value : null; }
    public boolean getBoolean(String key) throws JSONException { return wanted(bool(get(key)), key); }
    public boolean optBoolean(String key, boolean fallback) { Boolean value = bool(opt(key)); return value == null ? fallback : value; }
    public double getDouble(String key) throws JSONException { return wanted(number(get(key)), key); }
    public double optDouble(String key, double fallback) { Double value = number(opt(key)); return value == null ? fallback : value; }
    public int getInt(String key) throws JSONException { return wanted(number(get(key)), key).intValue(); }
    public int optInt(String key, int fallback) { Double value = number(opt(key)); return value == null ? fallback : value.intValue(); }
    public long getLong(String key) throws JSONException { return wanted(integer(get(key)), key); }
    public long optLong(String key, long fallback) { Long value = integer(opt(key)); return value == null ? fallback : value; }

    private static <T> T wanted(T value, String key) throws JSONException {
        if (value == null) throw new JSONException("wrong type for " + key);
        return value;
    }
    static Boolean bool(Object value) {
        if (value instanceof Boolean) return (Boolean) value;
        if ("true".equalsIgnoreCase(String.valueOf(value))) return true;
        return "false".equalsIgnoreCase(String.valueOf(value)) ? false : null;
    }
    static Double number(Object value) {
        if (value instanceof Number) return ((Number) value).doubleValue();
        if (value instanceof String) try { return Double.valueOf((String) value); } catch (NumberFormatException ignored) { }
        return null;
    }
    private static Long integer(Object value) {
        if (value instanceof Number) return ((Number) value).longValue();
        Double number = number(value);
        return number == null ? null : number.longValue();
    }

    @Override public String toString() { StringBuilder out = new StringBuilder(); JSONText.write(out, this); return out.toString(); }
    Map<String, Object> entries() { return values; }
}
