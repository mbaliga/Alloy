package android.os;

/** Desktop stand-in. */
public class Bundle {
    private final java.util.HashMap<String, Object> values = new java.util.HashMap<>();
    public String getString(String k) { return (String) values.get(k); }
    public void putString(String k, String v) { values.put(k, v); }
    public boolean getBoolean(String k) { return Boolean.TRUE.equals(values.get(k)); }
    public void putBoolean(String k, boolean v) { values.put(k, v); }
    @SuppressWarnings("unchecked") public java.util.ArrayList<String> getStringArrayList(String k) { return (java.util.ArrayList<String>) values.get(k); }
    public void putStringArrayList(String k, java.util.ArrayList<String> v) { values.put(k, v); }
}
