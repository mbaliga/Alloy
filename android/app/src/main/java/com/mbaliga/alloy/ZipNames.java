package com.mbaliga.alloy;

import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CharsetEncoder;
import java.nio.charset.CoderResult;
import java.nio.charset.StandardCharsets;

/**
 * How the names in a ZIP are read when the file does not say how they were written: as UTF-8, which a Mac writes without saying so, and
 * otherwise as the old PC letters that Windows uses. No name is ever a reason to refuse the file.
 */
final class ZipNames extends Charset {
    static final Charset LENIENT = new ZipNames();
    private static final String PC = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0";

    private ZipNames() { super("x-alloy-zip-names", null); }

    @Override public boolean contains(Charset other) { return false; }
    @Override public boolean canEncode() { return false; }
    @Override public CharsetEncoder newEncoder() { throw new UnsupportedOperationException(); }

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
                if (text.length() > out.remaining()) return CoderResult.OVERFLOW;
                out.put(text);
                in.position(in.limit());
                return CoderResult.UNDERFLOW;
            }
        };
    }
}
