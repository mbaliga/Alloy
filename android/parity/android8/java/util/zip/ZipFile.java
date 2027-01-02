package java.util.zip;

import java.io.ByteArrayInputStream;
import java.io.Closeable;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.Charset;
import java.nio.charset.CoderResult;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;

/**
 * A ZipFile that finds its entries the way Android 8 to 13 does, to put in the place of the one of the desktop: an entry is looked up by the
 * bytes of its name, which are made from the text again each time, also for an entry that came out of {@link #entries()}. Written for the
 * checks from what the platform documents and does; it holds the whole file in memory and knows no encryption and no ZIP64.
 */
public class ZipFile implements Closeable {
    public static final int OPEN_READ = 1, OPEN_DELETE = 4;
    private static final int SAYS_UTF8 = 0x800;

    private static final class Listed { byte[] name; ZipEntry entry; int offset; boolean utf8; }

    private final byte[] data;
    private final Charset charset;
    private final String path;
    private final List<Listed> listed = new ArrayList<>();
    private boolean closed;

    public ZipFile(String name) throws IOException { this(new File(name)); }
    public ZipFile(File file) throws IOException { this(file, StandardCharsets.UTF_8); }
    public ZipFile(File file, int mode) throws IOException { this(file); }

    public ZipFile(File file, Charset charset) throws IOException {
        if (charset == null) throw new NullPointerException("charset is null");
        this.charset = charset;
        path = file.getPath();
        data = Files.readAllBytes(file.toPath());
        int end = data.length - 22;
        while (end >= 0 && four(end) != 0x06054b50L) end--;
        if (end < 0) throw new ZipException("error in opening zip file");
        int at = (int) four(end + 16);
        for (int left = two(end + 10); left > 0; left--) {
            if (four(at) != 0x02014b50L) throw new ZipException("invalid CEN header");
            Listed one = new Listed();
            one.utf8 = (two(at + 8) & SAYS_UTF8) != 0;
            one.name = Arrays.copyOfRange(data, at + 46, at + 46 + two(at + 28));
            one.entry = new ZipEntry(text(one.name, one.utf8));
            one.entry.setMethod(two(at + 10));
            one.entry.setCrc(four(at + 16));
            one.entry.setCompressedSize(four(at + 20));
            one.entry.setSize(four(at + 24));
            one.offset = (int) four(at + 42);
            listed.add(one);
            at += 46 + two(at + 28) + two(at + 30) + two(at + 32);
        }
    }

    private int two(int at) { return (data[at] & 0xff) | (data[at + 1] & 0xff) << 8; }
    private long four(int at) { return two(at) | (long) two(at + 2) << 16; }

    private String text(byte[] name, boolean utf8) {
        java.nio.charset.CharsetDecoder decoder = (utf8 ? StandardCharsets.UTF_8 : charset).newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT);
        CharBuffer out = CharBuffer.allocate((int) (name.length * decoder.maxCharsPerByte()));
        CoderResult result = decoder.reset().decode(ByteBuffer.wrap(name), out, true);
        if (result.isUnderflow()) result = decoder.flush(out);
        if (!result.isUnderflow()) throw new IllegalArgumentException("MALFORMED");
        return out.flip().toString();
    }

    private byte[] bytes(String name, boolean utf8) {
        java.nio.charset.CharsetEncoder encoder = (utf8 ? StandardCharsets.UTF_8 : charset).newEncoder()
                .onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT);
        ByteBuffer out = ByteBuffer.allocate((int) (name.length() * encoder.maxBytesPerChar()));
        CoderResult result = encoder.reset().encode(CharBuffer.wrap(name), out, true);
        if (result.isUnderflow()) result = encoder.flush(out);
        if (!result.isUnderflow()) throw new IllegalArgumentException("UNMAPPABLE");
        return Arrays.copyOf(out.array(), out.position());
    }

    private Listed find(byte[] name) {
        if (closed) throw new IllegalStateException("zip file closed");
        for (Listed one : listed) if (Arrays.equals(one.name, name)) return one;
        return null;
    }

    public ZipEntry getEntry(String name) {
        Listed found = find(bytes(name, false));
        if (found == null) found = find(bytes(name + "/", false));
        return found == null ? null : (ZipEntry) found.entry.clone();
    }

    public InputStream getInputStream(ZipEntry entry) throws IOException {
        boolean utf8 = false;
        for (Listed one : listed) utf8 |= one.utf8 && one.entry.getName().equals(entry.getName());
        Listed found = find(bytes(entry.getName(), utf8));
        if (found == null) return null;
        int start = found.offset + 30 + two(found.offset + 26) + two(found.offset + 28);
        InputStream raw = new ByteArrayInputStream(data, start, (int) found.entry.getCompressedSize());
        return found.entry.getMethod() == ZipEntry.STORED ? raw : new InflaterInputStream(raw, new Inflater(true));
    }

    public Enumeration<? extends ZipEntry> entries() {
        List<ZipEntry> all = new ArrayList<>();
        for (Listed one : listed) all.add((ZipEntry) one.entry.clone());
        return Collections.enumeration(all);
    }

    public int size() { return listed.size(); }
    public String getName() { return path; }
    @Override public void close() { closed = true; }
}
