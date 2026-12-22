set -e
ROOT=${ROOT:-/opt/unaccounted}
CADDY=${CADDY:-/etc/caddy}
UNITS=${UNITS:-/etc/systemd/system}
REPO=$ROOT/repo
cd "$REPO"
NOW=$(git rev-parse HEAD)

if [ "$(cat "$ROOT/deployed" 2>/dev/null)" != "$NOW" ]; then
  npm ci --omit=dev --no-audit --no-fund
  cp "$REPO/unaccounted.service" "$UNITS/unaccounted.service"
  systemctl daemon-reload
  systemctl enable unaccounted
  systemctl restart unaccounted
  echo "$NOW" > "$ROOT/deployed"
  echo "$(date) deployed $NOW"
fi

LINE="import $CADDY/sites/*.caddy"
mkdir -p "$CADDY/sites"
if ! cmp -s "$REPO/unaccounted.caddy" "$CADDY/sites/unaccounted.caddy" || ! grep -qF "$LINE" "$CADDY/Caddyfile"; then
  cp "$CADDY/Caddyfile" "$ROOT/Caddyfile.before"
  cp "$REPO/unaccounted.caddy" "$CADDY/sites/unaccounted.caddy"
  grep -qF "$LINE" "$CADDY/Caddyfile" || printf '\n%s\n' "$LINE" >> "$CADDY/Caddyfile"
  if caddy validate --config "$CADDY/Caddyfile" --adapter caddyfile && systemctl reload caddy; then
    echo "$(date) web address ready"
  else
    cp "$ROOT/Caddyfile.before" "$CADDY/Caddyfile"
    rm -f "$CADDY/sites/unaccounted.caddy"
    systemctl reload caddy || true
    echo "$(date) web address failed, restored the previous config"
    exit 1
  fi
fi
