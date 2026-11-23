#!/usr/bin/env bash
# One command for the whole dev environment: stateful services + both apps.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example (registry mirror for Iran)."
fi

for app in web processing; do
  if [ ! -f "apps/$app/.env" ]; then
    cp "apps/$app/.env.example" "apps/$app/.env"
    echo "Created apps/$app/.env from .env.example (dev values)."
  fi
done

docker compose up -d --wait

trap 'kill 0' EXIT
pnpm --filter @classor/web dev &
uv run --directory apps/processing uvicorn classor_processing.main:app \
  --app-dir src --reload --port 8001 &
wait
