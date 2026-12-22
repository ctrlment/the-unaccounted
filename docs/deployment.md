# Running and deploying

## On your computer

Install Node.js 22 or newer, then:

```
npm install
npm run dev
```

Open the address Vite prints. For the production version: `npm run build`, then `npm run start`, then open http://localhost:3000.

On Windows, `scripts\install.ps1` and `scripts\start.ps1` do the same. If PowerShell blocks them, run `powershell -ExecutionPolicy Bypass -File scripts\install.ps1`.

## One server for everything

The Node server serves the game and runs the matches, so one machine is enough.

```
docker build -t unaccounted .
docker run -d --restart unless-stopped -p 127.0.0.1:3000:3000 --name unaccounted unaccounted
```

## Public HTTPS address

1. Point a domain or subdomain at the server with a DNS A record.
2. Install Caddy and add this to its Caddyfile, with your own name:

```
play.example.com {
  reverse_proxy 127.0.0.1:3000
}
```

3. Reload Caddy. It gets the certificate itself and passes WebSockets through.

Friends then use `https://play.example.com/?room=CODE`.

## Separate static host

Build with `VITE_SERVER_URL=https://play.example.com npm run build`, upload `dist/public` to the static host, and set `ALLOWED_ORIGINS` on the server to the static host's address.

## Settings

See `.env.example`. The server keeps no accounts, passwords or keys. `VITE_` values end up in the browser, so never put a secret in one.

## The live server

`docs/blueprints/003-public-server.md` explains the VPS setup. To update it, run `sh deploy/release.sh` and push the folder it prints to the `release` branch.
