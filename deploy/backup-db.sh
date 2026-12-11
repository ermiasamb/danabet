#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$ROOT_DIR/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

# Resolve DATABASE_URL from env or backend/.env
DB_URL="${DATABASE_URL:-}"
if [[ -z "$DB_URL" && -f "$ROOT_DIR/backend/.env" ]]; then
  DB_URL="$(grep -E '^DATABASE_URL=' "$ROOT_DIR/backend/.env" | tail -n 1 | cut -d'=' -f2- | tr -d '"' | tr -d "'" || true)"
fi
DB_URL="${DB_URL:-file:./dev.db}"

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

if [[ "$DB_URL" == mysql://* || "$DB_URL" == mysql2://* ]]; then
  if ! command -v mysqldump >/dev/null 2>&1; then
    echo "[backup] ERROR: mysqldump not found for MySQL backup ($DB_URL)" >&2
    exit 1
  fi
  OUT_SQL="$BACKUP_DIR/danabet-$STAMP.sql"
  PARSED="$(node - "$DB_URL" <<'NODE'
    const u = new URL(process.argv[2]);
    console.log(u.hostname || "127.0.0.1");
    console.log(u.port || "3306");
    console.log(decodeURIComponent(u.username || "root"));
    console.log(decodeURIComponent(u.password || ""));
    console.log(u.pathname.replace(/^\//, ""));
NODE
  )"
  {
    IFS= read -r DB_HOST
    IFS= read -r DB_PORT
    IFS= read -r DB_USER
    IFS= read -r DB_PASS
    IFS= read -r DB_NAME
  } <<< "$PARSED"

  MYSQL_PWD="$DB_PASS" mysqldump \
    -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" \
    --single-transaction --routines --triggers --quick \
    "$DB_NAME" > "$OUT_SQL"

  gzip -f "$OUT_SQL"
  OUT_GZ="${OUT_SQL}.gz"
  sha256sum "$OUT_GZ" > "${OUT_GZ}.sha256"
  find "$BACKUP_DIR" -type f -name 'danabet-*.sql.gz*' -mtime +"$RETENTION_DAYS" -delete || true
  echo "[backup] Created verified MySQL backup: $OUT_GZ"
  exit 0
fi

# SQLite WAL hot backup
DB_PATH="${DB_URL#file:}"
if [[ "$DB_PATH" != /* ]]; then
  DB_PATH="$ROOT_DIR/backend/$DB_PATH"
fi

if [[ ! -f "$DB_PATH" ]]; then
  echo "[backup] Database file not found at $DB_PATH — skipping backup."
  exit 0
fi

OUT_SQLITE="$BACKUP_DIR/danabet-$STAMP.db"
node - "$DB_PATH" "$OUT_SQLITE" <<'NODE'
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(process.argv[2]);
  db.exec("PRAGMA busy_timeout = 8000;");
  const escaped = process.argv[3].replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);
  db.close();
NODE

gzip -f "$OUT_SQLITE"
OUT_GZ="${OUT_SQLITE}.gz"
sha256sum "$OUT_GZ" > "${OUT_GZ}.sha256"

# Prune backups older than RETENTION_DAYS
find "$BACKUP_DIR" -type f -name 'danabet-*.db.gz*' -mtime +"$RETENTION_DAYS" -delete || true

echo "[backup] Created verified SQLite backup: $OUT_GZ"
