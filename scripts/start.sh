#!/usr/bin/env bash
# VisionBridge Linux/macOS launcher: builds if needed, starts backend, opens browser.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -d node_modules ]; then npm install; fi
if [ ! -d dist ] || [ ! -d client/dist ]; then npm run build; fi

URL_PORT="${PORT:-4173}"
# Is a healthy instance already running?
if curl -fsS "http://127.0.0.1:${URL_PORT}/api/health" >/dev/null 2>&1; then
  echo "VisionBridge is already running at http://127.0.0.1:${URL_PORT}"
  ( xdg-open "http://127.0.0.1:${URL_PORT}" >/dev/null 2>&1 || open "http://127.0.0.1:${URL_PORT}" >/dev/null 2>&1 ) &
  exit 0
fi

node dist/server/index.js &
PID=$!
trap "kill $PID 2>/dev/null || true" EXIT

for i in $(seq 1 30); do
  sleep 0.5
  if curl -fsS "http://127.0.0.1:${URL_PORT}/api/health" >/dev/null 2>&1; then
    echo "VisionBridge ready at http://127.0.0.1:${URL_PORT}"
    ( xdg-open "http://127.0.0.1:${URL_PORT}" >/dev/null 2>&1 || open "http://127.0.0.1:${URL_PORT}" >/dev/null 2>&1 ) &
    wait $PID
    exit 0
  fi
done
echo "Server failed to become healthy on port ${URL_PORT}"; exit 1
