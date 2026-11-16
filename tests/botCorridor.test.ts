// Corridor clearing: on a board where debris blocks every lane, the bot
// sacrifices one ship to open a lane and sends the second one through it.

import { describe, it, expect } from "vitest";
import { SimRankingBotPolicy } from "../src/botPolicy.js";
import type { BotView } from "../src/botView.js";
import { getPatternForPlayer } from "../src/patternUtils.js";
import { PATTERNS } from "../src/patterns.js";
import { makeGame } from "./_helpers.js";

type TestGame = ReturnType<typeof makeGame>;

const MWSS_INDEX = PATTERNS.findIndex((p) => p.name === "MWSS");
// Long enough for a ship launched 20 columns behind the zone front to cross
// (126 + 40 generations) and score — the late-phase window.
const HORIZON = 250;
const WALL_COL = 48;
const WALL_SPACING = 8;

// A picket line of blocks through the neutral zone. One block stops an MWSS
// anywhere from two rows above to five rows below it, so a block every eight
// rows leaves no lane open. `gapRows` removes the blocks in a stretch.
function stampWall(game: TestGame, gapRows?: [number, number]): void {
  for (let row = 1; row + 1 < game.rows; row += WALL_SPACING) {
    if (gapRows && row >= gapRows[0] && row <= gapRows[1]) continue;
    for (const [dr, dc] of [[0, 0], [0, 1], [1, 0], [1, 1]] as const) {
      game.grid[row + dr]![WALL_COL + dc] = true;
    }
  }
}

function makeView(
  game: TestGame,
  ownHand: BotView["ownHand"],
  ownPlacements: BotView["ownPlacements"],
): BotView {
  return {
    grid: game.grid,
    phase: game.currentPhaseNumber,
    ownBudget: 0,
    ownHand,
    opponentCardCount: 0,
    ownScore: 0,
    opponentScore: 0,
    opponentPlacements: [],
    ownPlacements,
    opponentBudget: 0,
    opponentSpentThisPhase: null,
    observedScoreRows: [],
    observedMotion: [],
  };
}

// Plays a hand of two MWSS through the policy, runs the phase, and returns
// the placements plus P2's score.
function playTwoShips(
  game: TestGame,
  corridorPairs: boolean,
): { placements: { row: number; col: number }[]; score: number } {
  const policy = new SimRankingBotPolicy(game, {
    horizon: HORIZON,
    corridorPairs,
  });
  const pattern = getPatternForPlayer(PATTERNS[MWSS_INDEX]!, 2);
  let hand = [
    { id: "a", patternIndex: MWSS_INDEX },
    { id: "b", patternIndex: MWSS_INDEX },
  ];
  const placements: BotView["ownPlacements"] = [];
  while (hand.length > 0) {
    const pick = policy.choosePlacement(makeView(game, hand, placements))!;
    for (const [dr, dc] of pattern.cells) {
      game.grid[pick.row + dr]![pick.col + dc] = true;
    }
    placements.push({ patternIndex: MWSS_INDEX, row: pick.row, col: pick.col });
    hand = hand.filter((c) => c.id !== pick.cardId);
  }
  for (let i = 0; i < HORIZON; i++) game.computeNextGeneration();
  game.skipToGeneration(game.currentGeneration, 1);
  return { placements, score: game.scorePlayer2 };
}

// Each case peeks the full late-phase horizon several hundred times (~5 s
// locally, CI runners are ~4.5x slower) — hence the explicit timeouts.
describe("SimRankingBotPolicy — corridor clearing", () => {
  it(
    "sends a second ship through the lane the first one opened",
    { timeout: 120000 },
    () => {
      const game = makeGame();
      stampWall(game);
      const { placements, score } = playTwoShips(game, true);

      const [lead, follower] = placements;
      expect(follower!.row).toBe(lead!.row);
      expect(follower!.col).toBeGreaterThan(lead!.col);
      expect(score).toBeGreaterThan(100);

      // Without the pair peek the same hand scores nothing: every lane is
      // blocked, so no single ship ranks above zero.
      const control = makeGame();
      stampWall(control);
      expect(playTwoShips(control, false).score).toBe(0);
    },
  );

  it("takes a free lane instead when there is one", { timeout: 120000 }, () => {
    const withPairs = makeGame();
    stampWall(withPairs, [40, 60]);
    const without = makeGame();
    stampWall(without, [40, 60]);

    const a = playTwoShips(withPairs, true);
    const b = playTwoShips(without, false);
    expect(a.placements).toEqual(b.placements);
    expect(a.score).toBe(b.score);
  });

  it("changes nothing on an empty board", { timeout: 120000 }, () => {
    const a = playTwoShips(makeGame(), true);
    const b = playTwoShips(makeGame(), false);
    expect(a.placements).toEqual(b.placements);
  });
});
