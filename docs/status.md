# Status

## Finished

- 3D main menu, original logo, continue, new game, host, join, quick match, settings, credits
- Lift introduction, three endings, results, restart
- 1 to 6 players, invite links, room codes, ready system, reconnecting for 60 seconds, host migration, spectating, text radio, pointing things out
- Blackwood Facility: nine furnished rooms and corridors, 25 doors
- Five puzzles, shared objectives, separate inventories, items that can be dropped for others
- The Remnant, controlled by the computer or by a player
- Horror director: tracks separation, darkness, hiding, noise from running and recent scares. Fifteen events, quiet spells, false alarms, some seen by one player only
- Materials with color, normal, roughness, metal and occlusion maps. Decals, contact shadows, flashlight shadows, patterned beam with inertia, eye adaptation, reflections, dust
- High adds color grading and smooth edges. Ultra adds ambient occlusion
- Momentum, crouching, leaning, stamina, footsteps for tile, wet floor and metal, sounds muffled by walls
- Solo progress saved every five seconds
- Settings: graphics, resolution scale, brightness calibration, field of view, sensitivity, key rebinding, captions, reduced flashing, reduced jumpscares, reduced motion, fullscreen
- Resolution lowers itself when frames are slow. Unseen rooms are not drawn

## Not built yet

- Proximity voice chat
- Fear meter and hallucination system, Rapier physics objects, picking up and turning objects, jumping, barricades, dragging teammates, monster cutting power or crawling on ceilings
- Surface streaming, compressed GPU textures, WebGPU, level of detail models
- The other four maps, more equipment, puzzles and modes, hidden rooms, progression, achievements, database, The Other Side, character customization
- Load testing, hiding distant positions from clients, installable PWA

## Measured

- Flashlight shadow pass included, about 200,000 triangles and 300 draw calls in the hall, 73,000 and 62 in the ward
- Frame rates on real graphics cards and phones have not been measured. The build machine has none. The pause menu shows the current frame rate
- A match played by test bots that know every answer took four to six minutes. Human length is untested. The 30 to 60 minute target needs more content

## Known limits

- Full matches have been tested with one and two players
- Real iPhones, Android phones and controllers have not been tested. Phone play was tested in Chrome at phone size with simulated touch
