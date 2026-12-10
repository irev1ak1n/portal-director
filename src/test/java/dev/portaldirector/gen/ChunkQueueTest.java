package dev.portaldirector.gen;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ChunkQueueTest {

    private final List<Runnable> arrivals = new ArrayList<>();
    private final ChunkQueue queue = new ChunkQueue((x, z, arrived) -> arrivals.add(arrived));

    @Test
    void loadsAFewAtATime() {
        for (int x = 0; x < 5; x++) queue.add(x, 0);

        queue.step(2);
        assertEquals(2, arrivals.size());

        arrivals.get(0).run();
        queue.step(2);
        assertEquals(3, arrivals.size());
        assertEquals(1, queue.loaded());
    }

    @Test
    void asksForEachChunkOnce() {
        queue.add(1, -1);
        queue.add(1, -1);

        assertEquals(1, queue.total());
    }

    @Test
    void aChunkThatNeverArrivesIsGivenUp() {
        queue.add(0, 0);
        queue.add(1, 0);
        queue.step(2);
        arrivals.get(0).run();

        for (int tick = 1; tick < ChunkQueue.STALL_TICKS; tick++) assertEquals(0, queue.step(2));
        assertFalse(queue.done());

        assertEquals(1, queue.step(2));
        assertTrue(queue.done());
    }

    @Test
    void theRestStillLoadsAfterGivingUp() {
        queue.add(0, 0);
        queue.add(1, 0);

        for (int tick = 0; tick <= ChunkQueue.STALL_TICKS; tick++) queue.step(1);
        assertEquals(2, arrivals.size());

        arrivals.get(0).run();
        assertEquals(0, queue.loaded());
        assertFalse(queue.done());

        arrivals.get(1).run();
        assertEquals(1, queue.loaded());
        assertTrue(queue.done());
    }

    @Test
    void slowButSteadyLoadingIsNeverGivenUp() {
        for (int x = 0; x < 3; x++) queue.add(x, 0);

        for (int x = 0; x < 3; x++) {
            for (int tick = 0; tick < ChunkQueue.STALL_TICKS - 1; tick++) assertEquals(0, queue.step(1));
            arrivals.get(x).run();
        }

        assertEquals(3, queue.loaded());
    }
}
