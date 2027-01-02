package android.content.pm;
import android.content.Intent;
public class PackageManager {
public static final int PERMISSION_GRANTED=0; public static class NameNotFoundException extends Exception{} public PackageInfo getPackageInfo(String n,int f) throws NameNotFoundException{return null;} public Intent getLaunchIntentForPackage(String p){return null;} public java.util.List<ResolveInfo> queryIntentActivities(android.content.Intent i,int f){return null;} public ApplicationInfo getApplicationInfo(String n,int f) throws NameNotFoundException{return null;}public static final int MATCH_DEFAULT_ONLY=1; public ResolveInfo resolveActivity(android.content.Intent i,int f){return null;}
}
