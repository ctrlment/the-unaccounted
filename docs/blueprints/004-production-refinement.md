# 004: Production refinement

Tracking issue: #4

## Goal

Raise picture, sound, animation, scares and multiplayer reliability while drawing less each frame.

## Approach

1. Light is calculated once by `tools/bake.c`, a small path tracer, and stored with the level. The browser only scales it by each room's power.
2. Large surfaces read the light from `light.webp`. Furniture stores it per corner. Moving things read a grid of light samples.
3. Doors, lamps and beacons are drawn in groups. A room, corridor section or door is drawn only when a sight line from the camera can reach it.
4. Flashlight shadows are redrawn only when the camera or something nearby moves.
5. Characters are sculpted by `tools/sculpt.py`, then moved by a skeleton. Feet stay planted and step when needed. Arms and legs are solved from where hands and feet should be.
6. Sounds are recordings, placed in 3D, dulled by walls and given an echo that depends on the space.
7. The director remembers which scares worked on which player. Gaps between scares follow no fixed rhythm.
8. `F3` shows live measurements. Settings has a 25 second benchmark.

## Done when

- All tests in `docs/testing.md` pass
- Photos from the same cameras as the previous version have been compared
- Measurements name the machine they were taken on
