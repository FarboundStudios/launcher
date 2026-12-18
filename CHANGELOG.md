# Changelog

## 1.0.9 - 2026-12-17

### Fixed

- American Truck Simulator: other players could not be shown. Until the look of a player's truck had arrived, the plugin created an ETS2 truck (DAF XF) that does not exist in ATS, which stopped the display of every other player until the game was restarted. ATS now uses its own stock truck (Peterbilt 579).
- Euro Truck Simulator 2 1.62.4.2: the game could crash (memory corruption) as soon as it built another player's truck or trailer carrying cables or similar animated accessories. An internal address was wrong for this game version.

## 1.0.8 - 2026-12-17

### Added

- American Truck Simulator (beta). The launcher finds ATS next to ETS2, checks its own game version (ATS 1.62.3.2), and joins ATS servers (HVMP Server 1.1.4 or later). The server list shows an ETS2 or ATS badge and has ETS2 and ATS filters.
- The settings list ETS2 and ATS installations separately, each with its version and folder (Scan and Choose folder apply to the game shown).
- A server can now refuse a truck or trailer that uses a mod it does not provide (HVMP Server 1.1.4, `VEHICLE_POLICY`). You are disconnected, a large alert in the launcher explains why and names the file, and a message appears in the game HUD (the plugin receives it through a new local packet). Use a profile without modded vehicles to join.
- Two demo servers are offered by default, "ETS2 Demo HeavyMP" and "ATS Demo HeavyMP", marked Official. You can remove them from the list.

### Changed

- The telemetry plugin supports both games from a single build: ATS uses its own address set, checked against the exact game build before anything is patched.
- Requires HVMP Server 1.1.4 for ATS servers. ETS2 servers keep working with HVMP Server 1.1.3 or later.

## 1.0.7 - 2026-12-15

### Changed

- Support Euro Truck Simulator 2 **1.62.4.2**. Servers must run HVMP Server 1.1.3 or later; a launcher for 1.62.4.2 does not join servers still on 1.62.3.3s.

## 1.0.6 - 2026-12-15

### Added

- Support the server `DEV_TOOLS` setting (HVMP Server 1.1.2): the ETS2 console and developer keys are allowed or blocked while you are connected, and your own settings are restored afterwards.

### Changed

- Smoother motion of other players' vehicles, to reduce short stutters.

### Fixed

- Other players' trucks now draw their shadow in sunlight.
- AI traffic collisions now apply to every connected player, not only the player supplying the traffic.

## 1.0.5 - 2026-12-04

### Added

- The local status (`http://127.0.0.1:34062/events`) names the joined server, for local tools. See `docs/player-info.md`.
- Show the launcher version in the title bar and enable automatic launcher updates by default for the Windows installer build using its configured GitHub Releases repository.
- Add an option to automatically download verified files for the selected server.

- Open per-server pages showing branding, descriptions, community links, collision and AI traffic status, and optional mod allowlists with Workshop and local acquisition links.
- Display collision and AI traffic status on server list rows.
- Choose an ETS2 career for optional mods. The launcher mounts only approved, career-enabled mods declaring `mp_mod_optional: true`, in the order specified by the server.
- View and uninstall cached files per server and move the shared content cache. A compatible Windows native bridge is required when using a custom game home or relocated cache.

### Changed

- Request Windows administrator access when opening the installed or portable launcher so HeavyMP can install its ETS2 plugin in protected game folders.

- Allow player-installed optional mod archives up to 10 GiB.
- Use a launcher-themed ETS2 career picker with a scrollable career list, keyboard selection, and a shared-mods-only option.

- Reuse valid cached archives and remove superseded files after a successful server update when no other cached server needs them.

- Show checking, download and verification progress per server. Play becomes available when the required files are ready.
- Keep shared content outside the normal ETS2 mod folder and stage it for the selected session.
- Support multiple instances on the same host and retain server selection and readiness separately per address.
- Distinguish the launcher’s network connection from the game bridge confirming a playable session.

### Fixed

- Bundle the ETS2 bridge that supports Steam’s `-homedir` option and managed caches on other drives. Packaging now rejects an incompatible bridge.
- Recover from a deleted server cache and allow selecting a new cache folder when the previous drive is unavailable.
