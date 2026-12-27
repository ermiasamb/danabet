# Danabet — Ethiopia Live Bingo & Casino Platform

Monorepo with isolated `backend/`, public player `frontend/`, and restricted `admin_portal/` directories implementing the Danabet Blueprint (ETB integer santim, double-entry ledger, Telebirr/CBE/Awash manual agent payments, 75-ball provably fair multi-room Bingo, Demo Slot + HMAC Provider Gateway, English & Amharic i18n, and RBAC-enforced Admin/Finance/Agent/Support Control Center).

## Project Structure
- `backend/` — Express + Socket.IO + SQLite/MySQL-ready modular monolith (`auth`, `wallet`, `payments`, `bingo`, `games`, `settings`, `admin`, DB-backed `Role`/`Permission`/`RolePermission` RBAC)
- `frontend/` — Public Next.js 15 player app (`http://0.0.0.0:3000`, `EN` / `አማርኛ`, Bingo, Demo Slot, Wallet/Cashier, Account — zero admin surfaces exposed)
- `admin_portal/` — Isolated Next.js 15 Operations & RBAC Control Center (`http://0.0.0.0:3002`, `X-Robots-Tag: noindex, nofollow`, Executive Dashboard, RBAC Role Matrix & Staff Provisioning, Players/KYC, Deposits/Withdrawals/Agents/Commissions, Double-Entry Ledger, Bingo/Casino Config, GGR Reports + CSV Export, Versioned Settings, Audit/Risk & 2FA)
- `docs/` — `decisions.md`, `capacity.md`

## Docker Quick Start (Player App + API + Socket.IO)

Requirements: Docker Desktop (Windows) or Docker Engine with the Docker Compose v2 plugin (Linux/macOS). The Linux helper additionally uses `curl` and `openssl`; the PowerShell helper uses built-in Windows cryptography and web requests.

### Windows (Docker Desktop)

1. Install **Docker Desktop for Windows** and enable its WSL 2 backend. Start Docker Desktop and wait until it reports that the engine is running; use **Linux containers**.
2. Clone the branch with the Windows deployment helper, then open PowerShell in that folder:

```powershell
git clone --branch arena/80bae0b4-danabet https://github.com/ermiasamb/danabet.git danabet
Set-Location .\danabet
```

3. Run:

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\docker-up.ps1
```

On PowerShell 7, you can also run `pwsh -File .\deploy\docker-up.ps1`. The script creates `deploy/.env.docker` and generates missing secrets automatically, builds/starts the app, API, and Socket.IO gateway, then runs HTTP health checks. Open **http://localhost:8080**. The SQLite database and uploads persist in the `danabet-data` Docker volume. The first build downloads base images and npm packages, so it may take several minutes.

If Docker is not recognized, restart PowerShell after installing Docker Desktop. If the script says the engine is unavailable, start Docker Desktop and verify it is using Linux containers. If port 8080 is busy, change `APP_PORT` in `deploy/.env.docker` and rerun the script.

To stop the stack from PowerShell while preserving the database:

```powershell
docker compose --env-file .\deploy\.env.docker -f .\deploy\docker-compose.yml down
```

### Linux / macOS

```bash
./deploy/docker-up.sh
```

Both scripts create local deployment settings with generated secrets, build and start the backend and player frontend behind an Nginx gateway, then check the app, API, and Socket.IO handshake. Open **http://localhost:8080**.

To stop the stack:

```bash
docker compose --env-file deploy/.env.docker -f deploy/docker-compose.yml down
```

To stop it and permanently remove the database volume as well (destructive):

```bash
docker compose --env-file deploy/.env.docker -f deploy/docker-compose.yml down -v
```

### Run on a VPS

1. Install Docker Engine and the Compose v2 plugin, then clone the repository.
2. Edit `deploy/.env.docker` before starting. Set `APP_PORT` (for example, `8080` behind a TLS proxy), and replace the local values in `PUBLIC_WEB_URL`, `PUBLIC_API_URL`, `PUBLIC_WS_URL`, and `ALLOWED_ORIGINS` with your actual site origin, for example `https://games.example.com`. Keep the generated secrets private.
3. Run `./deploy/docker-up.sh`. Make sure your VPS firewall allows the selected port. For public HTTPS, put a TLS reverse proxy such as Caddy in front of this HTTP gateway.

The Docker stack contains the player frontend and the combined Express API/Socket.IO backend; the separate admin portal is not exposed by this stack. The included SQLite volume is intended for a single-node test deployment. Back up the volume, and use managed MySQL for multi-node or production use. Seeded demo accounts have known credentials (listed below): keep this test deployment private, and never use it for real-money play.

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
