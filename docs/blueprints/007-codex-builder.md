# 007: Codex as a second builder

Tracking issue: #7

## Goal

Let ChatGPT's Codex work on the game beside Claude without the two overwriting each other or reaching the live server.

## Approach

1. `AGENTS.md`, which Codex reads on its own, points to `CLAUDE.md` so the rules stay in one place.
2. Codex works on `codex/` branches and opens pull requests into `main`.
3. The live server only follows `release`. Merging into `main` does not change the live game.
4. The owner connects GitHub in ChatGPT and gives it this repository only.

These are instructions, not locks. A GitHub branch rule on `main` and `release` would enforce them.

## Done when

- `AGENTS.md` is on `main`
- Codex has opened one pull request that follows it
