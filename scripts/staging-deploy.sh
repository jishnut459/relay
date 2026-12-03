#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# Install this entry point at a fixed path and invoke it with Bash.
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
storage="$root/deploy/state/staging"
registry=ghcr.io/jishnut459/whatsapp-saas
export LIVE_IMAGES=1
unset LIVE_SMOKE COMPOSE_PROJECT_NAME COMPOSE_FILE COMPOSE_PROFILES

fail() { printf '%s\n' "$*" >&2; exit 1; }

if [[ $# == 1 && $1 == --ssh ]]; then
  case "${SSH_ORIGINAL_COMMAND:-}" in
    rollback) set -- rollback ;;
    *)
      [[ ${SSH_ORIGINAL_COMMAND:-} =~ ^deploy\ ([0-9a-f]{40})$ ]] ||
        fail "Expected deploy <full SHA> or rollback"
      set -- deploy "${BASH_REMATCH[1]}"
      ;;
  esac
fi

case "${1:-}:$#" in
  deploy:2) [[ $2 =~ ^[0-9a-f]{40}$ ]] || fail "Invalid commit SHA" ;;
  rollback:1) ;;
  *) fail "Usage: staging-deploy.sh deploy <full SHA> < manifest | rollback" ;;
esac

[[ -f "$root/deploy/.env.live" && -d "$root/deploy/state/secrets" ]] ||
  fail "Initialize and configure the existing live project first"
mkdir -p "$storage/releases"
exec 9>"$storage/lock"
flock -n 9 || fail "Another staging operation holds the lock"

current=
previous=
if [[ -f "$storage/retained" ]]; then
  read -r current previous < "$storage/retained"
fi

release_dir() { printf '%s/releases/%s\n' "$storage" "$1"; }

load_images() {
  local digest extra
  local -a digests=()
  for service in backend frontend migrator; do
    IFS= read -r -n 72 -t 15 digest || fail "Missing $service digest"
    [[ $digest =~ ^sha256:[0-9a-f]{64}$ ]] || fail "Invalid $service digest"
    digests+=("$digest")
  done
  if IFS= read -r -n 1 -t 15 extra || [[ $? != 1 ]]; then
    fail "Expected EOF after three digest lines"
  fi
  export BACKEND_IMAGE="$registry-backend@${digests[0]}"
  export FRONTEND_IMAGE="$registry-frontend@${digests[1]}"
  export MIGRATOR_IMAGE="$registry-migrator@${digests[2]}"
}

compose() {
  (
    cd "$release"
    docker compose --env-file deploy/.env.live \
      -f deploy/compose.live.yaml -f deploy/compose.images.yaml "$@"
  )
}

schema() {
  local table version fingerprint
  table=$(compose exec -T postgres psql -XAt -v ON_ERROR_STOP=1 -U whatsapp -d whatsapp \
    -c "SELECT to_regclass('public.schema_migrations')") || return
  if [[ -z $table ]]; then
    printf 'empty\n'
    return
  fi
  version=$(compose exec -T postgres psql -XAt -v ON_ERROR_STOP=1 -U whatsapp -d whatsapp \
    -c "SELECT version FROM public.schema_migrations WHERE NOT dirty") || return
  [[ $version =~ ^[0-9]+$ ]] || fail "Database schema is dirty or unknown"
  # PostgreSQL adds a random psql restriction key to each plain-text dump.
  fingerprint=$(compose exec -T postgres pg_dump -U whatsapp -d whatsapp \
    --schema-only --no-owner --no-acl |
    sed '/^\\restrict /d; /^\\unrestrict /d; /^-- Dumped .* version /d' |
    sha256sum) || return
  printf '%s:%s\n' "$version" "${fingerprint%% *}"
}

if [[ $1 == deploy ]]; then
  sha=$2
  load_images
  git -C "$root" fetch --no-tags origin +refs/heads/main:refs/remotes/origin/main
  git -C "$root" merge-base --is-ancestor "$sha" refs/remotes/origin/main ||
    fail "Commit is outside origin/main"
  release=$(release_dir "$sha")
  manifest=$(printf '%s\n' "$BACKEND_IMAGE" "$FRONTEND_IMAGE" "$MIGRATOR_IMAGE" | cut -d@ -f2)
  if [[ -d $release ]]; then
    [[ $(cat "$release/digests") == "$manifest" ]] ||
      fail "A different set of images is already recorded for this SHA"
  else
    temp=$(mktemp -d "$storage/releases/.prepare.XXXXXXXX")
    trap 'rm -rf -- "$temp"' EXIT
    git -C "$root" archive "$sha" deploy/Caddyfile deploy/compose.live.yaml \
      deploy/compose.images.yaml scripts/live.mjs scripts/live-backup.mjs |
      tar -x -C "$temp"
    ln -s "$root/deploy/.env.live" "$temp/deploy/.env.live"
    ln -s "$root/deploy/state" "$temp/deploy/state"
    printf '%s\n' "$manifest" > "$temp/digests"
    mv -T -- "$temp" "$release"
    trap - EXIT
  fi
  [[ ! -f "$storage/pending" ]] ||
    fail "A cutover needs recovery before another deployment"
  if [[ $sha != "$current" ]]; then previous=$current; fi
