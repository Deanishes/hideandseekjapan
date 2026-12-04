#!/bin/bash
# Browser regression tests. Needs: a build in web/dist, Playwright's Chromium.
# Starts the local test relay (tools/relay) and `vite preview` on :4173 if they aren't running,
# runs every script, and stops at the first failure. Screenshots land in tools/e2e/shots/ (git-ignored).
set -eo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/../.."
if ! curl -s -o /dev/null http://localhost:4173/; then (cd "$ROOT/web" && nohup npx vite preview --port 4173 --strictPort > /tmp/hsj-preview.log 2>&1 &); fi
if ! (exec 3<>/dev/tcp/127.0.0.1/8883) 2>/dev/null; then
  [ -d "$ROOT/tools/relay/node_modules" ] || (cd "$ROOT/tools/relay" && npm ci --silent)
  (cd "$ROOT/tools/relay" && nohup node broker.cjs > /tmp/hsj-relay.log 2>&1 &)
fi
sleep 3
for t in home info feedback notes countdown duel first-hider group group-notes settings team timer features solo-timer mobile analytics start-cities cards result; do
  echo "== $t"
  if ! timeout 400 node "$HERE/$t.cjs" > "/tmp/hsj-e2e-$t.log" 2>&1; then tail -20 "/tmp/hsj-e2e-$t.log"; echo "FAILED: $t"; exit 1; fi
  grep -v "^\s*'\s*-" "/tmp/hsj-e2e-$t.log" | tail -4 || true
done
echo "all browser tests passed"
