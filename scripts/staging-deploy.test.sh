#!/usr/bin/env bash
set -euo pipefail
temp=$(mktemp -d)
trap 'rm -rf -- "$temp"' EXIT
root="$temp/host"
mkdir -p "$root/scripts" "$root/deploy/state/secrets" "$temp/bin"
cp scripts/staging-deploy.sh "$root/scripts/"
touch "$root/deploy/.env.live"
export PATH="$temp/bin:$PATH" EVENTS="$temp/events" VERSION="$temp/version"
export SCENARIO=ok
cat > "$temp/bin/git" <<'SH'
#!/usr/bin/env bash
if [[ $3 == archive ]]; then
  tar -cf - deploy/Caddyfile deploy/compose.live.yaml deploy/compose.images.yaml scripts/live.mjs scripts/live-backup.mjs
fi
SH
cat > "$temp/bin/docker" <<'SH'
#!/usr/bin/env bash
set -eu
if [[ $1 == compose ]]; then shift 7; fi
printf '%s\n' "$*" >> "$EVENTS"
case "$1 $2" in
  'config --format') echo '{"services":{"proxy":{"environment":{"APP_DOMAIN":"staging.example.test"}}}}' ;;
  'pull api') [[ $SCENARIO != pull-fails ]] ;;
  'exec -T')
    if [[ $4 == pg_dump ]]; then
      echo "schema definition ${SCHEMA_DRIFT:-original}"
      exit 0
    fi
    case "${*: -1}" in
      *to_regclass*) echo schema_migrations ;;
      *) cat "$VERSION" ;;
    esac ;;
  'run --rm')
    case "$SCENARIO" in
      migration-fails) exit 12 ;;
      migration-changes) echo 2 > "$VERSION" ;;
    esac ;;
  'ps -q') echo worker-test ;;
  'inspect -f') echo 'true 0' ;;
  'logs --no-color') echo 'worker ready' ;;
esac
SH
cat > "$temp/bin/node" <<'SH'
#!/usr/bin/env bash
if [[ $1 == -e ]]; then cat >/dev/null; echo 'https://staging.example.test'; else echo backup >> "$EVENTS"; fi
SH
cat > "$temp/bin/curl" <<'SH'
#!/usr/bin/env bash
echo 'https check' >> "$EVENTS"
SH
chmod +x "$temp/bin/"*
printf '1\n' >"$VERSION"
state="$root/deploy/state/staging"
sha() { printf '%040d' "$1"; }
deploy() {
  local key
  key=$(sha "$1")
  for index in 1 2 3; do printf 'sha256:%064d\n' "$(($1 * 10 + index))"; done |
    bash "$root/scripts/staging-deploy.sh" deploy "$key"
}
rollback() { bash "$root/scripts/staging-deploy.sh" rollback; }
expect_failure() {
  if "$@"; then echo "Expected failure: $*" >&2; exit 1; fi
}

deploy 1
: > "$EVENTS"
SCENARIO=pull-fails expect_failure deploy 2
if grep -q '^stop ' "$EVENTS"; then exit 1; fi
test ! -e "$state/pending"
: > "$EVENTS"
SCENARIO=migration-fails expect_failure deploy 2
grep -qx backup "$EVENTS"
test "$(tail -1 "$EVENTS")" = 'stop proxy api worker frontend'
test -f "$state/pending"
rollback
test ! -e "$state/pending"

deploy 2
SCHEMA_DRIFT=changed expect_failure rollback
rollback
read -r current previous < "$state/retained"
test "$current" = "$(sha 1)"
test "$previous" = "$(sha 2)"

: > "$EVENTS"
SCENARIO=migration-changes deploy 3
read -r current previous < "$state/retained"
test "$current" = "$(sha 3)"
test "$previous" = "$(sha 1)"
for index in 1 2 3; do
  if grep -Eq "^image rm .*($(printf '%064d' "$((10 + index))")|$(printf '%064d' "$((30 + index))"))$" "$EVENTS"; then exit 1; fi
  grep -q "^image rm .*$(printf '%064d' "$((20 + index))")$" "$EVENTS"
done
if grep -Eq '(^volume |^down |--volumes)' "$EVENTS"; then exit 1; fi
: > "$EVENTS"
expect_failure rollback
if grep -q '^stop ' "$EVENTS"; then exit 1; fi
echo 'Staging deploy recovery checks passed'
