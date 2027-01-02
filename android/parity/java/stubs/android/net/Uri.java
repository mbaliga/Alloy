package android.net;
/** Desktop stand-in. */
public final class Uri {
    private final java.net.URI value;
    private Uri(java.net.URI value) { this.value = value; }
    public static Uri parse(String text) { return new Uri(java.net.URI.create(text)); }
    public static Uri fromFile(java.io.File file) { return parse("file://" + file.toURI().getRawPath()); }
    public String getScheme() { return value.getScheme(); }
    public String getHost() { return value.getHost(); }
    public String getPath() { return value.getPath(); }
    @Override public String toString() { return value.toString(); }
    @Override public boolean equals(Object other) { return other instanceof Uri && value.equals(((Uri) other).value); }
    @Override public int hashCode() { return value.hashCode(); }
}
