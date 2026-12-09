# Danabet Architecture & Compliance Decisions

## 1. Repository & Modular Monolith Layout
- Single repository split cleanly into `backend/` (Express + Socket.IO + SQLite/MySQL-ready modular monolith) and `frontend/` (Next.js 15 App Router + Tailwind PWA).
- `backend/prisma/schema.prisma` remains the canonical cross-engine schema reference alongside `backend/src/schema.sql` (which runs on Node 22 built-in `node:sqlite` with WAL, `BEGIN IMMEDIATE`, `CHECK` constraints, and append-only `LedgerEntry` / `AuditLog` triggers). For production MySQL 8+, convert `INTEGER` money columns to `BIGINT` santim and add `SELECT ... FOR UPDATE` row locking + monthly partitions.

## 2. Money & Double-Entry Ledger
- All ETB values are stored as integer **santim** (`1 ETB = 100 santim`). Floats are prohibited in money paths.
- `Wallet.balance` is a cached projection updated exclusively inside `postTransaction()` (`backend/src/modules/wallet/ledger.service.ts`).
- `Idempotency-Key` header is required on all money-mutating endpoints.

## 3. Compliance Controls (Default ON)
- Owner guidance (Nov 2026): Tigray startup phase currently operates without an external gambling license; however, **formal written legal confirmation must be recorded here before public real-money launch**.
- All compliance controls are built into `backend/src/modules/settings/settings.service.ts` and **default ON**:
  - `compliance.age_gate_18_plus`: `true`
  - `compliance.kyc_withdrawal_threshold_santim`: `100000` (1,000 ETB)
  - `compliance.daily_deposit_limit_santim`: `5000000` (50,000 ETB)
  - `compliance.daily_withdrawal_limit_santim`: `2000000` (20,000 ETB)
  - `compliance.geo_allowed_countries`: `["ET"]`
  - `compliance.responsible_gambling_enabled`: `true`

## 4. Bingo Payout & Multi-Room Rules
- Default tiers: `10`, `50`, `100`, `200` ETB per card; separate room template and `ROUND_POOL:{roundId}` account per tier.
- `gross = cards * price`, `house_fee = floor(gross * house_bps / 10000)`, `net = gross - house_fee`, `stage_prize = floor(net * stage_bps / 10000)`.
- Tie splitting uses `floor(stage_prize / winners)` with remainder routed to `HOUSE_REVENUE`, ensuring the round pool drains to `0`.

## 5. Agent Commissions & Settlement
- Defaults: `500 bps` (5%) on deposits, `200 bps` (2%) on withdrawals, snapshotted onto every `DepositRequest` / `WithdrawalRequest`.
- Settlement owed to company: `(depositsCollected - depositCommission) - (withdrawalsPaid + withdrawalCommission)`. Negative balance means company owes the agent.

## 6. Domain-Agnostic Runtime Config
- Zero domain names hardcoded. Frontend loads `/runtime-config.js` (`window.APP_CONFIG`) and uses relative `/api/v1` and `/socket.io` paths proxied by Next.js / reverse proxy.
