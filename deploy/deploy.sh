#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="auto"       # auto | pm2 | standalone
SKIP_TESTS=0
ALLOW_DEV_SECRETS=0

for arg in "$@"; do
  case "$arg" in
    --mode=*) MODE="${arg#*=}" ;;
    --skip-tests) SKIP_TESTS=1 ;;
    --allow-dev-secrets) ALLOW_DEV_SECRETS=1 ;;
    -h|--help)
      cat <<'EOF'
Usage: ./deploy/deploy.sh [--mode=auto|pm2|standalone] [--skip-tests] [--allow-dev-secrets]
  --mode=auto          Use PM2 cluster if installed, otherwise standalone rolling PIDs
  --skip-tests         Skip Vitest & RTP verification (not recommended for prod)
  --allow-dev-secrets  Allow non-production placeholder secrets in .env (staging only)
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

log() { printf '\n\033[1;33m[deploy %s]\033[0m %s\n' "$(date -u +%H:%M:%S)" "$*"; }
fail() { printf '\n\033[1;31m[deploy ERROR]\033[0m %s\n' "$*" >&2; exit 1; }

if [[ "$MODE" == "auto" ]]; then
  if command -v pm2 >/dev/null 2>&1; then
    MODE="pm2"
  else
    MODE="standalone"
  fi
fi

log "Starting Danabet production deployment (mode=$MODE, root=$ROOT_DIR)"

# 1. Pre-flight system checks
NODE_VER="$(node -v | sed 's/^v//' | cut -d. -f1)"
(( NODE_VER >= 20 )) || fail "Node.js >= 20 required (found $(node -v))"

AVAIL_KB="$(df -Pk "$ROOT_DIR" | awk 'NR==2 {print $4}')"
(( AVAIL_KB > 524288 )) || fail "Insufficient disk space (< 512 MB free)"

# 2. Validate production environment secrets
if [[ -f "$ROOT_DIR/backend/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT_DIR/backend/.env"
  set +a
fi

if [[ "${APP_ENV:-development}" == "production" && "$ALLOW_DEV_SECRETS" -eq 0 ]]; then
  for var in JWT_ACCESS_SECRET JWT_REFRESH_SECRET ENCRYPTION_KEY PROVIDER_MOCK_SECRET; do
    val="${!var:-}"
    if [[ -z "$val" || "$val" == *"REPLACE_WITH"* || "$val" == *"dev-"* || ${#val} -lt 24 ]]; then
      fail "$var is weak or unset in backend/.env for APP_ENV=production"
    fi
  done
fi

# 3. Hot online database backup before touching code/schema
log "Creating pre-deploy SQLite WAL backup..."
bash "$ROOT_DIR/deploy/backup-db.sh"

# 4. Install dependencies deterministically
install_pkg() {
  local dir="$1"
  log "Installing dependencies in $dir..."
  if [[ -f "$dir/package-lock.json" ]]; then
    (cd "$dir" && npm ci --no-audit --no-fund)
  else
    (cd "$dir" && npm install --no-audit --no-fund)
  fi
}

install_pkg "$ROOT_DIR/backend"
install_pkg "$ROOT_DIR/frontend"
install_pkg "$ROOT_DIR/admin_portal"

# 5. Build & verify backend (TypeScript + Vitest + Slot RTP simulation)
log "Building backend..."
(cd "$ROOT_DIR/backend" && npm run build)

if [[ "$SKIP_TESTS" -eq 0 ]]; then
  log "Running backend test suite & Slot RTP mathematical audit..."
  (cd "$ROOT_DIR/backend" && npm test && npm run simulate:slot)
fi

# 6. Apply database schema & idempotent seed
log "Syncing database schema & idempotent seed..."
(cd "$ROOT_DIR/backend" && node -e '
  const { ensureSeeded } = require("./dist/prisma/seed");
  ensureSeeded().then(() => { console.log("DB seed/migration OK"); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
')

# 7. Type-check & build frontend + admin_portal
log "Linting & building frontend (port 3000)..."
(cd "$ROOT_DIR/frontend" && npm run lint && npm run build)

log "Linting & building admin_portal (port 3002)..."
(cd "$ROOT_DIR/admin_portal" && npm run lint && npm run build)

# 8. Zero-downtime service reload / startup
PID_DIR="$ROOT_DIR/.run"
mkdir -p "$PID_DIR" "$ROOT_DIR/logs"

if [[ "$MODE" == "pm2" ]]; then
  log "Reloading cluster via PM2..."
  if pm2 describe danabet-api >/dev/null 2>&1; then
    pm2 reload "$ROOT_DIR/deploy/ecosystem.config.cjs" --update-env
  else
    pm2 start "$ROOT_DIR/deploy/ecosystem.config.cjs"
  fi
  pm2 save
else
  log "Performing standalone rolling restart..."
  stop_pid_file() {
    local f="$1"
    if [[ -f "$f" ]]; then
      local pid
      pid="$(cat "$f" 2>/dev/null || true)"
      if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
        kill -TERM "$pid" 2>/dev/null || true
        for _ in $(seq 1 20); do
          kill -0 "$pid" 2>/dev/null || break
          sleep 0.25
        done
        kill -KILL "$pid" 2>/dev/null || true
      fi
      rm -f "$f"
    fi
  }

  stop_pid_file "$PID_DIR/api.pid"
  stop_pid_file "$PID_DIR/web.pid"
  stop_pid_file "$PID_DIR/admin.pid"

  (cd "$ROOT_DIR/backend" && nohup node dist/src/main.js >"$ROOT_DIR/logs/api.log" 2>&1 & echo $! >"$PID_DIR/api.pid")
  (cd "$ROOT_DIR/frontend" && nohup npm run start -- -H 0.0.0.0 -p 3000 >"$ROOT_DIR/logs/web.log" 2>&1 & echo $! >"$PID_DIR/web.pid")
  (cd "$ROOT_DIR/admin_portal" && nohup npm run start -- -H 0.0.0.0 -p 3002 >"$ROOT_DIR/logs/admin.log" 2>&1 & echo $! >"$PID_DIR/admin.pid")
fi

# 9. Post-deploy health & readiness smoke test
log "Running post-deploy health & readiness checks..."
wait_http() {
  local url="$1"
  local label="$2"
  for i in $(seq 1 30); do
    if curl -fsS --max-time 3 "$url" >/dev/null 2>&1; then
      log "OK: $label ($url)"
      return 0
    fi
    sleep 1
  done
  fail "Health check timed out for $label ($url)"
}

wait_http "http://127.0.0.1:3001/api/v1/health" "Backend Health"
wait_http "http://127.0.0.1:3001/api/v1/ready" "Backend Readiness & Ledger Zero-Sum"
wait_http "http://127.0.0.1:3000/" "Frontend Player App"
wait_http "http://127.0.0.1:3002/" "Isolated Admin Control Center"
wait_http "http://127.0.0.1:3000/socket.io/?EIO=4&transport=polling" "Socket.IO Proxy"

log "Deployment completed successfully! All services healthy."
