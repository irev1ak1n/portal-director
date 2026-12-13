# Compatibility

One jar, `PortalDirector-1.10.0.jar`, runs on Paper 1.20 to 26.4. It uses only API that exists in Paper 1.20, with no version adapters, reflection or server internals.

## Results by version

Measured on GitHub Actions (Linux) on 2026-12-10, commit `fa424a6`. "Gameplay" is the compatibility suite (83 checks with up to four connected test clients). "Arena" is arena save and restore with a real WorldEdit (9 checks). No version logged a plugin error.

| Minecraft | Paper build | Java | Test client | WorldEdit | Gameplay | Arena |
|---|---|---|---|---|---|---|
| 1.20 | 17 | 17 | 1.20.1 | 7.3.0 | 83/83 | 9/9 |
| 1.20.1 | 196 | 17 | 1.20.1 | 7.3.0 | 83/83 | 9/9 |
| 1.20.2 | 318 | 17 | 1.20.2 | 7.3.0 | 83/83 | 9/9 |
| 1.20.3 | no Paper build | | | | | |
| 1.20.4 | 499 | 17 | 1.20.4 | 7.3.0 | 83/83 | 9/9 |
| 1.20.5 | 22 (alpha) | 21 | 1.20.6 | newest | 83/83 | 9/9 |
| 1.20.6 | 151 | 21 | 1.20.6 | newest | 83/83 | 9/9 |
| 1.21 | 130 | 21 | 1.21.1 | newest | 83/83 | 9/9 |
| 1.21.1 | 133 | 21 | 1.21.1 | newest | 83/83 | 9/9 |
| 1.21.2 | no Paper build | | | | | |
| 1.21.3 | 83 | 21 | 1.21.3 | newest | 83/83 | 9/9 |
| 1.21.4 | 232 | 21 | 1.21.4 | 7.4.2 | 83/83 | 9/9 |
| 1.21.5 | 114 (alpha) | 21 | 1.21.5 | 7.4.2 | 83/83 | 9/9 |
| 1.21.6 | 48 | 21 | 1.21.6 | 7.4.2 | 83/83 | 9/9 |
| 1.21.7 | 32 | 21 | 1.21.8 | 7.4.2 | 83/83 | 9/9 |
| 1.21.8 | 60 | 21 | 1.21.8 | 7.4.2 | 83/83 | 9/9 |
| 1.21.9 | 59 (alpha) | 21 | 1.21.9 | 7.4.2 | 83/83 | 9/9 |
| 1.21.10 | 130 | 21 | 1.21.9 | 7.4.2 | 83/83 | 9/9 |
| 1.21.11 | 132 | 21 | 1.21.11 | 7.4.2 | 83/83 | 9/9 |
| 26.1 | no Paper build | | | | | |
| 26.1.1 | 29 (alpha) | 25 | 26.1.2 | newest | 83/83 | 9/9 |
| 26.1.2 | 74 | 25 | 26.1.2 | newest | 83/83 | 9/9 |
| 26.2 | 135 | 25 | 26.2 | newest | 83/83 | 9/9 |
| 26.3 | 273 | 25 | 26.3 | newest | 83/83 | 9/9 |
| 26.4 | 58 (alpha) | 25 | none yet | none yet | **43/43 server only** | not tested |

Where one test client version covers two server versions, both speak the same network protocol.

WorldEdit is optional and only used by `/pd take arena`. Pick a build that matches your server's Java: the newest builds listed for a version do not always run on the Java that version normally uses. The versions above are the ones that loaded in testing.

## The other suites

The repository has 13 more suites, each covering one feature in depth. All 15 suites were run on six versions. Failed suites were fixed and run again, so the results come from commits `57893db` to `fa424a6`. The only plugin change in that range treats nylium as natural ground.

| Minecraft | Result |
|---|---|
| 1.20.6, 1.21.4, 1.21.11, 26.3 | all 15 suites pass |
| 1.20, 1.20.1 | compat, arena, facing, takes, preview and sky-army pass; the other 9 did not finish |


A later full local run on 1.21.11 and 26.3 (release audit, Dec 2026) gave 26.3 all 15 suites passing. On 1.21.11 the first pass failed 7 suites while the machine was busy; a second pass passed all but two checks, and a third passed reveal. One check in sky-army ("players face outward") still fails locally on 1.21.11 about half the time: the server reports a wrong or missing yaw for one or two of ten bots. It passes on CI and on 26.3, and the plugin sets the yaw on teleport, so it is probably a test-client race, but it was not proven. On a slow machine the first Nether pairing of a portal loads about 60 chunks in one tick, which can trigger Paper's 10 second watchdog warning (no crash).

On 1.20 and 1.20.1 the other nine suites stopped because Paper itself froze inside the vanilla `/forceload` command on a new world, before the plugin was asked to do anything. Those features are covered there only as far as the gameplay suite checks them. These versions have no `tick query` command, so Sky Army tick time is not checked on them.

## What was checked

| Feature | 1.20 to 26.3 | 26.4 |
|---|---|---|
| Start-up, diagnostics, settings, invalid input | yes | yes |
| Permissions and tab completion | yes | no |
| Single portal, Nether pairing, removal | yes | yes |
| All four layouts, clear, ground restore | yes | yes |
| Delayed reveal, stop, a player leaving | yes | stop and reveal only |
| Groups, join blocks, enrollment | yes | no |
| Preparing, hiding, travel through portals | yes | no |
| TNT minecarts, safe and real, portal protection | yes | yes |
| TNT Strike | yes | yes |
| Sky Army, Nether Arrival, disconnect during a sequence | yes | no |
| Preview seen only by its owner | yes | no |
| Takes | yes | no |
| Restart persistence and recovery after a killed server | yes | yes, except takes and groups |
| Arena save and restore with WorldEdit | yes | no |

26.4 cannot be joined by a test client yet: Mineflayer, MCProtocolLib and ViaVersion all stop at 26.3. Treat player features there as unverified.

## Not tested

- Nothing was looked at in a real Minecraft client. The test clients are protocol level bots, so how scenes look is unverified.
- FastAsyncWorldEdit.
- Spigot and Folia, which are not supported.
- Performance on versions other than 26.3. See [PERFORMANCE.md](PERFORMANCE.md).

## Running the tests

```bash
./gradlew build
cd bot-test
npm ci
PD_ACCEPT_EULA=true node matrix.js                          # every version, gameplay suite
PD_ACCEPT_EULA=true node matrix.js 1.20 26.3 --suites all   # every suite on two versions
```

Setting `PD_ACCEPT_EULA=true` accepts the Minecraft EULA for the throwaway test servers. The runner downloads each Paper build and checks its checksum, starts it in offline mode on a free port bound to 127.0.0.1, and writes results to `PD_COMPAT_HOME` (default `mc-compat` next to the repository). It needs Java 17, 21 and 25; point `PD_JAVA17`, `PD_JAVA21` and `PD_JAVA25` at them if they are not found.

On GitHub, the "Server compatibility" workflow runs the gameplay and arena suites on every version, and can be started by hand with other suites or versions.
