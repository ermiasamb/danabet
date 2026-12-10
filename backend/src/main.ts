import http from "node:http";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import { Server as SocketIOServer } from "socket.io";
import { config } from "./config";
import { db, initDb } from "./db";
import { requestIdMiddleware } from "./middleware/auth";
import { errorHandler, notFound } from "./utils/http";
import { createApiRouter } from "./routes/api";
import * as bingoSvc from "./modules/bingo/bingo.service";
import * as lucky50Svc from "./modules/pick50/lucky50.service";
import * as ledgerSvc from "./modules/wallet/ledger.service";
import { ensureSeeded } from "../prisma/seed";

export function createApp() {
  initDb();
  const app = express();
  app.set("trust proxy", 1);

  const server = http.createServer(app);
  const io = new SocketIOServer(server, {
    cors: {
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (config.allowedOrigins.includes(origin) || origin.endsWith(".e2b.app")) return cb(null, true);
        return cb(null, config.APP_ENV !== "production");
      },
      credentials: true,
    },
  });

  const emitBingo = (roomId: string, event: string, payload: unknown) => {
    io.of("/bingo").to(`round:${roomId}`).emit(event, payload);
    io.of("/bingo").emit("rooms:tick", { roomId, event });
  };

  io.of("/bingo").on("connection", (socket) => {
    socket.on("join:round", (roundId: string) => {
      if (typeof roundId === "string" && roundId.length < 64) socket.join(`round:${roundId}`);
    });
    socket.on("leave:round", (roundId: string) => {
      socket.leave(`round:${roundId}`);
    });
  });

  const emitLucky50 = (templateId: string, event: string, payload: unknown) => {
    io.of("/lucky50").emit(event, payload);
    io.of("/lucky50").emit("rooms:tick", { templateId, event });
  };

  io.of("/lucky50").on("connection", () => {
    /* broadcast-driven rooms */
  });

  app.use(requestIdMiddleware);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginResourcePolicy: false,
      crossOriginOpenerPolicy: false,
    }),
  );
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (config.allowedOrigins.includes(origin) || origin.endsWith(".e2b.app")) return cb(null, true);
        return cb(null, config.APP_ENV !== "production");
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    res.on("finish", () => {
      if (res.statusCode >= 400) {
        console.warn(
          `[API] ${req.method} ${req.originalUrl} -> ${res.statusCode} auth=${Boolean(req.headers.authorization)} xtok=${Boolean(req.headers["x-access-token"])} cookie=${Boolean(req.cookies?.danabet_access)}`,
        );
      }
    });
    next();
  });
  app.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false }));

  app.use("/api/v1", createApiRouter(emitBingo, emitLucky50));
  app.use(notFound);
  app.use(errorHandler);

  return { app, server, io, emitBingo, emitLucky50 };
}

export function startScheduler(
  emitBingo: (roomId: string, event: string, payload: unknown) => void,
  emitLucky50: (templateId: string, event: string, payload: unknown) => void = () => {},
) {
  let ticking = false;
  const lastDrawAt = new Map<string, number>();

  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      const templates = db().prepare("SELECT * FROM BingoRoomTemplate WHERE isActive = 1").all() as Array<{
        id: string;
        minPlayers: number;
        lobbyCountdownSec: number;
        drawIntervalSec: number;
      }>;

      for (const tpl of templates) {
        const lobby = db()
          .prepare("SELECT * FROM BingoRound WHERE templateId = ? AND status = 'lobby' LIMIT 1")
          .get(tpl.id) as { id: string; startsAt: string | null; playerCount: number; pool: number } | undefined;

        if (!lobby) {
          const fresh = await bingoSvc.createRound(tpl.id);
          emitBingo(fresh.id, "round:created", { roundId: fresh.id, templateId: tpl.id });
        } else if (lobby.startsAt && new Date(lobby.startsAt) <= new Date()) {
          if (lobby.playerCount >= tpl.minPlayers) {
            await bingoSvc.startDrawing(lobby.id);
            emitBingo(lobby.id, "round:started", { roundId: lobby.id });
            await bingoSvc.createRound(tpl.id);
          } else if (lobby.pool === 0) {
            db()
              .prepare("UPDATE BingoRound SET startsAt = ? WHERE id = ?")
              .run(new Date(Date.now() + tpl.lobbyCountdownSec * 1000).toISOString(), lobby.id);
          } else {
            await bingoSvc.cancelAndRefund(lobby.id);
            emitBingo(lobby.id, "round:cancelled", { roundId: lobby.id, reason: "min_players" });
            await bingoSvc.createRound(tpl.id);
          }
        }
      }

      const drawingRounds = db()
        .prepare(
          `SELECT r.id, t.drawIntervalSec FROM BingoRound r
           JOIN BingoRoomTemplate t ON t.id = r.templateId
           WHERE r.status = 'drawing'`,
        )
        .all() as Array<{ id: string; drawIntervalSec: number }>;

      const now = Date.now();
      for (const r of drawingRounds) {
        const prev = lastDrawAt.get(r.id) ?? 0;
        if (now - prev >= (r.drawIntervalSec || 4) * 1000) {
          lastDrawAt.set(r.id, now);
          await bingoSvc.drawNext(r.id, (ev, payload) => emitBingo(r.id, ev, payload));
        }
      }

      lucky50Svc.tickLucky50(emitLucky50);
    } catch (err) {
      console.error("[scheduler]", err);
    } finally {
      ticking = false;
    }
  };

  const interval = setInterval(tick, 1000);
  const reconInterval = setInterval(async () => {
    try {
      const check = await ledgerSvc.verifyZeroSum();
      if (!check.balanced) console.error("[LEDGER ALERT] Zero-sum violation!", check);
    } catch (err) {
      console.error("[recon]", err);
    }
  }, 15 * 60 * 1000);

  return () => {
    clearInterval(interval);
    clearInterval(reconInterval);
  };
}

if (require.main === module) {
  (async () => {
    const { server, emitBingo, emitLucky50 } = createApp();
    await ensureSeeded();
    const stopScheduler = startScheduler(emitBingo, emitLucky50);
    server.listen(config.PORT, "0.0.0.0", () => {
      console.log(`Danabet backend listening on http://0.0.0.0:${config.PORT} (env=${config.APP_ENV})`);
    });
    const shutdown = async () => {
      stopScheduler();
      server.close();
      process.exit(0);
    };
    process.on("SIGTERM", shutdown);
    process.on("SIGINT", shutdown);
  })();
}
