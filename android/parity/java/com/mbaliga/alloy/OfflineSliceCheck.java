package com.mbaliga.alloy;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** Slices a model with the offline engine on a desktop Java and prints what test_offline_slice.py asks about. */
public final class OfflineSliceCheck {
    public static void main(String[] args) throws Exception {
        MeshModel mesh;
        try (InputStream input = new FileInputStream(args[1])) { mesh = MeshModel.read(args[1], input); }
        Slicer.Config config = new Slicer.Config();
        for (int i = 2; i < args.length; i++) config.nativeSettings.put("curr_bed_type", args[i]);
        Slicer.Result result = new Slicer().slice(mesh, config, null);
        if ("gcode".equals(args[0])) System.out.print(result.gcode);
        else if ("safety".equals(args[0])) System.out.println(GcodeSafetyValidator.inspect(result.gcode, config).summary());
        else if ("safety-of".equals(args[0])) System.out.println(GcodeSafetyValidator.inspect(
                new String(System.in.readAllBytes(), StandardCharsets.UTF_8), config).summary());
        else if ("name".equals(args[0])) System.out.println(PrintMark.fileName("cube-plate-1", ".gcode.3mf", PrintMark.printable(config, result, true)));
        else {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            GcodePackageWriter.write(mesh, result, config, bytes);
            try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(bytes.toByteArray()))) {
                for (ZipEntry entry; (entry = zip.getNextEntry()) != null; )
                    if ("Metadata/plate_1.json".equals(entry.getName())) System.out.println(new String(zip.readAllBytes(), StandardCharsets.UTF_8));
            }
        }
    }
}
