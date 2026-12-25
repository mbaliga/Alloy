package com.mbaliga.alloy;

import android.content.ContentResolver;
import android.net.Uri;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.Callable;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * Files that belong to another app. A cloud drive may take its time, and sometimes it never answers and cannot be interrupted either. So
 * every wait for one has a thread of its own: cancelling ends the wait at once, and whatever comes next does not queue up behind it.
 */
final class OtherApps {
    private static final int BLOCK = 64 * 1024, AHEAD = 8;
    private static final byte[] END = new byte[0];
    private static final ExecutorService THREADS = Executors.newCachedThreadPool(task -> {
        Thread thread = new Thread(task, "alloy-other-app");
        thread.setDaemon(true);
        return thread;
    });

    private OtherApps() { }

    /** Does something that waits for another app. Interrupting the caller gives up on it with a CancellationException. */
    static <T> T ask(Callable<T> question) throws IOException {
        Future<T> answer = THREADS.submit(question);
        try {
            return answer.get();
        } catch (InterruptedException stopped) {
            answer.cancel(true);
            throw cancelled();
        } catch (ExecutionException failed) {
            throw reason(failed);
        }
    }

    private static IOException reason(ExecutionException failed) {
        Throwable why = failed.getCause();
        if (why instanceof RuntimeException) throw (RuntimeException) why;
        if (why instanceof Error) throw (Error) why;
        return why instanceof IOException ? (IOException) why : new IOException("The file could not be used", why);
    }

    /** The same with an end to the wait: whoever has not answered by then gave {@code otherwise}, and so did whoever fails. */
    static <T> T askFor(long milliseconds, T otherwise, Callable<T> question) {
        Future<T> answer = THREADS.submit(question);
        try {
            return answer.get(milliseconds, TimeUnit.MILLISECONDS);
        } catch (InterruptedException stopped) {
            answer.cancel(true);
            throw cancelled();
        } catch (TimeoutException | ExecutionException none) {
            answer.cancel(true);
            return otherwise;
        }
    }

    /** Something nobody waits for in line, such as a request to a server. */
    static Future<?> start(Runnable task) { return THREADS.submit(task); }

    /** What goes into a file. */
    interface Content { void writeTo(OutputStream output) throws IOException; }

    private static final Map<Uri, CountDownLatch> SAVING = new ConcurrentHashMap<>();

    /**
     * Writes a file somebody chose with "Save to…" and waits until it is whole. Whatever it held is gone, so that a shorter file does not
     * keep the end of a longer one. Who gives up waiting leaves a save that has begun to its own end, so no half file stays behind.
     */
    static void save(ContentResolver resolver, Uri document, Content content) throws IOException {
        if (Thread.currentThread().isInterrupted()) throw cancelled();
        CountDownLatch done = new CountDownLatch(1);
        SAVING.put(document, done);
        Future<?> saving = THREADS.submit(() -> {
            try (OutputStream output = resolver.openOutputStream(document, "wt")) {
                if (output == null) throw new IOException("Output destination could not be opened");
                content.writeTo(output);
                output.flush();
            } finally {
                SAVING.remove(document, done);
                done.countDown();
            }
            return null;
        });
        try {
            saving.get();
        } catch (InterruptedException stopped) {
            throw cancelled();
        } catch (ExecutionException failed) {
            throw reason(failed);
        }
    }

    /** The same with a file of this app, which the save holds open for as long as it needs it. */
    static void save(ContentResolver resolver, Uri document, File from) throws IOException {
        if (Thread.currentThread().isInterrupted()) throw cancelled();
        InputStream source = new FileInputStream(from);
        try {
            save(resolver, document, output -> {
                try (InputStream input = source) {
                    byte[] buffer = new byte[BLOCK];
                    for (int count; (count = input.read(buffer)) != -1; ) output.write(buffer, 0, count);
                }
            });
        } catch (CancellationException left) {
            throw left;
        } catch (IOException | RuntimeException | Error failed) {
            source.close();
            throw failed;
        }
    }

