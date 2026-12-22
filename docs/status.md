# Status

## Finished

- 3D main menu, original logo, continue, new game, host, join, quick match, settings, credits
- Lift introduction, three endings, results, restart
- 1 to 6 players, invite links, room codes, ready system, reconnecting for 60 seconds, host migration, spectating, text radio, pointing things out
- Blackwood Facility: nine furnished rooms and corridors, 25 doors
- Five puzzles, shared objectives, separate inventories, items that can be dropped for others
- The Remnant, controlled by the computer or by a player
- Horror director: tracks separation, darkness, hiding, noise from running and recent scares. Eighteen events with irregular gaps. It remembers which ones worked on each player
- Baked light with four bounces for every room. Materials with color, normal, roughness, metal and occlusion maps, compressed for the graphics card. Decals, flashlight shadows, patterned beam that adjusts to distance, dust
- Surfaces built from photo scans
- Survivor and Remnant move with motion capture: shuffle, limp, creep, sprint, walk, run and crouch. Planted feet, reaching arms and breathing. Gloved first person hands
- 31 kinds of recorded sound with direction, distance, walls and echo. Separate effects, ambience and music volumes
- High adds color grading, smooth edges and close-up surface detail. Ultra adds floor reflections, corner shading and glow. Extreme adds a flashlight beam in the air, sharper shadows and extra resolution
- Momentum, crouching, leaning, stamina, footsteps for tile, wet floor and metal
- Solo progress saved every five seconds
- Settings: graphics, resolution scale, brightness calibration, field of view, sensitivity, key rebinding, captions, reduced flashing, reduced jumpscares, reduced motion, fullscreen
- Resolution lowers itself when frames are slow. Only what a sight line can reach is drawn
- Performance display on F3 and a benchmark in Settings

## Not built yet

- Proximity voice chat
- Fear meter and hallucination system, Rapier physics objects, picking up and turning objects, jumping, barricades, dragging teammates, monster cutting power or crawling on ceilings
- Surface streaming, WebGPU, level of detail models
- The other four maps, more equipment, puzzles and modes, hidden rooms, progression, achievements, database, The Other Side, character customization
- Many matches at once on one server, hiding distant positions from clients, installable PWA

## Measured

22 December 2026. Xeon 2.30 GHz, two cores, no graphics card: Chrome drew everything on the processor. High, 1280 x 720. These numbers compare versions. They say nothing about a real graphics card.

| View | Draw calls | Triangles | Frames a second |
| --- | --- | --- | --- |
| Entrance Hall, emergency light | 239 to 76 | 112,054 to 110,304 | 1.22 to 1.22 |
| Ward, power on | 58 to 42 | 72,776 to 89,730 | 1.78 to 1.67 |
| Corridor, power on | 322 to 101 | 202,188 to 117,130 | 0.89 to 1.11 |
| Entrance Hall, power on | 256 to 78 | 135,092 to 107,444 | 1.11 to 1.11 |

On Low the same views went from 2.22, 3.33, 1.89 and 2.44 to 2.00, 3.00, 1.78 and 2.11, about 10% slower. The Remnant or another player in view adds up to 68,000 triangles with shadows.

### On a real graphics card

22 December 2026. RTX 5070, 28 thread processor, Windows, Chrome, 165 Hz screen, window of 1667 x 956. Version 0.4.0, Extreme, drawn at 2083 x 1195. Built-in benchmark, 25 seconds.

| Average | Slowest 1% | Graphics card per frame |
| --- | --- | --- |
| 164.9 FPS | 153.6 FPS | 3.43 ms |

The screen's refresh rate was the limit. Version 0.4.1 raises Extreme from 1.25 to 1.5 times the screen's resolution. No other real graphics card has been measured. 60 frames a second on weaker computers and phones is still a target.

## Known limits

- Full matches have been tested with one, two and six players. The six were test programs, four of them on a bad connection
- Real iPhones, Android phones and controllers have not been tested. Phone play was tested in Chrome at phone size with simulated touch
- The first visit downloads about 17 MB
- Sound was measured by computer. Nobody has listened to the mix yet
