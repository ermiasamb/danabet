"use client";

export type BarSymbolId =
  | "WHISKY"
  | "BEER"
  | "AREQE"
  | "TEJE"
  | "DRAFT"
  | "TELA"
  | "CIGARETTE"
  | "WEED";

const SYMBOL_IMAGE_MAP: Record<BarSymbolId, { src: string; alt: string }> = {
  WHISKY: { src: "/images/symbols/whisky.png", alt: "Whisky" },
  BEER: { src: "/images/symbols/beer.png", alt: "Beer" },
  DRAFT: { src: "/images/symbols/draft.png", alt: "Draft Beer" },
  AREQE: { src: "/images/symbols/areqe.png", alt: "Areqe" },
  TELA: { src: "/images/symbols/tela.png", alt: "Tela" },
  TEJE: { src: "/images/symbols/teje.png", alt: "Teje" },
  CIGARETTE: { src: "/images/symbols/cigarette.png", alt: "Cigarette Wild" },
  WEED: { src: "/images/symbols/weed.png", alt: "Weed Bonus" },
};

export function SlotSymbolArtwork({
  symbol,
  className = "w-full h-full",
}: {
  symbol: BarSymbolId;
  className?: string;
}) {
  const meta = SYMBOL_IMAGE_MAP[symbol];
  return (
    <div className={`relative flex items-center justify-center select-none ${className}`}>
      <img
        src={meta.src}
        alt={meta.alt}
        draggable={false}
        className="w-full h-full object-contain pointer-events-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.85)]"
      />
    </div>
  );
}
