package android.view;

public class SurfaceView extends View {
public SurfaceView(android.content.Context c){super(c);} public void setZOrderOnTop(boolean b){} public void setZOrderMediaOverlay(boolean b){} private final Surface surface=new Surface(); public SurfaceHolder getHolder(){return new SurfaceHolder(){public void setFormat(int f){} public Surface getSurface(){return surface;} public void addCallback(Callback c){}};}
}
