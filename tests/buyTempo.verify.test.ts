// Buy-tempo measurement — a design tool like botLadder.verify: it reports, it
// never fails. Question: how does the full-strength bot fare against an
// opponent that buys the way a human exploited it — few spaceships, as many
// cheap cards as the slots allow, so the bot runs out of cards first and has
// to commit its ships into blockers that are still in hand?
//
// Bot-vs-bot ladders cannot see this weakness: both sides buy by the same
// rules, so the card-count gap never opens. The "hoarder" below only swaps
// the *buy*; it places with the same sim-ranking policy as its opponent, so
// any margin is attributable to the purchase alone.
//
// Opt-in (skipped in the normal suite — it plays full level-4 games):
//
//   BUY_TEMPO_GAMES=12 BUY_TEMPO_LOG=tempo.txt \
//     npx vitest run tests/buyTempo.verify.test.ts
//
// Per game: scores, the bot's persona, and per phase "ships/cards" for both.

import { appendFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { runLadderGame } from "./botLadder.js";
import { SimRankingBotPolicy } from "../src/botPolicy.js";
import { BUY_PROFILES } from "../src/botBuy.js";
import { PATTERNS } from "../src/patterns.js";
import { CONFIG } from "../src/config.js";
import type { BotPolicy, BotView, BuyBundle } from "../src/botView.js";

const games = Number(process.env["BUY_TEMPO_GAMES"] ?? 0);
const logFile = process.env["BUY_TEMPO_LOG"];
const baseSeed = Number(process.env["BUY_TEMPO_SEED"] ?? 20261116);

function log(line: string): void {
  if (logFile) appendFileSync(logFile, line + "\n");
  console.log(line);
}

const priceOf = (idx: number): number => PATTERNS[idx]!.cells.length;
const indexOf = (name: string): number =>
  PATTERNS.findIndex((p) => p.name === name);

// The exploit, as a buy rule: one spaceship (two while the budget is fat),
// then the cheapest static cards until the slots or the budget run out.
export function hoarderBuy(view: BotView): BuyBundle[] {
  const counts = new Map<number, number>();
  let budget = view.ownBudget;
  let slots = 0;
  const buy = (idx: number): boolean => {
    const have = counts.get(idx) ?? 0;
    if (have >= CONFIG.MAX_COPIES_PER_TYPE) return false;
    if (priceOf(idx) > budget || slots >= CONFIG.MAX_SLOTS) return false;
    counts.set(idx, have + 1);
    budget -= priceOf(idx);
    slots++;
    return true;
  };

  const mwss = indexOf("MWSS");
  const ships = view.ownBudget >= 50 ? 2 : 1;
  for (let i = 0; i < ships; i++) buy(mwss);

  const cheap = PATTERNS.map((p, idx) => ({ idx, kind: p.movement.kind }))
    .filter((p) => p.kind === "static")
    .map((p) => p.idx)
    .sort((a, b) => priceOf(a) - priceOf(b));
  for (const idx of cheap) while (buy(idx));

  return [...counts.entries()].map(([patternIndex, count]) => ({
    patternIndex,
    count,
  }));
}

describe("buy tempo measurement", () => {
  it.skipIf(games === 0)(
    `full strength vs card hoarder × ${games} games`,
    { timeout: 7 * 24 * 3600 * 1000 },
    () => {
      let marginSum = 0;
      let wins = 0;
      log("game botSide starter | bot — hoarder | persona | bot s/c | hoarder s/c");
      for (let g = 0; g < games; g++) {
        const botSide = (g % 2 === 0 ? 2 : 1) as 1 | 2;
        const starter = (Math.floor(g / 2) % 2 === 0 ? 1 : 2) as 1 | 2;
        // [player][phase] -> { ships, cards }
        const bought = new Map<string, { ships: number; cards: number }>();
        const result = runLadderGame(4, 4, baseSeed + g, {
          firstStarter: starter,
          policyFor: (player, game, rng): BotPolicy | undefined => {
            if (player === botSide) {
              // The harness seeds draw the same profile every game, so rotate
              // it explicitly: twelve games cover profile × side × starter.
              return new SimRankingBotPolicy(game, {
                rng,
                profile: BUY_PROFILES[g % BUY_PROFILES.length]!,
              });
            }
            const placer = new SimRankingBotPolicy(game, { rng });
            return {
              chooseBuy: hoarderBuy,
              choosePlacement: (view) => placer.choosePlacement(view),
            };
          },
          onPlacement: (player, phase, patternIndex) => {
            const key = `${player}-${phase}`;
            const entry = bought.get(key) ?? { ships: 0, cards: 0 };
            entry.cards++;
            if (PATTERNS[patternIndex]?.movement.kind !== "static") {
              entry.ships++;
            }
            bought.set(key, entry);
          },
        });
        const perPhase = (player: 1 | 2): string =>
          [1, 2, 3, 4, 5, 6]
            .map((phase) => {
              const e = bought.get(`${player}-${phase}`);
              return e ? `${e.ships}/${e.cards}` : "0/0";
            })
            .join(" ");
        const hoarderSide = botSide === 1 ? 2 : 1;
        const botScore = botSide === 1 ? result.score1 : result.score2;
        const hoarderScore = botSide === 1 ? result.score2 : result.score1;
        marginSum += botScore - hoarderScore;
        if (botScore > hoarderScore) wins++;
        log(
          `${g} P${botSide} P${starter} | ${botScore} — ${hoarderScore} | ` +
            `${botSide === 1 ? result.persona1 : result.persona2} | ` +
            `${perPhase(botSide)} | ${perPhase(hoarderSide)}`,
        );
      }
      log(
        `# ${games} games: bot wins ${wins}, mean margin ` +
          `${(marginSum / games).toFixed(1)}`,
      );
      expect(games).toBeGreaterThan(0);
    },
  );
});
