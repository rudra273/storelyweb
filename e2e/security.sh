#!/usr/bin/env bash
# Runs e2e/security.cjs in Playwright on the local stack's Docker network
# (make up in ../storelyapi first). Chromium always sends *.localhost to its own
# loopback, so the test maps app.storely.localhost to the proxy container itself.
# Run with the API's normal limits (no STORELY_RATE_LIMIT_SCALE): the wrong-code
# lockout step needs the real cap. Back-to-back runs share one IP, so per-IP sign-in
# limits may refuse later runs until their hourly window passes.
set -euo pipefail
cd "$(dirname "$0")"
proxy=$(docker ps --filter label=com.docker.compose.service=proxy --format '{{.Names}}' | head -1)
[ -n "$proxy" ] || { echo "local stack is not running (make up in ../storelyapi)"; exit 2; }
read -r net ip < <(docker inspect "$proxy" \
  --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{$v.IPAddress}}{{println}}{{end}}' | head -1)
docker run --rm --network "$net" -e STORELY_PROXY_IP="$ip" -e STORELY_MAIL_ORIGIN=http://mailpit:8025 \
  -v "$PWD":/e2e:ro mcr.microsoft.com/playwright:v1.64.1-noble sh -c \
  'mkdir /tmp/p && cd /tmp/p && npm init -y >/dev/null && npm i playwright@1.64.1 >/dev/null 2>&1 && NODE_PATH=/tmp/p/node_modules node /e2e/security.cjs'
