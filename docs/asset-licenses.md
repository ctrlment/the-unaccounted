# Assets

## In the game

| Asset | Source | License | Preparation |
| --- | --- | --- | --- |
| Building, furniture, doors | `client/src/facility.ts`, `models.ts` | Project owner | Merged and quantised by `tools/build-level.ts` |
| Baked light | `tools/bake.c`, 80 rays per point | Project owner | Lossless WebP and per corner values |
| The Remnant, survivor, gloves | `tools/sculpt.py` | Project owner | Reduced to 34,000, 31,000, 8,000 and 6,000 triangles |
| Materials, decals | `tools/make_textures.py` | Project owner | KTX2 from `tools/pack-textures.sh`, WebP as the fallback |
| Antique camera | [Khronos glTF samples](https://github.com/KhronosGroup/glTF-Sample-Assets), by UX3D | CC0. The logo on it is a UX3D trademark | 17.5 MB to 616 KB |
| Teacup | Khronos glTF samples | CC0 | 4.8 MB to 268 KB |
| Recorded sounds | [FilmCow Royalty Free Sound Effects Library](https://github.com/mcdoolz/filmcow-recorded-sounds) | Royalty free for personal and commercial work, no credit needed. Not for national governments, law enforcement or hate groups | Trimmed and packed by `tools/pack-audio.py` |
| Music, voices, breathing, some impacts | Synthesised in `client/src/audio.ts` | Project owner | |
| Story, documents, logo, icon | Written and drawn for this project | Project owner | |
| Barlow Condensed | Google Fonts | SIL OFL 1.1 | |
| Special Elite | Google Fonts | Apache 2.0 | |
| three, react, react-dom, socket.io | npm | MIT | |
| Basis transcoder | three.js | Apache 2.0 | |

The FilmCow page does not say whether the recordings may be passed on as separate files. The game ships them only as one packed file.

## Missing

Poly Haven and ambientCG answered with HTTP 403 from the build environment's network rules, so nothing from them is used.

| Wanted | Now | How to add it |
| --- | --- | --- |
| Scanned plaster, tile, vinyl, ceiling, metal, wood and cloth | Generated materials | Put color, normal and packed occlusion/roughness/metal images in `client/public/tex/` under the existing names. Run `npm run assets:textures` |
| Scanned human and creature models | Sculpted by code | Skinned model with the bone names in `tools/sculpt.py` |
| Motion capture | Movement calculated each frame | Needs an animation mixer in `client/src/rig.ts` |
| Indoor HDRI | Neutral room reflection from three.js | Replace `RoomEnvironment` in `client/src/engine.ts` |
| Recorded voices and creature sounds | Synthesised | Add WAV files and run `tools/pack-audio.py` |
