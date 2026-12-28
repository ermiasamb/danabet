"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  Copy,
  Crown,
  Dices,
  DoorOpen,
  Globe2,
  LockKeyhole,
  MessageCircle,
  Hand,
  Volume2,
  Settings,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Swords,
  Users,
  X,
} from "lucide-react";

type LudoColor = "green" | "yellow" | "red" | "blue";
type Screen = "lobby" | "room" | "game";
type RoomStatus = "waiting" | "playing";

interface LudoPlayer {
  name: string;
  color: LudoColor;
  isYou?: boolean;
  isHost?: boolean;
  online?: boolean;
}

interface LudoRoom {
  id: string;
  name: string;
  host: string;
  players: LudoPlayer[];
  maxPlayers: 2 | 3 | 4;
  status: RoomStatus;
  privacy: "public" | "private";
  region: string;
  createdLabel: string;
}

const COLORS: Record<LudoColor, { name: string; main: string; deep: string; pale: string; text: string }> = {
  green: { name: "Buna Green", main: "#078930", deep: "#04551D", pale: "#D9F5E3", text: "text-emerald-700" },
  yellow: { name: "Meskel Gold", main: "#F2C500", deep: "#A78200", pale: "#FFF5BE", text: "text-amber-700" },
  red: { name: "Awash Red", main: "#DA121A", deep: "#8F0A12", pale: "#FFE1E2", text: "text-rose-700" },
  blue: { name: "Lalibela Blue", main: "#2575B8", deep: "#174A78", pale: "#DDEEFF", text: "text-sky-700" },
};

const COLOR_ORDER: LudoColor[] = ["green", "yellow", "red", "blue"];
const SEED_ROOMS: LudoRoom[] = [
  {
    id: "ADDIS-7K4P",
    name: "Friday Coffee Crew",
    host: "Mekdes",
    players: [
      { name: "Mekdes", color: "green", isHost: true, online: true },
      { name: "Abebe", color: "yellow", online: true },
    ],
    maxPlayers: 4,
    status: "waiting",
    privacy: "public",
    region: "Addis Ababa",
    createdLabel: "Just now",
  },
  {
    id: "GONDAR-2M8A",
    name: "Castle Kings",
    host: "Samuel",
    players: [
      { name: "Samuel", color: "red", isHost: true, online: true },
      { name: "Liya", color: "blue", online: true },
      { name: "Dawit", color: "green", online: true },
    ],
    maxPlayers: 4,
    status: "waiting",
    privacy: "public",
    region: "Gondar",
    createdLabel: "2 min ago",
  },
  {
    id: "HAWASSA-9T3C",
    name: "Lake Side Match",
    host: "Hana",
    players: [
      { name: "Hana", color: "yellow", isHost: true, online: true },
      { name: "Yonas", color: "red", online: true },
    ],
    maxPlayers: 3,
    status: "waiting",
    privacy: "public",
    region: "Hawassa",
    createdLabel: "4 min ago",
  },
  {
    id: "DIRE-5N1Q",
    name: "Dire Dawa Dash",
    host: "Kalkidan",
    players: [
      { name: "Kalkidan", color: "blue", isHost: true, online: true },
      { name: "Robel", color: "green", online: true },
      { name: "Selam", color: "yellow", online: true },
      { name: "Miki", color: "red", online: true },
    ],
    maxPlayers: 4,
    status: "playing",
    privacy: "public",
    region: "Dire Dawa",
    createdLabel: "In progress",
  },
];

const AVATAR_STYLES: Record<LudoColor, string> = {
  green: "bg-emerald-500 text-emerald-950",
  yellow: "bg-amber-300 text-amber-950",
  red: "bg-rose-500 text-rose-950",
  blue: "bg-sky-400 text-sky-950",
};

function FlagMark({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <span className={`inline-flex flex-col overflow-hidden rounded-sm shadow-sm ${className}`} aria-label="Ethiopian flag">
      <span className="h-1/3 w-full bg-[#078930]" />
      <span className="h-1/3 w-full bg-[#FCDD09]" />
      <span className="h-1/3 w-full bg-[#DA121A]" />
    </span>
  );
}

function getNextColor(players: LudoPlayer[]): LudoColor {
  return COLOR_ORDER.find((color) => !players.some((player) => player.color === color)) ?? "green";
}

function makeRoomId() {
  const letters = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `ADDIS-${letters}`;
}

function PlayerAvatar({ player, size = "normal" }: { player: LudoPlayer; size?: "normal" | "small" }) {
  const color = COLORS[player.color];
  return (
    <div className={`relative flex shrink-0 items-center justify-center rounded-full font-black ${size === "small" ? "h-8 w-8 text-[10px]" : "h-10 w-10 text-xs"} ${AVATAR_STYLES[player.color]}`} title={`${player.name} · ${color.name}`}>
      {player.name.slice(0, 1).toUpperCase()}
      <span className={`absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-[#101820] ${player.online === false ? "bg-slate-500" : "bg-emerald-400"} ${size === "small" ? "h-2.5 w-2.5" : "h-3 w-3"}`} />
    </div>
  );
}

