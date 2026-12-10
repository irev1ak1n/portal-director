package dev.portaldirector.gen;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashSet;
import java.util.Set;

/** Loads the chunks a job needs, a few at a time, and gives up on ones that never arrive. */
public final class ChunkQueue {

    /** Thirty seconds of ticks without a single chunk arriving. */
    static final int STALL_TICKS = 600;

    public interface Loader {
        void load(int x, int z, Runnable arrived);
    }

    private final Deque<long[]> waiting = new ArrayDeque<>();
    private final Set<Long> asked = new HashSet<>();
    private final Set<Long> outstanding = new HashSet<>();
    private final Loader loader;

    private int total;
    private int loaded;
    private int idle;

    public ChunkQueue(Loader loader) {
        this.loader = loader;
    }

    private static long key(int x, int z) {
        return ((long) x << 32) | (z & 0xFFFFFFFFL);
    }

    /** A chunk that was added before is not loaded twice. */
    public void add(int x, int z) {
        if (!asked.add(key(x, z))) return;

        waiting.add(new long[]{x, z});
        total++;
    }

    /** Call once a tick. Returns how many chunks it just gave up on. */
    public int step(int atOnce) {
        int skipped = 0;

        if (!outstanding.isEmpty() && ++idle >= STALL_TICKS) {
            skipped = outstanding.size();
            outstanding.clear();
            idle = 0;
        }

        while (outstanding.size() < atOnce && !waiting.isEmpty()) {
            long[] c = waiting.poll();
            int x = (int) c[0];
            int z = (int) c[1];
            long key = key(x, z);

            outstanding.add(key);
            loader.load(x, z, () -> arrived(key));
        }

        return skipped;
    }

    private void arrived(long key) {
        if (!outstanding.remove(key)) return;

        loaded++;
        idle = 0;
    }

    public boolean done() {
        return waiting.isEmpty() && outstanding.isEmpty();
    }

    public int loaded() {
        return loaded;
    }

    public int total() {
        return total;
    }
}
