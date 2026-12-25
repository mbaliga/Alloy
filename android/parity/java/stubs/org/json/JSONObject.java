package org.json;
/** Desktop stand-in, for compiling only. */
public class JSONObject {
    public static final Object NULL = new Object();
    public JSONObject put(String key, Object value) throws JSONException { throw new JSONException(); }
    public Object opt(String key) { return null; }
    public Object get(String key) throws JSONException { throw new JSONException(); }
    public boolean has(String key) { return false; }
    public int length() { return 0; }
    public java.util.Iterator<String> keys() { return new java.util.ArrayList<String>().iterator(); }
}
