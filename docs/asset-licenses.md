# Assets

## In the game

| Asset | Source | License | Preparation |
| --- | --- | --- | --- |
| Building, furniture, doors | `client/src/facility.ts`, `models.ts` | Project owner | Merged and quantised by `tools/build-level.ts` |
| Baked light | `tools/bake.c` and `tools/gpu/bake.js`, 1,024 rays per point | Project owner | Lossless WebP and per corner values |
| The Remnant, survivor, gloves | `tools/sculpt.py` | Project owner | Reduced to 42,000, 31,000, 8,000 and 6,000 triangles |
| Scanned surfaces | [Poly Haven](https://polyhaven.com) and [ambientCG](https://ambientcg.com), 512 px copies from [CC0-Public-Domain-Textures](https://github.com/Papyszoo/CC0-Public-Domain-Textures) | CC0 | Kept in `assets/scans/`. Recolored, layered and stained by `tools/make_textures.py`, then KTX2 from `tools/pack-textures.sh`, WebP as the fallback |
| Motion capture | [Carnegie Mellon Graphics Lab](http://mocap.cs.cmu.edu), BVH conversion by Bruce Hahne, from [meshula/cmu-mocap](https://github.com/meshula/cmu-mocap) | Free for all uses, no restrictions from either party | Clips 104_41, 105_24, 77_29, 16_55, 07_01, 35_20 and 136_09, cut to 17 strides and packed to 70 KB by `tools/motion.py` |
| Decals, cracked skin | `tools/make_textures.py` | Project owner | Skin grain uses two ambientCG leather scans |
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

The Poly Haven and ambientCG websites are blocked by the build environment's network rules. The scans here are 512 px copies published on GitHub. The originals go up to 8K.

| Wanted | Now | How to add it |
| --- | --- | --- |
| 2K versions of the scans | 512 px copies | Replace the files in `assets/scans/`, set the source size in `Scan` in `tools/make_textures.py`, then `npm run assets:materials` |
| Scanned human and creature models | Sculpted by code | Skinned model with the bone names in `tools/sculpt.py` |
| Indoor HDRI | Neutral room reflection from three.js | Replace `RoomEnvironment` in `client/src/engine.ts` |
| Recorded voices and creature sounds | Synthesised | Add WAV files and run `tools/pack-audio.py` |
