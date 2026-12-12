"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Award,
  CheckCircle2,
  Cpu,
  Dices,
  Gamepad2,
  Grid3X3,
  Pencil,
  Plane,
  Plus,
  Save,
  ShieldCheck,
  Sliders,
  Sparkles,
  Bomb,
} from "lucide-react";
import { apiFetch, formatEtb } from "@/lib/api";

type GameTab = "bingo" | "lucky50" | "crash" | "mines" | "keno" | "hilo" | "slots";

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

interface Lucky50Config {
  enabled: boolean;
  drawDelayMs: number;
  rulesText: string;
  rngAlgorithm: string;
}

interface Lucky50Template {
  id: string;
  name: string;
  ticketPrice: number;
  firstBps: number;
  secondBps: number;
  houseBps: number;
  maxCardsPerPlayer: number;
  isActive: boolean;
}

interface Lucky50Round {
  id: string;
  roomName: string;
  ticketPrice: number;
  status: string;
  soldCount: number;
  pool: number;
  firstNumber: number | null;
  secondNumber: number | null;
  serverSeedHash: string;
  createdAt: string;
}

interface Lucky50AdminResponse {
  config: Lucky50Config;
  templates: Lucky50Template[];
  rounds: Lucky50Round[];
  kpi: {
    settledRounds: number;
    totalTicketsSold: number;
    settledVolume: number;
    totalPrizesPaid: number;
    houseGgr: number;
  };
}

interface HiLoConfig {
  enabled: boolean;
  targetRtpBps: number;
  equalMultiplierBps: number;
  minBetSantim: number;
  maxBetSantim: number;
  maxSkips: number;
  allowDemo: boolean;
  allowReal: boolean;
  rulesText: string;
  rngAlgorithm: string;
}

interface HiLoSessionItem {
  id: string;
  userPhone: string | null;
  mode: string;
  betAmount: number;
  stepIndex: number;
  skipsUsed: number;
  multiplierBps: number;
  payoutAmount: number;
  status: string;
  createdAt: string;
}

interface HiLoAdminResponse {
  config: HiLoConfig;
  kpi: {
    real: { sessions: number; wagered: number; paid: number; ggr: number };
    demo: { sessions: number; wagered: number; paid: number; ggr: number };
  };
  recentSessions: HiLoSessionItem[];
}

interface SlotsAdminResponse {
  config: {
    enabled: boolean;
    targetRtpBps: number;
    minBetSantim: number;
    maxBetSantim: number;
    nativeTheoreticalRtpBps: number;
    rngAlgorithm: string;
  };
  nativeTheoreticalRtp: number;
  paytable3Oak: Record<string, number>;
}

interface GameItem {
  id: string;
  slug: string;
  name: string;
  category: string;
  rtp: number | null;
  minBet: number;
  maxBet: number;
  isActive: number;
  providerName: string | null;
}

interface CrashAdminResponse {
  config: {
    enabled: boolean;
    targetRtpBps: number;
    maxMultiplierBps: number;
    allowDemo: boolean;
    allowReal: boolean;
    rulesText: string;
  };
  templates: Array<{
    id: string;
    name: string;
    minBet: number;
    maxBet: number;
    bettingWindowSec: number;
    isActive: number;
  }>;
  stats: {
    totalBets: number;
    realWagered: number;
    realPaid: number;
    realGgr: number;
    demoWagered: number;
  };
}

interface MinesAdminResponse {
  config: {
    enabled: boolean;
    targetRtpBps: number;
    minBetSantim: number;
    maxBetSantim: number;
    minMines: number;
    maxMines: number;
    allowDemo: boolean;
    allowReal: boolean;
    rulesText: string;
  };
  stats: {
    totalSessions: number;
    realWagered: number;
    realPaid: number;
    realGgr: number;
    demoWagered: number;
  };
}

interface KenoAdminResponse {
  config: {
    enabled: boolean;
    targetRtpBps: number;
    allowDemo: boolean;
    allowReal: boolean;
    rulesText: string;
  };
  templates: Array<{
    id: string;
    name: string;
    minBet: number;
    maxBet: number;
    drawIntervalSec: number;
    isActive: number;
  }>;
  stats: {
    totalTickets: number;
    realWagered: number;
    realPaid: number;
    realGgr: number;
    demoWagered: number;
  };
}

