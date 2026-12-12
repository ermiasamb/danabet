import http from "node:http";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import cookieParser from "cookie-parser";
import { Server as SocketIOServer } from "socket.io";
import { config } from "./config";
import { closeDb, db, dbDriver, initDb, runDbMaintenance } from "./db";
import { requestIdMiddleware } from "./middleware/auth";
import {
  antiTamperHeadersMiddleware,
  globalApiLimiter,
  sanitizeInputMiddleware,
} from "./middleware/security";
import { errorHandler, notFound } from "./utils/http";
import { createApiRouter } from "./routes/api";
import * as bingoSvc from "./modules/bingo/bingo.service";
import * as lucky50Svc from "./modules/pick50/lucky50.service";
import * as crashSvc from "./modules/games/crash.service";
import * as kenoSvc from "./modules/games/keno.service";
import * as ledgerSvc from "./modules/wallet/ledger.service";
import { ensureSeeded } from "../prisma/seed";

export async function createApp() {
  await initDb();
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  const server = http.createServer(app);
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 30_000;

  const io = new SocketIOServer(server, {
    pingTimeout: 20_000,
    pingInterval: 25_000,
    perMessageDeflate: true,
    maxHttpBufferSize: 1e5,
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

  const emitCrash = (templateId: string, event: string, payload: unknown) => {
    io.of("/crash").emit(event, payload);
    io.of("/crash").emit("rooms:tick", { templateId, event });
  };

  io.of("/crash").on("connection", () => {
    /* broadcast-driven rooms */
  });

  const emitKeno = (templateId: string, event: string, payload: unknown) => {
    io.of("/keno").emit(event, payload);
    io.of("/keno").emit("rooms:tick", { templateId, event });
  };

  io.of("/keno").on("connection", () => {
    /* broadcast-driven rooms */
  });

  app.use(requestIdMiddleware);
  app.use(compression({ threshold: 1024 }));
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginResourcePolicy: false,
      crossOriginOpenerPolicy: false,
    }),
  );
  app.use(antiTamperHeadersMiddleware);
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
  app.use(express.json({ limit: "512kb" }));
  app.use(cookieParser());
  app.use(sanitizeInputMiddleware);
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
  app.use(globalApiLimiter);

  app.use("/api/v1", createApiRouter(emitBingo, emitLucky50, emitCrash, emitKeno));
  app.use(notFound);
  app.use(errorHandler);

  return { app, server, io, emitBingo, emitLucky50, emitCrash, emitKeno };
}

export function startScheduler(
  emitBingo: (roomId: string, event: string, payload: unknown) => void,
  emitLucky50: (templateId: string, event: string, payload: unknown) => void = () => {},
  emitCrash: (templateId: string, event: string, payload: unknown) => void = () => {},
  emitKeno: (templateId: string, event: string, payload: unknown) => void = () => {},
) {
  let ticking = false;
  let crashTicking = false;
  const lastDrawAt = new Map<string, number>();

  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      const templates = await db()
        .prepare("SELECT * FROM BingoRoomTemplate WHERE isActive = 1")
        .all<{
          id: string;
          minPlayers: number;
          lobbyCountdownSec: number;
          drawIntervalSec: number;
        }>();

      for (const tpl of templates) {
        const lobby = await db()
          .prepare("SELECT * FROM BingoRound WHERE templateId = ? AND status = 'lobby' LIMIT 1")
          .get<{ id: string; startsAt: string | null; playerCount: number; pool: number }>(tpl.id);

        if (!lobby) {
          const fresh = await bingoSvc.createRound(tpl.id);
          emitBingo(fresh.id, "round:created", { roundId: fresh.id, templateId: tpl.id });
        } else if (lobby.startsAt && new Date(lobby.startsAt) <= new Date()) {
          if (lobby.playerCount >= tpl.minPlayers) {
            await bingoSvc.startDrawing(lobby.id);
            emitBingo(lobby.id, "round:started", { roundId: lobby.id });
            await bingoSvc.createRound(tpl.id);
          } else if (lobby.pool === 0) {
            await db()
              .prepare("UPDATE BingoRound SET startsAt = ? WHERE id = ?")
              .run(new Date(Date.now() + tpl.lobbyCountdownSec * 1000).toISOString(), lobby.id);
          } else {
            await bingoSvc.cancelAndRefund(lobby.id);
            emitBingo(lobby.id, "round:cancelled", { roundId: lobby.id, reason: "min_players" });
            await bingoSvc.createRound(tpl.id);
          }
        }
      }

      const drawingRounds = await db()
        .prepare(
          `SELECT r.id, t.drawIntervalSec FROM BingoRound r
           JOIN BingoRoomTemplate t ON t.id = r.templateId
           WHERE r.status = 'drawing'`,
        )
        .all<{ id: string; drawIntervalSec: number }>();

      const now = Date.now();
      for (const r of drawingRounds) {
        const prev = lastDrawAt.get(r.id) ?? 0;
        if (now - prev >= (r.drawIntervalSec || 4) * 1000) {
          lastDrawAt.set(r.id, now);
          await bingoSvc.drawNext(r.id, (ev, payload) => emitBingo(r.id, ev, payload));
        }
      }

      await lucky50Svc.tickLucky50(emitLucky50);
      await kenoSvc.tickKeno(emitKeno);
    } catch (err) {
      console.error("[scheduler]", err);
    } finally {
      ticking = false;
    }
  };

  const crashTick = async () => {
    if (crashTicking) return;
    crashTicking = true;
    try {
      await crashSvc.tickCrash(emitCrash);
    } catch (err) {
      console.error("[crash-tick]", err);
    } finally {
      crashTicking = false;
    }
  };

  const interval = setInterval(tick, 1000);
  const crashInterval = setInterval(crashTick, 100);
  const reconInterval = setInterval(async () => {
    try {
      const check = await ledgerSvc.verifyZeroSum();
      if (!check.balanced) console.error("[LEDGER ALERT] Zero-sum violation!", check);
      await runDbMaintenance();
    } catch (err) {
      console.error("[recon]", err);
    }
  }, 15 * 60 * 1000);

  return () => {
    clearInterval(interval);
    clearInterval(crashInterval);
    clearInterval(reconInterval);
  };
}

if (require.main === module) {
  (async () => {
    const { server, io, emitBingo, emitLucky50, emitCrash, emitKeno } = await createApp();
    await ensureSeeded();
    const shouldRunScheduler = config.APP_ROLE === "all" || config.APP_ROLE === "worker";
    const stopScheduler = shouldRunScheduler ? startScheduler(emitBingo, emitLucky50, emitCrash, emitKeno) : () => {};
    server.listen(config.PORT, "0.0.0.0", () => {
      console.log(
        `Danabet backend listening on http://0.0.0.0:${config.PORT} (db=${dbDriver()}, env=${config.APP_ENV}, role=${config.APP_ROLE}, pid=${process.pid})`,
      );
    });
    const shutdown = async () => {
      stopScheduler();
      io.close();
      server.close(async () => {
        try {
          await closeDb();
        } catch {
          /* ignore */
        }
        process.exit(0);
      });
      setTimeout(() => process.exit(0), 5000).unref();
    };
    process.on("SIGTERM", shutdown);
    process.on("SIGINT", shutdown);
  })();
}