else
  if [[ -f "$storage/pending" ]]; then
    # During a failed cutover, the current pointer still names the last good release.
    sha=$current
  else
    sha=$previous
    previous=$current
  fi
  [[ -n $sha && -f "$(release_dir "$sha")/schema" ]] ||
    fail "No successful rollback release is available"
  release=$(release_dir "$sha")
  load_images < "$release/digests"
fi

compose config --quiet
origin=$(compose config --format json | node -e '
  const c = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  const domain = c.services.proxy.environment.APP_DOMAIN;
  if (!/^[a-z0-9.-]+$/i.test(domain)) process.exit(1);
  process.stdout.write("https://" + domain);
')
printf 'Staging release %s\n' "$sha"
docker system df
compose pull --policy missing postgres mailpit proxy
compose pull api worker frontend migrate

# Existing infrastructure stays in place. On first deploy, provision it before backup.
compose up -d --no-build --pull never --no-recreate --wait postgres mailpit
before=$(schema)
if [[ $1 == rollback ]]; then
  [[ $before == "$(cat "$release/schema")" ]] || fail "Rollback requires the same clean schema"
  if [[ -f "$storage/pending" ]]; then
    read -r _ pre_cutover < "$storage/pending"
    [[ $before == "$pre_cutover" ]] || fail "Interrupted cutover changed the schema"
  elif [[ $before != "$(cat "$(release_dir "$current")/schema")" ]]; then
    fail "Current release schema has changed"
  fi
fi

cutover=$SECONDS
apps=(proxy api worker frontend)
on_failure() {
  local result=$?
  if (( result != 0 )); then
    compose stop "${apps[@]}" || true
    printf 'Cutover failed after %ss. Keep the encrypted backup and follow the recovery runbook.\n' \
      "$((SECONDS - cutover))" >&2
  fi
}
trap on_failure EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
printf '%s %s\n' "$sha" "$before" > "$storage/pending.tmp"
mv -T "$storage/pending.tmp" "$storage/pending"
compose stop "${apps[@]}"
(cd "$release" && node scripts/live.mjs backup)
if [[ $1 == deploy ]]; then
  compose run --rm --no-deps --pull never migrate
fi
start=(-d --no-deps --no-build --pull never --force-recreate --wait --wait-timeout 180)
# The API initializes River's schema before the separate worker starts.
compose up "${start[@]}" api
compose up "${start[@]}" frontend worker
compose up "${start[@]}" proxy
curl --fail --silent --show-error --retry 12 --retry-all-errors \
  --retry-delay 5 --retry-max-time 90 --max-time 10 "$origin/healthz" -o /dev/null
curl --fail --silent --show-error --max-time 10 "$origin/" -o /dev/null
worker=$(compose ps -q worker)
[[ -n $worker && $(docker inspect -f '{{.State.Running}} {{.RestartCount}}' "$worker") == 'true 0' ]] ||
  fail "Worker is not running cleanly"
compose logs --no-color worker | awk '/worker ready/ { ready=1 } END { exit !ready }'

after=$(schema)
[[ $after =~ ^[0-9]+:[0-9a-f]{64}$ ]] || fail "Migration did not initialize the schema"
if [[ $1 == rollback && $after != "$before" ]]; then
  fail "Rollback changed the schema"
fi
printf '%s\n' "$after" > "$release/schema"
printf '%s %s\n' "$sha" "$previous" > "$storage/retained.tmp"
mv -T "$storage/retained.tmp" "$storage/retained"
rm -- "$storage/pending"
trap - EXIT HUP INT TERM
printf 'Staging release %s passed in %ss of cutover\n' "$sha" "$((SECONDS - cutover))"

# Only remove digest references tracked in older successful release directories.
# Keep metadata so cleanup can be retried if Docker still has a container reference.
for old in "$storage/releases/"*; do
  [[ -f "$old/schema" && ${old##*/} != "$sha" && ${old##*/} != "$previous" ]] || continue
  mapfile -t digests < "$old/digests"
  services=(backend frontend migrator)
  for index in "${!services[@]}"; do
    digest=${digests[index]}
    [[ $digest =~ ^sha256:[0-9a-f]{64}$ ]] || continue
    ref="$registry-${services[index]}@$digest"
    case "$ref" in "$BACKEND_IMAGE"|"$FRONTEND_IMAGE"|"$MIGRATOR_IMAGE") continue ;; esac
    if [[ -n $previous ]] && grep -Fxq "$digest" "$(release_dir "$previous")/digests"; then
      continue
    fi
    if docker image inspect "$ref" >/dev/null 2>&1; then
      docker image rm "$ref" || printf 'Image remains in use: %s\n' "$ref" >&2
    fi
  done
done
docker system df
