package com.mbaliga.alloy;

import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CharsetEncoder;
import java.nio.charset.CoderResult;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * How the names in a ZIP are read when the file does not say how they were written: as UTF-8, which a Mac writes without saying so, and
 * otherwise as the old PC letters that Windows uses. No name is ever a reason to refuse the file.
 *
 * <p>Up to Android 13, a ZipFile finds an entry by writing its name back into bytes and looking for those, even for an entry that it has
 * listed itself. So each file gets a reader of its own, which keeps the bytes of every name it has read and gives them back.
 */
final class ZipNames extends Charset {
    private static final String PC = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0";

    /** The bytes behind each name that is not plain UTF-8. */
    private final Map<String, byte[]> asWritten = new ConcurrentHashMap<>();

    private ZipNames() { super("x-alloy-zip-names", null); }

    /** For one file: names do not carry over to the next. */
    static Charset lenient() { return new ZipNames(); }

    @Override public boolean contains(Charset other) { return false; }

    /** The bytes a name was read from; for a name that was not read here, or that the file says is UTF-8, its UTF-8. */
    @Override public CharsetEncoder newEncoder() {
        return new CharsetEncoder(this, 1.1f, 3f) {
            @Override protected CoderResult encodeLoop(CharBuffer in, ByteBuffer out) {
                String name = in.toString();
                byte[] written = asWritten.get(name);
                if (written == null) written = name.getBytes(StandardCharsets.UTF_8);
                if (written.length > out.remaining()) return CoderResult.OVERFLOW;
                out.put(written);
                in.position(in.limit());
                return CoderResult.UNDERFLOW;
            }
        };
    }

    static String read(byte[] name) {
        try {
            return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(name)).toString();
        } catch (CharacterCodingException notUtf8) {
            StringBuilder text = new StringBuilder(name.length);
            for (byte letter : name) text.append(letter >= 0 ? (char) letter : PC.charAt(letter & 0x7f));
            return text.toString();
        }
    }

    /** A name always comes in one piece. */
    @Override public CharsetDecoder newDecoder() {
        return new CharsetDecoder(this, 1f, 1f) {
            @Override protected CoderResult decodeLoop(ByteBuffer in, CharBuffer out) {
                byte[] name = new byte[in.remaining()];
                in.duplicate().get(name);
                String text = read(name);
                if (!Arrays.equals(name, text.getBytes(StandardCharsets.UTF_8))) asWritten.put(text, name);
                if (text.length() > out.remaining()) return CoderResult.OVERFLOW;
                out.put(text);
                in.position(in.limit());
                return CoderResult.UNDERFLOW;
            }
        };
    }
}
