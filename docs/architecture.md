# Architecture

| Folder | Job |
| --- | --- |
| `shared/map.ts` | The Blackwood floor plan, collision, line of sight, pathfinding |
| `shared/game.ts` | The match: puzzles, items, damage, revival, The Remnant, scare director |
| `shared/room.ts` | Lobby, ready state, host, reconnecting, sending updates |
| `server/index.ts` | HTTP, Socket.IO, room codes, rate limits |
| `client/src/engine.ts` | 3D view, input, interpolation, scares |
| `client/src/materials.ts`, `builder.ts`, `facility.ts`, `models.ts` | Materials, geometry, rooms, characters |
| `client/src/level.ts`, `lighting.ts` | Loads the prepared level and applies baked light |
| `client/src/rig.ts` | Skeletons, walking, reaching, breathing |
| `client/src/audio.ts` | Recorded and synthesised sound in 3D |
| `client/src/perf.ts` | Live measurements |
| `client/src/post.ts` | Color grading, corner shading, light in the air, glow |
| `client/src/mirror.ts` | Floor reflections |
| `tools/` | Creates materials, characters, packed sounds and the baked level |
| `client/src/App.tsx` | Menus, HUD, puzzle panels |
| `tests/` | See `docs/testing.md` |

## Who decides what

The server runs each match in fixed steps, 20 a second, and sends positions 15 times a second. It decides puzzles, items, damage, doors, revival and endings.

Movement is predicted in the browser. The server checks speed and walls on every update and sends the player back when a move is not possible. Other players are drawn about 110 ms in the past, blended between updates.

Puzzle answers stay on the server. The schematic and journal digits are sent only once a player finds them. Player and Remnant positions are sent to every browser in the match, so a modified browser could reveal them. Hiding distant positions is planned for Phase 4.

Solo play runs the same `Room` class inside the browser.

## The Remnant

States: dormant, wandering, listening, investigating, observing, chasing, searching, retreating, possessed (a player is in control).

It reacts only to what it sees (range, facing, walls, closed doors, flashlight, crouching) and hears (running, doors, dropped items, alarms, levers). It keeps the last place it saw someone. It counts how often each hiding place is used and checks the popular ones.

## Solvable every time

Fuses and the first page are never placed in rooms that start locked. The tests check 300 seeds for this and play 12 seeds from start to finish.

## Changing the building

The level is prepared ahead of time. After editing `shared/map.ts`, `facility.ts` or `builder.ts`, run `npm run assets:level` (needs `gcc`; 96 rays per point, about an hour and a half on two cores). For the full 1,024 rays use a graphics card, see below. Without it the picture will not match the walls.

| Edited | Run |
| --- | --- |
| Building or furniture | `npm run assets:level` |
| Characters or gloves | `npm run assets:characters` (Python with numpy, scikit-image, fast-simplification) |
| Files in `assets/scans/` or `tools/make_textures.py` | `npm run assets:materials` (needs `toktx` from KTX-Software) |
| Motion capture | `python3 tools/motion.py <folder of BVH files> client/public/models/motion.bin` |

## Calculating the light on a graphics card

1. `npm run assets:level` with `keep` as the last argument writes `dist/bake/scene.raw`. Compress it to `scene.gz`.
2. Compile `tools/bake.c` with `clang --target=wasm32 -O3 -ffast-math -msimd128 -nostdlib -mbulk-memory -Wl,--no-entry` to `bake.wasm`. It sorts the triangles for the search.
3. Put both files where a browser may fetch them. Run `tools/gpu/bake.js` in a page's console, then `gpuBake(address, 1024)`.
4. Save `gbake.out` as `dist/bake/light.raw` and run the level tool with `keep` again.

An RTX 5070 took about 12 minutes for 2,564,389 points in December 2026.