function LudoBoard({ movesMade, activeColor }: { movesMade: number; activeColor: LudoColor }) {
  const cells = useMemo(() => {
    const tokenHomes: Record<string, { color: LudoColor; index: number }> = {};
    const homeCells: Array<{ x: number; y: number; color: LudoColor }> = [];
    const addHome = (x0: number, y0: number, color: LudoColor) => {
      for (let y = y0; y < y0 + 6; y++) for (let x = x0; x < x0 + 6; x++) homeCells.push({ x, y, color });
    };
    addHome(0, 0, "green");
    addHome(9, 0, "yellow");
    addHome(0, 9, "red");
    addHome(9, 9, "blue");
    const tokenPositions: Array<{ x: number; y: number; color: LudoColor; index: number }> = [
      ...[0, 1, 2, 3].map((i) => ({ x: [1, 4, 1, 4][i], y: [1, 1, 4, 4][i], color: "green" as const, index: i })),
      ...[0, 1, 2, 3].map((i) => ({ x: [10, 13, 10, 13][i], y: [1, 1, 4, 4][i], color: "yellow" as const, index: i })),
      ...[0, 1, 2, 3].map((i) => ({ x: [1, 4, 1, 4][i], y: [10, 10, 13, 13][i], color: "red" as const, index: i })),
      ...[0, 1, 2, 3].map((i) => ({ x: [10, 13, 10, 13][i], y: [10, 10, 13, 13][i], color: "blue" as const, index: i })),
    ];
    tokenPositions.forEach((token) => { tokenHomes[`${token.x},${token.y}`] = token; });
    const safeSpaces = new Set(["6,1", "8,6", "1,8", "6,13", "13,6", "8,13"]);
    const laneColors: Record<string, LudoColor> = {};
    for (let y = 0; y <= 5; y++) laneColors[`7,${y}`] = "green";
    for (let x = 9; x <= 14; x++) laneColors[`${x},7`] = "yellow";
    for (let y = 9; y <= 14; y++) laneColors[`7,${y}`] = "blue";
    for (let x = 0; x <= 5; x++) laneColors[`${x},7`] = "red";
    const homeMap = new Map(homeCells.map((cell) => [`${cell.x},${cell.y}`, cell.color]));
    return Array.from({ length: 225 }, (_, index) => {
      const x = index % 15;
      const y = Math.floor(index / 15);
      const key = `${x},${y}`;
      const homeColor = homeMap.get(key);
      const inCross = ((x >= 6 && x <= 8) || (y >= 6 && y <= 8)) && !homeColor;
      const center = x >= 6 && x <= 8 && y >= 6 && y <= 8;
      return {
        x,
        y,
        homeColor,
        token: tokenHomes[key],
        inCross,
        center,
        laneColor: laneColors[key],
        safe: safeSpaces.has(key),
      };
    });
  }, []);

  const moveCell = movesMade > 0 ? { x: 7, y: 5 - ((movesMade - 1) % 6) } : null;
  const startArrows: Record<string, { arrow: string; color: LudoColor }> = {
    "7,0": { arrow: "↓", color: "green" },
    "14,7": { arrow: "←", color: "yellow" },
    "7,14": { arrow: "↑", color: "blue" },
    "0,7": { arrow: "→", color: "red" },
  };

  return (
    <div className="mx-auto aspect-square w-full max-w-[720px] rounded-[1.15rem] border-[5px] border-[#D8B76E] bg-gradient-to-br from-[#FFE8A2] via-[#9C7132] to-[#E5C678] p-[5px] shadow-[0_22px_65px_rgba(0,0,0,.65),inset_0_0_0_2px_rgba(78,48,18,.75)] sm:rounded-[1.5rem] sm:border-[7px] sm:p-2">
      <div className="relative grid h-full w-full overflow-hidden rounded-[.65rem] bg-[#14241E] gap-[1px] border border-[#533D20] sm:rounded-xl sm:gap-[2px]" style={{ gridTemplateColumns: "repeat(15, minmax(0, 1fr))", gridTemplateRows: "repeat(15, minmax(0, 1fr))" }}>
        {cells.map((cell) => {
          const color = cell.homeColor ? COLORS[cell.homeColor] : null;
          const lane = cell.laneColor ? COLORS[cell.laneColor] : null;
          const isToken = cell.token;
          const tokenMoved = Boolean(moveCell && cell.x === moveCell.x && cell.y === moveCell.y);
          const pawnColor = tokenMoved ? activeColor : cell.token?.color;
          const showPawn = Boolean(isToken || tokenMoved);
          const startArrow = startArrows[`${cell.x},${cell.y}`];
          return (
            <div key={`${cell.x}-${cell.y}`} className={`relative flex items-center justify-center border border-black/[0.13] ${
              color ? "" : lane ? "bg-[#F5F0DF]" : cell.inCross ? "bg-[#F8F4E8]" : "bg-[#14241E]"
            }`} style={{ backgroundColor: color ? `${color.main}D9` : lane ? `${lane.main}B8` : undefined }}>
              {color && <span className="pointer-events-none absolute inset-[8%] border border-[#F6D98B]/25" />}
              {cell.laneColor && <span className="h-[47%] w-[47%] rounded-[18%] border border-[#7D6840]/35 bg-[#FDF8E9] shadow-[inset_0_1px_2px_rgba(0,0,0,.12)]" />}
              {cell.safe && !showPawn && <span className="absolute z-10 text-[9px] text-[#A47A2D] drop-shadow-sm sm:text-xs">✦</span>}
              {startArrow && <span className="absolute z-10 text-[11px] font-black drop-shadow sm:text-base" style={{ color: COLORS[startArrow.color].deep }}>{startArrow.arrow}</span>}
              {isToken && <span className="absolute z-10 h-[86%] w-[86%] rounded-full border border-[#B99148] bg-[#F8F0D8] shadow-[inset_0_2px_4px_rgba(100,67,21,.25)]" />}
              {showPawn && pawnColor && <span className={`relative z-20 flex h-[64%] w-[64%] items-center justify-center rounded-full border-[1.5px] border-[#FFF0B5] text-[8px] font-black text-[#FFE9A1] shadow-[0_2px_5px_rgba(0,0,0,.6),inset_0_1px_2px_rgba(255,255,255,.45)] sm:text-[10px] ${tokenMoved ? "ring-2 ring-white ring-offset-1 ring-offset-[#14241E]" : ""}`} style={{ background: `radial-gradient(circle at 34% 25%, ${COLORS[pawnColor].main}, ${COLORS[pawnColor].deep} 76%)`, boxShadow: `0 2px 5px #0009, 0 0 6px ${COLORS[pawnColor].main}88` }}>{tokenMoved ? "✦" : "♛"}</span>}
            </div>
          );
        })}
        {([ [1, 1, "green"], [10, 1, "yellow"], [1, 10, "red"], [10, 10, "blue"] ] as Array<[number, number, LudoColor]>).map(([x, y, color]) => (
          <div key={`home-${color}`} className="absolute z-10 m-[7%] rounded-[18%] border-[2px] border-[#E5C87A] bg-[#F8F0D8] shadow-[inset_0_0_0_2px_#fff8,inset_0_0_10px_#8d682c55,0_1px_5px_#0007]" style={{ gridColumn: `${x + 1} / span 4`, gridRow: `${y + 1} / span 4` }}>
            <div className="flex h-full w-full items-center justify-center rounded-[15%] border border-[#9E793C]/55 bg-[radial-gradient(circle,#fff9e9_0%,#eee1bd_100%)]"><span className="text-[8px] font-black text-[#967333]/35 sm:text-xs">✧</span></div>
          </div>
        ))}
        <div className="absolute z-30 overflow-hidden border-2 border-[#F2D486] shadow-[0_2px_10px_#0008]" style={{ gridColumn: "7 / span 3", gridRow: "7 / span 3" }}>
          <span className="absolute inset-0 border border-white/75" />
          <span className="absolute inset-0" style={{ clipPath: "polygon(0 0,100% 0,50% 50%)", background: `linear-gradient(135deg, ${COLORS.green.main}, ${COLORS.green.deep})` }} />
          <span className="absolute inset-0" style={{ clipPath: "polygon(100% 0,100% 100%,50% 50%)", background: `linear-gradient(135deg, ${COLORS.yellow.main}, ${COLORS.yellow.deep})` }} />
          <span className="absolute inset-0" style={{ clipPath: "polygon(100% 100%,0 100%,50% 50%)", background: `linear-gradient(135deg, ${COLORS.blue.main}, ${COLORS.blue.deep})` }} />
          <span className="absolute inset-0" style={{ clipPath: "polygon(0 100%,0 0,50% 50%)", background: `linear-gradient(135deg, ${COLORS.red.main}, ${COLORS.red.deep})` }} />
          <div className="absolute left-1/2 top-1/2 flex h-[30%] w-[30%] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-[#F8E09A] bg-gradient-to-br from-[#FFE9A2] via-[#D8B45C] to-[#89601E] text-[9px] text-[#694B16] shadow-[0_2px_8px_#0009] sm:text-sm">♛</div>
        </div>
      </div>
    </div>
  );
}

