package android.graphics;

public class Color {
public static final int WHITE=-1,BLACK=0xff000000,TRANSPARENT=0; public static int rgb(int r,int g,int b){return 0xff000000|r<<16|g<<8|b;} public static int argb(int a,int r,int g,int b){return 0;} public static int red(int c){return 0;} public static int green(int c){return 0;} public static int blue(int c){return 0;} public static int alpha(int c){return 0;} public static int parseColor(String s){return 0;}
}
