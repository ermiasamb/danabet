# Danabet — Ethiopia Live Bingo & Casino Platform

Monorepo with isolated `backend/`, public player `frontend/`, and restricted `admin_portal/` directories implementing the Danabet Blueprint (ETB integer santim, double-entry ledger, Telebirr/CBE/Awash manual agent payments, 75-ball provably fair multi-room Bingo, Demo Slot + HMAC Provider Gateway, English & Amharic i18n, and RBAC-enforced Admin/Finance/Agent/Support Control Center).

## Project Structure
- `backend/` — Express + Socket.IO + SQLite/MySQL-ready modular monolith (`auth`, `wallet`, `payments`, `bingo`, `games`, `settings`, `admin`, DB-backed `Role`/`Permission`/`RolePermission` RBAC)
- `frontend/` — Public Next.js 15 player app (`http://0.0.0.0:3000`, `EN` / `አማርኛ`, Bingo, Demo Slot, Wallet/Cashier, Account — zero admin surfaces exposed)
- `admin_portal/` — Isolated Next.js 15 Operations & RBAC Control Center (`http://0.0.0.0:3002`, `X-Robots-Tag: noindex, nofollow`, Executive Dashboard, RBAC Role Matrix & Staff Provisioning, Players/KYC, Deposits/Withdrawals/Agents/Commissions, Double-Entry Ledger, Bingo/Casino Config, GGR Reports + CSV Export, Versioned Settings, Audit/Risk & 2FA)
- `docs/` — `decisions.md`, `capacity.md`

## Quick Start

### Backend
```bash
cd backend
cp .env.example .env
npm install
npm run db:seed
npm run dev          # http://0.0.0.0:3001
```
Run tests & slot simulation:
```bash
cd backend
npm test
npm run simulate:slot
```

### Public Player Frontend
```bash
cd frontend
npm install
npm run dev          # http://0.0.0.0:3000
```

### Isolated Admin Control Center
```bash
cd admin_portal
npm install
npm run dev          # http://0.0.0.0:3002
```

## Demo Accounts (Seeded)
- **Player**: `+251911234567` / `Player123!` (starts with 500.00 ETB real + 1,000.00 ETB DEMO)
- **Super Admin**: `superadmin@danabet.et` / `SuperAdmin123!` (full RBAC & system config)
- **Admin**: `admin@danabet.et` / `Admin123!`
- **Finance**: `finance@danabet.et` / `Admin123!`
- **Support**: `support@danabet.et` / `Support123!`
- **Agent**: `agent1@danabet.et` / `Agent123!`
