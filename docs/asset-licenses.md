# Asset licenses

| Asset | Source | License |
| --- | --- | --- |
| Materials in `client/public/tex/` | Made by `tools/make_textures.py` | Project owner |
| Models, characters, signs, logo, icon | Made by this project's code | Project owner |
| Sound effects and ambience | Synthesised in `client/src/audio.ts` | Project owner |
| Story, documents and text | Written for this project | Project owner |
| Barlow Condensed | Google Fonts, loaded at run time | SIL OFL 1.1 |
| Special Elite | Google Fonts, loaded at run time | Apache 2.0 |
| three, react, react-dom, socket.io | npm | MIT |

No downloaded models or photo-scanned textures are used. ambientCG and Poly Haven, both public domain, were not reachable from the build environment. To use one of their materials, export color, normal and packed occlusion/roughness/metal maps under the same file names in `client/public/tex/`.
