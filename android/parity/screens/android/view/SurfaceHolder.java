package android.view;

public interface SurfaceHolder {
void setFormat(int f); Surface getSurface(); interface Callback{void surfaceCreated(SurfaceHolder h); void surfaceChanged(SurfaceHolder h,int f,int w,int x); void surfaceDestroyed(SurfaceHolder h);} void addCallback(Callback c);
}
