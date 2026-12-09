"use client";

import { useCallback, useEffect, useState } from "react";
import { Gamepad2, Plus, Sparkles } from "lucide-react";
import { apiFetch, formatEtb } from "@/lib/api";

interface BingoTemplate {
  id: string;
  name: string;
  ticketPrice: number;
  houseBps: number;
  minPlayers: number;
  maxCardsPerPlayer: number;
  lobbyCountdownSec: number;
  drawIntervalSec: number;
  isActive: boolean;
  stages: Array<{ name: string; bps: number }>;
}

interface BingoRound {
  id: string;
  templateName: string;
  status: string;
  pool: number;
  playerCount: number;
  createdAt: string;
}

interface GameItem {
  id: string;
  slug: string;
  name: string;
  category: string;
  rtp: number | null;
  isActive: number;
  providerName: string | null;
}

export function GamesBingoView({ token, onToast }: { token: string; onToast: (m: string, e?: boolean) => void }) {
  const [templates, setTemplates] = useState<BingoTemplate[]>([]);
  const [rounds, setRounds] = useState<BingoRound[]>([]);
  const [games, setGames] = useState<GameItem[]>([]);

  const [name, setName] = useState("");
  const [ticketPriceEtb, setTicketPriceEtb] = useState("25");
  const [houseBps, setHouseBps] = useState("1500");
  const [countdownSec, setCountdownSec] = useState("45");

  const load = useCallback(async () => {
    try {
      const [bRes, gRes] = await Promise.all([
        apiFetch<{ templates: BingoTemplate[]; rounds: BingoRound[] }>("/admin/bingo", { token }),
        apiFetch<{ games: GameItem[] }>("/admin/games", { token }),
      ]);
      setTemplates(bRes.templates);
      setRounds(bRes.rounds);
      setGames(gRes.games);
    } catch (e) {
      onToast((e as Error).message, true);
    }
  }, [token, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const createTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/admin/bingo/templates", {
        method: "POST",
        token,
        body: JSON.stringify({
          name,
          ticketPrice: Math.round(Number(ticketPriceEtb) * 100),
          houseBps: Number(houseBps),
          lobbyCountdownSec: Number(countdownSec),
          stages: [
            { name: "1_line", bps: 2500 },
            { name: "2_lines", bps: 3000 },
            { name: "full_house", bps: 4500 },
          ],
        }),
      });
      setName("");
      onToast("Bingo room template & initial round created");
      await load();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  const toggleTemplate = async (t: BingoTemplate) => {
    try {
      await apiFetch(`/admin/bingo/templates/${t.id}`, {
        method: "PATCH",
        token,
        body: JSON.stringify({ isActive: !t.isActive }),
      });
      onToast(`Template ${!t.isActive ? "enabled" : "disabled"}`);
      await load();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  const toggleGame = async (g: GameItem) => {
    try {
      await apiFetch(`/admin/games/${g.id}`, {
        method: "PATCH",
        token,
        body: JSON.stringify({ isActive: !g.isActive }),
      });
      onToast(`Game "${g.name}" ${!g.isActive ? "enabled" : "disabled"}`);
      await load();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-[#F5B82E]" /> Bingo Rooms &amp; Casino Game Catalog
        </h2>
        <p className="text-xs text-slate-400">Configure 75-ball Bingo room templates, house rake (BPS), prize stages, and casino game availability.</p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <form onSubmit={createTemplate} className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
          <div className="text-sm font-bold text-white flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-[#F5B82E]" /> Launch Bingo Room Template
          </div>
          <input required placeholder="Room Name (e.g. Bole High Roller)" value={name} onChange={(e) => setName(e.target.value)} className="w-full bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs text-white" />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Ticket Price (ETB)</label>
              <input type="number" min={1} value={ticketPriceEtb} onChange={(e) => setTicketPriceEtb(e.target.value)} className="w-full bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs font-mono-num text-white" />
            </div>
            <div>
              <label className="text-[10px] text-slate-400 block mb-1">House Rake (BPS)</label>
              <input type="number" min={0} max={5000} value={houseBps} onChange={(e) => setHouseBps(e.target.value)} className="w-full bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs font-mono-num text-white" />
            </div>
          </div>
          <div>
            <label className="text-[10px] text-slate-400 block mb-1">Lobby Countdown (sec)</label>
            <input type="number" min={10} max={600} value={countdownSec} onChange={(e) => setCountdownSec(e.target.value)} className="w-full bg-[#07090F] border border-white/10 rounded px-3 py-2 text-xs font-mono-num text-white" />
          </div>
          <button type="submit" className="w-full py-2.5 rounded bg-[#F5B82E] text-slate-950 font-extrabold text-xs">
            Create Room &amp; Open Lobby
          </button>
        </form>

        <div className="xl:col-span-2 bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
          <div className="text-sm font-bold text-white">Room Templates ({templates.length})</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {templates.map((t) => (
              <div key={t.id} className="bg-[#07090F] border border-white/[0.06] rounded p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-white text-xs">{t.name}</div>
                  <button
                    onClick={() => toggleTemplate(t)}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${t.isActive ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"}`}
                  >
                    {t.isActive ? "ACTIVE" : "PAUSED"}
                  </button>
                </div>
                <div className="text-xs font-mono-num text-[#F5B82E]">
                  {formatEtb(t.ticketPrice)} · Rake {(t.houseBps / 100).toFixed(1)}%
                </div>
                <div className="flex flex-wrap gap-1">
                  {t.stages.map((s) => (
                    <span key={s.name} className="text-[10px] px-2 py-0.5 rounded bg-white/5 text-slate-300 font-mono-num">
                      {s.name}: {s.bps / 100}%
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
          <div className="text-sm font-bold text-white flex items-center gap-1.5">
            <Gamepad2 className="w-4 h-4 text-[#F5B82E]" /> Casino Games ({games.length})
          </div>
          <div className="space-y-2">
            {games.map((g) => (
              <div key={g.id} className="bg-[#07090F] border border-white/[0.06] rounded p-3 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-white">{g.name}</div>
                  <div className="text-[10px] text-slate-400 font-mono-num">
                    {g.providerName || "Internal"} · RTP {g.rtp != null ? `${g.rtp.toFixed(2)}%` : "Provider"}
                  </div>
                </div>
                <button
                  onClick={() => toggleGame(g)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${g.isActive ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"}`}
                >
                  {g.isActive ? "ENABLED" : "DISABLED"}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#0E131F] border border-white/[0.08] rounded-md p-5 space-y-3">
          <div className="text-sm font-bold text-white">Recent Bingo Rounds ({rounds.length})</div>
          <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
            {rounds.map((r) => (
              <div key={r.id} className="bg-[#07090F] border border-white/[0.06] rounded px-3 py-2 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-white">{r.templateName}</div>
                  <div className="text-[10px] text-slate-400 font-mono-num">{r.playerCount} players · {r.status.toUpperCase()}</div>
                </div>
                <div className="font-mono-num font-bold text-[#F5B82E]">{formatEtb(r.pool)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
