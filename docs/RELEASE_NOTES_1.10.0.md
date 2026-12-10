## PortalDirector 1.10.0

One jar for Paper 1.20 to 26.4. Existing commands, config, scenes and groups work as before. Replace the jar and start the server.

**New**
- Runs on Minecraft 1.20 and newer. Servers on 1.20 to 1.20.4 need Java 17, 1.20.5 to 1.21.11 need Java 21, 26.x needs Java 25.

**Fixed**
- A damaged scene, group, pairing or sequence file is now set aside as `<name>.broken-<date>` instead of being overwritten.
- A group's join block that the running version does not know is kept in `groups.yml`.
- `portaldirector.admin` now grants `portaldirector.arena`.
- A command or sequence no longer waits forever when the server never finishes loading a chunk.
- Crimson and warped nylium count as natural ground, so a portal in a Nether forest no longer needs `force`.

**Notes**
- No Paper builds exist for 1.20.3, 1.21.2 and 26.1. On 26.4 only the server side was tested, because no test client supports it yet.
- FastAsyncWorldEdit has still not been tested.
- Details: docs/COMPATIBILITY.md.
