set -e
cd "$(dirname "$0")/.."
npm run build
OUT=$(mktemp -d)
mkdir -p "$OUT/dist"
cp -r dist/public dist/server.js "$OUT/dist/"
cp deploy/install.sh deploy/unaccounted.service deploy/unaccounted.caddy "$OUT/"
VERSION=$(node -p "require('./node_modules/socket.io/package.json').version")
printf '{"name":"the-unaccounted-release","private":true,"type":"module","dependencies":{"socket.io":"%s"}}\n' "$VERSION" > "$OUT/package.json"
(cd "$OUT" && npm install --package-lock-only --no-audit --no-fund >/dev/null)
echo "$OUT"
