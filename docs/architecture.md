# Architecture

| Folder | Job |
| --- | --- |
| `shared/map.ts` | The Blackwood floor plan, collision, line of sight, pathfinding |
| `shared/game.ts` | The match: puzzles, items, damage, revival, The Remnant, scare director |
| `shared/room.ts` | Lobby, ready state, host, reconnecting, sending updates |
| `server/index.ts` | HTTP, Socket.IO, room codes, rate limits |
| `client/src/engine.ts` | 3D view, input, interpolation, scares |
| `client/src/materials.ts`, `builder.ts`, `facility.ts`, `models.ts` | Materials, geometry, rooms, characters |
| `client/src/post.ts` | Color grading and ambient occlusion |
| `tools/make_textures.py` | Creates the material files |
| `client/src/App.tsx` | Menus, HUD, puzzle panels |
| `tests/` | Rules, live server and browser tests |

## Who decides what

The server runs each match at 20 ticks a second and sends positions 15 times a second. It decides puzzles, items, damage, doors, revival and endings.

Movement is predicted in the browser. The server checks speed and walls on every update and sends the player back when a move is not possible. Other players are drawn about 110 ms in the past, blended between updates.

Puzzle answers stay on the server. The schematic and journal digits are sent only once a player finds them. Player and Remnant positions are sent to every browser in the match, so a modified browser could reveal them. Hiding distant positions is planned for Phase 4.

Solo play runs the same `Room` class inside the browser.

## The Remnant

States: dormant, wandering, listening, investigating, observing, chasing, searching, retreating, possessed (a player is in control).

It reacts only to what it sees (range, facing, walls, closed doors, flashlight, crouching) and hears (running, doors, dropped items, alarms, levers). It keeps the last place it saw someone. It counts how often each hiding place is used and checks the popular ones.

## Solvable every time

Fuses and the first page are never placed in rooms that start locked. The tests check 300 seeds for this and play 12 seeds from start to finish.
