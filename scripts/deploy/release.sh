#!/usr/bin/env bash
# Streamed by the CI-gated workflow over SSH. Local tests replace all external commands.
set -euo pipefail

fail() { printf '::error::%s\n' "$*" >&2; exit 1; }
RELEASE_SHA=${1:-}
DEPLOY_MODE=${2:-}
[[ "$RELEASE_SHA" =~ ^[a-f0-9]{40}$ ]] || fail 'Expected a full commit SHA'
[[ "$DEPLOY_MODE" = automatic || "$DEPLOY_MODE" = manual ]] || fail 'Expected automatic or manual deploy mode'
export RELEASE_SHA
DEPLOY_DIR=${DEPLOY_DIR:-/home/ubuntu/anyostore-pos}
APP_DOMAIN=${APP_DOMAIN:-anyostore.id}
APP_ORIGIN=${APP_ORIGIN:-https://${APP_DOMAIN}}
HEALTH_ATTEMPTS=${HEALTH_ATTEMPTS:-60}
HEALTH_INTERVAL=${HEALTH_INTERVAL:-3}
ENDPOINT_ATTEMPTS=${ENDPOINT_ATTEMPTS:-6}
[[ "$HEALTH_ATTEMPTS" =~ ^[1-9][0-9]*$ && "$HEALTH_INTERVAL" =~ ^[0-9]+$ && "$ENDPOINT_ATTEMPTS" =~ ^[1-9][0-9]*$ ]] || fail 'Invalid health retry configuration'
cd "$DEPLOY_DIR"
git_dir=$(git rev-parse --git-dir)
# A host lock also protects against overlapping SSH sessions after a runner disconnects.
exec 9>"$git_dir/deploy.lock"
set +e
flock -n -E 75 9
lock_status=$?
set -e
if [[ "$lock_status" -eq 75 ]]; then
  fail 'Another production release holds the server lock; retry after it finishes'
elif [[ "$lock_status" -ne 0 ]]; then
  fail "Unable to acquire production deploy lock (flock exit $lock_status)"
fi
[[ -z "$(git status --porcelain --untracked-files=no)" ]] || fail 'VPS checkout has tracked local changes; preserve and reconcile them before release'
[[ -f .env.production ]] || fail 'Missing .env.production'
git fetch --no-tags origin main
git merge-base --is-ancestor "$RELEASE_SHA" origin/main || fail 'Requested SHA is not in origin/main history'

last_release=''
if [[ -f "$git_dir/last-successful-release" ]]; then
  read -r last_release < "$git_dir/last-successful-release"
  [[ "$last_release" =~ ^[a-f0-9]{40}$ ]] || fail 'Invalid last-successful-release marker'
fi
if [[ "$DEPLOY_MODE" = automatic && -n "$last_release" && "$last_release" != "$RELEASE_SHA" ]]; then
  if git merge-base --is-ancestor "$RELEASE_SHA" "$last_release"; then
    fail 'Older queued automatic release refused; use an explicit manual rollback if intended'
  fi
fi
# No reset, clean, rebase, or moving branch checkout; Git refuses untracked collisions.
git checkout --detach "$RELEASE_SHA"
[[ "$(git rev-parse HEAD)" = "$RELEASE_SHA" ]] || fail 'VPS checkout SHA mismatch'
printf 'Deploy release %s (last verified: %s)\n' "$RELEASE_SHA" "${last_release:-unknown}"

disk_usage=$(df --output=pcent "$DEPLOY_DIR" | tail -1 | tr -dc '0-9')
[[ "$disk_usage" =~ ^[0-9]+$ ]] || fail 'Cannot determine disk usage'
if (( disk_usage >= 80 )); then
  # Setiap rilis menambah image bertag SHA; saat disk menipis image lama dan
  # cache build dibersihkan lebih agresif supaya deploy tidak gagal 92%.
  printf 'Disk usage %s%%: cleaning unused docker data before build\n' "$disk_usage"
  sudo docker container prune -f || true
  sudo docker image prune -af || true
  sudo docker builder prune -af || true
  sudo journalctl --vacuum-size=200M >/dev/null 2>&1 || true
  disk_usage=$(df --output=pcent "$DEPLOY_DIR" | tail -1 | tr -dc '0-9')
  [[ "$disk_usage" =~ ^[0-9]+$ ]] || fail 'Cannot determine disk usage after cleanup'
fi
(( disk_usage < 92 )) || fail "Disk usage ${disk_usage}%; inspect capacity before retrying"

# Pass RELEASE_SHA explicitly through sudo (sudo commonly drops exported variables).
compose() {
  sudo env RELEASE_SHA="$RELEASE_SHA" APP_DOMAIN="$APP_DOMAIN" APP_ORIGIN="$APP_ORIGIN" docker compose -f docker-compose.production.yml --env-file .env.production "$@"
}

assert_built_images() {
  local service image revision
  for service in backend frontend shopee-dashboard; do
    image="anyostore-pos-${service}:$RELEASE_SHA"
    revision=$(sudo docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image") \
      || fail "Built $service image is missing: $image"
    [[ "$revision" = "$RELEASE_SHA" ]] \
      || fail "Built $service image has revision $revision, expected $RELEASE_SHA"
    printf 'Verified built %s image %s\n' "$service" "$image"
  done
}

assert_live_images() {
  local service container image revision
  for service in backend frontend shopee-dashboard; do
    container="anyostore-${service}-live"
    image=$(sudo docker inspect --format '{{.Config.Image}}' "$container") \
      || fail "Live $service container is missing: $container"
    revision=$(sudo docker inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$container") \
      || fail "Cannot inspect live $service revision"
    [[ "$image" = "anyostore-pos-${service}:$RELEASE_SHA" && "$revision" = "$RELEASE_SHA" ]] \
      || fail "Live $service is not release $RELEASE_SHA: image=$image revision=$revision"
    printf 'Verified live %s container %s (%s)\n' "$service" "$container" "$RELEASE_SHA"
  done
}

wait_healthy() {
  local attempt service container state expected all_healthy
  for ((attempt=1; attempt<=HEALTH_ATTEMPTS; attempt++)); do
    all_healthy=true
    for service in "$@"; do
      # `compose run --rm` can leave an old one-off container behind when the
      # runner is interrupted. Compose's `ps --filter` does not support label
      # filters on every installed Compose version, so inspect the candidates
      # directly and keep only the long-running service container.
      ps_output=$(compose ps --all --quiet "$service") || fail "Cannot inspect $service container list"
      containers=()
      while IFS= read -r candidate; do
        [[ -z "$candidate" ]] && continue
        oneoff=$(sudo docker inspect --format '{{index .Config.Labels "com.docker.compose.oneoff"}}' "$candidate") || fail "Cannot inspect $service container label"
        [[ "$oneoff" = True ]] && continue
        containers+=("$candidate")
      done <<< "$ps_output"
      if (( ${#containers[@]} == 0 )); then
        printf '%s: container missing (%s/%s)\n' "$service" "$attempt" "$HEALTH_ATTEMPTS"
        all_healthy=false
        continue
      fi
      if (( ${#containers[@]} != 1 )); then fail "Expected exactly one $service container"; fi
      container=${containers[0]}
      if [[ "$service" = db ]]; then
        state=$(sudo docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}}' "$container") || fail "Cannot inspect $service health"
        expected='running healthy'
      else
        state=$(sudo docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "$container") || fail "Cannot inspect $service health"
        expected="running healthy $RELEASE_SHA"
      fi
      printf '%s: %s (%s/%s)\n' "$service" "$state" "$attempt" "$HEALTH_ATTEMPTS"
      if [[ "$state" = "$expected" ]]; then continue; fi
      # Only the exact starting state for the intended image may be retried.
      if [[ "$state" = 'running starting' && "$service" = db ]] || [[ "$state" = "running starting $RELEASE_SHA" ]]; then
        all_healthy=false
      else
        fail "$service is not healthy for the requested release: $state"
      fi
    done
    if [[ "$all_healthy" = true ]]; then return 0; fi
    if (( attempt < HEALTH_ATTEMPTS )); then sleep "$HEALTH_INTERVAL"; fi
  done
  fail "Health timeout waiting for: $*"
}

# Start the database while the app images are pulled (or built on fallback). Image tags retain rollback candidates.
compose up -d db
IMAGE_REGISTRY=${IMAGE_REGISTRY:-}
pull_or_build_images() {
  if [[ -z "$IMAGE_REGISTRY" ]]; then
    compose build --parallel backend frontend shopee-dashboard
    return 0
  fi
  local service remote local_tag
  local -a build_services=() pids=()
  for service in backend frontend shopee-dashboard; do
    remote="${IMAGE_REGISTRY}/anyostore-pos-${service}:${RELEASE_SHA}"
    (sudo docker pull -q "$remote" >/dev/null 2>&1) &
    pids+=("$!")
  done
  local idx=0
  for service in backend frontend shopee-dashboard; do
    remote="${IMAGE_REGISTRY}/anyostore-pos-${service}:${RELEASE_SHA}"
    local_tag="anyostore-pos-${service}:${RELEASE_SHA}"
    if wait "${pids[$idx]}" && sudo docker tag "$remote" "$local_tag"; then
      printf 'Pulled %s image %s\n' "$service" "$remote"
    else
      printf 'Registry pull unavailable for %s; falling back to local build\n' "$service"
      build_services+=("$service")
    fi
    idx=$((idx + 1))
  done
  if (( ${#build_services[@]} > 0 )); then
    compose build --parallel "${build_services[@]}"
  fi
}
pull_or_build_images
assert_built_images
wait_healthy db
# Migration failure leaves existing app containers running and fails this release.
compose run --rm --no-deps -T --interactive=false --entrypoint node backend scripts/migrate.js
# `compose run --rm` can leave an old one-off container behind after an
# interrupted runner. It may still advertise the service DNS alias and cause
# Caddy to send public traffic to an outdated app service. A Compose
# service container from the old naming scheme can do the same after the
# live containers switch to their fixed names. Remove only stale containers
# from this project; volumes and the database are never touched.
remove_stale_app_containers() {
  local ps_output candidate labels name service oneoff project expected
  # `docker compose ps` may omit very old `compose run` containers depending
  # on the installed Compose version. Scan only this Compose project and only
  # containers that are safe to classify by their Compose labels.
  ps_output=$(sudo docker ps -aq \
    --filter 'label=com.docker.compose.project=anyostore-pos') || fail 'Cannot inspect app containers'
  while IFS= read -r candidate; do
    [[ -z "$candidate" ]] && continue
    labels=$(sudo docker inspect --format '{{.Name}} {{index .Config.Labels "com.docker.compose.service"}} {{index .Config.Labels "com.docker.compose.oneoff"}} {{index .Config.Labels "com.docker.compose.project"}}' "$candidate") || fail 'Cannot inspect app container'
    read -r name service oneoff project <<< "$labels"
    name=${name#/}
    [[ "$project" = anyostore-pos ]] || continue
    if [[ "$oneoff" = True ]]; then
      case "$service" in
        backend|frontend|shopee-dashboard)
          sudo docker rm -f "$candidate" >/dev/null || fail "Cannot remove stale $service one-off container"
          ;;
      esac
      continue
    fi
    case "$service" in
      backend) expected=anyostore-backend-live ;;
      frontend) expected=anyostore-frontend-live ;;
      shopee-dashboard) expected=anyostore-shopee-dashboard-live ;;
      *) continue ;;
    esac
    if [[ "$name" != "$expected" ]]; then
      sudo docker rm -f "$candidate" >/dev/null || fail "Cannot remove stale $service container"
    fi
  done <<< "$ps_output"
}
remove_stale_app_containers
# Older releases used fixed live names without the current Compose project
# labels. Remove only those known app containers so they cannot keep serving
# an older image after the new project containers are started.
remove_legacy_named_app_containers() {
  local name candidate
  for name in anyostore-backend-live anyostore-frontend-live anyostore-shopee-dashboard-live anyostore-pos-backend-1 anyostore-pos-frontend-1 anyostore-pos-shopee-dashboard-1; do
    candidate=$(sudo docker ps -aq --filter "name=^/${name}$" | head -n 1)
    if [[ -n "$candidate" ]]; then
      sudo docker rm -f "$candidate" >/dev/null || fail "Cannot remove legacy $name container"
    fi
  done
}
remove_legacy_named_app_containers
# Force recreation allows a failed or unhealthy attempt at the same SHA to be retried.
compose up -d --no-deps --build --force-recreate backend frontend shopee-dashboard
wait_healthy backend frontend shopee-dashboard
assert_live_images
# App services get new container addresses when recreated. Refresh
# Caddy juga agar reverse_proxy tidak menyimpan alamat container lama.
compose rm -sf caddy
compose up -d --no-deps caddy

# Validate the exact proxy configuration before testing the public hostname.
# The release script runs from an SSH session whose network namespace is not
# guaranteed to expose Docker-published loopback ports, so verify the app
# endpoints from inside each live container instead of probing host 127.0.0.1.
compose exec --interactive=false -T caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
assert_live_images
verify_container_endpoint() {
  local container=$1 expected_url=$2 attempt body
  for ((attempt=1; attempt<=ENDPOINT_ATTEMPTS; attempt++)); do
    if body=$(sudo docker exec "$container" wget -qO- "$expected_url?release=$RELEASE_SHA") \
      && printf '%s' "$body" | python3 -c '
import json, sys
try:
    body = json.load(sys.stdin)
    valid = isinstance(body, dict) and body.get("release_sha") == sys.argv[1]
    if sys.argv[2].endswith("/api/health"):
        valid = valid and body.get("ok") is True
    sys.exit(0 if valid else 1)
except (ValueError, TypeError):
    sys.exit(1)
' "$RELEASE_SHA" "$expected_url"; then
      printf 'Verified container %s at %s\n' "$container" "$RELEASE_SHA"
      return 0
    fi
    if (( attempt < ENDPOINT_ATTEMPTS )); then sleep "$HEALTH_INTERVAL"; fi
  done
  fail "Container endpoint unavailable or served the wrong release: $container"
}
verify_container_endpoint anyostore-backend-live http://127.0.0.1:3001/api/health
verify_container_endpoint anyostore-frontend-live http://127.0.0.1:3000/version
verify_container_endpoint anyostore-shopee-dashboard-live http://127.0.0.1:4173/api/health

# Verify actual HTTPS responses through Caddy, including the release identity.
domain=$(compose exec -T caddy printenv APP_DOMAIN)
[[ "$domain" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*(:[0-9]+)?$ ]] || fail 'APP_DOMAIN must be a hostname with optional port'
if [[ -n "${EXPECTED_APP_DOMAIN:-}" && "$domain" != "$EXPECTED_APP_DOMAIN" ]]; then
  fail "APP_DOMAIN mismatch: expected $EXPECTED_APP_DOMAIN, got $domain"
fi
[[ "$APP_ORIGIN" = "https://$domain" ]] || fail "APP_ORIGIN must match the HTTPS app domain: https://$domain"
verify_https_endpoint() {
  local host=$1 endpoint=$2 attempt body
  for ((attempt=1; attempt<=ENDPOINT_ATTEMPTS; attempt++)); do
    if body=$(curl --fail --silent --show-error --proto '=https' --connect-timeout 3 --max-time 5 \
      -H 'Cache-Control: no-cache' "https://$host$endpoint?release=$RELEASE_SHA") \
      && printf '%s' "$body" | python3 -c '
import json, sys
try:
    body = json.load(sys.stdin)
    valid = isinstance(body, dict) and body.get("release_sha") == sys.argv[1]
    if sys.argv[2] == "/api/health":
        valid = valid and body.get("ok") is True
    sys.exit(0 if valid else 1)
except (ValueError, TypeError):
    sys.exit(1)
' "$RELEASE_SHA" "$endpoint"; then
      printf 'Verified %s%s at %s\n' "$host" "$endpoint" "$RELEASE_SHA"
      return 0
    fi
    if (( attempt < ENDPOINT_ATTEMPTS )); then sleep "$HEALTH_INTERVAL"; fi
  done
  fail "Endpoint verification failed: https://$host$endpoint (expected $RELEASE_SHA)"
}
verify_https_endpoint "$domain" /api/health
verify_https_endpoint "$domain" /version
verify_https_endpoint "shopee.${domain}" /api/health
# Subdomain reseller memakai Caddy + Next.js yang sama; pastikan HTTPS-nya
# benar-benar melayani rilis ini (rewrite middleware ke landing reseller).
verify_reseller_endpoint() {
  local endpoint=$1 attempt body
  for ((attempt=1; attempt<=ENDPOINT_ATTEMPTS; attempt++)); do
    if body=$(curl --fail --silent --show-error --proto '=https' --connect-timeout 3 --max-time 5 \
      -H 'Cache-Control: no-cache' "https://reseller.${domain}${endpoint}?release=$RELEASE_SHA") \
      && printf '%s' "$body" | python3 -c '
import json, sys
try:
    body = json.load(sys.stdin)
    valid = isinstance(body, dict) and body.get("release_sha") == sys.argv[1]
    if sys.argv[2] == "/api/health":
        valid = valid and body.get("ok") is True
    sys.exit(0 if valid else 1)
except (ValueError, TypeError):
    sys.exit(1)
' "$RELEASE_SHA" "$endpoint"; then
      printf 'Verified reseller%s at %s\n' "$endpoint" "$RELEASE_SHA"
      return 0
    fi
    if (( attempt < ENDPOINT_ATTEMPTS )); then sleep "$HEALTH_INTERVAL"; fi
  done
  fail "Reseller endpoint verification failed: $endpoint (expected $RELEASE_SHA)"
}
verify_reseller_endpoint /version
# Katalog grosir juga punya subdomain sendiri (rewrite middleware ke /grosir);
# pastikan HTTPS-nya melayani rilis ini juga.
verify_grosir_endpoint() {
  local endpoint=$1 attempt body
  for ((attempt=1; attempt<=ENDPOINT_ATTEMPTS; attempt++)); do
    if body=$(curl --fail --silent --show-error --proto '=https' --connect-timeout 3 --max-time 5 \
      -H 'Cache-Control: no-cache' "https://grosir.${domain}${endpoint}?release=$RELEASE_SHA") \
      && printf '%s' "$body" | python3 -c '
import json, sys
try:
    body = json.load(sys.stdin)
    valid = isinstance(body, dict) and body.get("release_sha") == sys.argv[1]
    if sys.argv[2] == "/api/health":
        valid = valid and body.get("ok") is True
    sys.exit(0 if valid else 1)
except (ValueError, TypeError):
    sys.exit(1)
' "$RELEASE_SHA" "$endpoint"; then
      printf 'Verified grosir%s at %s\n' "$endpoint" "$RELEASE_SHA"
      return 0
    fi
    if (( attempt < ENDPOINT_ATTEMPTS )); then sleep "$HEALTH_INTERVAL"; fi
  done
  fail "Grosir endpoint verification failed: $endpoint (expected $RELEASE_SHA)"
}
verify_grosir_endpoint /version

# Legacy Android builds still call the old hostname for API and media files.
legacy_health=$(curl --fail --silent --show-error --proto '=https' --connect-timeout 3 --max-time 5 \
  -H 'Cache-Control: no-cache' "https://anyostore.my.id/api/health?release=$RELEASE_SHA") \
  || fail 'Legacy API hostname is unavailable'
printf '%s' "$legacy_health" | python3 -c '
import json, sys
try:
    body = json.load(sys.stdin)
    sys.exit(0 if isinstance(body, dict) and body.get("ok") is True and body.get("release_sha") == sys.argv[1] else 1)
except (ValueError, TypeError):
    sys.exit(1)
' "$RELEASE_SHA" || fail 'Legacy API hostname served the wrong release'
printf 'Verified legacy API hostname at %s\n' "$RELEASE_SHA"

legacy_redirect=$(curl --silent --show-error --proto '=https' --connect-timeout 3 --max-time 5 \
  --output /dev/null --write-out '%{http_code} %{redirect_url}' \
  'https://anyostore.my.id/login?domain_migration=1') \
  || fail 'Legacy website hostname is unavailable'
[[ "$legacy_redirect" = '301 https://anyostore.id/login?domain_migration=1' ]] \
  || fail "Legacy website did not redirect to the new domain: $legacy_redirect"
printf 'Verified legacy website redirect\n'

# Re-check both together after the public probes so a regression cannot be recorded as success.
wait_healthy backend frontend shopee-dashboard
if [[ -n "$last_release" && "$last_release" != "$RELEASE_SHA" ]]; then
  printf '%s\n' "$last_release" > "$git_dir/previous-successful-release.tmp"
  mv "$git_dir/previous-successful-release.tmp" "$git_dir/previous-successful-release"
fi
printf '%s\n' "$RELEASE_SHA" > "$git_dir/last-successful-release.tmp"
mv "$git_dir/last-successful-release.tmp" "$git_dir/last-successful-release"
printf 'Verified production release: %s\n' "$RELEASE_SHA"

# Jaga ruang disk tetap stabil tanpa menunggu penuh 80%: bersihkan image lama
# (>72 jam, sisakan rilis terbaru sebagai cadangan rollback) dan cache build >7 hari.
sudo docker image prune -af --filter "until=72h" >/dev/null 2>&1 || true
sudo docker builder prune -f --filter "until=168h" >/dev/null 2>&1 || true
