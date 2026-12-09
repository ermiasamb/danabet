# Danabet Capacity & VPS Sizing

Target baseline: small VPS (2 vCPU, 4 GB RAM, SSD).

- **Backend API + Realtime + Scheduler** (`APP_ROLE=all`): ~120 MB RSS under Node 22.
- **Database**: SQLite WAL for single-node dev/staging (<100 req/s); MySQL 8+ (InnoDB) + Redis (Socket.IO adapter + BullMQ workers) for multi-instance production (`APP_ROLE=api|realtime|worker`).
- **Bingo Concurrency**: Room state persisted on every draw (`BingoDraw` + `BingoRound.drawnNumbers`). On process restart, `startScheduler()` resumes all `drawing` rounds from their persisted draw index without losing or duplicating balls.
- **Demo Slot**: Pure stateless crypto RNG + `DemoBalance` table; verified across 200,000 simulated spins (~96.05% RTP).
