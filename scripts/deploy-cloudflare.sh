#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

restore_local() {
  echo ">>> Restoring local 127.0.0.1 dev/test artifacts..."
  env -u DEAL_ROOM_ORIGIN -u ALPHA_ORIGIN -u BETA_ORIGIN -u MALICE_ORIGIN \
      -u VITE_ALPHA_ORIGIN -u VITE_BETA_ORIGIN -u VITE_MALICE_ORIGIN \
      node scripts/build-peers.mjs >/dev/null
  env -u DEAL_ROOM_ORIGIN -u ALPHA_ORIGIN -u BETA_ORIGIN -u MALICE_ORIGIN \
      -u VITE_ALPHA_ORIGIN -u VITE_BETA_ORIGIN -u VITE_MALICE_ORIGIN \
      node scripts/build-deal-room-artifacts.mjs >/dev/null
}
trap restore_local EXIT

# 1) Ensure 4th peer project exists (use sovereign-peer-gamma to avoid CF 8000000 on 'malice')
PROJECTS_LIST="$(pnpm exec wrangler pages project list 2>/dev/null || true)"
if echo "$PROJECTS_LIST" | grep -q "sovereign-peer-malice"; then
  MALICE_PROJECT="sovereign-peer-malice"
elif echo "$PROJECTS_LIST" | grep -q "sovereign-peer-gamma"; then
  MALICE_PROJECT="sovereign-peer-gamma"
else
  MALICE_PROJECT="sovereign-peer-gamma"
  echo ">>> Creating 4th Cloudflare Pages project: $MALICE_PROJECT"
  pnpm exec wrangler pages project create "$MALICE_PROJECT" --production-branch main
fi

export DEAL_ROOM_ORIGIN="https://sovereign-deal-room.pages.dev"
export ALPHA_ORIGIN="https://sovereign-peer-alpha.pages.dev"
export BETA_ORIGIN="https://sovereign-peer-beta.pages.dev"
export MALICE_ORIGIN="https://${MALICE_PROJECT}.pages.dev"

export VITE_ALPHA_ORIGIN="$ALPHA_ORIGIN"
export VITE_BETA_ORIGIN="$BETA_ORIGIN"
export VITE_MALICE_ORIGIN="$MALICE_ORIGIN"

echo ">>> Building all 4 sites for live HTTPS origins:"
echo "    Deal Room : $DEAL_ROOM_ORIGIN"
echo "    Alpha     : $ALPHA_ORIGIN"
echo "    Beta      : $BETA_ORIGIN"
echo "    Malice    : $MALICE_ORIGIN"

# 2) Build production artifacts & bundles
node scripts/build-peers.mjs
node scripts/build-deal-room-artifacts.mjs
pnpm --filter @sovereign-web/core build
pnpm --filter @sovereign-web/deal-room build

test -f apps/deal-room/dist/agent-manifest.json
test -f apps/deal-room/dist/_headers

# 3) Deploy all 4 sites to Cloudflare Pages
pnpm exec wrangler pages deploy apps/peers/supplier-alpha/public  --project-name sovereign-peer-alpha --branch main --commit-dirty=true
pnpm exec wrangler pages deploy apps/peers/supplier-beta/public   --project-name sovereign-peer-beta  --branch main --commit-dirty=true
pnpm exec wrangler pages deploy apps/peers/supplier-malice/public --project-name "$MALICE_PROJECT"    --branch main --commit-dirty=true
pnpm exec wrangler pages deploy apps/deal-room/dist               --project-name sovereign-deal-room  --branch main --commit-dirty=true

# 4) Live HTTPS + CORS verification (retries briefly for fresh SSL/DNS propagation)
echo ""
echo "=== LIVE HTTPS + CORS SMOKE CHECK ==="
for url in \
  "${DEAL_ROOM_ORIGIN}/agent-manifest.json" \
  "${ALPHA_ORIGIN}/agent-manifest.json" \
  "${BETA_ORIGIN}/agent-manifest.json" \
  "${MALICE_ORIGIN}/agent-manifest.json"; do
  echo "--- $url ---"
  ok=0
  for attempt in 1 2 3 4 5; do
    headers="$(curl -sSI --max-time 10 "$url" || true)"
    if echo "$headers" | grep -qiE "^HTTP/.* 200"; then
      echo "$headers" | grep -iE "^(HTTP/|access-control-allow-origin|cache-control|content-type)"
      ok=1
      break
    fi
    sleep 3
  done
  if [ "$ok" -ne 1 ]; then
    echo "WARN: still propagating or non-200:"
    curl -sSI --max-time 10 "$url" | head -n 10 || true
  fi
done

echo ""
echo "=== DEPLOYMENT COMPLETE ==="
echo "Open Deal Room: ${DEAL_ROOM_ORIGIN}"
