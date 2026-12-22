# 005: Scanned materials and captured motion

Tracking issue: #5

## Goal

Replace the surfaces and movement that still looked computer made.

## Approach

1. Every surface starts from photo scans in `assets/scans/`. `tools/make_textures.py` keeps the building's layout: a painted wall above seven rows of tile, a chequer floor with shuffled tiles, a tiled ceiling with one gap. It adds stains, puddles and dirt.
2. `tools/motion.py` cuts motion capture into strides and stores them in `models/motion.bin`. Each stride runs from one left step to the next, so clips blend without tripping.
3. `client/src/rig.ts` plays strides by distance travelled, not by time. A foot stays where it lands while it carries weight. Standing still, reaching, falling and looking around are still calculated.
4. The Remnant has skin over its ribs and wears a torn hospital gown.

## Done when

- `npm run test:motion` shows planted feet drifting under 0.25 m/s in every gait
- All tests in `docs/testing.md` pass
- Draw calls and triangles have not grown
