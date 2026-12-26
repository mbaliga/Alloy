package com.mbaliga.alloy;

import java.io.File;
import java.nio.file.Files;

/** Writes the settings file that the native engine reads: NativeConfigCheck <profile.json> <target> [setting=value ...] */
public final class NativeConfigCheck {
    public static void main(String[] args) throws Exception {
        Slicer.Config config = new Slicer.Config();
        ProfileCatalog.load(Files.newInputStream(new File(args[0]).toPath())).applyTo(config);
        for (int index = 2; index < args.length; index++) {
            String key = args[index].substring(0, args[index].indexOf('=')), value = args[index].substring(key.length() + 1);
            if (key.equals("max volumetric speed")) config.maxVolumetricSpeed = Float.parseFloat(value);
            else if (key.equals("fan")) { config.fanMinPercent = Float.parseFloat(value); config.fanMaxPercent = config.fanMinPercent + 10f; }
            else if (key.equals("supports")) config.supports = value.equals("1");
            else config.nativeSettings.put(key, value);
        }
        NativeSlicerEngine.writeConfig(config, new File(args[1]));
    }
}
