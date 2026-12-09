import { computeTheoreticalRtp, spinSlotReels } from "../src/modules/games/slot.service";

const theoretical = computeTheoreticalRtp();
const spins = 200_000;
let totalBet = 0;
let totalWin = 0;
const bet = 100; // 1 ETB in santim

for (let i = 0; i < spins; i++) {
  totalBet += bet;
  const res = spinSlotReels();
  totalWin += bet * res.multiplier;
}

const simulated = totalWin / totalBet;
console.log(`Theoretical RTP: ${(theoretical * 100).toFixed(3)}%`);
console.log(`Simulated RTP (${spins} spins): ${(simulated * 100).toFixed(3)}%`);

if (theoretical < 0.85 || theoretical > 0.995) {
  console.error("Theoretical RTP out of healthy range!");
  process.exit(1);
}
