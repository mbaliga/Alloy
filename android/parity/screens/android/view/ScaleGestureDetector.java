package android.view;

public class ScaleGestureDetector {
public interface OnScaleGestureListener{} public static class SimpleOnScaleGestureListener implements OnScaleGestureListener{public boolean onScale(ScaleGestureDetector d){return true;} public boolean onScaleBegin(ScaleGestureDetector d){return true;} public void onScaleEnd(ScaleGestureDetector d){}} public ScaleGestureDetector(android.content.Context c,OnScaleGestureListener l){} public float getScaleFactor(){return 1;} public boolean onTouchEvent(MotionEvent e){return true;} public boolean isInProgress(){return false;}
}
