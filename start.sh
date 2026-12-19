#!/usr/bin/env bash
set -euo pipefail
umask 077
root="$(cd "$(dirname "$0")" && pwd -P)"
cd "$root"
export PORT="${PORT:-3001}"
export HOSTNAME_BIND="${HOSTNAME_BIND:-127.0.0.1}"
export RENT_DATA_DIR="$(node -e '
 for(const f of [".env.production.local",".env.local",".env.production",".env"])if(require("fs").existsSync(f))process.loadEnvFile(f)
 console.log(require("path").resolve(process.env.RENT_DATA_DIR||"data"))')"
case "$RENT_DATA_DIR/" in "$root/.releases/"*) echo 'Data must live outside .releases' >&2; exit 1;; esac
mkdir -p "$root/.releases" "$RENT_DATA_DIR"
lock="$root/.releases/.deploy-lock"
mkdir "$lock" || { echo "Deployment locked at $lock" >&2; exit 1; }
release=''
probe=''
cleanup(){
  if [[ -n "$probe" ]]; then kill "$probe" 2>/dev/null || true; wait "$probe" || true; fi
  if [[ -n "$release" ]]; then node "$root/scripts/release.cjs" discard "$release"; fi
  rmdir "$lock"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
release="$(mktemp -d "$root/.releases/build.XXXXXXXX")"
touch "$release/.rent-release"
cp -R app components lib scripts middleware.ts next.config.mjs package.json pnpm-lock.yaml postcss.config.mjs tailwind.config.ts tsconfig.json .eslintrc.json "$release/"
for file in .env .env.local .env.production .env.production.local; do
  if [[ -f "$root/$file" ]]; then ln -s "$root/$file" "$release/$file"; fi
done
cd "$release"
pnpm install --frozen-lockfile
node -e "new (require('better-sqlite3'))(':memory:').close()"
if [[ -f "$RENT_DATA_DIR/rent.db" ]]; then pnpm backup; fi
pnpm test
pnpm build
check_port="${RENT_CHECK_PORT:-33991}"
RENT_DATA_DIR="$release/smoke" node node_modules/next/dist/bin/next start -H 127.0.0.1 -p "$check_port" &
probe=$!
node scripts/health.cjs "$check_port" "$(cat .next/BUILD_ID)" empty
kill -0 "$probe"
kill "$probe"
wait "$probe" || true
probe=''
cd "$root"
node scripts/release.cjs publish "$release"
release=''
