# Danabet Production Deployment & Hardening Guide

## Architecture Overview
- **Nginx Reverse Proxy (`deploy/nginx/danabet.conf`)**:
  - `least_conn` load balancing across clustered `danabet-api` HTTP workers (`keepalive 64`).
  - `ip_hash` sticky WebSocket routing (`danabet_ws`) to `danabet-worker` so Socket.IO rooms (`Bingo`, `Lucky 50`) never split across processes.
  - Per-IP rate limiting (`danabet_auth` 5 req/s, `danabet_api` 30 req/s) + 365-day immutable caching for `/_next/static/` and `/images/`.
  - Isolated `admin.danabet.et` virtual host with `X-Robots-Tag: noindex, nofollow, noarchive` and `X-Frame-Options: DENY`.
- **PM2 Process Cluster (`deploy/ecosystem.config.cjs`)**:
  - `danabet-api`: clustered HTTP API workers (`APP_ROLE=api`).
  - `danabet-worker`: singleton scheduler + Socket.IO + ledger reconciler (`APP_ROLE=worker`).
  - `danabet-web` (`3000`) & `danabet-admin` (`3002`).
- **Dual-Driver Database Hardening (`backend/src/db.ts`, `backend/src/schema.sql`, `backend/src/schema.mysql.sql`)**:
  - **MySQL 8+ InnoDB** (`DATABASE_URL=mysql://user:pass@host:3306/danabet`): `mysql2/promise` connection pool (`MYSQL_POOL_SIZE`), `AsyncLocalStorage` transaction propagation, `SELECT ... FOR UPDATE` row-level locking on wallets/rounds/sessions, `BIGINT` santim columns, `utf8mb4`, composite indexes, and `SIGNAL SQLSTATE '45000'` append-only triggers. Recommended when running multiple clustered `danabet-api` + `danabet-worker` nodes.
  - **SQLite WAL** (`DATABASE_URL=file:/var/lib/danabet/danabet.db`): `node:sqlite` (`synchronous=NORMAL`, `cache_size=-64000`, `mmap_size=268435456`, `trusted_schema=OFF`), composite indexes, and append-only triggers. Ideal for single-node deployments and local dev/tests.
  - Tamper-evident SHA-256 hash-chained `AuditLog` (`GET /api/v1/admin/audit/verify-chain`).

## Quick Start
```bash
cp deploy/.env.production.example backend/.env
chmod 600 backend/.env
# Edit backend/.env with strong 64-char hex secrets and DATABASE_URL (mysql://... or file:...)

chmod +x deploy/deploy.sh deploy/backup-db.sh
./deploy/deploy.sh --mode=pm2
```

## Scheduled Backups (Cron)
`deploy/backup-db.sh` automatically selects `mysqldump --single-transaction` for `mysql://` or online `VACUUM INTO` for SQLite `file:` URLs.
```cron
0 */6 * * * /home/user/danabet/deploy/backup-db.sh >> /home/user/danabet/logs/backup.log 2>&1
```
