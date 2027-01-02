package android.os;
/** Desktop stand-in: knows the size only. */
public class ParcelFileDescriptor implements java.io.Closeable {
    private final long size;
    public ParcelFileDescriptor(long size) { this.size = size; }
    public long getStatSize() { return size; }
    @Override public void close() { }
}
