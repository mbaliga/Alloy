package android.graphics;

public class Path {
public enum Direction{CW,CCW} public enum FillType{EVEN_ODD,WINDING} public Path(){} public Path(Path p){} public void moveTo(float a,float b){} public void lineTo(float a,float b){} public void quadTo(float a,float b,float c,float d){} public void cubicTo(float a,float b,float c,float d,float e,float f){} public void close(){} public void reset(){} public void rewind(){} public void addRoundRect(RectF r,float a,float b,Direction d){} public void addCircle(float a,float b,float c,Direction d){} public void addOval(RectF r,Direction d){} public void addRect(RectF r,Direction d){} public void arcTo(RectF r,float a,float b){} public void arcTo(RectF r,float a,float b,boolean f){} public void addArc(RectF r,float a,float b){} public void setFillType(FillType f){} public void rLineTo(float a,float b){}
}
