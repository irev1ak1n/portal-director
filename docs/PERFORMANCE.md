# Performance

How PortalDirector is measured, what the numbers were before and after the engineering upgrade, and what is still unproven.

## How to measure

Two tools, both in the repository. Neither needs a plugin other than PortalDirector.

**Microbenchmarks (no server).** Times the planners, the scene writer and the explosion check on a synthetic flat world.

```powershell
.\gradlew benchmark -PbenchLabel=mylabel
```

Results are written to `build/benchmarks/<name>-mylabel.txt`.

**Live benchmark (real Paper server, bots).** Starts an isolated server on 127.0.0.1, builds and clears scenes of several sizes, runs TNT Strike and Sky Army with bots, restarts the server with a 250 portal scene and writes `bot-test/reports/benchmark-<label>.json`.

```powershell
cd bot-test
node benchmark.js --label mylabel --jar path\to\PortalDirector.jar --sizes 10,30,100,250 --players 10,20,40
```

Tick times come from the vanilla `tick query` command, which reports the last 100 ticks. The "worst 99th percentile" is the worst value seen across samples, not the single slowest tick. Bots are simulated players, not real clients, so they do not show what real clients cost the server (chunk sending, client lag, network).

For a real server, [Spark](https://spark.lucko.me) is the right tool: run `/spark profiler start`, do the thing, then `/spark profiler stop`. PortalDirector does not depend on Spark, and `/pd diagnostics` shows its own counters without it.

## Conditions

- Paper 26.3 build 231, `-Xmx3000M`, view and simulation distance 2, 127.0.0.1 only
- Intel Core Ultra 9 185H, 22 logical CPUs, 31 GB RAM, Windows 11
- Java 25 for the server, JDK 21 only to run Gradle
- 3 cycles for each portal count, 1 run each for TNT Strike, Sky Army and the restart
- The microbenchmarks report the median of 7 runs

## Results

"Before" is the 1.8.0 jar. "After" is the same code with the upgrade so far (background scene saves, atomic writes, portal index, chunk tickets that cannot leak, cached terrain during planning, diagnostics, SQLite journal).

### Planning only (microbenchmark)

| Portals | Before | After |
|---|---|---|
| 100 | 1.6 ms | 1.3 ms |
| 250 | 6.2 ms | 4.2 ms |
| 500 | 19.8 ms | 7.5 ms |
| 1000 | 81.7 ms | 14.6 ms |

Planning is no longer superlinear. It was already cheap below 500 portals, so players will only feel this on very large scenes.

### Saving a scene (microbenchmark)

| Portals | Before | After |
|---|---|---|
| 30 | 22.4 ms | 15.0 ms |
| 100 | 28.5 ms | 16.5 ms |
| 250 | 25.3 ms | 14.8 ms |
| 500 | 39.4 ms | 31.0 ms |

This microbenchmark times the file write itself, so it only shows that the faster file writer is a little cheaper. The real change is where the write runs: in the plugin the main thread now only takes a snapshot of the scene and a background thread writes it. **The main thread cost of that snapshot was not measured separately**, so the claim "saves no longer block the main thread" rests on the code and the tests, not on a number.

### Explosion check (microbenchmark)

| Portals | Before | After |
|---|---|---|
| 100 | 0.39 ms | 0.49 ms |
| 250 | 0.86 ms | 0.99 ms |
| 500 | 1.10 ms | 1.06 ms |
| 1000 | 0.55 ms | 0.92 ms |

No improvement. The differences are within the run to run noise of this machine, and the explosion check was already under 1.2 ms. The portal index was not shown to help here.

### Live server

| Portals | Build before | Build after | Clear before | Clear after | Worst 99th percentile tick before | after |
|---|---|---|---|---|---|---|
| 10 | 626 ms | 619 ms | 75 ms | 77 ms | 9796 ms | 283 ms |
| 30 | 1271 ms | 1275 ms | 131 ms | 126 ms | 52 ms | 39 ms |
| 100 | 2957 ms | 2910 ms | 303 ms | 312 ms | 37 ms | 27 ms |
| 250 | 4722 ms | 4678 ms | 662 ms | 668 ms | 62 ms | 28 ms |

The 10 portal rows include the first cycle while the world is still loading, which is why they are large. They vary a lot between runs and should not be compared.

Build and clear times did not change: they are limited by the per tick block budget and the delayed build, not by planning or saving. The worst tick at 100 and 250 portals is lower after, which fits the saves moving off the main thread, but this is one run with 3 cycles per size and is not strong evidence.

| Scenario | Before | After |
|---|---|---|
| TNT Strike, 20 portals, safe mode | 11.4 s, 137 minecarts, worst average tick 24.5 ms, cleanup 36 ms | 11.9 s, 156 minecarts, worst average tick 23.9 ms, cleanup 68 ms |
| Sky Army 10 players | ready in 6.2 s, worst 99th percentile 60 ms | 5.8 s, 94 ms |
| Sky Army 20 players | 8.9 s, 111 ms | 10.0 s, 95 ms |
| Sky Army 40 players | 18.8 s, 125 ms | 16.8 s, 104 ms |
| Restart with 250 portals | shutdown 2.3 s, all 250 back, clear 649 ms | shutdown 2.4 s, all 250 back, clear 640 ms |

The TNT minecart count differs because the strike is random. Sky Army differences are inside the noise of one run. Neither run logged an error or a warning.

## What this does and does not show

- Proven by measurement: planning scales much better (about 5.6 times faster at 1000 portals).
- Not shown by measurement: faster builds, faster clears, faster explosions, a smaller worst tick (one run, small effect).
- Shown by code and tests only: saves run in the background, written files are atomic, a cancelled job cannot leave a chunk ticket behind.
- Not tested: more than 40 simulated players, real clients, other servers, Folia, long running servers (hours), memory over time. The final heap numbers (13 MB before, 214 MB after) are a single reading taken at different points in garbage collection and mean nothing.
- The 100 or more real player case is not claimed. Bots do not render chunks or send input like real players.

## Recommendations

- Leave `performance.async-saves` on (the default).
- Keep the per tick block budget (`generate.blocks-per-tick`, 400 by default) low on a busy server. Build time grows with it, tick time grows with it too.
- Build very large scenes in several `/pd create` runs rather than one if the server is also busy with players.
- When something feels slow, run `/pd diagnostics` first, then a Spark profile.

## 1.9.0 against 1.10.0

Supporting older versions lowered the compile target from Java 25 and the Paper 26.3 API to Java 17 and the 1.20 API. This checks that nothing got slower. Both jars ran the live benchmark twice each, alternating, on Paper 26.3 build 273, otherwise with the conditions above. Another Minecraft server was running on the machine, so treat small differences as noise. These runs were made before the later change that gives up on chunks which never load.

Mean time over 3 cycles, shown as run 1 / run 2:

| Step | 1.9.0 | 1.10.0 |
|---|---|---|
| Build 10 portals | 622 / 636 ms | 640 / 622 ms |
| Build 30 portals | 1263 / 1307 ms | 1282 / 1263 ms |
| Build 100 portals | 2930 / 2957 ms | 2937 / 2928 ms |
| Build 250 portals | 4696 / 4711 ms | 4689 / 4667 ms |
| Clear 100 portals | 322 / 319 ms | 324 / 340 ms |
| Clear 250 portals | 678 / 667 ms | 680 / 685 ms |
| TNT Strike | 10.2 / 11.0 s | 11.0 / 10.9 s |
| Sky Army, 10 bots, ready | 6.8 / 5.4 s | 5.5 / 5.4 s |
| Sky Army, 20 bots, ready | 9.1 / 9.7 s | 9.3 / 11.3 s |
| Sky Army, 40 bots, ready | 18.7 / 19.3 s | 25.3 / 16.9 s |
| Shutdown with 250 portals | 2.5 / 2.6 s | 2.6 / 2.9 s |

Time the server spends enabling the plugin, 6 starts each, alternating: 1.9.0 median 770 ms (657 to 947), 1.10.0 median 712 ms (647 to 877).

All four runs kept all 250 portals over the restart and logged no warnings and no errors.

- Build and clear times match within the difference between two runs of the same jar.
- **Tick times and memory could not be compared.** Two runs of the same jar differed by several times (worst 99th percentile tick with 10 Sky Army bots: 129 ms and 1951 ms on 1.10.0), so no claim is made about them either way.
- Performance was measured on 26.3 only. Older versions were tested for behaviour, not speed.

## Nether pairing under load

Pairing used to load the whole Nether search area (about 60 chunks) on the server thread in one tick. A burst of portals could freeze the server for tens of seconds. Pairing now loads that area asynchronously, 8 chunks at a time, one portal at a time, and builds the Nether portal only once the chunks are in. The Nether arrival of the sequence works the same way.

Measured on Paper 1.21.11, offline localhost server, portals 80 blocks apart, Overworld pre-generated, all portals created in one burst. Stall is the longest gap in a `list` probe sent every 50 ms. Before is the 1.10.0 release jar.

| Portals | Longest stall before | Longest stall after | Watchdog dumps before / after | Plugin errors before / after |
|---|---|---|---|---|
| 10 | 3.0 s | 0.3 s | 0 / 0 | 0 / 0 |
| 30 | 5.2 s | 2.7 s | 0 / 0 | 0 / 0 |
| 50 | 17.0 s | 0.7 s | 2 / 0 | 16 / 0 |
| 100 | 43.5 s | 1.1 s | 7 / 0 | 65 / 0 |

The 30-portal "after" figure comes from a run whose cleanup step overlapped the batch. The 50 and 100 runs were repeated with a 20 s settle. Heap after a forced GC at 100 portals: 425 MB before, 6 MB after.

The trade-off: a batch of small size now takes longer in total (for example 50 portals in 19 s against 16 s, 10 portals in 10 s against 3 s) because the work is spread over many ticks. Single portals link in about the same time.

Some portals in a crowded Nether are refused with "no safe room". That is intended and happens before and after (5 of 100 before, 4 of 100 after in the repeat run).

Saved pairs were checked after each run (`bot-test/pairing-verify.js`): every pair points at a real Nether portal, no partner is shared, none overlap, and a restart loads cleanly. Rerun the benchmark with `bot-test/pairing-benchmark.js`.

Not measured: Paper 26.3 pairing numbers. The gameplay suites pass there, the benchmark was only run on 1.21.11.

## Skipped unit tests

Two of 242 unit tests are skipped: `BuildAndRestoreTest.buildsFrameAndActiveInteriorOnBothAxes` and `removalRestoresTheTerrainButNotBlocksChangedLater`. MockBukkit does not implement `BlockMock.isPassable`, which the terrain scan calls, so the mock throws `UnimplementedOperationException` and JUnit reports a skip. The same build and restore code runs against real servers in the compatibility suite.
