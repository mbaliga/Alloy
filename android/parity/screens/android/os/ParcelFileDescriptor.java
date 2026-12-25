package android.os;

/** Desktop stand-in. */
public final class ParcelFileDescriptor implements java.io.Closeable {
    public static final int MODE_READ_ONLY = 1;
    private final long size;
    public ParcelFileDescriptor(long size) { this.size = size; }
    public static ParcelFileDescriptor open(java.io.File file, int mode) { return new ParcelFileDescriptor(file.length()); }
    public long getStatSize() { return size; }
    @Override public void close() { }
}
