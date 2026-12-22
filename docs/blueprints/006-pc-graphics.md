# 006: Better graphics on a PC

Tracking issue: #6

## Goal

Use a strong graphics card for things a player notices.

## Approach

1. New tier, Extreme. It draws at least 1.25 times the screen's resolution, uses a 4096 shadow map and lets the nearest friend's flashlight cast shadows.
2. `client/src/mirror.ts` draws the scene from below the floor. The floor shows that picture, sharp where it is wet and blurred where it is dry. Ultra and Extreme.
3. `client/src/post.ts` calculates corner shading at half size and, on Extreme, how much flashlight each point in the air catches. Furniture casts shadows through the beam. Bright lamps glow on Ultra and Extreme.
4. High and above add a fine scratched and pitted layer to surfaces within six metres.
5. The building's light is calculated again: 1,024 rays per point instead of 80, four bounces instead of one, twice the resolution in each direction. `tools/gpu/bake.js` runs this on a graphics card in the browser.
6. A first visit picks Ultra or Extreme when the browser names a card known to be strong. A saved choice is never changed. Slow frames still lower the resolution.

## Done when

- All tests in `docs/testing.md` pass
- Extreme stays under 12 ms a frame on an RTX 5070 at 1920 x 1080
- The graphics card and processor versions of the light tool agree within 1% on average
