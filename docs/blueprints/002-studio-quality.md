# 002: Studio quality vertical slice

Tracking issue: open one titled "Studio quality vertical slice" when the repository is created.

## Goal

Make one location look and feel finished before adding more.

## Approach

1. `tools/make_textures.py` simulates surface height, then derives color, normal, roughness and occlusion from it.
2. `client/src/builder.ts` merges geometry by room and material, so a room is a few draw calls and can be hidden.
3. `client/src/facility.ts` furnishes rooms from one fixed random seed, so every player sees the same building.
4. `client/src/post.ts` grades color and adds ambient occlusion.
5. The director in `shared/game.ts` weighs events by what players are doing and never repeats the last five.

## Room stories

- Entrance Hall: luggage packed for an evacuation nobody finished
- Archive: a roll call counted again and again
- Observation: the radio log and the night shift photograph
- Ward: restraints, and a trail leading out toward Containment
- Containment: the claw marks are on the inside

## Done when

- `npm test` and `npm run test:browser` pass
- Screenshots of every room have been reviewed on High and Medium
