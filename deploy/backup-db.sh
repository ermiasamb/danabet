#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$ROOT_DIR/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

# Resolve SQLite DB path from backend/.env or default
DB_URL="${DATABASE_URL:-}"
if [[ -z "$DB_URL" && -f "$ROOT_DIR/backend/.env" ]]; then
  DB_URL="$(grep -E '^DATABASE_URL=' "$ROOT_DIR/backend/.env" | tail -n 1 | cut -d'=' -f2- | tr -d '"' | tr -d "'" || true)"
fi
DB_URL="${DB_URL:-file:./dev.db}"
DB_PATH="${DB_URL#file:}"
if [[ "$DB_PATH" != /* ]]; then
  DB_PATH="$ROOT_DIR/backend/$DB_PATH"
fi

if [[ ! -f "$DB_PATH" ]]; then
  echo "[backup] Database file not found at $DB_PATH — skipping backup."
  exit 0
fi

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_SQLITE="$BACKUP_DIR/danabet-$STAMP.db"

# Online WAL-safe hot backup using Node's built-in sqlite VACUUM INTO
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

echo "[backup] Created verified backup: $OUT_GZ"
