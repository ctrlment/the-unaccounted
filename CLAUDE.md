# The Unaccounted

Browser horror game. React, TypeScript, Three.js, Node, Socket.IO.

## Rules

- No comments anywhere in code. Explanations go in `docs/`.
- Every piece of work needs a blueprint in `docs/blueprints/` and a tracking issue before it is done.
- Game rules live in `shared/` only. The server and solo play run the same code.
- Never send puzzle answers to a client before the player has found them.

## Docs

- `docs/architecture.md`: how the parts fit and what the server trusts
- `docs/deployment.md`: running it, hosting it, custom domains, HTTPS
- `docs/status.md`: what is finished and what is not
- `docs/testing.md`: the tests, the bad connection, measuring speed
- `docs/asset-licenses.md`: where art, sound and fonts come from, and what is missing
- `docs/blueprints/001-playable-foundation.md`: Phase 1
- `docs/blueprints/002-studio-quality.md`: materials, lighting, director, interface
- `docs/blueprints/003-public-server.md`: the live server and how updates reach it
- `docs/blueprints/004-production-refinement.md`: baked light, skeletons, recorded sound, measurement
- `docs/blueprints/005-scanned-materials-and-motion.md`: photo scans, motion capture, the gown
- `docs/blueprints/006-pc-graphics.md`: Extreme graphics, reflections, light calculated on a graphics card
- `docs/blueprints/007-codex-builder.md`: how ChatGPT's Codex works here. Its instructions are in `AGENTS.md`
