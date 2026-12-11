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
- **Database Hardening (`backend/src/schema.sql`, `backend/src/db.ts`)**:
  - SQLite WAL mode (`synchronous=NORMAL`, `cache_size=-64000`, `mmap_size=268435456`, `trusted_schema=OFF`).
  - Composite indexes across Ledger, Deposits, Withdrawals, Bingo, Hi-Lo, Lucky 50, AuditLog, and RiskEvent.
  - Append-only DB triggers + SHA-256 hash-chained `AuditLog` (`GET /api/v1/admin/audit/verify-chain`).

## Quick Start
```bash
cp deploy/.env.production.example backend/.env
chmod 600 backend/.env
# Edit backend/.env with strong 64-char hex secrets

chmod +x deploy/deploy.sh deploy/backup-db.sh
./deploy/deploy.sh --mode=pm2
```

## Scheduled Backups (Cron)
```cron
0 */6 * * * /home/user/danabet/deploy/backup-db.sh >> /home/user/danabet/logs/backup.log 2>&1
```
