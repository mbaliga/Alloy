package android.view;

public class PixelCopy {
public static final int SUCCESS=0; public interface OnPixelCopyFinishedListener{void onPixelCopyFinished(int r);} public static void request(SurfaceView v,android.graphics.Bitmap b,OnPixelCopyFinishedListener l,android.os.Handler h){}public static void request(Surface v,android.graphics.Bitmap b,OnPixelCopyFinishedListener l,android.os.Handler h){}
}
