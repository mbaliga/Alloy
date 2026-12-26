package org.json;

import java.util.ArrayList;
import java.util.List;

/** Desktop stand-in with the parts of Android's JSONArray the app uses. */
public class JSONArray {
    private final ArrayList<Object> values = new ArrayList<>();

    public JSONArray() { }
    public JSONArray(String text) throws JSONException {
        Object value = new JSONText(text).document();
        if (!(value instanceof JSONArray)) throw new JSONException("not an array");
        values.addAll(((JSONArray) value).values);
    }
    public JSONArray put(Object value) { values.add(value); return this; }
    public JSONArray put(int value) { return put((Object) value); }
    public JSONArray put(long value) { return put((Object) value); }
    public JSONArray put(boolean value) { return put((Object) value); }
    public JSONArray put(double value) throws JSONException { return put((Object) value); }
    public int length() { return values.size(); }
    public Object opt(int index) { return index < 0 || index >= values.size() ? null : values.get(index); }
    public Object get(int index) throws JSONException {
        Object value = opt(index);
        if (value == null) throw new JSONException("no value at " + index);
        return value;
    }
    public String getString(int index) throws JSONException { return String.valueOf(get(index)); }
    public String optString(int index) { return optString(index, ""); }
    public String optString(int index, String fallback) { Object value = opt(index); return value == null ? fallback : String.valueOf(value); }
    public JSONObject optJSONObject(int index) { Object value = opt(index); return value instanceof JSONObject ? (JSONObject) value : null; }
    public JSONObject getJSONObject(int index) throws JSONException {
        JSONObject value = optJSONObject(index);
        if (value == null) throw new JSONException("not an object at " + index);
        return value;
    }
    public JSONArray optJSONArray(int index) { Object value = opt(index); return value instanceof JSONArray ? (JSONArray) value : null; }
    public double optDouble(int index, double fallback) { Double value = JSONObject.number(opt(index)); return value == null ? fallback : value; }
    public int optInt(int index, int fallback) { Double value = JSONObject.number(opt(index)); return value == null ? fallback : value.intValue(); }

    @Override public String toString() { StringBuilder out = new StringBuilder(); JSONText.write(out, this); return out.toString(); }
    List<Object> entries() { return values; }
}