function SeatCard({ player, index, isTurn }: { player?: LudoPlayer; index: number; isTurn?: boolean }) {
  const color = player ? COLORS[player.color] : null;
  return (
    <div className={`flex min-w-0 items-center gap-3 rounded-xl border p-3 transition ${isTurn ? "border-amber-300/70 bg-amber-300/10 shadow-[0_0_24px_rgba(245,184,46,.10)]" : "border-white/[0.08] bg-white/[0.03]"}`}>
      {player ? <PlayerAvatar player={player} /> : <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-dashed border-white/20 text-slate-500"><Plus className="h-4 w-4" /></div>}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 truncate text-xs font-black text-white">{player?.name ?? "Open seat"}{player?.isYou && <span className="text-[8px] font-bold uppercase tracking-wider text-emerald-300">You</span>}{player?.isHost && <Crown className="h-3 w-3 shrink-0 text-amber-300" />}</div>
        <div className="mt-0.5 truncate text-[10px] text-slate-500">{player && color ? color.name : "Waiting for a friend"}</div>
      </div>
      {player && <span className="text-[9px] font-bold text-emerald-300">READY</span>}
      {!player && <span className="rounded-full bg-white/[0.06] px-2 py-1 text-[8px] font-black uppercase tracking-wider text-slate-400">Seat {index + 1}</span>}
    </div>
  );
}


function GamePlayerBadge({ player, isTurn }: { player: LudoPlayer; isTurn: boolean }) {
  const color = COLORS[player.color];
  return (
    <div className={`relative flex min-w-0 items-center gap-2 rounded-[1rem] border px-2 py-2 shadow-[0_7px_18px_#0007] transition sm:gap-3 sm:px-3 ${isTurn ? "border-[#F7D66F] ring-1 ring-[#F7D66F]/60 shadow-[0_0_20px_#F4C85B44]" : "border-white/15"}`} style={{ background: `linear-gradient(135deg, ${color.deep}E8, ${color.main}CC)` }}>
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-[#F1D48A] bg-gradient-to-br from-[#F5D09A] via-[#A66B48] to-[#422B22] text-xs font-black text-white shadow-md sm:h-11 sm:w-11 sm:text-sm">
        {player.name.slice(0, 1).toUpperCase()}
        <span className="absolute -bottom-1 -right-1 h-3 w-3 rounded-full border-2 border-[#183326]" style={{ background: color.main }} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 truncate text-[11px] font-black leading-tight text-white sm:text-sm">{player.name}{player.isYou && <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[7px] uppercase tracking-wide text-white">You</span>}</div>
        <div className="mt-1 flex items-center gap-1.5"><span className="rounded-full border border-white/25 bg-black/20 px-2 py-0.5 text-[8px] font-black text-white/90">0/4</span>{isTurn && <span className="rounded-full bg-[#FFE58D] px-1.5 py-0.5 text-[8px] font-black text-[#352608]">8s</span>}</div>
      </div>
      <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/60 shadow" style={{ backgroundColor: color.main }} />
    </div>
  );
}

export function LudoGame() {
  const [screen, setScreen] = useState<Screen>("lobby");
  const [rooms, setRooms] = useState<LudoRoom[]>(SEED_ROOMS);
  const [currentRoom, setCurrentRoom] = useState<LudoRoom | null>(null);
  const [roomName, setRoomName] = useState("Coffee & Ludo");
  const [maxPlayers, setMaxPlayers] = useState<2 | 3 | 4>(4);
  const [privacy, setPrivacy] = useState<"public" | "private">("public");
  const [joinCode, setJoinCode] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [notice, setNotice] = useState<{ message: string; error?: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [die, setDie] = useState<number | null>(null);
  const [rollsLeft, setRollsLeft] = useState(0);
  const [movesMade, setMovesMade] = useState(0);
  const [activeColor, setActiveColor] = useState<LudoColor>("green");

  const publicRooms = rooms.filter((room) => room.privacy === "public" && room.status === "waiting" && room.players.length < room.maxPlayers);

  const showNotice = (message: string, error = false) => {
    setNotice({ message, error });
    window.setTimeout(() => setNotice(null), 3400);
  };

  const openRoom = (room: LudoRoom) => {
    const you: LudoPlayer = { name: "You", color: getNextColor(room.players), isYou: true, online: true };
    setCurrentRoom({ ...room, players: [...room.players, you] });
    setScreen("room");
    setJoinOpen(false);
    setJoinCode("");
    setDie(null);
    setRollsLeft(0);
  };

  const createRoom = () => {
    const id = makeRoomId();
    const room: LudoRoom = {
      id,
      name: roomName.trim() || "Friends Match",
      host: "You",
      players: [{ name: "You", color: "green", isYou: true, isHost: true, online: true }],
      maxPlayers,
      status: "waiting",
      privacy,
      region: "Ethiopia",
      createdLabel: "Just now",
    };
    setRooms((existing) => privacy === "public" ? [room, ...existing] : existing);
    setCurrentRoom(room);
    setCreateOpen(false);
    setScreen("room");
    setNotice(null);
  };

  const joinByCode = () => {
    const normalized = joinCode.trim().toUpperCase();
    if (!normalized) {
      showNotice("Enter a room ID to continue.", true);
      return;
    }
    const found = rooms.find((room) => room.id.toUpperCase() === normalized);
    if (!found) {
      showNotice("Room not found in this frontend preview. Try one of the sample room IDs.", true);
      return;
    }
    if (found.status !== "waiting" || found.players.length >= found.maxPlayers) {
      showNotice("That room is already in progress or full.", true);
      return;
    }
    openRoom(found);
  };

  const copyRoomId = async () => {
    if (!currentRoom) return;
    try {
      await navigator.clipboard.writeText(currentRoom.id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      showNotice(`Share this room ID with friends: ${currentRoom.id}`);
    }
  };

  const startGame = () => {
    if (!currentRoom) return;
    const nextRoom = { ...currentRoom, status: "playing" as const };
    setCurrentRoom(nextRoom);
    setRooms((existing) => existing.map((room) => room.id === nextRoom.id ? nextRoom : room));
    setScreen("game");
    setDie(null);
    setRollsLeft(0);
    setMovesMade(0);
    setActiveColor(currentRoom.players.find((player) => player.isYou)?.color ?? currentRoom.players[0]?.color ?? "green");
  };

  const rollDice = () => {
    const value = Math.floor(Math.random() * 6) + 1;
    setDie(value);
    setRollsLeft(value === 6 ? 2 : 1);
    showNotice(value === 6 ? "Six! Roll again after moving." : `You rolled a ${value}. Pick a token to move.`);
  };

  const moveToken = () => {
    if (rollsLeft <= 0) return;
    setMovesMade((n) => n + 1);
    setRollsLeft((left) => Math.max(0, left - 1));
    showNotice("Preview move registered. Turn sync is part of the backend phase.");
  };

  const leaveRoom = () => {
    setCurrentRoom(null);
    setScreen("lobby");
    setDie(null);
    setRollsLeft(0);
    setMovesMade(0);
  };

  const activeRoom = currentRoom;
  const roomSeats = activeRoom ? Array.from({ length: activeRoom.maxPlayers }, (_, index) => activeRoom.players[index]) : [];
  const turnPlayer = activeRoom?.players.find((player) => player.color === activeColor) ?? activeRoom?.players[0];
  const previewNames: Record<LudoColor, string> = { green: "Selam", yellow: "Yonas", red: "Bekele", blue: "Eden" };
  const gamePlayers = activeRoom ? COLOR_ORDER.map((color) => activeRoom.players.find((player) => player.color === color) ?? { name: previewNames[color], color, online: true }) : [];

  return (
    <div className="mx-auto max-w-[1500px] space-y-5 pb-2">
      {notice && <div className={`fixed right-4 top-20 z-[100] max-w-sm rounded-xl border px-4 py-3 text-xs font-bold shadow-2xl backdrop-blur-xl ${notice.error ? "border-rose-400/40 bg-rose-950/90 text-rose-100" : "border-emerald-400/35 bg-[#09271C]/95 text-emerald-100"}`}>{notice.message}</div>}

      {screen === "lobby" && (
        <>
          <section className="relative overflow-hidden rounded-[1.75rem] border border-[#F5C84B]/25 bg-[#0A1712] p-5 shadow-[0_26px_75px_rgba(0,0,0,.4)] sm:p-8 lg:p-10">
            <div className="pointer-events-none absolute inset-0 opacity-[0.08]" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, #F5C84B 1px, transparent 0)", backgroundSize: "24px 24px" }} />
            <div className="pointer-events-none absolute -right-24 -top-20 h-80 w-80 rounded-full bg-emerald-500/15 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-40 left-1/3 h-80 w-80 rounded-full bg-amber-400/10 blur-3xl" />
            <div className="relative grid gap-8 lg:grid-cols-[1.1fr_.9fr] lg:items-center">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-400/10 px-3 py-1.5 text-[9px] font-black uppercase tracking-[.2em] text-emerald-200"><FlagMark className="h-4 w-3" /> Ethiopian Ludo · Friends anywhere</div>
                <h1 className="mt-5 text-4xl font-black leading-[.98] tracking-tight text-white sm:text-5xl lg:text-6xl">Roll together.<br /><span className="bg-gradient-to-r from-[#FCDD09] via-[#F5B82E] to-emerald-300 bg-clip-text text-transparent">Habesha style.</span></h1>
                <p className="mt-4 max-w-xl text-sm leading-6 text-slate-300">A familiar Ludo match with an Ethiopian spirit—create a room, share its code, and bring two to four friends to the board.</p>
                <div className="mt-6 flex flex-wrap gap-3">
                  <button onClick={() => setCreateOpen(true)} className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#FCDD09] to-[#E4AA21] px-5 py-3 text-xs font-black text-[#182016] shadow-lg shadow-amber-950/30 transition hover:-translate-y-0.5 hover:brightness-110"><Plus className="h-4 w-4" />Create a room</button>
                  <button onClick={() => setJoinOpen(true)} className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.06] px-5 py-3 text-xs font-black text-white transition hover:bg-white/[0.11]"><DoorOpen className="h-4 w-4" />Join with room ID</button>
                </div>
                <div className="mt-6 flex flex-wrap gap-2 text-[9px] font-bold uppercase tracking-wider text-slate-400"><span className="rounded-full border border-white/10 px-2.5 py-1">2–4 players</span><span className="rounded-full border border-white/10 px-2.5 py-1">Private friend rooms</span><span className="rounded-full border border-white/10 px-2.5 py-1">Room ID invite</span></div>
              </div>
              <div className="relative mx-auto w-full max-w-[410px]">
                <div className="absolute -inset-5 rounded-[2.25rem] bg-gradient-to-br from-emerald-500/20 via-amber-400/10 to-rose-500/20 blur-2xl" />
                <div className="relative rounded-[1.6rem] border border-white/10 bg-[#111D18]/90 p-3 shadow-2xl backdrop-blur-xl sm:p-4">
                  <div className="mb-3 flex items-center justify-between px-1"><div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[.18em] text-slate-300"><Dices className="h-4 w-4 text-[#FCDD09]" /> The Ludo table</div><span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-300"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />PREVIEW</span></div>
                  <LudoBoard movesMade={1} activeColor="green" />
                  <div className="mt-3 flex items-center justify-between rounded-xl border border-white/[0.07] bg-black/20 px-3 py-2"><span className="text-[9px] font-bold text-slate-400">Ethiopian color set</span><div className="flex gap-1.5">{COLOR_ORDER.map((color) => <span key={color} className="h-3 w-3 rounded-full ring-1 ring-white/20" style={{ backgroundColor: COLORS[color].main }} />)}</div></div>
                </div>
              </div>
            </div>
            <div className="relative mt-7 flex flex-wrap items-center gap-2 border-t border-white/[0.08] pt-4 text-[9px] font-semibold text-slate-500"><ShieldCheck className="h-3.5 w-3.5 text-amber-300" />This is a frontend design preview. Rooms and moves are local mock data; live multiplayer will be connected after feature approval.</div>
          </section>

          <section className="grid gap-4 xl:grid-cols-[1fr_310px]">
            <div className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div><div className="text-[9px] font-black uppercase tracking-[.22em] text-emerald-600 dark:text-emerald-300">Find your people</div><h2 className="mt-1 text-xl font-black text-slate-900 dark:text-white sm:text-2xl">Open rooms <span className="ml-1 align-middle text-xs font-bold text-slate-400">{publicRooms.length}</span></h2></div>
                <button onClick={() => setRooms(SEED_ROOMS)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[10px] font-black text-slate-500 transition hover:bg-slate-200 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white"><RefreshCw className="h-3 w-3" />Refresh list</button>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {publicRooms.map((room) => (
                  <article key={room.id} className="group rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-300/60 hover:shadow-lg dark:border-white/[0.08] dark:bg-[#101813] dark:hover:border-emerald-400/30">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-400/20 bg-emerald-500/10"><Dices className="h-5 w-5 text-emerald-500 dark:text-emerald-300" /></div><div className="min-w-0"><h3 className="truncate text-sm font-black text-slate-900 dark:text-white">{room.name}</h3><p className="mt-0.5 truncate text-[10px] text-slate-500">Hosted by {room.host}</p></div></div>
                      <span className="shrink-0 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2 py-1 text-[8px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300">Open</span>
                    </div>
                    <div className="mt-4 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-1.5">{room.players.map((player) => <PlayerAvatar key={`${room.id}-${player.name}`} player={player} size="small" />)}{Array.from({ length: Math.max(0, room.maxPlayers - room.players.length) }, (_, i) => <span key={`empty-${i}`} className="flex h-8 w-8 items-center justify-center rounded-full border border-dashed border-slate-300 text-slate-400 dark:border-white/15 dark:text-slate-600"><Plus className="h-3 w-3" /></span>)}<span className="ml-1 text-[10px] font-bold text-slate-500">{room.players.length}/{room.maxPlayers}</span></div>
                      <button onClick={() => openRoom(room)} className="inline-flex items-center gap-1 rounded-lg bg-[#078930] px-3 py-2 text-[10px] font-black text-white transition hover:bg-emerald-600">Join <ArrowRight className="h-3 w-3" /></button>
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3 text-[9px] font-semibold text-slate-500 dark:border-white/[0.07]"><span className="inline-flex items-center gap-1"><Globe2 className="h-3 w-3" />{room.region}</span><span className="font-mono-num tracking-wider">{room.id}</span><span>{room.createdLabel}</span></div>
                  </article>
                ))}
                {publicRooms.length === 0 && <div className="col-span-full rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-white/15">No open public rooms right now. Create one and invite your friends.</div>}
              </div>
            </div>

            <aside className="space-y-3">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-[#101813]">
                <div className="flex items-center gap-2"><div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-400/10 text-amber-500"><LockKeyhole className="h-4 w-4" /></div><div><h3 className="text-xs font-black text-slate-900 dark:text-white">Got an invite?</h3><p className="text-[9px] text-slate-500">Enter a room ID from a friend.</p></div></div>
                <div className="mt-3 flex gap-2"><input value={joinCode} onChange={(event) => setJoinCode(event.target.value.toUpperCase())} onKeyDown={(event) => event.key === "Enter" && joinByCode()} placeholder="ADDIS-7K4P" className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono-num text-xs font-bold uppercase tracking-wider text-slate-900 outline-none placeholder:text-slate-400 focus:border-emerald-500 dark:border-white/10 dark:bg-[#0A100D] dark:text-white" /><button onClick={joinByCode} className="rounded-lg bg-[#F2C500] px-3 text-[10px] font-black text-[#1A1A12] transition hover:brightness-105">Join</button></div>
                <p className="mt-2 text-[8px] leading-4 text-slate-500">Preview IDs: ADDIS-7K4P · GONDAR-2M8A · HAWASSA-9T3C</p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-amber-50/80 p-4 dark:border-white/[0.08] dark:from-[#121D17] dark:to-[#1A1A11]">
                <div className="flex items-center gap-2 text-amber-700 dark:text-amber-200"><CircleHelp className="h-4 w-4" /><h3 className="text-xs font-black">Quick rules</h3></div>
                <ul className="mt-3 space-y-2 text-[10px] leading-4 text-slate-600 dark:text-slate-400"><li className="flex gap-2"><span className="font-black text-emerald-500">01</span>Roll a six to bring a pawn out of home.</li><li className="flex gap-2"><span className="font-black text-amber-500">02</span>Race all four pawns to the center to win.</li><li className="flex gap-2"><span className="font-black text-rose-500">03</span>Land on a rival to send them home.</li></ul>
              </div>
            </aside>
          </section>
        </>
      )}

      {screen === "room" && activeRoom && (
        <section className="mx-auto max-w-5xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3"><button onClick={leaveRoom} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold text-slate-500 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-white/[0.06]"><ArrowLeft className="h-4 w-4" />Back to rooms</button><span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-400/10 px-3 py-1.5 text-[9px] font-black uppercase tracking-wider text-amber-700 dark:text-amber-200"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />Waiting room preview</span></div>
          <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
            <div className="overflow-hidden rounded-[1.5rem] border border-[#F5C84B]/20 bg-[#0B1711] text-white shadow-2xl">
              <div className="border-b border-white/[0.08] bg-gradient-to-r from-[#113421] via-[#17281B] to-[#332A10] p-5 sm:p-7"><div className="flex flex-wrap items-start justify-between gap-4"><div><div className="text-[9px] font-black uppercase tracking-[.2em] text-emerald-300">Room lobby · {activeRoom.privacy === "private" ? "Private" : "Public"}</div><h1 className="mt-2 text-2xl font-black sm:text-3xl">{activeRoom.name}</h1><p className="mt-1 text-xs text-slate-400">Choose a seat and share the invite code.</p></div><div className="rounded-xl border border-white/10 bg-black/25 px-4 py-3"><div className="text-[8px] font-black uppercase tracking-[.18em] text-slate-500">Room ID</div><button onClick={copyRoomId} className="mt-1 flex items-center gap-2 font-mono-num text-sm font-black tracking-widest text-[#FCDD09]">{activeRoom.id}{copied ? <Check className="h-4 w-4 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}</button></div></div></div>
              <div className="grid gap-4 p-4 sm:p-6 md:grid-cols-2">
                <div className="space-y-2"><div className="flex items-center justify-between"><h2 className="text-xs font-black uppercase tracking-wider text-slate-300">Players</h2><span className="text-[9px] font-bold text-slate-500">{activeRoom.players.length} / {activeRoom.maxPlayers}</span></div>{roomSeats.map((player, index) => <SeatCard key={`seat-${index}`} player={player} index={index} />)}</div>
                <div className="flex flex-col justify-between gap-5 rounded-xl border border-white/[0.07] bg-white/[0.025] p-4"><div><div className="flex items-center gap-2 text-xs font-black text-white"><Users className="h-4 w-4 text-emerald-300" />Before you start</div><p className="mt-2 text-[10px] leading-5 text-slate-400">Invite two to four people to fill the seats. In the integrated version, every player will join this room from their own device.</p><div className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-400/15 bg-emerald-400/[0.06] p-3 text-[9px] leading-4 text-emerald-100"><FlagMark className="h-5 w-4 shrink-0" />Play with friends anywhere, from Addis to the diaspora.</div></div><div className="space-y-2"><button onClick={copyRoomId} className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.06] py-2.5 text-[10px] font-black text-white transition hover:bg-white/10"><Copy className="h-3.5 w-3.5" />{copied ? "Copied invite code" : "Copy room ID"}</button><button onClick={startGame} className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#FCDD09] to-[#E5AD1B] py-3 text-[11px] font-black text-[#181A12] shadow-lg transition hover:brightness-110"><Swords className="h-4 w-4" />Start design preview</button></div></div>
              </div>
            </div>
            <aside className="space-y-3"><div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/[0.08] dark:bg-[#101813]"><h3 className="text-xs font-black text-slate-900 dark:text-white">Room settings</h3><div className="mt-3 space-y-3 text-[10px]"><div className="flex justify-between text-slate-500"><span>Seats</span><span className="font-bold text-slate-900 dark:text-white">{activeRoom.maxPlayers} players</span></div><div className="flex justify-between text-slate-500"><span>Visibility</span><span className="font-bold text-slate-900 dark:text-white">{activeRoom.privacy === "private" ? "Invite only" : "Public room"}</span></div><div className="flex justify-between text-slate-500"><span>Region</span><span className="font-bold text-slate-900 dark:text-white">{activeRoom.region}</span></div></div></div><div className="rounded-2xl border border-amber-400/20 bg-amber-400/[0.06] p-4 text-[10px] leading-5 text-amber-900 dark:text-amber-100"><Sparkles className="mb-2 h-4 w-4 text-amber-400" />The room code and player seats are frontend-only in this prototype. Live invites and readiness will be connected after the game design is approved.</div></aside>
          </div>
        </section>
      )}

      {screen === "game" && activeRoom && (
        <section className="mx-auto w-full max-w-[1100px] overflow-hidden rounded-[1.4rem] border border-[#D5B35F]/50 bg-[#061610] text-white shadow-[0_26px_85px_rgba(0,0,0,.56)] sm:rounded-[1.8rem]">
          <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-[#D7B957]/35 bg-[#071A15] px-3 py-2.5 sm:px-5 sm:py-3">
            <div className="flex items-center gap-2 rounded-full border border-[#CFB562]/25 bg-black/25 px-2 py-1"><div className="flex h-8 w-8 items-center justify-center rounded-full border border-[#D6B75F] bg-gradient-to-br from-[#EED193] via-[#754632] to-[#302017] text-[10px] font-black text-white">B</div><span className="text-[10px] font-black text-[#F5D987] sm:text-xs">1,250.00 ETB</span><span className="rounded-full bg-[#D4A941] px-1.5 py-0.5 text-[7px] font-black text-[#271C09]">DEMO</span></div>
            <div className="order-3 w-full text-center sm:order-2 sm:w-auto"><span className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#F5D984] bg-gradient-to-b from-[#8B2B23] to-[#481613] px-4 py-1.5 text-[10px] font-black tracking-wide text-[#FFE69B] shadow-[0_0_18px_#E9B54744,inset_0_1px_3px_#FFD67866] sm:px-6 sm:text-sm"><span className="text-[#FFE89D]">♛</span> PRIZE POOL: 380 ETB</span></div>
            <div className="ml-auto flex items-center gap-1 sm:order-3">
              <button onClick={() => showNotice("Sound settings are part of the design preview.")} aria-label="Sound settings" className="rounded-full p-2 text-[#E5CE8A] transition hover:bg-white/10"><Volume2 className="h-4 w-4 sm:h-5 sm:w-5" /></button>
              <button onClick={() => showNotice("Table settings will be available in the connected game.")} aria-label="Table settings" className="rounded-full p-2 text-[#E5CE8A] transition hover:bg-white/10"><Settings className="h-4 w-4 sm:h-5 sm:w-5" /></button>
              <button onClick={() => showNotice("Tap Roll Dice, then Move Token. A six brings a pawn out of home.")} aria-label="How to play" className="rounded-full p-2 text-[#E5CE8A] transition hover:bg-white/10"><CircleHelp className="h-4 w-4 sm:h-5 sm:w-5" /></button>
            </div>
          </div>

          <div className="relative overflow-hidden bg-[radial-gradient(ellipse_at_50%_38%,#17372a_0%,#0c2119_48%,#071610_100%)] px-3 pb-4 pt-4 sm:px-6 sm:pb-5 sm:pt-5">
            <div className="pointer-events-none absolute inset-y-0 left-0 w-5 border-x border-[#D7B957]/15 bg-[repeating-linear-gradient(45deg,transparent_0_5px,#d7b95710_5px_7px)] sm:w-8" />
            <div className="pointer-events-none absolute inset-y-0 right-0 w-5 border-x border-[#D7B957]/15 bg-[repeating-linear-gradient(-45deg,transparent_0_5px,#d7b95710_5px_7px)] sm:w-8" />
            <div className="relative mx-auto max-w-[760px]">
              <div className="mb-4 flex flex-col items-center text-center sm:mb-5">
                <div className="flex items-center gap-2 text-[8px] font-black uppercase tracking-[.34em] text-[#E2C771] sm:text-[9px]"><span className="h-px w-8 bg-gradient-to-r from-transparent to-[#E2C771] sm:w-12" />ETHIOPIAN FRIENDS TABLE<span className="h-px w-8 bg-gradient-to-l from-transparent to-[#E2C771] sm:w-12" /></div>
                <h1 className="relative mt-1 text-3xl font-black uppercase leading-none tracking-[.035em] text-[#FFE9A0] [text-shadow:0_2px_0_#80491d,0_4px_0_#542718,0_7px_16px_#000] sm:text-5xl">Addis Ludo</h1>
                <div className="mt-2 h-[2px] w-40 bg-gradient-to-r from-transparent via-[#D9B959] to-transparent sm:w-56" />
                <div className="mt-1 text-[8px] font-semibold tracking-[.22em] text-[#B9A56C]">{activeRoom.name} · {activeRoom.id}</div>
              </div>

              <div className="mb-3 grid grid-cols-2 gap-2.5 sm:mb-4 sm:gap-4">
                <GamePlayerBadge player={gamePlayers[0]} isTurn={activeColor === "green"} />
                <GamePlayerBadge player={gamePlayers[1]} isTurn={activeColor === "yellow"} />
              </div>

              <LudoBoard movesMade={movesMade} activeColor={activeColor} />

              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:mt-4 sm:gap-4">
                <GamePlayerBadge player={gamePlayers[2]} isTurn={activeColor === "red"} />
                <GamePlayerBadge player={gamePlayers[3]} isTurn={activeColor === "blue"} />
              </div>
            </div>
          </div>

          <div className="border-t border-[#D7B957]/35 bg-[#071711] px-3 py-3 sm:px-5 sm:py-4">
            <div className="mx-auto flex max-w-[760px] flex-wrap items-center justify-between gap-2 sm:gap-4">
              <div className="order-2 flex items-center gap-1 sm:order-1">
                <button onClick={() => showNotice("Chat is a visual preview. Live messages will be connected later.")} aria-label="Open chat" className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D8C98D]/25 bg-[#152821] text-[#EBD99C] shadow-md transition hover:-translate-y-0.5 hover:bg-[#21382d]"><MessageCircle className="h-4 w-4" /></button>
                <button onClick={() => showNotice("👋 Wave sent in the local preview.")} aria-label="Wave" className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D8C98D]/25 bg-[#152821] text-lg shadow-md transition hover:-translate-y-0.5 hover:bg-[#21382d]">👋</button>
                <button onClick={() => showNotice("🔥 Reaction sent in the local preview.")} aria-label="Fire reaction" className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D8C98D]/25 bg-[#152821] text-lg shadow-md transition hover:-translate-y-0.5 hover:bg-[#21382d]">🔥</button>
                <button onClick={() => showNotice("😂 Reaction sent in the local preview.")} aria-label="Laugh reaction" className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D8C98D]/25 bg-[#152821] text-lg shadow-md transition hover:-translate-y-0.5 hover:bg-[#21382d]">😂</button>
              </div>

              <div className="order-1 flex w-full items-center justify-center gap-3 sm:order-2 sm:w-auto sm:flex-1">
                <button onClick={() => rollsLeft > 0 ? moveToken() : rollDice()} className="group inline-flex min-w-[190px] items-center justify-center gap-2 rounded-xl border-2 border-[#FFF0A3] bg-gradient-to-b from-[#FFE993] via-[#E4B849] to-[#A97925] px-5 py-3 text-[12px] font-black uppercase tracking-wide text-[#38260A] shadow-[0_4px_0_#64491c,0_0_22px_#EAC15D66] transition hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0.5 sm:min-w-[230px] sm:py-3.5 sm:text-sm">
                  {rollsLeft > 0 ? <Hand className="h-4 w-4" /> : <Dices className="h-4 w-4" />}{rollsLeft > 0 ? "Move Token" : "Roll Dice"}<span className="text-lg leading-none">⚄</span>
                </button>
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#E3D2A0] bg-gradient-to-br from-white to-[#D9D0BA] text-2xl font-black text-[#243326] shadow-[0_3px_0_#69583A]">{die ?? "⚄"}</div>
              </div>

              <div className="order-3 flex items-center gap-2 text-[8px] font-black uppercase tracking-wide text-[#C9B97F] sm:ml-auto">
                <span className="text-center leading-3">Auto roll<br /><span className="font-normal normal-case tracking-normal text-[#857B5C]">preview</span></span>
                <button onClick={() => showNotice("Auto roll is a preview-only control.")} aria-label="Toggle auto roll" className="relative h-5 w-10 rounded-full border border-[#A08D54] bg-[#17291F] p-0.5"><span className="block h-3.5 w-3.5 rounded-full bg-gradient-to-b from-[#F5DA88] to-[#BB8B30] shadow" /></button>
                <span className="mx-1 hidden h-8 w-px bg-[#D7B957]/25 sm:block" />
                <button onClick={leaveRoom} className="rounded-lg border border-[#D8C98D]/35 bg-[#17251F] px-3 py-2.5 text-[9px] font-black uppercase text-[#E6D7A4] shadow transition hover:border-rose-300/60 hover:text-white sm:px-4 sm:text-[10px]">Leave Table</button>
              </div>
            </div>
            <div className="mx-auto mt-3 flex max-w-[760px] items-center justify-center gap-2 border-t border-[#D7B957]/15 pt-2 text-center text-[8px] font-bold uppercase tracking-[.1em] text-[#9C9066] sm:text-[9px]">Practice table · 4 players · local preview · no real-money play</div>
          </div>
        </section>
      )}

      {(createOpen || joinOpen) && (
        <div onClick={() => { setCreateOpen(false); setJoinOpen(false); }} className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div onClick={(event) => event.stopPropagation()} className="w-full max-w-md overflow-hidden rounded-2xl border border-[#F5C84B]/25 bg-[#0D1711] text-white shadow-[0_30px_100px_rgba(0,0,0,.65)]">
            <div className="flex items-start justify-between border-b border-white/[0.08] p-5"><div><div className="text-[9px] font-black uppercase tracking-[.2em] text-emerald-300">{createOpen ? "New friends room" : "Room invitation"}</div><h2 className="mt-1 text-xl font-black">{createOpen ? "Set up your table" : "Join a Ludo room"}</h2></div><button onClick={() => { setCreateOpen(false); setJoinOpen(false); }} aria-label="Close dialog" className="rounded-lg p-2 text-slate-400 hover:bg-white/[0.08] hover:text-white"><X className="h-4 w-4" /></button></div>
            <div className="space-y-4 p-5">
              {createOpen ? <>
                <label className="block space-y-1.5"><span className="text-[10px] font-bold text-slate-400">Room name</span><input value={roomName} onChange={(event) => setRoomName(event.target.value)} maxLength={32} className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2.5 text-sm font-semibold outline-none focus:border-emerald-400/60" placeholder="Coffee & Ludo" /></label>
                <div><div className="mb-2 text-[10px] font-bold text-slate-400">Player seats</div><div className="grid grid-cols-3 gap-2">{([2, 3, 4] as const).map((count) => <button key={count} onClick={() => setMaxPlayers(count)} className={`rounded-lg border py-3 text-center transition ${maxPlayers === count ? "border-amber-300 bg-amber-300/10 text-amber-200" : "border-white/10 bg-white/[0.03] text-slate-400 hover:bg-white/[0.06]"}`}><div className="text-lg font-black">{count}</div><div className="text-[8px] font-bold uppercase tracking-wider">Players</div></button>)}</div></div>
                <div><div className="mb-2 text-[10px] font-bold text-slate-400">Who can join?</div><div className="grid grid-cols-2 gap-2"><button onClick={() => setPrivacy("public")} className={`flex items-center justify-center gap-2 rounded-lg border py-2.5 text-[10px] font-black ${privacy === "public" ? "border-emerald-400/50 bg-emerald-400/10 text-emerald-200" : "border-white/10 text-slate-400"}`}><Globe2 className="h-3.5 w-3.5" />Public list</button><button onClick={() => setPrivacy("private")} className={`flex items-center justify-center gap-2 rounded-lg border py-2.5 text-[10px] font-black ${privacy === "private" ? "border-amber-400/50 bg-amber-400/10 text-amber-200" : "border-white/10 text-slate-400"}`}><LockKeyhole className="h-3.5 w-3.5" />Invite only</button></div></div>
                <div className="flex items-start gap-2 rounded-lg bg-white/[0.04] p-3 text-[9px] leading-4 text-slate-400"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" />Room creation is local-only in this concept. A backend will generate a shareable ID when we connect multiplayer.</div>
                <button onClick={createRoom} className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#FCDD09] to-[#E5AD1B] py-3 text-xs font-black text-[#17180E] transition hover:brightness-110"><Plus className="h-4 w-4" />Create room</button>
              </> : <>
                <p className="text-xs leading-5 text-slate-400">Enter a friend&apos;s room ID to join their table. This prototype recognizes the sample room IDs shown in the room browser.</p>
                <label className="block space-y-1.5"><span className="text-[10px] font-bold text-slate-400">Room ID</span><input autoFocus value={joinCode} onChange={(event) => setJoinCode(event.target.value.toUpperCase())} onKeyDown={(event) => event.key === "Enter" && joinByCode()} placeholder="ADDIS-7K4P" className="w-full rounded-lg border border-white/10 bg-black/20 px-3 py-3 font-mono-num text-sm font-black uppercase tracking-[.18em] outline-none focus:border-emerald-400/60" /></label>
                <div className="rounded-lg border border-white/[0.07] bg-white/[0.03] p-3 text-[9px] leading-4 text-slate-500">Sample room IDs: <span className="font-mono-num font-bold text-slate-300">ADDIS-7K4P</span>, <span className="font-mono-num font-bold text-slate-300">GONDAR-2M8A</span>, <span className="font-mono-num font-bold text-slate-300">HAWASSA-9T3C</span>.</div>
                <button onClick={joinByCode} className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#078930] py-3 text-xs font-black text-white transition hover:bg-emerald-600"><DoorOpen className="h-4 w-4" />Join room</button>
              </>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
