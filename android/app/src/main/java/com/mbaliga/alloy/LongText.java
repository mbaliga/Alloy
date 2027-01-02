package com.mbaliga.alloy;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;

/**
 * Collects a very long text in small pieces. One buffer that doubles needs several times the size of the text just before it is done,
 * and that is what a phone runs out of first.
 */
final class LongText {
    private static final int PIECE_CHARS = 64 * 1024;
    /** What is being written now; add to it freely and call {@link #tidy} between lines. */
    final StringBuilder now = new StringBuilder(PIECE_CHARS + 1024);
    private final ArrayList<byte[]> pieces = new ArrayList<>();
    private long bytes;

    void tidy() { if (now.length() >= PIECE_CHARS) store(); }

    private void store() {
        byte[] piece = now.toString().getBytes(StandardCharsets.UTF_8);
        pieces.add(piece);
        bytes += piece.length;
        now.setLength(0);
    }

    long length() { return bytes + now.length(); }

    /** Everything so far, after {@code head}. The pieces are given up on the way, so this can be asked once. */
    String finish(String head) {
        store();
        byte[] first = head.getBytes(StandardCharsets.UTF_8);
        if (first.length + bytes > Integer.MAX_VALUE - 16) throw new OutOfMemoryError("Text is too long");
        byte[] all = new byte[(int) (first.length + bytes)];
        System.arraycopy(first, 0, all, 0, first.length);
        int at = first.length;
        for (int index = 0; index < pieces.size(); index++) {
            byte[] piece = pieces.set(index, null);
            System.arraycopy(piece, 0, all, at, piece.length);
            at += piece.length;
        }
        pieces.clear();
        bytes = 0;
        return new String(all, StandardCharsets.UTF_8);
    }
}
