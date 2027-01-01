package com.mbaliga.alloy;

/** Desktop stand-in for the class the Android build generates: the ordinary build, without the native engine, unless a check asks for another. */
public final class BuildConfig {
    public static final boolean NATIVE_ENGINE_ENABLED = Boolean.getBoolean("alloy.native");
    public static final boolean NATIVE_ENGINE_VERIFIED = Boolean.parseBoolean("false");
    public static final boolean PHYSICAL_PILOT_ENABLED = Boolean.getBoolean("alloy.pilot");
}
