# Testing to do

Automated tests: `gradle build` in `fabric-mod/` (planner, presets, conditions, storage) and `bun test` (studio).
The release workflow runs the first set.

## Status at 1.3.0

Checked in a real 1.21.11 client (singleplayer, scripted with Fabric's client gametest API):

- Planner and options screens at 427x240 and 320x240, drag and drop, radar, tooltips
- Snapshot contents: potion type, enchantments, Curse of Binding, shulker contents, nearby mobs
- Arm, rejoin, swaps applied and confirmed by the server, plan disarmed, undo
- Main-inventory swaps, armor swap, and a mismatched step reported as skipped
- Low-health automatic preset

These ran just before two last changes, which have not been run in the game:

- `SwapPlanner.computeSwapPlan` was rewritten to plan fewer swaps
- The "Cursed" / "It does not fit there" messages were shortened and turned amber

## Still to test

- [ ] Repeat arm, rejoin and undo with the new swap planner. Escape Sort should list no needless swaps
- [ ] A plan armed for one world or server does nothing on another (unit tested only)
- [ ] A real multiplayer server, including a slow join and a proxy network (Velocity/BungeeCord) that switches servers
- [ ] A server with anti-cheat, at each speed setting
- [ ] Opening a chest during a plan pauses it, and closing the chest resumes it
- [ ] Stop key (K) halfway through a plan, then undo (J)
- [ ] "Stop below" health limit
- [ ] Dying, or joining while dead, with a plan armed
- [ ] Kill the game process, restart, and check the snapshot shows "Recovered after a crash"
- [ ] Lava, falling/gliding and nearby-player automatic presets
- [ ] "On this server: Off" stops both armed plans and automatic presets
- [ ] History: browse older snapshots, "Use this layout"
- [ ] Save, apply and delete a custom preset
- [ ] Mod Menu opens the options screen, and the mod loads without Mod Menu
- [ ] Upgrade from 1.0.1: old snapshot appears, speed moves from instant to 1 per tick
- [ ] Studio: import `last_logoff.json`, export a plan, drop it in `config/slotguard/`, join the right server

## Running the in-game tests

Add `fabricApi { configureTests { createSourceSet = true; enableClientGameTests = true; enableGameTests = false; eula = true } }`
and run `gradle runClientGameTest`. On a slow machine, set view distance to 2, shrink the window before creating a
world, and pass `-Dfabric.client.gametest.disableNetworkSynchronizer=true`, or world loading times out.
