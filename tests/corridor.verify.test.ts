// Corridor-clearing measurement — a design tool like botLadder.verify: it
// reports, it never fails. Question: on real late-phase boards, is a pair of
// ships in the SAME row (first one clears the debris, second one flies
// through) worth more than what the bot can do today (ships in separate
// rows, each ranked on its own)?
//
// Opt-in (skipped in the normal suite — it plays full level-4 games):
//
//   CORRIDOR_GAMES=6 CORRIDOR_LOG=corridor.txt \
//     npx vitest run tests/corridor.verify.test.ts
//
// Per snapshot (board at the start of each place phase 2..6, P2's view):
//   base  net score of the untouched board over this phase's generations
//   solo  best single MWSS (gain over base)
//   two   today's bot: best MWSS, then the best second one >= 16 rows away
//   pair  best same-row pair (gain over base), its row, and what a single
//         MWSS in that row would have gained

import { appendFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { runLadderGame } from "./botLadder.js";
import { peekNetScore } from "../src/botPeek.js";
import type { PeekEnv } from "../src/botPeek.js";
import { SimRankingBotPolicy } from "../src/botPolicy.js";
import { PATTERNS } from "../src/patterns.js";
import { getPatternForPlayer } from "../src/patternUtils.js";
import type { Game } from "../src/game.js";
import type { Pattern } from "../src/types.js";

const games = Number(process.env["CORRIDOR_GAMES"] ?? 0);
const logFile = process.env["CORRIDOR_LOG"];
const baseSeed = Number(process.env["CORRIDOR_SEED"] ?? 20261113);
const levels = (process.env["CORRIDOR_LEVELS"] ?? "4v4").split("v").map(Number);

// CORRIDOR_STARTER=2 lets P2 open phase 1; CORRIDOR_MEASURE=0 only plays the
// games and logs the scores (side/starter comparisons without the peeks).
const firstStarter = Number(process.env["CORRIDOR_STARTER"] ?? 1) as 1 | 2;
const measureBoards = process.env["CORRIDOR_MEASURE"] !== "0";

const SEPARATION = 16; // SHIP_MIN_ROW_SEPARATION in botPolicy.ts
const COL_OFFSETS = [0, 10, 16, 22];
const PAIR_GAPS = [10, 16, 22];
const ROW_STEP = 2;

function log(line: string): void {
  if (logFile) appendFileSync(logFile, line + "\n");
  console.log(line);
}

const mwssIndex = PATTERNS.findIndex((p) => p.name === "MWSS");
const ship = getPatternForPlayer(PATTERNS[mwssIndex]!, 2);
const EMPTY: Pattern = { ...ship, cells: [] };

function shifted(dCol: number): Pattern {
  return {
    ...ship,
    cells: ship.cells.map(([r, c]) => [r, c + dCol] as [number, number]),
  };
}

function stamp(grid: boolean[][], row: number, col: number): boolean[][] {
  const g = grid.map((r) => r.slice());
  for (const [dr, dc] of ship.cells) g[row + dr]![col + dc] = true;
  return g;
}

interface Snapshot {
  phase: number;
  live: number;
  solo: number;
  two: number;
  pair: number;
  pairRow: number;
  soloAtPairRow: number;
}

function measure(game: Game, phase: number): Snapshot {
  const env: PeekEnv = {
    rows: game.rows,
    cols: game.cols,
    zones: game.zones,
    horizon: game.simGenerations,
  };
  const grid = game.grid;
  const front = game.zones.rightStart;
  const valid = (row: number, col: number, p: Pattern = ship): boolean =>
    game.zones.isValidPatternPlacement(p, row, col, 2);

  const base = peekNetScore(grid, EMPTY, 0, 0, env);
  let live = 0;
  for (const r of grid) for (const c of r) if (c) live++;

  // Best single ship per row (best of a few columns).
  const soloByRow = new Map<number, { gain: number; col: number }>();
  for (let row = 0; row < game.rows; row += ROW_STEP) {
    let best: { gain: number; col: number } | null = null;
    for (const off of COL_OFFSETS) {
      const col = front + off;
      if (!valid(row, col)) continue;
      const gain = peekNetScore(grid, ship, row, col, env) - base;
      if (best === null || gain > best.gain) best = { gain, col };
    }
    if (best) soloByRow.set(row, best);
  }
  const rowsBySolo = [...soloByRow.entries()].sort(
    (a, b) => b[1].gain - a[1].gain,
  );
  const [bestRow, bestSolo] = rowsBySolo[0]!;

  // Today's bot: second ship in a separated row, peeked on the board that
  // already holds the first one.
  const withFirst = stamp(grid, bestRow, bestSolo.col);
  let two = bestSolo.gain;
  const separated = rowsBySolo
    .filter(([row]) => Math.abs(row - bestRow) >= SEPARATION)
    .slice(0, 12);
  for (const [row] of separated) {
    for (const off of COL_OFFSETS) {
      const col = front + off;
      if (!valid(row, col)) continue;
      const gain = peekNetScore(withFirst, ship, row, col, env) - base;
      if (gain > two) two = gain;
    }
  }

  // Same-row pair: lead ship at the zone front, the second one behind it.
  let pair = -Infinity;
  let pairRow = -1;
  for (let row = 0; row < game.rows; row += ROW_STEP) {
    if (!valid(row, front)) continue;
    for (const gap of PAIR_GAPS) {
      if (!valid(row, front + gap)) continue;
      const both: Pattern = {
        ...ship,
        cells: [...ship.cells, ...shifted(gap).cells],
      };
      const gain = peekNetScore(grid, both, row, front, env) - base;
      if (gain > pair) {
        pair = gain;
        pairRow = row;
      }
    }
  }

  return {
    phase,
    live,
    solo: bestSolo.gain,
    two,
    pair,
    pairRow,
    soloAtPairRow: soloByRow.get(pairRow)?.gain ?? NaN,
  };
}

describe("corridor clearing measurement", () => {
  it.skipIf(games === 0)(
    `same-row ship pairs on real boards × ${games} games`,
    { timeout: 7 * 24 * 3600 * 1000 },
    () => {
      const all: Snapshot[] = [];
      log("game phase live | solo  two  pair | pair-two | pairRow soloThere");
      for (let g = 0; g < games; g++) {
        const result = runLadderGame(
          levels[0] as 1 | 2 | 3 | 4,
          levels[1] as 1 | 2 | 3 | 4,
          baseSeed + g,
          {
            firstStarter,
            onPlacePhaseStart: (game, phase) => {
              if (phase < 2 || !measureBoards) return;
              const s = measure(game, phase);
              all.push(s);
              log(
                `${g} ${s.phase} ${s.live} | ${s.solo} ${s.two} ${s.pair} | ` +
                  `${s.pair - s.two} | ${s.pairRow} ${s.soloAtPairRow}`,
              );
            },
          },
        );
        log(`# game ${g} done: ${result.score1} — ${result.score2}`);
      }
      const wins = all.filter((s) => s.pair > s.two);
      const mean = (xs: number[]): number =>
        xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
      log(
        `# ${all.length} snapshots: pair beats two in ${wins.length}, ` +
          `mean(pair-two) ${mean(all.map((s) => s.pair - s.two)).toFixed(1)}, ` +
          `mean where better ${mean(wins.map((s) => s.pair - s.two)).toFixed(1)}`,
      );
      expect(games).toBeGreaterThan(0);
    },
  );
});

// A/B: full-strength bot with the pair peek against the same bot without it.
//
//   CORRIDOR_AB=12 CORRIDOR_LOG=ab.txt npx vitest run tests/corridor.verify.test.ts
//
// The side with the pair peek and the phase-1 starter both alternate, so
// neither the side nor the starter effect lands on one variant. "tandems"
// counts follow-up placements: a ship put in the row of, and behind, a ship
// the same side launched earlier in that phase.
const abGames = Number(process.env["CORRIDOR_AB"] ?? 0);

describe("corridor clearing A/B", () => {
  it.skipIf(abGames === 0)(
    `pair peek on vs off × ${abGames} games`,
    { timeout: 7 * 24 * 3600 * 1000 },
    () => {
      let marginSum = 0;
      let wins = 0;
      let tandems = 0;
      log("game withSide starter | with — without | tandems");
      for (let g = 0; g < abGames; g++) {
        const withSide = (g % 2 === 0 ? 2 : 1) as 1 | 2;
        const starter = (Math.floor(g / 2) % 2 === 0 ? 1 : 2) as 1 | 2;
        const ships = new Map<string, { row: number; col: number }[]>();
        let gameTandems = 0;
        const result = runLadderGame(4, 4, baseSeed + g, {
          firstStarter: starter,
          policyFor: (player, game, rng) =>
            new SimRankingBotPolicy(game, {
              rng,
              corridorPairs: player === withSide,
            }),
          onPlacement: (player, phase, patternIndex, row, col) => {
            if (PATTERNS[patternIndex]?.movement.kind !== "orthogonal") return;
            const key = `${player}-${phase}`;
            const earlier = ships.get(key) ?? [];
            const behind = (lead: { row: number; col: number }): boolean =>
              lead.row === row &&
              (player === 2 ? col > lead.col : col < lead.col);
            if (player === withSide && earlier.some(behind)) gameTandems++;
            earlier.push({ row, col });
            ships.set(key, earlier);
          },
        });
        const withScore = withSide === 1 ? result.score1 : result.score2;
        const withoutScore = withSide === 1 ? result.score2 : result.score1;
        marginSum += withScore - withoutScore;
        if (withScore > withoutScore) wins++;
        tandems += gameTandems;
        log(
          `${g} P${withSide} P${starter} | ${withScore} — ${withoutScore} | ` +
            `${gameTandems}`,
        );
      }
      log(
        `# ${abGames} games: pair peek wins ${wins}, mean margin ` +
          `${(marginSum / abGames).toFixed(1)}, tandems ${tandems}`,
      );
      expect(abGames).toBeGreaterThan(0);
    },
  );
});
