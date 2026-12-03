#!/usr/bin/env bash
set -euo pipefail
export LIVE_IMAGES=1 LIVE_SMOKE=1
export BACKEND_IMAGE=staging-backend:test FRONTEND_IMAGE=staging-frontend:test MIGRATOR_IMAGE=staging-migrator:test

case "${1:-}" in
  build)
    docker build --platform linux/amd64 -t "$BACKEND_IMAGE" backend
    docker build --platform linux/amd64 -t "$FRONTEND_IMAGE" frontend
    docker build --platform linux/amd64 -t "$MIGRATOR_IMAGE" -f backend/Dockerfile.migrate backend
    ;;
  size)
    docker build --platform linux/amd64 --target legacy -t staging-frontend:legacy frontend
    before=$(docker image inspect staging-frontend:legacy --format '{{.Size}}')
    after=$(docker image inspect "$FRONTEND_IMAGE" --format '{{.Size}}')
    printf 'Frontend image bytes: former runtime %s, standalone %s\n' "$before" "$after" | tee -a "$GITHUB_STEP_SUMMARY"
    test "$after" -lt "$before"
    ;;
  smoke)
    docker compose --env-file deploy/.env.live -f deploy/compose.live.yaml \
      -f deploy/compose.images.yaml -f deploy/compose.smoke.yaml pull postgres proxy mailpit
    node scripts/live.mjs up-images
    node scripts/live-smoke.mjs
    node scripts/live.mjs backup
    archive=$(find deploy/state/backups -name '*.dump.enc' -type f -print -quit)
    test -n "$archive"
    node scripts/live.mjs restore-drill "$archive"
    ;;
  config|logs|down)
    node scripts/live.mjs "$1"
    ;;
  publish)
    registry=ghcr.io/jishnut459/whatsapp-saas
    publish() {
      local ref="$registry-$1:${GITHUB_SHA:?}-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
      local output digest
      docker tag "$2" "$ref"
      output=$(docker push "$ref")
      printf '%s\n' "$output" >&2
      digest=$(awk '/digest: sha256:/ {print $3}' <<< "$output")
      [[ $digest =~ ^sha256:[0-9a-f]{64}$ ]]
      printf '%s\n' "$digest"
    }
    manifest="$GITHUB_SHA.digests"
    {
      publish backend "$BACKEND_IMAGE"
      publish frontend "$FRONTEND_IMAGE"
      publish migrator "$MIGRATOR_IMAGE"
    } > "$manifest"
    printf 'Published staging release %s\n' "$GITHUB_SHA" >> "$GITHUB_STEP_SUMMARY"
    sed 's/^/    /' "$manifest" >> "$GITHUB_STEP_SUMMARY"
    ;;
  *) echo "Usage: staging-images.sh build|size|smoke|config|logs|down|publish" >&2; exit 1 ;;
esac
