// All money is integer santim (1 ETB = 100 santim). Never use floats for money.
export const SANTIM_PER_ETB = 100;

export function etbToSantim(etb: number): number {
  if (!Number.isFinite(etb) || etb < 0) throw new Error("Invalid ETB amount");
  return Math.round(etb * SANTIM_PER_ETB);
}

export function santimToEtb(santim: number): number {
  return santim / SANTIM_PER_ETB;
}

export function formatEtb(santim: number): string {
  const etb = santimToEtb(santim);
  return `${etb.toLocaleString("en-ET", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ETB`;
}

export function bpsOf(amountSantim: number, bps: number): number {
  // floor rounding per blueprint 17.2 / 17.5
  return Math.floor((amountSantim * bps) / 10000);
}

export function splitPrize(stagePrize: number, winners: number): { perWinner: number; remainder: number } {
  if (winners <= 0) return { perWinner: 0, remainder: stagePrize };
  const perWinner = Math.floor(stagePrize / winners);
  return { perWinner, remainder: stagePrize - perWinner * winners };
}

export function assertSantim(n: number, name = "amount"): void {
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a non-negative integer (santim)`);
}