export function GamesBingoView({ token, onToast }: { token: string; onToast: (m: string, e?: boolean) => void }) {
  const [tab, setTab] = useState<GameTab>("bingo");

  // Bingo state
  const [templates, setTemplates] = useState<BingoTemplate[]>([]);
  const [rounds, setRounds] = useState<BingoRound[]>([]);
  const [editingBingoId, setEditingBingoId] = useState<string | null>(null);
  const [bingoEditForm, setBingoEditForm] = useState({
    ticketPriceEtb: "",
    houseBps: "",
    minPlayers: "",
    maxCardsPerPlayer: "",
    lobbyCountdownSec: "",
    drawIntervalSec: "",
  });
  const [name, setName] = useState("");
  const [ticketPriceEtb, setTicketPriceEtb] = useState("25");
  const [houseBps, setHouseBps] = useState("1500");
  const [countdownSec, setCountdownSec] = useState("45");

  // Lucky 50 state
  const [luckyData, setLuckyData] = useState<Lucky50AdminResponse | null>(null);
  const [luckyForm, setLuckyForm] = useState({ enabled: true, drawDelayMs: "4500", rulesText: "" });
  const [newL50, setNewL50] = useState({
    name: "",
    ticketPriceEtb: "25",
    firstBps: "6000",
    secondBps: "2000",
    houseBps: "2000",
    maxCardsPerPlayer: "50",
  });
  const [editL50Id, setEditL50Id] = useState<string | null>(null);
  const [editL50Form, setEditL50Form] = useState({
    name: "",
    ticketPriceEtb: "",
    firstBps: "",
    secondBps: "",
    houseBps: "",
    maxCardsPerPlayer: "",
  });

  // Hi-Lo state
  const [hiloData, setHiloData] = useState<HiLoAdminResponse | null>(null);
  const [hiloForm, setHiloForm] = useState({
    enabled: true,
    allowDemo: true,
    allowReal: true,
    targetRtpPct: "96.00",
    equalMultiplierX: "1.00",
    minBetEtb: "10",
    maxBetEtb: "1000",
    maxSkips: "3",
    rulesText: "",
  });

  // Slots & Catalog state
  const [slotsData, setSlotsData] = useState<SlotsAdminResponse | null>(null);
  const [slotsForm, setSlotsForm] = useState({
    enabled: true,
    targetRtpPct: "96.46",
    minBetEtb: "1",
    maxBetEtb: "500",
  });
  const [games, setGames] = useState<GameItem[]>([]);
  const [editGameId, setEditGameId] = useState<string | null>(null);
  const [editGameForm, setEditGameForm] = useState({ rtp: "", minBetEtb: "", maxBetEtb: "" });

  // Crash state
  const [crashData, setCrashData] = useState<CrashAdminResponse | null>(null);
  const [crashForm, setCrashForm] = useState({
    enabled: true,
    allowDemo: true,
    allowReal: true,
    targetRtpPct: "96.00",
    maxMultiplierX: "100",
    rulesText: "",
  });
  const [newCrashRoom, setNewCrashRoom] = useState({
    name: "",
    minBetEtb: "10",
    maxBetEtb: "1000",
    bettingWindowSec: "7",
  });

  // Mines state
  const [minesData, setMinesData] = useState<MinesAdminResponse | null>(null);
  const [minesForm, setMinesForm] = useState({
    enabled: true,
    allowDemo: true,
    allowReal: true,
    targetRtpPct: "96.50",
    minBetEtb: "5",
    maxBetEtb: "1000",
    minMines: "1",
    maxMines: "24",
    rulesText: "",
  });

  // Keno state
  const [kenoData, setKenoData] = useState<KenoAdminResponse | null>(null);
  const [kenoForm, setKenoForm] = useState({
    enabled: true,
    allowDemo: true,
    allowReal: true,
    targetRtpPct: "95.00",
    rulesText: "",
  });
  const [newKenoRoom, setNewKenoRoom] = useState({
    name: "",
    minBetEtb: "10",
    maxBetEtb: "1000",
    drawIntervalSec: "45",
  });

  const loadAll = useCallback(async () => {
    try {
      const [bRes, gRes, lRes, hRes, sRes, crRes, mRes, kRes] = await Promise.all([
        apiFetch<{ templates: BingoTemplate[]; rounds: BingoRound[] }>("/admin/bingo", { token }),
        apiFetch<{ games: GameItem[] }>("/admin/games", { token }),
        apiFetch<Lucky50AdminResponse>("/admin/lucky50", { token }),
        apiFetch<HiLoAdminResponse>("/admin/hilo", { token }),
        apiFetch<SlotsAdminResponse>("/admin/slots", { token }),
        apiFetch<CrashAdminResponse>("/admin/crash", { token }),
        apiFetch<MinesAdminResponse>("/admin/mines", { token }),
        apiFetch<KenoAdminResponse>("/admin/keno", { token }),
      ]);
      setTemplates(bRes.templates);
      setRounds(bRes.rounds);
      setGames(gRes.games);

      setLuckyData(lRes);
      setLuckyForm({
        enabled: lRes.config.enabled,
        drawDelayMs: String(lRes.config.drawDelayMs),
        rulesText: lRes.config.rulesText,
      });

      setHiloData(hRes);
      setHiloForm({
        enabled: hRes.config.enabled,
        allowDemo: hRes.config.allowDemo,
        allowReal: hRes.config.allowReal,
        targetRtpPct: (hRes.config.targetRtpBps / 100).toFixed(2),
        equalMultiplierX: (hRes.config.equalMultiplierBps / 10000).toFixed(2),
        minBetEtb: String(Math.round(hRes.config.minBetSantim / 100)),
        maxBetEtb: String(Math.round(hRes.config.maxBetSantim / 100)),
        maxSkips: String(hRes.config.maxSkips),
        rulesText: hRes.config.rulesText,
      });

      setSlotsData(sRes);
      setSlotsForm({
        enabled: sRes.config.enabled,
        targetRtpPct: (sRes.config.targetRtpBps / 100).toFixed(2),
        minBetEtb: String(Math.round(sRes.config.minBetSantim / 100)),
        maxBetEtb: String(Math.round(sRes.config.maxBetSantim / 100)),
      });

      setCrashData(crRes);
      setCrashForm({
        enabled: crRes.config.enabled,
        allowDemo: crRes.config.allowDemo,
        allowReal: crRes.config.allowReal,
        targetRtpPct: (crRes.config.targetRtpBps / 100).toFixed(2),
        maxMultiplierX: String(Math.round(crRes.config.maxMultiplierBps / 10000)),
        rulesText: crRes.config.rulesText,
      });

      setMinesData(mRes);
      setMinesForm({
        enabled: mRes.config.enabled,
        allowDemo: mRes.config.allowDemo,
        allowReal: mRes.config.allowReal,
        targetRtpPct: (mRes.config.targetRtpBps / 100).toFixed(2),
        minBetEtb: String(Math.round(mRes.config.minBetSantim / 100)),
        maxBetEtb: String(Math.round(mRes.config.maxBetSantim / 100)),
        minMines: String(mRes.config.minMines),
        maxMines: String(mRes.config.maxMines),
        rulesText: mRes.config.rulesText,
      });

      setKenoData(kRes);
      setKenoForm({
        enabled: kRes.config.enabled,
        allowDemo: kRes.config.allowDemo,
        allowReal: kRes.config.allowReal,
        targetRtpPct: (kRes.config.targetRtpBps / 100).toFixed(2),
        rulesText: kRes.config.rulesText,
      });
    } catch (e) {
      onToast((e as Error).message, true);
    }
  }, [token, onToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // ---------- Bingo Handlers ----------
  const createBingoTemplate = async (e: React.FormEvent) => {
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
            { name: "LINE", bps: 2000 },
            { name: "FULL_HOUSE", bps: 8000 },
          ],
        }),
      });
      setName("");
      onToast("Bingo room template & initial round created");
      await loadAll();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  const toggleBingoTemplate = async (t: BingoTemplate) => {
    try {
      await apiFetch(`/admin/bingo/templates/${t.id}`, {
        method: "PATCH",
        token,
        body: JSON.stringify({ isActive: !t.isActive }),
      });
      onToast(`Bingo room ${!t.isActive ? "enabled" : "paused"}`);
      await loadAll();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  const saveBingoEdit = async (id: string) => {
    try {
      await apiFetch(`/admin/bingo/templates/${id}`, {
        method: "PATCH",
        token,
        body: JSON.stringify({
          ticketPrice: Math.round(Number(bingoEditForm.ticketPriceEtb) * 100),
          houseBps: Number(bingoEditForm.houseBps),
          minPlayers: Number(bingoEditForm.minPlayers),
          maxCardsPerPlayer: Number(bingoEditForm.maxCardsPerPlayer),
          lobbyCountdownSec: Number(bingoEditForm.lobbyCountdownSec),
          drawIntervalSec: Number(bingoEditForm.drawIntervalSec),
        }),
      });
      setEditingBingoId(null);
      onToast("Bingo room configuration updated");
      await loadAll();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  // ---------- Lucky 50 Handlers ----------
  const saveLuckyConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/admin/lucky50/config", {
        method: "PUT",
        token,
        body: JSON.stringify({
          enabled: luckyForm.enabled,
          drawDelayMs: Number(luckyForm.drawDelayMs),
          rulesText: luckyForm.rulesText,
        }),
      });
      onToast("Lucky 50 rules & policies saved");
      await loadAll();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  const createLuckyTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/admin/lucky50/templates", {
        method: "POST",
        token,
        body: JSON.stringify({
          name: newL50.name,
          ticketPrice: Math.round(Number(newL50.ticketPriceEtb) * 100),
          firstBps: Number(newL50.firstBps),
          secondBps: Number(newL50.secondBps),
          houseBps: Number(newL50.houseBps),
          maxCardsPerPlayer: Number(newL50.maxCardsPerPlayer),
        }),
      });
      setNewL50({ name: "", ticketPriceEtb: "25", firstBps: "6000", secondBps: "2000", houseBps: "2000", maxCardsPerPlayer: "50" });
      onToast("Lucky 50 room created & lobby opened");
      await loadAll();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  const saveLuckyTemplateEdit = async (id: string) => {
    try {
      await apiFetch(`/admin/lucky50/templates/${id}`, {
        method: "PATCH",
        token,
        body: JSON.stringify({
          name: editL50Form.name,
          ticketPrice: Math.round(Number(editL50Form.ticketPriceEtb) * 100),
          firstBps: Number(editL50Form.firstBps),
          secondBps: Number(editL50Form.secondBps),
          houseBps: Number(editL50Form.houseBps),
          maxCardsPerPlayer: Number(editL50Form.maxCardsPerPlayer),
        }),
      });
      setEditL50Id(null);
      onToast("Lucky 50 room updated");
      await loadAll();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  const toggleLuckyTemplate = async (t: Lucky50Template) => {
    try {
      await apiFetch(`/admin/lucky50/templates/${t.id}`, {
        method: "PATCH",
        token,
        body: JSON.stringify({ isActive: !t.isActive }),
      });
      onToast(`Room "${t.name}" ${!t.isActive ? "activated" : "paused"}`);
      await loadAll();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  // ---------- Hi-Lo Handlers ----------
  const saveHiLoConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/admin/hilo/config", {
        method: "PUT",
        token,
        body: JSON.stringify({
          enabled: hiloForm.enabled,
          allowDemo: hiloForm.allowDemo,
          allowReal: hiloForm.allowReal,
          targetRtpBps: Math.round(Number(hiloForm.targetRtpPct) * 100),
          equalMultiplierBps: Math.round(Number(hiloForm.equalMultiplierX) * 10000),
          minBetSantim: Math.round(Number(hiloForm.minBetEtb) * 100),
          maxBetSantim: Math.round(Number(hiloForm.maxBetEtb) * 100),
          maxSkips: Number(hiloForm.maxSkips),
          rulesText: hiloForm.rulesText,
        }),
      });
      onToast("Hi-Lo rules, RNG/RTP & bet limits updated");
      await loadAll();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  // ---------- Slots & Game Catalog Handlers ----------
  const saveSlotsConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/admin/slots/config", {
        method: "PUT",
        token,
        body: JSON.stringify({
          enabled: slotsForm.enabled,
          targetRtpBps: Math.round(Number(slotsForm.targetRtpPct) * 100),
          minBetSantim: Math.round(Number(slotsForm.minBetEtb) * 100),
          maxBetSantim: Math.round(Number(slotsForm.maxBetEtb) * 100),
        }),
      });
      onToast("Bar Slots RNG/RTP & bet limits updated");
      await loadAll();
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
      await loadAll();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  const saveGameEdit = async (id: string) => {
    try {
      await apiFetch(`/admin/games/${id}`, {
        method: "PATCH",
        token,
        body: JSON.stringify({
          rtp: Number(editGameForm.rtp),
          minBet: Math.round(Number(editGameForm.minBetEtb) * 100),
          maxBet: Math.round(Number(editGameForm.maxBetEtb) * 100),
        }),
      });
      setEditGameId(null);
      onToast("Game catalog parameters updated");
      await loadAll();
    } catch (err) {
      onToast((err as Error).message, true);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-white flex items-center gap-2">
            <Sliders className="w-5 h-5 text-[#F5B82E]" /> Games, Rules &amp; RNG / RTP Control Center
          </h2>
          <p className="text-xs text-slate-400">
            Configure live rules, payout splits, house edge / RTP, bet limits, and CSPRNG engines across Bingo, Lucky 50, Hi-Lo, and Bar Slots.
          </p>
        </div>

        <div className="inline-flex flex-wrap gap-1 bg-[#0E131F] border border-white/[0.08] p-1 rounded-sm">
          {(
            [
              { id: "bingo", label: "75-Ball Bingo", icon: <Sparkles className="w-3.5 h-3.5" /> },
              { id: "lucky50", label: "Lucky 50 (Pool)", icon: <Award className="w-3.5 h-3.5" /> },
              { id: "crash", label: "Crash (Addis Jet)", icon: <Plane className="w-3.5 h-3.5" /> },
              { id: "mines", label: "Mines (5×5)", icon: <Bomb className="w-3.5 h-3.5" /> },
              { id: "keno", label: "Keno (1–80)", icon: <Grid3X3 className="w-3.5 h-3.5" /> },
              { id: "hilo", label: "Hi-Lo (Cards)", icon: <Dices className="w-3.5 h-3.5" /> },
              { id: "slots", label: "Slots & RNG/RTP", icon: <Cpu className="w-3.5 h-3.5" /> },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-sm text-xs font-bold inline-flex items-center gap-1.5 transition ${
                tab === t.id ? "bg-[#F5B82E] text-slate-950" : "text-slate-300 hover:bg-white/5"
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* ==================== TAB 1: BINGO ==================== */}
      {tab === "bingo" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            <form onSubmit={createBingoTemplate} className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-5 space-y-3">
              <div className="text-sm font-bold text-white flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-[#F5B82E]" /> Launch Bingo Room Template
              </div>
              <input
                required
                placeholder="Room Name (e.g. Bole High Roller)"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-xs text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">Ticket Price (ETB)</label>
                  <input
                    type="number"
                    min={1}
                    value={ticketPriceEtb}
                    onChange={(e) => setTicketPriceEtb(e.target.value)}
                    className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-xs font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">House Rake (BPS, 1500=15%)</label>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    value={houseBps}
                    onChange={(e) => setHouseBps(e.target.value)}
                    className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-xs font-mono-num text-white"
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Lobby Countdown (sec)</label>
                <input
                  type="number"
                  min={10}
                  max={600}
                  value={countdownSec}
                  onChange={(e) => setCountdownSec(e.target.value)}
                  className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-xs font-mono-num text-white"
                />
              </div>
              <button type="submit" className="w-full py-2.5 rounded-sm bg-[#F5B82E] text-slate-950 font-extrabold text-xs">
                Create Room &amp; Open Lobby
              </button>
            </form>

            <div className="xl:col-span-2 bg-[#0E131F] border border-white/[0.08] rounded-sm p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-bold text-white">Bingo Room Templates ({templates.length})</div>
                <span className="text-[10px] font-mono-num text-emerald-400">
                  RNG: Node.js CSPRNG + HMAC-SHA256 Commit-Reveal
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {templates.map((t) => {
                  const isEditing = editingBingoId === t.id;
                  return (
                    <div key={t.id} className="bg-[#07090F] border border-white/[0.06] rounded-sm p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-bold text-white text-xs">{t.name}</div>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => {
                              if (isEditing) {
                                setEditingBingoId(null);
                              } else {
                                setEditingBingoId(t.id);
                                setBingoEditForm({
                                  ticketPriceEtb: String(Math.round(t.ticketPrice / 100)),
                                  houseBps: String(t.houseBps),
                                  minPlayers: String(t.minPlayers),
                                  maxCardsPerPlayer: String(t.maxCardsPerPlayer),
                                  lobbyCountdownSec: String(t.lobbyCountdownSec),
                                  drawIntervalSec: String(t.drawIntervalSec),
                                });
                              }
                            }}
                            className="p-1 rounded-sm border border-white/10 text-slate-300 hover:text-white"
                            title="Edit Room Policy"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => toggleBingoTemplate(t)}
                            className={`px-2 py-0.5 rounded-sm text-[10px] font-bold ${
                              t.isActive ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"
                            }`}
                          >
                            {t.isActive ? "ACTIVE" : "PAUSED"}
                          </button>
                        </div>
                      </div>

                      <div className="text-xs font-mono-num text-[#F5B82E]">
                        {formatEtb(t.ticketPrice)} · RTP {(100 - t.houseBps / 100).toFixed(1)}% (Rake {(t.houseBps / 100).toFixed(1)}%)
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono-num">
                        Min players: {t.minPlayers} · Max cards: {t.maxCardsPerPlayer} · Countdown: {t.lobbyCountdownSec}s · Draw: {t.drawIntervalSec}s
                      </div>

                      {isEditing && (
                        <div className="pt-2 border-t border-white/10 grid grid-cols-2 gap-2 text-[10px]">
                          <div>
                            <label className="text-slate-400">Price (ETB)</label>
                            <input
                              type="number"
                              value={bingoEditForm.ticketPriceEtb}
                              onChange={(e) => setBingoEditForm({ ...bingoEditForm, ticketPriceEtb: e.target.value })}
                              className="w-full bg-[#0E131F] border border-white/15 rounded-sm px-2 py-1 text-white font-mono-num"
                            />
                          </div>
                          <div>
                            <label className="text-slate-400">House Rake (BPS)</label>
                            <input
                              type="number"
                              value={bingoEditForm.houseBps}
                              onChange={(e) => setBingoEditForm({ ...bingoEditForm, houseBps: e.target.value })}
                              className="w-full bg-[#0E131F] border border-white/15 rounded-sm px-2 py-1 text-white font-mono-num"
                            />
                          </div>
                          <div>
                            <label className="text-slate-400">Min Players</label>
                            <input
                              type="number"
                              value={bingoEditForm.minPlayers}
                              onChange={(e) => setBingoEditForm({ ...bingoEditForm, minPlayers: e.target.value })}
                              className="w-full bg-[#0E131F] border border-white/15 rounded-sm px-2 py-1 text-white font-mono-num"
                            />
                          </div>
                          <div>
                            <label className="text-slate-400">Max Cards</label>
                            <input
                              type="number"
                              value={bingoEditForm.maxCardsPerPlayer}
                              onChange={(e) => setBingoEditForm({ ...bingoEditForm, maxCardsPerPlayer: e.target.value })}
                              className="w-full bg-[#0E131F] border border-white/15 rounded-sm px-2 py-1 text-white font-mono-num"
                            />
                          </div>
                          <div>
                            <label className="text-slate-400">Countdown (s)</label>
                            <input
                              type="number"
                              value={bingoEditForm.lobbyCountdownSec}
                              onChange={(e) => setBingoEditForm({ ...bingoEditForm, lobbyCountdownSec: e.target.value })}
                              className="w-full bg-[#0E131F] border border-white/15 rounded-sm px-2 py-1 text-white font-mono-num"
                            />
                          </div>
                          <div>
                            <label className="text-slate-400">Draw Interval (s)</label>
                            <input
                              type="number"
                              value={bingoEditForm.drawIntervalSec}
                              onChange={(e) => setBingoEditForm({ ...bingoEditForm, drawIntervalSec: e.target.value })}
                              className="w-full bg-[#0E131F] border border-white/15 rounded-sm px-2 py-1 text-white font-mono-num"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => saveBingoEdit(t.id)}
                            className="col-span-2 py-1.5 rounded-sm bg-[#F5B82E] text-slate-950 font-extrabold inline-flex items-center justify-center gap-1"
                          >
                            <Save className="w-3 h-3" /> Save Room Changes
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-5 space-y-3">
            <div className="text-sm font-bold text-white">Recent Bingo Rounds ({rounds.length})</div>
            <div className="max-h-72 overflow-y-auto space-y-1.5">
              {rounds.map((r) => (
                <div key={r.id} className="bg-[#07090F] border border-white/[0.06] rounded-sm p-2.5 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-white">{r.templateName}</div>
                    <div className="text-[10px] text-slate-500 font-mono-num">
                      {r.id.slice(0, 8)} · {r.playerCount} players
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono-num text-[#F5B82E] font-bold">{formatEtb(r.pool)}</div>
                    <div className="text-[10px] uppercase text-slate-400">{r.status}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: LUCKY 50 ==================== */}
      {tab === "lucky50" && luckyData && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-[11px] text-slate-400">Settled Rounds</div>
              <div className="text-lg font-black text-white font-mono-num mt-0.5">{luckyData.kpi.settledRounds}</div>
            </div>
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-[11px] text-slate-400">Tickets Sold</div>
              <div className="text-lg font-black text-sky-400 font-mono-num mt-0.5">{luckyData.kpi.totalTicketsSold}</div>
            </div>
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-[11px] text-slate-400">Settled Pool Volume</div>
              <div className="text-lg font-black text-white font-mono-num mt-0.5">{formatEtb(luckyData.kpi.settledVolume)}</div>
            </div>
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-[11px] text-slate-400">Lucky 50 House GGR</div>
              <div className="text-lg font-black text-[#F5B82E] font-mono-num mt-0.5">{formatEtb(luckyData.kpi.houseGgr)}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            <form onSubmit={saveLuckyConfig} className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-5 space-y-3">
              <div className="text-sm font-bold text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#F5B82E]" /> Lucky 50 Global Rules &amp; Policy
              </div>
              <label className="flex items-center justify-between text-xs bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 cursor-pointer">
                <span className="font-semibold text-white">Game Enabled (Live Ticket Sales)</span>
                <input
                  type="checkbox"
                  checked={luckyForm.enabled}
                  onChange={(e) => setLuckyForm({ ...luckyForm, enabled: e.target.checked })}
                  className="accent-[#F5B82E]"
                />
              </label>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Draw Suspense Delay (ms, 1500–15000)</label>
                <input
                  type="number"
                  min={1500}
                  max={15000}
                  value={luckyForm.drawDelayMs}
                  onChange={(e) => setLuckyForm({ ...luckyForm, drawDelayMs: e.target.value })}
                  className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-xs font-mono-num text-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Player-Facing Rules &amp; Payout Policy</label>
                <textarea
                  rows={4}
                  value={luckyForm.rulesText}
                  onChange={(e) => setLuckyForm({ ...luckyForm, rulesText: e.target.value })}
                  className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="text-[10px] text-emerald-400 font-mono-num">
                Engine: {luckyData.config.rngAlgorithm}
              </div>
              <button type="submit" className="w-full py-2.5 rounded-sm bg-[#F5B82E] text-slate-950 font-extrabold text-xs inline-flex items-center justify-center gap-1.5">
                <Save className="w-3.5 h-3.5" /> Save Lucky 50 Rules
              </button>
            </form>

            <div className="xl:col-span-2 space-y-5">
              <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-5 space-y-3">
                <div className="text-sm font-bold text-white">Lucky 50 Room Tiers ({luckyData.templates.length})</div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {luckyData.templates.map((t) => {
                    const isEditing = editL50Id === t.id;
                    return (
                      <div key={t.id} className="bg-[#07090F] border border-white/[0.06] rounded-sm p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-bold text-white text-xs">{t.name}</div>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => {
                                if (isEditing) {
                                  setEditL50Id(null);
                                } else {
                                  setEditL50Id(t.id);
                                  setEditL50Form({
                                    name: t.name,
                                    ticketPriceEtb: String(Math.round(t.ticketPrice / 100)),
                                    firstBps: String(t.firstBps),
                                    secondBps: String(t.secondBps),
                                    houseBps: String(t.houseBps),
                                    maxCardsPerPlayer: String(t.maxCardsPerPlayer),
                                  });
                                }
                              }}
                              className="p-1 rounded-sm border border-white/10 text-slate-300 hover:text-white"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              onClick={() => toggleLuckyTemplate(t)}
                              className={`px-2 py-0.5 rounded-sm text-[10px] font-bold ${
                                t.isActive ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"
                              }`}
                            >
                              {t.isActive ? "ACTIVE" : "PAUSED"}
                            </button>
                          </div>
                        </div>
                        <div className="text-xs font-mono-num text-[#F5B82E]">
                          {formatEtb(t.ticketPrice)} / card · Full Pool: {formatEtb(t.ticketPrice * 50)}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono-num">
                          Split: 1st {(t.firstBps / 100).toFixed(0)}% · 2nd {(t.secondBps / 100).toFixed(0)}% · House {(t.houseBps / 100).toFixed(0)}% · Max {t.maxCardsPerPlayer}/player
                        </div>
                        {isEditing && (
                          <div className="pt-2 border-t border-white/10 grid grid-cols-2 gap-2 text-[10px]">
                            <div className="col-span-2">
                              <label className="text-slate-400">Room Name</label>
                              <input
                                value={editL50Form.name}
                                onChange={(e) => setEditL50Form({ ...editL50Form, name: e.target.value })}
                                className="w-full bg-[#0E131F] border border-white/15 rounded-sm px-2 py-1 text-white"
                              />
                            </div>
                            <div>
                              <label className="text-slate-400">Price (ETB)</label>
                              <input
                                type="number"
                                value={editL50Form.ticketPriceEtb}
                                onChange={(e) => setEditL50Form({ ...editL50Form, ticketPriceEtb: e.target.value })}
                                className="w-full bg-[#0E131F] border border-white/15 rounded-sm px-2 py-1 text-white font-mono-num"
                              />
                            </div>
                            <div>
                              <label className="text-slate-400">Max Cards/Player</label>
                              <input
                                type="number"
                                min={1}
                                max={50}
                                value={editL50Form.maxCardsPerPlayer}
                                onChange={(e) => setEditL50Form({ ...editL50Form, maxCardsPerPlayer: e.target.value })}
                                className="w-full bg-[#0E131F] border border-white/15 rounded-sm px-2 py-1 text-white font-mono-num"
                              />
                            </div>
                            <div>
                              <label className="text-slate-400">1st Winner (BPS)</label>
                              <input
                                type="number"
                                value={editL50Form.firstBps}
                                onChange={(e) => setEditL50Form({ ...editL50Form, firstBps: e.target.value })}
                                className="w-full bg-[#0E131F] border border-white/15 rounded-sm px-2 py-1 text-white font-mono-num"
                              />
                            </div>
                            <div>
                              <label className="text-slate-400">2nd Winner (BPS)</label>
                              <input
                                type="number"
                                value={editL50Form.secondBps}
                                onChange={(e) => setEditL50Form({ ...editL50Form, secondBps: e.target.value })}
                                className="w-full bg-[#0E131F] border border-white/15 rounded-sm px-2 py-1 text-white font-mono-num"
                              />
                            </div>
                            <div className="col-span-2">
                              <label className="text-slate-400">House Share (BPS — 1st+2nd+House must = 10000)</label>
                              <input
                                type="number"
                                value={editL50Form.houseBps}
                                onChange={(e) => setEditL50Form({ ...editL50Form, houseBps: e.target.value })}
                                className="w-full bg-[#0E131F] border border-white/15 rounded-sm px-2 py-1 text-white font-mono-num"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => saveLuckyTemplateEdit(t.id)}
                              className="col-span-2 py-1.5 rounded-sm bg-[#F5B82E] text-slate-950 font-extrabold"
                            >
                              Save Room Split &amp; Price
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <form onSubmit={createLuckyTemplate} className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4 grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                <div className="col-span-2">
                  <label className="text-[10px] text-slate-400 block mb-1">New Lucky 50 Room</label>
                  <input
                    required
                    placeholder="e.g. 2000 ETB VIP"
                    value={newL50.name}
                    onChange={(e) => setNewL50({ ...newL50, name: e.target.value })}
                    className="w-full bg-[#07090F] border border-white/10 rounded-sm px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">Price (ETB)</label>
                  <input
                    type="number"
                    min={1}
                    value={newL50.ticketPriceEtb}
                    onChange={(e) => setNewL50({ ...newL50, ticketPriceEtb: e.target.value })}
                    className="w-full bg-[#07090F] border border-white/10 rounded-sm px-2.5 py-1.5 text-xs font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">1st / 2nd / House</label>
                  <input
                    readOnly
                    value={`${Number(newL50.firstBps) / 100}/${Number(newL50.secondBps) / 100}/${Number(newL50.houseBps) / 100}%`}
                    className="w-full bg-[#07090F] border border-white/10 rounded-sm px-2.5 py-1.5 text-xs font-mono-num text-slate-300"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">Max Cards</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={newL50.maxCardsPerPlayer}
                    onChange={(e) => setNewL50({ ...newL50, maxCardsPerPlayer: e.target.value })}
                    className="w-full bg-[#07090F] border border-white/10 rounded-sm px-2.5 py-1.5 text-xs font-mono-num text-white"
                  />
                </div>
                <button type="submit" className="py-1.5 px-3 rounded-sm bg-[#F5B82E] text-slate-950 font-extrabold text-xs">
                  + Add Room
                </button>
              </form>
            </div>
          </div>

          <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-5 space-y-3">
            <div className="text-sm font-bold text-white">Live &amp; Settled Lucky 50 Rounds</div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-[10px] uppercase text-slate-400 border-b border-white/[0.08]">
                  <tr>
                    <th className="py-2">Room</th>
                    <th className="py-2">Status</th>
                    <th className="py-2">Sold</th>
                    <th className="py-2">Pool</th>
                    <th className="py-2">Winners (1st / 2nd)</th>
                    <th className="py-2">Seed Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06] font-mono-num">
                  {luckyData.rounds.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 font-sans font-semibold text-white">{r.roomName}</td>
                      <td className="py-2 uppercase text-[10px]">{r.status}</td>
                      <td className="py-2">{r.soldCount}/50</td>
                      <td className="py-2 text-[#F5B82E] font-bold">{formatEtb(r.pool)}</td>
                      <td className="py-2">
                        {r.firstNumber ? `#${r.firstNumber} / #${r.secondNumber}` : "—"}
                      </td>
                      <td className="py-2 text-[10px] text-slate-500">{r.serverSeedHash.slice(0, 14)}…</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: HI-LO ==================== */}
      {tab === "hilo" && hiloData && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-[11px] text-slate-400">Real ETB Sessions</div>
              <div className="text-lg font-black text-white font-mono-num mt-0.5">{hiloData.kpi.real.sessions}</div>
              <div className="text-[10px] text-slate-500 font-mono-num">Wagered: {formatEtb(hiloData.kpi.real.wagered)}</div>
            </div>
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-[11px] text-slate-400">Real ETB Hi-Lo GGR</div>
              <div className="text-lg font-black text-[#F5B82E] font-mono-num mt-0.5">{formatEtb(hiloData.kpi.real.ggr)}</div>
              <div className="text-[10px] text-slate-500 font-mono-num">Paid: {formatEtb(hiloData.kpi.real.paid)}</div>
            </div>
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-[11px] text-slate-400">Demo Sessions</div>
              <div className="text-lg font-black text-sky-400 font-mono-num mt-0.5">{hiloData.kpi.demo.sessions}</div>
              <div className="text-[10px] text-slate-500 font-mono-num">Wagered: {formatEtb(hiloData.kpi.demo.wagered)}</div>
            </div>
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-[11px] text-slate-400">Configured Target RTP</div>
              <div className="text-lg font-black text-emerald-400 font-mono-num mt-0.5">
                {(hiloData.config.targetRtpBps / 100).toFixed(2)}%
              </div>
              <div className="text-[10px] text-slate-500 font-mono-num">
                Equal: {(hiloData.config.equalMultiplierBps / 10000).toFixed(2)}x · Max Skips: {hiloData.config.maxSkips}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            <form onSubmit={saveHiLoConfig} className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-5 space-y-3">
              <div className="text-sm font-bold text-white flex items-center gap-1.5">
                <Dices className="w-4 h-4 text-[#F5B82E]" /> Hi-Lo Rules, RTP &amp; Limits
              </div>
              <div className="space-y-1.5">
                <label className="flex items-center justify-between text-xs bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 cursor-pointer">
                  <span className="font-semibold text-white">Enable Hi-Lo Game</span>
                  <input
                    type="checkbox"
                    checked={hiloForm.enabled}
                    onChange={(e) => setHiloForm({ ...hiloForm, enabled: e.target.checked })}
                    className="accent-[#F5B82E]"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between text-xs bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 cursor-pointer">
                    <span className="text-slate-200">Allow Demo</span>
                    <input
                      type="checkbox"
                      checked={hiloForm.allowDemo}
                      onChange={(e) => setHiloForm({ ...hiloForm, allowDemo: e.target.checked })}
                      className="accent-[#F5B82E]"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 cursor-pointer">
                    <span className="text-slate-200">Allow Real ETB</span>
                    <input
                      type="checkbox"
                      checked={hiloForm.allowReal}
                      onChange={(e) => setHiloForm({ ...hiloForm, allowReal: e.target.checked })}
                      className="accent-[#F5B82E]"
                    />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">Target RTP (% 80–99)</label>
                  <input
                    type="number"
                    step="0.1"
                    min={80}
                    max={99}
                    value={hiloForm.targetRtpPct}
                    onChange={(e) => setHiloForm({ ...hiloForm, targetRtpPct: e.target.value })}
                    className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-xs font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">Equal Outcome Mult (x)</label>
                  <input
                    type="number"
                    step="0.05"
                    min={0.5}
                    max={2}
                    value={hiloForm.equalMultiplierX}
                    onChange={(e) => setHiloForm({ ...hiloForm, equalMultiplierX: e.target.value })}
                    className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-xs font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">Min Bet (ETB)</label>
                  <input
                    type="number"
                    min={1}
                    value={hiloForm.minBetEtb}
                    onChange={(e) => setHiloForm({ ...hiloForm, minBetEtb: e.target.value })}
                    className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-xs font-mono-num text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">Max Bet (ETB)</label>
                  <input
                    type="number"
                    min={1}
                    value={hiloForm.maxBetEtb}
                    onChange={(e) => setHiloForm({ ...hiloForm, maxBetEtb: e.target.value })}
                    className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-xs font-mono-num text-white"
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Max Skips per Session (0–10)</label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={hiloForm.maxSkips}
                  onChange={(e) => setHiloForm({ ...hiloForm, maxSkips: e.target.value })}
                  className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-xs font-mono-num text-white"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Player-Facing Rules Text</label>
                <textarea
                  rows={3}
                  value={hiloForm.rulesText}
                  onChange={(e) => setHiloForm({ ...hiloForm, rulesText: e.target.value })}
                  className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="text-[10px] text-emerald-400 font-mono-num">
                Engine: {hiloData.config.rngAlgorithm}
              </div>
              <button type="submit" className="w-full py-2.5 rounded-sm bg-[#F5B82E] text-slate-950 font-extrabold text-xs inline-flex items-center justify-center gap-1.5">
                <Save className="w-3.5 h-3.5" /> Save Hi-Lo Configuration
              </button>
            </form>

            <div className="xl:col-span-2 bg-[#0E131F] border border-white/[0.08] rounded-sm p-5 space-y-3">
              <div className="text-sm font-bold text-white">Recent Hi-Lo Sessions ({hiloData.recentSessions.length})</div>
              <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-[10px] uppercase text-slate-400 border-b border-white/[0.08]">
                    <tr>
                      <th className="py-2">Player</th>
                      <th className="py-2">Mode</th>
                      <th className="py-2">Bet</th>
                      <th className="py-2">Steps</th>
                      <th className="py-2">Mult</th>
                      <th className="py-2">Payout</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] font-mono-num">
                    {hiloData.recentSessions.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2 text-white">{s.userPhone || "Guest"}</td>
                        <td className="py-2 uppercase text-[10px]">{s.mode}</td>
                        <td className="py-2">{formatEtb(s.betAmount)}</td>
                        <td className="py-2">{s.stepIndex} (skips {s.skipsUsed})</td>
                        <td className="py-2 text-[#F5B82E]">{(s.multiplierBps / 10000).toFixed(2)}x</td>
                        <td className="py-2 text-emerald-400">{formatEtb(s.payoutAmount)}</td>
                        <td className="py-2 uppercase text-[10px]">{s.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: SLOTS & RNG / RTP ==================== */}
      {tab === "slots" && (
        <div className="space-y-5">
          <div className="bg-[#0E131F] border border-emerald-500/30 rounded-sm p-4 flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-3xl">
              <div className="text-xs font-extrabold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" /> Self-Owned Open-Source TypeScript CSPRNG &amp; RTP Architecture
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                All four in-house games (<strong>75-Ball Bingo</strong>, <strong>Bar Slots 3x3</strong>, <strong>Hi-Lo</strong>, and{" "}
                <strong>Lucky 50</strong>) execute directly on our self-owned TypeScript engine using Node.js{" "}
                <code className="px-1 bg-white/10 rounded-sm">crypto.randomInt</code> +{" "}
                <code className="px-1 bg-white/10 rounded-sm">HMAC-SHA256</code> commit-reveal — zero opaque third-party black boxes.
                You have full authority to tune RTP, rake, bet limits, and reel paytables from this console or source code.
              </p>
            </div>
            <div className="text-right font-mono-num text-xs space-y-1">
              <div className="text-slate-400">Native 96-Stop Slot RTP</div>
              <div className="text-lg font-black text-[#F5B82E]">
                {slotsData ? `${(slotsData.nativeTheoreticalRtp * 100).toFixed(3)}%` : "96.460%"}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            {slotsData && (
              <form onSubmit={saveSlotsConfig} className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-5 space-y-3">
                <div className="text-sm font-bold text-white flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-[#F5B82E]" /> Bar Slots RNG / RTP Controls
                </div>
                <label className="flex items-center justify-between text-xs bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 cursor-pointer">
                  <span className="font-semibold text-white">Bar Slots Enabled</span>
                  <input
                    type="checkbox"
                    checked={slotsForm.enabled}
                    onChange={(e) => setSlotsForm({ ...slotsForm, enabled: e.target.checked })}
                    className="accent-[#F5B82E]"
                  />
                </label>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">
                    Configured Target RTP (% — 80.00% to 96.46% native max)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={80}
                    max={96.46}
                    value={slotsForm.targetRtpPct}
                    onChange={(e) => setSlotsForm({ ...slotsForm, targetRtpPct: e.target.value })}
                    className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-xs font-mono-num text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-1">Min Bet (ETB)</label>
                    <input
                      type="number"
                      min={1}
                      value={slotsForm.minBetEtb}
                      onChange={(e) => setSlotsForm({ ...slotsForm, minBetEtb: e.target.value })}
                      className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-xs font-mono-num text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400 block mb-1">Max Bet (ETB)</label>
                    <input
                      type="number"
                      min={1}
                      value={slotsForm.maxBetEtb}
                      onChange={(e) => setSlotsForm({ ...slotsForm, maxBetEtb: e.target.value })}
                      className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-xs font-mono-num text-white"
                    />
                  </div>
                </div>
                <div className="pt-1 border-t border-white/10">
                  <div className="text-[10px] text-slate-400 mb-1">3-of-a-Kind Paytable Multipliers</div>
                  <div className="grid grid-cols-2 gap-1 text-[10px] font-mono-num">
                    {Object.entries(slotsData.paytable3Oak).map(([sym, mult]) => (
                      <div key={sym} className="bg-[#07090F] px-2 py-1 rounded-sm flex justify-between">
                        <span className="text-slate-300">{sym}</span>
                        <span className="text-[#F5B82E] font-bold">{mult}x</span>
                      </div>
                    ))}
                  </div>
                </div>
                <button type="submit" className="w-full py-2.5 rounded-sm bg-[#F5B82E] text-slate-950 font-extrabold text-xs inline-flex items-center justify-center gap-1.5">
                  <Save className="w-3.5 h-3.5" /> Save Slots RTP &amp; Limits
                </button>
              </form>
            )}

            <div className="xl:col-span-2 bg-[#0E131F] border border-white/[0.08] rounded-sm p-5 space-y-3">
              <div className="text-sm font-bold text-white flex items-center gap-1.5">
                <Gamepad2 className="w-4 h-4 text-[#F5B82E]" /> Unified Game Catalog ({games.length})
              </div>
              <div className="space-y-2">
                {games.map((g) => {
                  const isEditing = editGameId === g.id;
                  return (
                    <div key={g.id} className="bg-[#07090F] border border-white/[0.06] rounded-sm p-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-white">
                            {g.name} <span className="text-[10px] uppercase text-slate-500 font-mono-num">({g.category})</span>
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono-num">
                            {g.providerName || "Danabet Originals"} · RTP {g.rtp != null ? `${g.rtp.toFixed(2)}%` : "Dynamic"} ·{" "}
                            {formatEtb(g.minBet)} – {formatEtb(g.maxBet)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => {
                              if (isEditing) {
                                setEditGameId(null);
                              } else {
                                setEditGameId(g.id);
                                setEditGameForm({
                                  rtp: String(g.rtp ?? 96),
                                  minBetEtb: String(Math.round(g.minBet / 100)),
                                  maxBetEtb: String(Math.round(g.maxBet / 100)),
                                });
                              }
                            }}
                            className="p-1.5 rounded-sm border border-white/10 text-slate-300 hover:text-white"
                            title="Edit RTP & Bet Limits"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => toggleGame(g)}
                            className={`px-2.5 py-1 rounded-sm text-[10px] font-bold ${
                              g.isActive ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"
                            }`}
                          >
                            {g.isActive ? "ACTIVE" : "DISABLED"}
                          </button>
                        </div>
                      </div>
                      {isEditing && (
                        <div className="pt-2 border-t border-white/10 grid grid-cols-4 gap-2 items-end text-[10px]">
                          <div>
                            <label className="text-slate-400">Catalog RTP %</label>
                            <input
                              type="number"
                              step="0.01"
                              value={editGameForm.rtp}
                              onChange={(e) => setEditGameForm({ ...editGameForm, rtp: e.target.value })}
                              className="w-full bg-[#0E131F] border border-white/15 rounded-sm px-2 py-1 text-white font-mono-num"
                            />
                          </div>
                          <div>
                            <label className="text-slate-400">Min Bet (ETB)</label>
                            <input
                              type="number"
                              value={editGameForm.minBetEtb}
                              onChange={(e) => setEditGameForm({ ...editGameForm, minBetEtb: e.target.value })}
                              className="w-full bg-[#0E131F] border border-white/15 rounded-sm px-2 py-1 text-white font-mono-num"
                            />
                          </div>
                          <div>
                            <label className="text-slate-400">Max Bet (ETB)</label>
                            <input
                              type="number"
                              value={editGameForm.maxBetEtb}
                              onChange={(e) => setEditGameForm({ ...editGameForm, maxBetEtb: e.target.value })}
                              className="w-full bg-[#0E131F] border border-white/15 rounded-sm px-2 py-1 text-white font-mono-num"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => saveGameEdit(g.id)}
                            className="py-1.5 rounded-sm bg-[#F5B82E] text-slate-950 font-extrabold"
                          >
                            Save
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB: CRASH (ADDIS JET) ==================== */}
      {tab === "crash" && crashData && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-slate-400">Real ETB Wagered</div>
              <div className="text-lg font-black font-mono-num text-white mt-1">{formatEtb(crashData.stats.realWagered)}</div>
            </div>
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-slate-400">Real ETB Paid</div>
              <div className="text-lg font-black font-mono-num text-emerald-400 mt-1">{formatEtb(crashData.stats.realPaid)}</div>
            </div>
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-slate-400">Crash House GGR</div>
              <div className="text-lg font-black font-mono-num text-[#F5B82E] mt-1">{formatEtb(crashData.stats.realGgr)}</div>
            </div>
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-slate-400">Demo Volume</div>
              <div className="text-lg font-black font-mono-num text-sky-400 mt-1">{formatEtb(crashData.stats.demoWagered)}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiFetch("/admin/crash/config", {
                    method: "PUT",
                    token,
                    body: JSON.stringify({
                      enabled: crashForm.enabled,
                      allowDemo: crashForm.allowDemo,
                      allowReal: crashForm.allowReal,
                      targetRtpBps: Math.round(Number(crashForm.targetRtpPct) * 100),
                      maxMultiplierBps: Math.round(Number(crashForm.maxMultiplierX) * 10000),
                      rulesText: crashForm.rulesText,
                    }),
                  });
                  onToast("Crash (Addis Jet) settings & RTP saved");
                  await loadAll();
                } catch (err) {
                  onToast((err as Error).message, true);
                }
              }}
              className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-5 space-y-3 text-xs"
            >
              <div className="text-sm font-bold text-white">Crash Rules &amp; Target RTP</div>
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-2 text-slate-300">
                  <input type="checkbox" checked={crashForm.enabled} onChange={(e) => setCrashForm({ ...crashForm, enabled: e.target.checked })} />
                  Enabled
                </label>
                <label className="flex items-center gap-2 text-slate-300">
                  <input type="checkbox" checked={crashForm.allowDemo} onChange={(e) => setCrashForm({ ...crashForm, allowDemo: e.target.checked })} />
                  Demo Mode
                </label>
                <label className="flex items-center gap-2 text-slate-300">
                  <input type="checkbox" checked={crashForm.allowReal} onChange={(e) => setCrashForm({ ...crashForm, allowReal: e.target.checked })} />
                  Real ETB
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">Target RTP % (80–99)</label>
                  <input
                    type="number"
                    step="0.05"
                    value={crashForm.targetRtpPct}
                    onChange={(e) => setCrashForm({ ...crashForm, targetRtpPct: e.target.value })}
                    className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-white font-mono-num"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block mb-1">Max Multiplier (x)</label>
                  <input
                    type="number"
                    value={crashForm.maxMultiplierX}
                    onChange={(e) => setCrashForm({ ...crashForm, maxMultiplierX: e.target.value })}
                    className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-white font-mono-num"
                  />
                </div>
              </div>
              <textarea
                rows={3}
                value={crashForm.rulesText}
                onChange={(e) => setCrashForm({ ...crashForm, rulesText: e.target.value })}
                className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-white"
              />
              <button type="submit" className="w-full py-2.5 rounded-sm bg-[#F5B82E] text-slate-950 font-extrabold inline-flex items-center justify-center gap-1.5">
                <Save className="w-3.5 h-3.5" /> Save Crash Settings
              </button>
            </form>

            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-5 space-y-3 text-xs">
              <div className="text-sm font-bold text-white">Crash Room Tiers ({crashData.templates.length})</div>
              <div className="space-y-2">
                {crashData.templates.map((t) => (
                  <div key={t.id} className="flex items-center justify-between bg-[#07090F] border border-white/[0.06] rounded-sm p-3">
                    <div>
                      <div className="font-bold text-white">{t.name}</div>
                      <div className="text-[10px] text-slate-400 font-mono-num">
                        {formatEtb(t.minBet)} – {formatEtb(t.maxBet)} · Window {t.bettingWindowSec}s
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        await apiFetch(`/admin/crash/templates/${t.id}`, {
                          method: "PATCH",
                          token,
                          body: JSON.stringify({ isActive: !t.isActive }),
                        });
                        onToast(`Crash room ${!t.isActive ? "enabled" : "paused"}`);
                        await loadAll();
                      }}
                      className={`px-2.5 py-1 rounded-sm text-[10px] font-bold ${
                        t.isActive ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"
                      }`}
                    >
                      {t.isActive ? "ACTIVE" : "PAUSED"}
                    </button>
                  </div>
                ))}
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiFetch("/admin/crash/templates", {
                    method: "POST",
                    token,
                    body: JSON.stringify({
                      name: newCrashRoom.name,
                      minBet: Math.round(Number(newCrashRoom.minBetEtb) * 100),
                      maxBet: Math.round(Number(newCrashRoom.maxBetEtb) * 100),
                      bettingWindowSec: Number(newCrashRoom.bettingWindowSec),
                    }),
                  });
                  setNewCrashRoom({ name: "", minBetEtb: "10", maxBetEtb: "1000", bettingWindowSec: "7" });
                  onToast("New Crash room launched");
                  await loadAll();
                }}
                className="pt-2 border-t border-white/10 grid grid-cols-4 gap-2"
              >
                <input
                  required
                  placeholder="Room Name"
                  value={newCrashRoom.name}
                  onChange={(e) => setNewCrashRoom({ ...newCrashRoom, name: e.target.value })}
                  className="col-span-2 bg-[#07090F] border border-white/10 rounded-sm px-2.5 py-1.5 text-white"
                />
                <input
                  type="number"
                  placeholder="Min ETB"
                  value={newCrashRoom.minBetEtb}
                  onChange={(e) => setNewCrashRoom({ ...newCrashRoom, minBetEtb: e.target.value })}
                  className="bg-[#07090F] border border-white/10 rounded-sm px-2.5 py-1.5 text-white font-mono-num"
                />
                <button type="submit" className="py-1.5 rounded-sm bg-emerald-500 text-slate-950 font-extrabold">
                  + Room
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB: MINES (5x5) ==================== */}
      {tab === "mines" && minesData && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-slate-400">Real ETB Wagered</div>
              <div className="text-lg font-black font-mono-num text-white mt-1">{formatEtb(minesData.stats.realWagered)}</div>
            </div>
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-slate-400">Real ETB Paid</div>
              <div className="text-lg font-black font-mono-num text-emerald-400 mt-1">{formatEtb(minesData.stats.realPaid)}</div>
            </div>
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-slate-400">Mines House GGR</div>
              <div className="text-lg font-black font-mono-num text-[#F5B82E] mt-1">{formatEtb(minesData.stats.realGgr)}</div>
            </div>
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-slate-400">Demo Volume</div>
              <div className="text-lg font-black font-mono-num text-sky-400 mt-1">{formatEtb(minesData.stats.demoWagered)}</div>
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch("/admin/mines/config", {
                  method: "PUT",
                  token,
                  body: JSON.stringify({
                    enabled: minesForm.enabled,
                    allowDemo: minesForm.allowDemo,
                    allowReal: minesForm.allowReal,
                    targetRtpBps: Math.round(Number(minesForm.targetRtpPct) * 100),
                    minBetSantim: Math.round(Number(minesForm.minBetEtb) * 100),
                    maxBetSantim: Math.round(Number(minesForm.maxBetEtb) * 100),
                    minMines: Number(minesForm.minMines),
                    maxMines: Number(minesForm.maxMines),
                    rulesText: minesForm.rulesText,
                  }),
                });
                onToast("Mines settings & RTP saved");
                await loadAll();
              } catch (err) {
                onToast((err as Error).message, true);
              }
            }}
            className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-5 space-y-3 text-xs max-w-2xl"
          >
            <div className="text-sm font-bold text-white">Mines (5×5) RTP &amp; Limits</div>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-slate-300">
                <input type="checkbox" checked={minesForm.enabled} onChange={(e) => setMinesForm({ ...minesForm, enabled: e.target.checked })} />
                Enabled
              </label>
              <label className="flex items-center gap-2 text-slate-300">
                <input type="checkbox" checked={minesForm.allowDemo} onChange={(e) => setMinesForm({ ...minesForm, allowDemo: e.target.checked })} />
                Demo Mode
              </label>
              <label className="flex items-center gap-2 text-slate-300">
                <input type="checkbox" checked={minesForm.allowReal} onChange={(e) => setMinesForm({ ...minesForm, allowReal: e.target.checked })} />
                Real ETB
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Target RTP % (80–99)</label>
                <input
                  type="number"
                  step="0.05"
                  value={minesForm.targetRtpPct}
                  onChange={(e) => setMinesForm({ ...minesForm, targetRtpPct: e.target.value })}
                  className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-white font-mono-num"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Min Bet (ETB)</label>
                <input
                  type="number"
                  value={minesForm.minBetEtb}
                  onChange={(e) => setMinesForm({ ...minesForm, minBetEtb: e.target.value })}
                  className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-white font-mono-num"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Max Bet (ETB)</label>
                <input
                  type="number"
                  value={minesForm.maxBetEtb}
                  onChange={(e) => setMinesForm({ ...minesForm, maxBetEtb: e.target.value })}
                  className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-white font-mono-num"
                />
              </div>
            </div>
            <textarea
              rows={2}
              value={minesForm.rulesText}
              onChange={(e) => setMinesForm({ ...minesForm, rulesText: e.target.value })}
              className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-white"
            />
            <button type="submit" className="px-5 py-2.5 rounded-sm bg-[#F5B82E] text-slate-950 font-extrabold inline-flex items-center gap-1.5">
              <Save className="w-3.5 h-3.5" /> Save Mines Config
            </button>
          </form>
        </div>
      )}

      {/* ==================== TAB: KENO (1-80) ==================== */}
      {tab === "keno" && kenoData && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-slate-400">Real ETB Wagered</div>
              <div className="text-lg font-black font-mono-num text-white mt-1">{formatEtb(kenoData.stats.realWagered)}</div>
            </div>
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-slate-400">Real ETB Paid</div>
              <div className="text-lg font-black font-mono-num text-emerald-400 mt-1">{formatEtb(kenoData.stats.realPaid)}</div>
            </div>
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-slate-400">Keno House GGR</div>
              <div className="text-lg font-black font-mono-num text-[#F5B82E] mt-1">{formatEtb(kenoData.stats.realGgr)}</div>
            </div>
            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-4">
              <div className="text-slate-400">Demo Volume</div>
              <div className="text-lg font-black font-mono-num text-sky-400 mt-1">{formatEtb(kenoData.stats.demoWagered)}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiFetch("/admin/keno/config", {
                    method: "PUT",
                    token,
                    body: JSON.stringify({
                      enabled: kenoForm.enabled,
                      allowDemo: kenoForm.allowDemo,
                      allowReal: kenoForm.allowReal,
                      targetRtpBps: Math.round(Number(kenoForm.targetRtpPct) * 100),
                      rulesText: kenoForm.rulesText,
                    }),
                  });
                  onToast("Keno settings & paytable RTP saved");
                  await loadAll();
                } catch (err) {
                  onToast((err as Error).message, true);
                }
              }}
              className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-5 space-y-3 text-xs"
            >
              <div className="text-sm font-bold text-white">Keno Rules &amp; Target RTP</div>
              <div className="flex flex-wrap gap-4">
                <label className="flex items-center gap-2 text-slate-300">
                  <input type="checkbox" checked={kenoForm.enabled} onChange={(e) => setKenoForm({ ...kenoForm, enabled: e.target.checked })} />
                  Enabled
                </label>
                <label className="flex items-center gap-2 text-slate-300">
                  <input type="checkbox" checked={kenoForm.allowDemo} onChange={(e) => setKenoForm({ ...kenoForm, allowDemo: e.target.checked })} />
                  Demo Mode
                </label>
                <label className="flex items-center gap-2 text-slate-300">
                  <input type="checkbox" checked={kenoForm.allowReal} onChange={(e) => setKenoForm({ ...kenoForm, allowReal: e.target.checked })} />
                  Real ETB
                </label>
              </div>
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">Target RTP % (80–98)</label>
                <input
                  type="number"
                  step="0.05"
                  value={kenoForm.targetRtpPct}
                  onChange={(e) => setKenoForm({ ...kenoForm, targetRtpPct: e.target.value })}
                  className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-white font-mono-num"
                />
              </div>
              <textarea
                rows={3}
                value={kenoForm.rulesText}
                onChange={(e) => setKenoForm({ ...kenoForm, rulesText: e.target.value })}
                className="w-full bg-[#07090F] border border-white/10 rounded-sm px-3 py-2 text-white"
              />
              <button type="submit" className="w-full py-2.5 rounded-sm bg-[#F5B82E] text-slate-950 font-extrabold inline-flex items-center justify-center gap-1.5">
                <Save className="w-3.5 h-3.5" /> Save Keno Settings
              </button>
            </form>

            <div className="bg-[#0E131F] border border-white/[0.08] rounded-sm p-5 space-y-3 text-xs">
              <div className="text-sm font-bold text-white">Keno Room Tiers ({kenoData.templates.length})</div>
              <div className="space-y-2">
                {kenoData.templates.map((t) => (
                  <div key={t.id} className="flex items-center justify-between bg-[#07090F] border border-white/[0.06] rounded-sm p-3">
                    <div>
                      <div className="font-bold text-white">{t.name}</div>
                      <div className="text-[10px] text-slate-400 font-mono-num">
                        {formatEtb(t.minBet)} – {formatEtb(t.maxBet)} · Draw every {t.drawIntervalSec}s
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        await apiFetch(`/admin/keno/templates/${t.id}`, {
                          method: "PATCH",
                          token,
                          body: JSON.stringify({ isActive: !t.isActive }),
                        });
                        onToast(`Keno room ${!t.isActive ? "enabled" : "paused"}`);
                        await loadAll();
                      }}
                      className={`px-2.5 py-1 rounded-sm text-[10px] font-bold ${
                        t.isActive ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"
                      }`}
                    >
                      {t.isActive ? "ACTIVE" : "PAUSED"}
                    </button>
                  </div>
                ))}
              </div>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await apiFetch("/admin/keno/templates", {
                    method: "POST",
                    token,
                    body: JSON.stringify({
                      name: newKenoRoom.name,
                      minBet: Math.round(Number(newKenoRoom.minBetEtb) * 100),
                      maxBet: Math.round(Number(newKenoRoom.maxBetEtb) * 100),
                      drawIntervalSec: Number(newKenoRoom.drawIntervalSec),
                    }),
                  });
                  setNewKenoRoom({ name: "", minBetEtb: "10", maxBetEtb: "1000", drawIntervalSec: "45" });
                  onToast("New Keno room launched");
                  await loadAll();
                }}
                className="pt-2 border-t border-white/10 grid grid-cols-4 gap-2"
              >
                <input
                  required
                  placeholder="Room Name"
                  value={newKenoRoom.name}
                  onChange={(e) => setNewKenoRoom({ ...newKenoRoom, name: e.target.value })}
                  className="col-span-2 bg-[#07090F] border border-white/10 rounded-sm px-2.5 py-1.5 text-white"
                />
                <input
                  type="number"
                  placeholder="Draw (s)"
                  value={newKenoRoom.drawIntervalSec}
                  onChange={(e) => setNewKenoRoom({ ...newKenoRoom, drawIntervalSec: e.target.value })}
                  className="bg-[#07090F] border border-white/10 rounded-sm px-2.5 py-1.5 text-white font-mono-num"
                />
                <button type="submit" className="py-1.5 rounded-sm bg-emerald-500 text-slate-950 font-extrabold">
                  + Room
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
