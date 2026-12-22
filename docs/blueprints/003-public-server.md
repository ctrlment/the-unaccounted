# 003: Public server

## Goal

Put the game online at its own HTTPS address on the VPS that already runs Pickup Football, without changing that game.

## Plan

1. `deploy/release.sh` builds the game into a folder that holds only what the server needs. It is pushed to the `release` branch.
2. A schedule on the VPS checks `release` every five minutes and runs `deploy/install.sh`.
3. The game runs as `unaccounted.service` on `127.0.0.1:8090`, as `nobody`, with a memory limit. Football stays on 8080.
4. Caddy serves `the-unaccounted.zap.cloud` and `unaccounted.147-189-170-175.sslip.io` from its own file in `/etc/caddy/sites/`.
5. Football's installer overwrites `/etc/caddy/Caddyfile`. The schedule puts the import line back within five minutes.
6. Every config change is validated first. If it fails, the previous config is restored.

## Limits

- An update restarts the server and ends matches in progress.
- The VPS log is `/opt/unaccounted/deploy.log`.

## Done when

- Both games load over HTTPS
- Two browsers finish joining and starting a match on the public address
