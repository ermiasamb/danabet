#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT_DIR/deploy/.env.docker"
COMPOSE_FILE="$ROOT_DIR/deploy/docker-compose.yml"

fail() { printf '\n[danabet] ERROR: %s\n' "$*" >&2; exit 1; }

command -v docker >/dev/null 2>&1 || fail "Docker is required. Install Docker Engine and the Docker Compose plugin first."
docker compose version >/dev/null 2>&1 || fail "Docker Compose v2 plugin is required (docker compose)."
command -v openssl >/dev/null 2>&1 || fail "openssl is required to generate deployment secrets."
command -v curl >/dev/null 2>&1 || fail "curl is required for the post-deploy smoke test."

if [[ ! -f "$ENV_FILE" ]]; then
  cp "$ROOT_DIR/deploy/.env.docker.example" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  printf '[danabet] Created %s with secure random secrets.\n' "$ENV_FILE"
fi

set_env() {
  local key="$1" value="$2"
  if grep -qE "^${key}=" "$ENV_FILE"; then
    sed -i "s|^${key}=.*|${key}=${value}|" "$ENV_FILE"
  else
    printf '\n%s=%s\n' "$key" "$value" >> "$ENV_FILE"
  fi
}

for secret in JWT_ACCESS_SECRET JWT_REFRESH_SECRET ENCRYPTION_KEY PROVIDER_MOCK_SECRET; do
  current="$(sed -n "s/^${secret}=//p" "$ENV_FILE" | tail -n 1)"
  if [[ -z "$current" || "$current" == "GENERATE_ME" || "$current" == *"REPLACE_WITH"* ]]; then
    set_env "$secret" "$(openssl rand -hex 32)"
  fi
done
chmod 600 "$ENV_FILE"

APP_PORT="$(sed -n 's/^APP_PORT=//p' "$ENV_FILE" | tail -n 1)"
APP_PORT="${APP_PORT:-8080}"
[[ "$APP_PORT" =~ ^[0-9]+$ ]] || fail "APP_PORT must be a numeric TCP port."

cd "$ROOT_DIR"
COMPOSE=(docker compose --project-directory "$ROOT_DIR" --env-file "$ENV_FILE" -f "$COMPOSE_FILE")

printf '\n[danabet] Building and starting the player app, API, and Socket.IO gateway...\n'
"${COMPOSE[@]}" up -d --build --remove-orphans

BASE_URL="http://127.0.0.1:${APP_PORT}"
printf '[danabet] Waiting for HTTP readiness at %s ...\n' "$BASE_URL"
ready=0
for _ in $(seq 1 60); do
  if curl -fsS --max-time 3 "$BASE_URL/api/v1/health" >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 2
done

if [[ "$ready" -ne 1 ]]; then
  "${COMPOSE[@]}" ps
  "${COMPOSE[@]}" logs --tail=100 backend frontend gateway
  fail "Health check failed. Review the logs above."
fi

curl -fsS --max-time 10 "$BASE_URL/" >/dev/null || fail "Frontend did not respond successfully."
SOCKET_STATUS="$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$BASE_URL/socket.io/?EIO=4&transport=polling&t=docker-smoke-test" || true)"
[[ "$SOCKET_STATUS" == "200" ]] || fail "Socket.IO handshake returned HTTP ${SOCKET_STATUS:-000}; inspect: docker compose --env-file deploy/.env.docker -f deploy/docker-compose.yml logs backend gateway"

printf '\n[danabet] Deployment is up and smoke tests passed.\n'
printf '  App:      %s\n' "$BASE_URL"
printf '  API:      %s/api/v1/health\n' "$BASE_URL"
printf '  Socket.IO handshake: HTTP %s\n' "$SOCKET_STATUS"
printf '\nDemo logins are documented in README.md. Do not expose this seeded demo environment for real users or real-money play.\n'
printf 'Stop services: docker compose --env-file deploy/.env.docker -f deploy/docker-compose.yml down\n'
