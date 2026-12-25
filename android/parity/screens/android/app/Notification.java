package android.app;

public class Notification {
public static class BigTextStyle{public BigTextStyle bigText(CharSequence s){return this;}} public static class Builder{public Builder setStyle(BigTextStyle s){return this;} public Builder setAutoCancel(boolean b){return this;} public Builder(android.content.Context c){} public Builder(android.content.Context c,String i){} public Builder setSmallIcon(int i){return this;} public Builder setContentTitle(CharSequence s){return this;} public Builder setContentText(CharSequence s){return this;} public Builder setContentIntent(PendingIntent p){return this;} public Builder setOngoing(boolean b){return this;} public Builder setOnlyAlertOnce(boolean b){return this;} public Builder setProgress(int m,int p,boolean i){return this;} public Notification build(){return null;}}
}
