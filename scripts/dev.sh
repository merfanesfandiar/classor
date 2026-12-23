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

# `minio-init` is a one-shot container; including it in `--wait` makes Compose
# treat its successful exit as a failure. Wait for the long-running services,
# then run the bucket initializer explicitly.
docker compose up -d --wait postgres redis minio
docker compose run --rm minio-init

trap 'kill 0' EXIT
pnpm --filter @classor/web dev &
uv run --directory apps/processing uvicorn classor_processing.main:app \
  --app-dir src --reload --port 8001 &
# Celery worker: claims jobs through the web internal API and writes
# checkpoints/transcripts back. It needs apps/processing/.env loaded.
(
  cd apps/processing
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
  export PYTHONPATH="src${PYTHONPATH:+:$PYTHONPATH}"
  exec uv run celery -A classor_processing.tasks:celery_app worker --loglevel=info --pool=solo
) &
wait
