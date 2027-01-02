package com.mbaliga.alloy;

import android.util.Xml;

import org.xmlpull.v1.XmlPullParser;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/** Detects Bambu 3MF projects whose per-plate object assignment Alloy cannot yet preserve. */
public final class BambuPlateAssignmentExtractor {
    private static final String ENTRY = "Metadata/model_settings.config";
    private static final int MAX_BYTES = 16 * 1024 * 1024;

    private BambuPlateAssignmentExtractor() { }

    /**
     * Return true when Bambu metadata puts objects on more than one distinct plate. Alloy currently
     * imports geometry as a single plate, so callers must reject these projects
     * instead of silently merging their plate contents. A project also lists its empty plates, and those hold nothing to merge.
     */
    public static boolean hasMultiplePlates(File packageFile) throws IOException { return usedPlates(packageFile).size() > 1; }

    /** What the one plate that is used sets for itself, in place of the project's own settings. */
    static Map<String, String> plateSettings(File packageFile) throws IOException {
        Map<String, String> result = new LinkedHashMap<>();
        Collection<Map<String, String>> plates = usedPlates(packageFile);
        if (plates.size() != 1) return result;
        Map<String, String> plate = plates.iterator().next();
        String bed = plate.get("bed_type"), spiral = plate.get("spiral_mode");
        if (bed != null && !bed.toLowerCase(Locale.US).startsWith("default")) result.put("curr_bed_type", bed);
        if (spiral != null) result.put("spiral_mode", spiral.equals("1") || spiral.equalsIgnoreCase("true") ? "1" : "0");
        return result;
    }

    /** The plates that hold something, each with what is noted for it. */
    private static Collection<Map<String, String>> usedPlates(File packageFile) throws IOException {
        if (packageFile == null || PrinterTransport.isSymbolicLink(packageFile)
                || !packageFile.isFile() || !packageFile.canRead())
            throw new IOException("3MF project package is not readable");
        ZipEntry found = null;
        try (ZipFile zip = new ZipFile(packageFile, ZipNames.lenient())) {
            java.util.Enumeration<? extends ZipEntry> entries = zip.entries();
            while (entries.hasMoreElements()) {
                ZipEntry entry = entries.nextElement();
                if (!ENTRY.equals(entry.getName())) continue;
                if (found != null) throw new IOException("3MF contains duplicate Bambu model settings");
                found = entry;
            }
            if (found == null) return Collections.emptyList();
            if (found.getSize() > MAX_BYTES)
                throw new IOException("Bambu model settings exceed the 16 MB safety limit");
            byte[] xml;
            try (InputStream input = zip.getInputStream(found)) {
                ByteArrayOutputStream output = new ByteArrayOutputStream(
                        found.getSize() > 0 ? (int) found.getSize() : 8192);
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (count == 0) continue;
                    if (output.size() > MAX_BYTES - count)
                        throw new IOException("Bambu model settings exceed the 16 MB safety limit");
                    output.write(buffer, 0, count);
                }
                xml = output.toByteArray();
            }
            if (xml.length == 0) throw new IOException("Bambu model settings are empty");
            return usedPlates(xml);
        }
    }

    private static Collection<Map<String, String>> usedPlates(byte[] xml) throws IOException {
        XmlPullParser parser = Xml.newPullParser();
        try {
            parser.setFeature(XmlPullParser.FEATURE_PROCESS_DOCDECL, false);
            parser.setInput(new java.io.ByteArrayInputStream(xml), "UTF-8");
            Map<String, Map<String, String>> used = new LinkedHashMap<>();
            Map<String, String> plate = null;
            boolean inInstance = false, holdsSomething = false;
            int event;
            while ((event = parser.next()) != XmlPullParser.END_DOCUMENT) {
                String tag = parser.getName();
                if (event == XmlPullParser.START_TAG && "plate".equals(tag)) {
                    plate = new LinkedHashMap<>();
                    holdsSomething = false;
                } else if (event == XmlPullParser.START_TAG && "model_instance".equals(tag)) {
                    inInstance = holdsSomething = true;
                } else if (event == XmlPullParser.END_TAG && "model_instance".equals(tag)) {
                    inInstance = false;
                } else if (event == XmlPullParser.START_TAG && "metadata".equals(tag) && plate != null && !inInstance) {
                    String key = parser.getAttributeValue(null, "key"), value = parser.getAttributeValue(null, "value");
                    if (key != null && value != null && !value.trim().isEmpty()) plate.put(key, value.trim());
                } else if (event == XmlPullParser.END_TAG && "plate".equals(tag) && plate != null) {
                    if (holdsSomething && plate.containsKey("plater_id")) used.put(plate.get("plater_id"), plate);
                    plate = null;
                }
            }
            return used.values();
        } catch (Exception error) {
            throw new IOException("Could not read Bambu plate assignments from 3MF", error);
        }
    }
}
