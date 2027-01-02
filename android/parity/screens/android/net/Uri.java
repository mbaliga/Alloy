package android.net;

/** Desktop stand-in. */
public final class Uri {
    private final java.net.URI value;
    private Uri(java.net.URI value) { this.value = value; }
    public static Uri parse(String text) { return new Uri(java.net.URI.create(text)); }
    public static Uri fromFile(java.io.File file) { return parse("file://" + file.toURI().getRawPath()); }
    public String getScheme() { return value.getScheme(); }
    public String getHost() { return value.getHost(); }
    public String getAuthority() { return value.getAuthority(); }
    public String getPath() { return value.getPath(); }
    public java.util.List<String> getPathSegments() {
        java.util.ArrayList<String> parts = new java.util.ArrayList<>();
        if (getPath() != null) for (String part : getPath().split("/")) if (!part.isEmpty()) parts.add(part);
        return parts;
    }
    public String getLastPathSegment() { java.util.List<String> parts = getPathSegments(); return parts.isEmpty() ? null : parts.get(parts.size() - 1); }
    @Override public String toString() { return value.toString(); }
    @Override public boolean equals(Object other) { return other instanceof Uri && value.equals(((Uri) other).value); }
    @Override public int hashCode() { return value.hashCode(); }

    public static final class Builder {
        private String scheme = "", authority = "", path = "";
        public Builder scheme(String s) { scheme = s; return this; }
        public Builder authority(String s) { authority = s; return this; }
        public Builder appendPath(String s) { path += "/" + s; return this; }
        public Uri build() { return parse(scheme + "://" + authority + path); }
    }
}
