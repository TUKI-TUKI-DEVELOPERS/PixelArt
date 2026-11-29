#!/usr/bin/env bash
# Rebuilds and restarts the production stack from the commit currently
# checked out in /opt/pixelart, then waits until web and api are healthy.
# Called by .github/workflows/deploy.yml; safe to run by hand on the server.
set -euo pipefail

cd "$(dirname "$0")/.."

COMPOSE=(docker compose --env-file .env.docker.local -f infra/docker/docker-compose.prod.yml)

# Schema first: pending migrations are applied before the new code starts, so
# it never runs against a database it does not expect. A failed migration
# stops the deploy here, before anything is rebuilt.
"${COMPOSE[@]}" up -d postgres
postgres_container="$("${COMPOSE[@]}" ps -q postgres)"
postgres_health=""
for _ in $(seq 1 30); do   # up to ~60s for its healthcheck (pg_isready)
  postgres_health="$(docker inspect -f '{{.State.Health.Status}}' "$postgres_container" 2>/dev/null || true)"
  [[ "$postgres_health" == "healthy" ]] && break
  sleep 2
done
if [[ "$postgres_health" != "healthy" ]]; then
  echo "postgres is not healthy (${postgres_health:-no status}); not migrating, not deploying" >&2
  exit 1
fi
POSTGRES_CONTAINER="$postgres_container" bash scripts/db-migrate.sh

"${COMPOSE[@]}" up -d --build --remove-orphans

echo "Waiting for api and web to become healthy..."
for _ in $(seq 1 60); do
  if "${COMPOSE[@]}" exec -T api wget -qO- http://localhost:3001/api/health >/dev/null 2>&1 \
    && curl -fsS -o /dev/null http://127.0.0.1:3000/; then
    echo "Deploy healthy at $(git rev-parse --short HEAD)"
    # Warn-only: missing storage objects show as warnings on the run; a broken
    # check must not turn a healthy deploy into a failure or a rollback.
    bash scripts/check-assets.sh || echo "assets check could not run" >&2
    # Housekeeping only: a failed prune must not turn a healthy deploy into a rollback.
    docker image prune -f >/dev/null || true
    exit 0
  fi
  sleep 5
done

echo "Health check failed" >&2
"${COMPOSE[@]}" ps >&2
"${COMPOSE[@]}" logs --tail=80 api web >&2
exit 1
