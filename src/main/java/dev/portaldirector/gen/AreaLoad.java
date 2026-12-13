package dev.portaldirector.gen;

import dev.portaldirector.util.Tasks;
import org.bukkit.World;
import org.bukkit.plugin.Plugin;
import org.bukkit.scheduler.BukkitTask;

import java.util.concurrent.CompletableFuture;

/**
 * Loads a rectangle of chunks a few at a time, off the main thread, and keeps them loaded until the caller releases the
 * returned hold. Nothing here waits for a chunk on the server thread.
 */
public final class AreaLoad {

    /** How many chunk requests are open at the same time. */
    public static final int AT_ONCE = 8;

    private AreaLoad() {
    }

    public static CompletableFuture<ChunkHold> load(Plugin plugin, World world, int x0, int z0, int x1, int z1) {
        CompletableFuture<ChunkHold> result = new CompletableFuture<>();
        ChunkHold hold = new ChunkHold(plugin, world);
        boolean[] failed = {false};
        ChunkQueue queue = new ChunkQueue((x, z, arrived) -> world.getChunkAtAsync(x, z, true).whenComplete((chunk, err) ->
                Tasks.mainThread(plugin, () -> {
                    if (err != null) failed[0] = true;
                    else hold.add(x, z);

                    arrived.run();
                })));

        for (int x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) {
            for (int z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) queue.add(x, z);
        }

        BukkitTask[] task = new BukkitTask[1];
        task[0] = plugin.getServer().getScheduler().runTaskTimer(plugin, () -> {
            int skipped = queue.step(AT_ONCE);

            if (skipped > 0 || failed[0]) {
                task[0].cancel();
                hold.releaseAll();
                result.completeExceptionally(new IllegalStateException("The area did not load"));
            } else if (queue.done()) {
                task[0].cancel();
                result.complete(hold);
            }
        }, 0L, 1L);

        return result;
    }
}
