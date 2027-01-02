package android.os;

/** Desktop stand-in. */
public class Looper {
    public static Looper getMainLooper() { return new Looper(); }
    public static Looper myLooper() { return new Looper(); }
}
