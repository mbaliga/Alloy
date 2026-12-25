package android.graphics.drawable;

public class GradientDrawable extends Drawable {
public enum Orientation{TOP_BOTTOM,LEFT_RIGHT,TL_BR,BL_TR,BR_TL,TR_BL} public static final int OVAL=1,RECTANGLE=0,RADIAL_GRADIENT=1; public GradientDrawable(){} public GradientDrawable(Orientation o,int[] c){} public void setColor(int c){} public void setColors(int[] c){} public void setCornerRadius(float f){} public void setCornerRadii(float[] f){} public void setStroke(int w,int c){} public void setShape(int s){} public void setGradientType(int t){} public void setGradientRadius(float f){}
}