    /** Nothing was saved: takes away the document if it is empty, after a save that may still be under way. */
    static void tidy(ContentResolver resolver, Uri document) {
        CountDownLatch saving = SAVING.get(document);
        THREADS.execute(() -> {
            try {
                if (saving != null) saving.await();
                EmptyDocument.remove(resolver, document);
            } catch (InterruptedException ignored) { /* the app is closing */ }
        });
    }

    /** Opens a file for reading; null when the other app has none. Files of this app are opened as they are. */
    static InputStream open(ContentResolver resolver, Uri uri) throws IOException {
        if ("file".equalsIgnoreCase(uri.getScheme())) return resolver.openInputStream(uri);
        InputStream source = ask(new Opening(resolver, uri));
        return source == null ? null : new Reader(source);
    }

    /** A stream that is opened after its reader has left is closed again. */
    private static final class Opening implements Callable<InputStream> {
        private final ContentResolver resolver;
        private final Uri uri;
        Opening(ContentResolver resolver, Uri uri) { this.resolver = resolver; this.uri = uri; }

        @Override public InputStream call() throws Exception {
            InputStream opened = resolver.openInputStream(uri);
            if (opened != null && Thread.interrupted()) { opened.close(); throw cancelled(); }
            return opened;
        }
    }

    private static CancellationException cancelled() {
        Thread.currentThread().interrupt();
        return new CancellationException("Cancelled while waiting for the file");
    }

    /** Hands on what another thread reads. */
    static final class Reader extends InputStream {
        private final InputStream source;
        private final ArrayBlockingQueue<Object> blocks = new ArrayBlockingQueue<>(AHEAD);
        private final Future<?> pump;
        private byte[] block = END;
        private int at;
        private boolean ended;
        private volatile boolean closed;

        Reader(InputStream source) {
            this.source = source;
            pump = THREADS.submit(this::pump);
        }

        private void pump() {
            Object last = END;
            try (InputStream input = source) {
                byte[] buffer = new byte[BLOCK];
                int count;
                while (!closed && (count = input.read(buffer)) != -1)
                    if (count > 0) blocks.put(java.util.Arrays.copyOf(buffer, count));
            } catch (InterruptedException left) {
                return;
            } catch (Exception | OutOfMemoryError failed) {
                last = failed;
            }
            try { if (!closed) blocks.put(last); } catch (InterruptedException left) { /* nobody reads on */ }
        }

        /** Whether there is something to read, after waiting for it. */
        private boolean fill() throws IOException {
            if (closed) throw new IOException("Stream closed");
            if (at < block.length) return true;
            if (ended) return false;
            Object next;
            try { next = blocks.take(); } catch (InterruptedException stopped) { throw cancelled(); }
            if (next == END) { ended = true; return false; }
            if (next instanceof byte[]) { block = (byte[]) next; at = 0; return true; }
            ended = true;
            if (next instanceof IOException) throw new IOException(((IOException) next).getMessage(), (IOException) next);
            if (next instanceof RuntimeException) throw (RuntimeException) next;
            throw new IOException("The file could not be read to its end", (Throwable) next);
        }

        @Override public int read() throws IOException { return fill() ? block[at++] & 0xff : -1; }

        @Override public int read(byte[] target, int offset, int length) throws IOException {
            if (length == 0) return 0;
            if (!fill()) return -1;
            int count = Math.min(length, block.length - at);
            System.arraycopy(block, at, target, offset, count);
            at += count;
            return count;
        }

        @Override public int available() { return closed ? 0 : block.length - at; }

        @Override public void close() {
            if (closed) return;
            closed = true;
            block = END;
            at = 0;
            if (pump.isDone()) return;
            pump.cancel(true);
            blocks.clear();
            // Closing wakes a read that no interrupt reaches, and may have to wait itself.
            THREADS.execute(() -> { try { source.close(); } catch (Exception ignored) { /* it is not read any more */ } });
        }
    }
}
