# The Unaccounted

Instructions for Codex. `CLAUDE.md` holds the project's rules and the list of docs. Read it first and follow it. If the two files disagree, `CLAUDE.md` wins.

## Setup

Node.js 22 or newer. Run `npm ci`. No keys or secrets are needed.

## Before handing work back

- `npm test` takes about four minutes, mostly the six player match. Let it finish.
- `npm run build` also checks types.
- For anything a player sees or hears, run the matching browser test in `docs/testing.md`.
- Say which checks ran and which did not.

## Sharing the repository

Claude works here too.

- Start from the newest `main`, on a branch named `codex/` plus a short description.
- Open a pull request into `main`. Never push to `main` directly.
- Never push to `release`. The live server updates itself from it. Only the owner decides when to release.
- Check open pull requests first. If one touches the same files, stop and say so.
- One task for each pull request, with its blueprint and tracking issue linked.

## Limits

- Never commit keys, passwords or `.env` files. This repository is public.
- Do not change `deploy/` unless the task is about deployment. The server also runs another game.
- Record the source and license of every new asset in `docs/asset-licenses.md`.
