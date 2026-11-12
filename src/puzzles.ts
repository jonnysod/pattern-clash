// Puzzle definitions.
//
// Each puzzle is verified by the engine (see tests/puzzle.verify.test.ts).
// Add new puzzles here — the selection screen lists them automatically.

import type { PuzzleDefinition } from "./types.js";

// Pattern indices (from patterns.ts)
const LWSS_INDEX = 0;
const MWSS_INDEX = 1;
const BLOCK_INDEX = 2;
const BEEHIVE_INDEX = 3;
const BLINKER_INDEX = 5;
const BEACON_INDEX = 7;
const GLIDER_DOWN_INDEX = 8;
const GLIDER_UP_INDEX = 9;

// P8 grid: 60 cols × 36 rows (first puzzle with a non-standard grid size).
// Zone layout (goalZoneWidth=3, no-L): P1 zone cols 3–20, neutral 21–38,
// P2 zone 39–56, scoreColumnRight=57.
const P8_ROWS = 36;
const P8_COLS = 60;

// Puzzle grid: 50 cols × 30 rows
// Zone layout (goalZoneWidth=3, no-L): P1 zone cols 3–16, neutral 17–32,
// P2 zone 33–46, scoreColumnRight=47 (P1 scores), scoreColumnLeft=2 (P2 scores).
const PUZZLE_ROWS = 30;
const PUZZLE_COLS = 50;

// Shared zone configs used by puzzles.
export const PUZZLE_ZONE_CONFIG = {
  goalZoneWidth: 3,
  lShapes: "none" as const,
};

// L-shaped score zones for P5/P7 — mirrors the main game layout.
// scoreColumnRight=47, top L arm: row 2, cols 36–47; bottom L arm: row 27, cols 36–47.
// scoreColumnLeft=2, top L arm: row 2, cols 2–14;  bottom L arm: row 27, cols 2–14.
export const PUZZLE_ZONE_CONFIG_L = {
  goalZoneWidth: 3,
  lShapes: "both" as const,
};

// Puzzles without criteria have nothing to solve: they end with "Done" and
// stay out of the highscores. Derived from the data rather than flagged,
// so a puzzle can't claim one and do the other.
export function hasGoal(puzzle: PuzzleDefinition): boolean {
  const { maxOpponentScore, minOwnScore } = puzzle.criteria;
  return maxOpponentScore !== undefined || minOwnScore !== undefined;
}

// Watch-only steps (chapter 1): no place step at all. Always goal-less;
// they only differ in offering "Watch again" instead of "Retry".
export function isWatchOnly(puzzle: PuzzleDefinition): boolean {
  return !puzzle.timeline.some((entry) => entry.kind === "place");
}

// ---------------------------------------------------------------------------
// W1 — Game of Life (watch-only, no-L)
// Four basic behaviours side by side: Block stays, Blinker pulses, Glider
// up drifts diagonally, LWSS flies straight.
//
// Verified (60 gens): all four intact at the end, no collision, no score.
// The glider ends around rows 11–13 / cols 29–31, four columns clear of the
// blinker; the LWSS stays in rows 0–5 and ends around col 33.
// ---------------------------------------------------------------------------
const W1: PuzzleDefinition = {
  id: "game-of-life",
  title: "Game of Life",
  objective: "Watch how the patterns evolve.",
  intro:
    "The board is a grid of cells, alive or dead. Each generation, a live cell with 2 or 3 live neighbours survives, and a dead cell with exactly 3 comes alive — everything else dies. Some patterns stay still, some pulse, some travel.",
  gridRows: PUZZLE_ROWS,
  gridCols: PUZZLE_COLS,
  playerSide: 1,

  initialPlacements: [
    { patternIndex: LWSS_INDEX, row: 1, col: 3 },
    { patternIndex: BLOCK_INDEX, row: 10, col: 18 },
    { patternIndex: BLINKER_INDEX, row: 10, col: 24 },
    { patternIndex: GLIDER_UP_INDEX, row: 26, col: 14 },
  ],

  timeline: [{ kind: "simulate", generations: 60 }],

  criteria: {},
};

// ---------------------------------------------------------------------------
// W2 — The Board (watch-only, no-L)
// One MWSS each way on separate rows: yours scores on the right, the
// opponent's on the left, and the wrecks keep scoring afterwards.
//
// Verified (120 gens): both ships first score at gen 85; with the runner's
// end-of-segment flush it ends 93:93. The 35 gens after impact show the
// wall pieces scoring on.
// ---------------------------------------------------------------------------
const W2: PuzzleDefinition = {
  id: "the-board",
  title: "The Board",
  objective: "Watch both ships reach a score line.",
  intro:
    "Your side is on the left, your opponent's on the right; nobody may place in the dark middle. Every cell that reaches the score line on the far edge is a point — for you on their side, for them on yours.",
  gridRows: PUZZLE_ROWS,
  gridCols: PUZZLE_COLS,
  playerSide: 1,

  initialPlacements: [
    { patternIndex: MWSS_INDEX, row: 5, col: 4 },
    { patternIndex: MWSS_INDEX, row: 19, col: 40, mirror: true },
  ],

  timeline: [{ kind: "simulate", generations: 120 }],

  criteria: {},
};

// ---------------------------------------------------------------------------
// B1 — Compare the Blockers (defensive, no-L, no goal)
// Four lanes, one incoming MWSS each; the hand holds one each of Block,
// Blinker, Beehive and Beacon. Nothing to pass — the lesson is the side by
// side: in a ship's path almost anything stops it, the difference is the
// wreckage left in your own zone.
//
// Measured (single lane, every position in the ship's path, 120 gens):
//   stops fully / wreckage left:  Block 75 % / 6 cells, Beacon 79 % / 12,
//   Blinker 65 % / 20, Beehive 60 % / 17. Boat and Toad sit in between and
//   add nothing new, hence four lanes rather than six.
// Lane spacing 16, 100 gens: without blockers the lanes never touch (a lone
// ship reaches the wall around gen 72). With randomly placed blockers 90 %
// of runs score the same as the lanes run apart — the rest are misplaced
// blockers whose wreckage drifts across. 14 rows gave 85 %, 18 gave 95 %
// at a much taller board.
// ---------------------------------------------------------------------------
const BLOCKER_LANE = 16;
const BLOCKER_ROWS = 4 * BLOCKER_LANE;

const B1: PuzzleDefinition = {
  id: "compare-the-blockers",
  title: "Compare the Blockers",
  objective: "Place one blocker in each lane, then watch what's left behind.",
  intro:
    "Almost anything in a ship's path will stop it — if it's in the right spot. What differs is what's left behind: wreckage in your own zone stays there, and your own ships will have to get through it later.",
  gridRows: BLOCKER_ROWS,
  gridCols: PUZZLE_COLS,
  playerSide: 1,

  initialPlacements: [0, 1, 2, 3].map((lane) => ({
    patternIndex: MWSS_INDEX,
    row: lane * BLOCKER_LANE + BLOCKER_LANE / 2 - 2,
    col: 38,
    mirror: true,
  })),

  timeline: [
    {
      kind: "place",
      pool: [BLOCK_INDEX, BLINKER_INDEX, BEEHIVE_INDEX, BEACON_INDEX],
      maxCards: 4,
    },
    { kind: "simulate", generations: 100 },
  ],

  criteria: {},

  placementRegion: { x: 3, y: 0, w: 14, h: BLOCKER_ROWS, color: "" },
};

// ---------------------------------------------------------------------------
// P1 — Stop the Spaceship (defensive, no-L, binary)
// Verified: Block anywhere in P1 zone on the MWSS row (cols 3–16, rows 11–12)
// stops the spaceship completely (P2 = 0).
// ---------------------------------------------------------------------------
const P1: PuzzleDefinition = {
  id: "stop-the-mwss",
  title: "Stop the Spaceship",
  objective: "Stop the spaceship before it reaches your goal zone.",
  intro:
    "Every cell lives or dies by its neighbours. Some patterns never change (the Block), some pulse in place (the Blinker), and some travel across the board — spaceships. When a spaceship runs into something, the collision changes both.",
  hint: "A stable pattern in its path stops it.",
  gridRows: PUZZLE_ROWS,
  gridCols: PUZZLE_COLS,
  playerSide: 1,

  // Mirrored MWSS in the opponent's zone, flying left toward P1's goal zone.
  initialPlacements: [
    { patternIndex: MWSS_INDEX, row: 12, col: 38, mirror: true },
  ],

  // Timeline:
  //   1. Watch the spaceship approach for 20 generations.
  //   2. Place one card from the hand to block its path.
  //   3. Simulate 80 more generations to see the result.
  //
  // MWSS reaches P1 zone around gen 50 — plenty of time after placement.
  timeline: [
    { kind: "simulate", generations: 20 },
    {
      kind: "place",
      pool: [BLOCK_INDEX, BLINKER_INDEX, GLIDER_UP_INDEX, GLIDER_DOWN_INDEX],
      maxCards: 1,
    },
    { kind: "simulate", generations: 80 },
  ],

  criteria: { maxOpponentScore: 0 },

  // Player may only place within their own zone (cols 3–16, all rows).
  placementRegion: { x: 3, y: 0, w: 14, h: PUZZLE_ROWS, color: "" },
};

// ---------------------------------------------------------------------------
// P2 — Limit the Damage (defensive, no-L, threshold)
// MWSS starts closer (col 18) so the crash happens around gen 36 instead of
// ~76, cutting 40 gens of uneventful approach. The debris constellation at
// the action point is identical to the original col-38 / 100-gen setup.
//
// Verified (col 18, 60+60 gens):
//   Without intervention: P2 = 211 (first score gen 45).
//   Best Block position (exhaustive search): (row 12, col 3) → P2 = 64.
//   22 positions in P1 zone achieve ≤ 100. Threshold 100 confirmed valid.
// ---------------------------------------------------------------------------
const P2: PuzzleDefinition = {
  id: "stop-scoring-spaceship",
  title: "Limit the Damage",
  objective: "The spaceship has already crashed. Limit the damage: the opponent may score at most 100.",
  intro:
    "A spaceship that hits the edge doesn't just disappear — it breaks into pieces, and those pieces can keep scoring for a long time. In a real match, they are often the biggest source of points.",
  hint: "The spaceship will crash into your wall and break into pieces that keep scoring. Go after the pieces, not the ship itself.",
  gridRows: PUZZLE_ROWS,
  gridCols: PUZZLE_COLS,
  playerSide: 1,

  initialPlacements: [
    { patternIndex: MWSS_INDEX, row: 12, col: 18, mirror: true },
  ],

  // Timeline:
  //   1. Watch the spaceship crash and start scoring (60 gens; crash ~gen 36).
  //   2. Place one card to disrupt the ongoing debris.
  //   3. Simulate 60 more generations.
  timeline: [
    { kind: "simulate", generations: 60 },
    {
      kind: "place",
      pool: [BLOCK_INDEX, BLINKER_INDEX, GLIDER_UP_INDEX, GLIDER_DOWN_INDEX],
      maxCards: 1,
    },
    { kind: "simulate", generations: 60 },
  ],

  criteria: { maxOpponentScore: 100 },

  placementRegion: { x: 3, y: 0, w: 14, h: PUZZLE_ROWS, color: "" },
};

// ---------------------------------------------------------------------------
// P3 — Send a Spaceship (offensive, no-L)
// Empty board. Player picks one card and tries to score at least 1 point.
//
// Verified results (100 gens, no-L config):
//   LWSS from any P1 position: P1 = 16 (moves right at c/2, reaches col 47).
//   GliderDown from P1 zone:   P1 = 0  (diagonal, falls off grid before col 47).
//   GliderUp from P1 zone:     P1 = 0  (diagonal, falls off grid before col 47).
//
// Note: in a 50×30 grid a diagonal glider needs 31+ grid-diagonal steps to reach
// the right goal zone, which exceeds the grid height before reaching col 47.
// The lesson — "direction counts" — still holds: only the straight-right LWSS
// actually reaches the goal zone.
// ---------------------------------------------------------------------------
const P3: PuzzleDefinition = {
  id: "send-a-spaceship",
  title: "Send a Spaceship",
  objective: "Score at least 1 point. You may place 1 card.",
  intro:
    "Now you attack. Your patterns face the opponent's side, and only cells that reach their score line count. A pattern that stays where it is never gets there.",
  hint: "Not every pattern moves. And not every moving pattern goes the right way.",
  gridRows: PUZZLE_ROWS,
  gridCols: PUZZLE_COLS,
  playerSide: 1,

  initialPlacements: [],

  timeline: [
    {
      kind: "place",
      pool: [LWSS_INDEX, GLIDER_DOWN_INDEX, GLIDER_UP_INDEX, BLINKER_INDEX],
      maxCards: 1,
    },
    { kind: "simulate", generations: 100 },
  ],

  criteria: { minOwnScore: 1 },

  placementRegion: { x: 3, y: 0, w: 14, h: PUZZLE_ROWS, color: "" },
};

// ---------------------------------------------------------------------------
// P4 — Launch the Fleet (offensive, no-L, multi-card)
// Empty board. Player places up to 3 cards and must score ≥ 25 points.
//
// Verified results (100 gens, no-L config):
//   1× LWSS: P1 = 16   → fails (< 25)
//   1× MWSS: P1 = 17   → fails (< 25)
//   2× LWSS (separated by ≥ 5 rows): P1 = 32 → passes
//   3× LWSS: P1 = 48   → passes comfortably
//   1× MWSS + 1× LWSS: P1 = 33 → passes
//   GliderDown/Up, Block, Blinker: P1 = 0 in all positions.
//
// Threshold 25 requires at least two spaceships. Single-spaceship runs (16–17)
// fall short; all-decoy runs (0) fail. Headroom: 3× LWSS = 48 (92% above threshold).
// ---------------------------------------------------------------------------
const P4: PuzzleDefinition = {
  id: "launch-the-fleet",
  title: "Launch the Fleet",
  objective: "Score at least 25 points. You may place up to 3 cards.",
  intro:
    "Several cards can work together. But ships flying too close to each other collide and destroy each other — give them room.",
  hint: "Multiple attacks add up — but only the right patterns actually move forward.",
  gridRows: PUZZLE_ROWS,
  gridCols: PUZZLE_COLS,
  playerSide: 1,

  initialPlacements: [],

  timeline: [
    {
      kind: "place",
      pool: [LWSS_INDEX, MWSS_INDEX, GLIDER_DOWN_INDEX, GLIDER_UP_INDEX, BLOCK_INDEX, BLINKER_INDEX],
      maxCards: 3,
    },
    { kind: "simulate", generations: 100 },
  ],

  criteria: { minOwnScore: 25 },

  placementRegion: { x: 3, y: 0, w: 14, h: PUZZLE_ROWS, color: "" },
};

// ---------------------------------------------------------------------------
// P5 — Stop the Glider (defensive, L-zones)
// A mirrored GliderDown (SW-moving) starts in P2 zone and heads for P1's
// bottom L-arm score zone. Without a Block in the right area it scores 5.
//
// Verified (L-zones, timeline: sim 20, place block, sim 80):
//   No block: P2 = 5 (first score at gen ~94 via bottom L arm row 27, col ~13).
//   Block at any of 23 positions in (rows 20–25, cols 13–16): P2 = 0.
//
// Solution area: place Block anywhere in roughly (rows 20–25, cols 13–16).
// The pool includes Blinker, GliderDown, GliderUp as decoys — none stop
// the incoming glider reliably.
// ---------------------------------------------------------------------------
const P5: PuzzleDefinition = {
  id: "stop-the-glider",
  title: "Stop the Glider",
  zoneConfig: "l-shapes" as const,
  objective: "A diagonal glider is approaching your goal zone. Stop it before it scores.",
  intro:
    "Gliders travel diagonally: one row up or down for every column forward. They cross the board half as fast as spaceships, but their path is harder to read.",
  hint: "A glider is fragile. A well-placed obstacle ends its trip.",
  gridRows: PUZZLE_ROWS,
  gridCols: PUZZLE_COLS,
  playerSide: 1,

  // Mirrored GliderDown in P2 zone, moves SW (left+down).
  initialPlacements: [
    { patternIndex: GLIDER_DOWN_INDEX, row: 5, col: 35, mirror: true },
  ],

  // Timeline:
  //   1. Watch the glider approach for 20 gens.
  //   2. Place one card in P1 zone to intercept.
  //   3. Simulate 80 more gens to see if it was stopped.
  timeline: [
    { kind: "simulate", generations: 20 },
    {
      kind: "place",
      pool: [BLOCK_INDEX, BLINKER_INDEX, GLIDER_DOWN_INDEX, GLIDER_UP_INDEX],
      maxCards: 1,
    },
    { kind: "simulate", generations: 80 },
  ],

  criteria: { maxOpponentScore: 0 },

  placementRegion: { x: 3, y: 0, w: 14, h: PUZZLE_ROWS, color: "" },
};

// ---------------------------------------------------------------------------
// P7 — Hit the L-Shape (offensive, L-zones, volume scoring)
// Empty board with L-shaped score zones. Player chooses one pattern.
// Id kept from its earlier title "Score Through the L" so best scores
// survive; it absorbed the former glider-only P6 (id "hit-the-l").
//
// Lesson: a wide spaceship sweeping along the L arm hits many score cells
// in sequence — volume beats precision. Deliberately unexplained (no hint):
// trying the glider first and then a ship is the discovery.
//
// Verified (L-zones, 100 gens, col 5):
//   MWSS rows 22/23/24: P1=70/73/89 — pass threshold 70.
//   All other MWSS rows: P1≤69 — fail.
//   LWSS best rows (1, 26): P1=49/45 — fail.
//   GliderUp: P1=8. Blinker: P1=0.
// Threshold 70: only MWSS aimed at the L arm (rows 22–24) passes.
// Standard mid-row MWSS (43) and all LWSS/GliderUp fail.
// Headroom: MWSS optimal (row 24) = 89, threshold 70 → 27% headroom.
// ---------------------------------------------------------------------------
const P7: PuzzleDefinition = {
  id: "score-through-the-l",
  title: "Hit the L-Shape",
  objective: "Score at least 70 points. You may place 1 card.",
  intro:
    "In a real match the score line isn't straight: at the top and bottom it bends inward into an L. Every cell that reaches it scores a point — the arms included.",
  gridRows: PUZZLE_ROWS,
  gridCols: PUZZLE_COLS,
  playerSide: 1,
  zoneConfig: "l-shapes",

  initialPlacements: [],

  timeline: [
    {
      kind: "place",
      pool: [GLIDER_UP_INDEX, MWSS_INDEX, LWSS_INDEX, BLINKER_INDEX],
      maxCards: 1,
    },
    { kind: "simulate", generations: 100 },
  ],

  criteria: { minOwnScore: 70 },

  placementRegion: { x: 3, y: 0, w: 14, h: PUZZLE_ROWS, color: "" },
};

// ---------------------------------------------------------------------------
// P8 — Clear the Path (offensive, no-L, 2-card, blinker obstacles)
// Grid: 60×36.
//
// Three Blinkers in P2 zone (col 44, rows 4/16/28) — equally spaced vertically.
// The blinkers are obstacles in enemy territory. Id kept from its earlier
// title "Chain Reaction" so best scores survive.
//
// Lesson: one ship sacrifices itself on a blinker to clear the lane for the
// other. The highest scores come from flying between the blinkers instead —
// deliberately left unexplained (Jonny): that's for the player to find.
//
// Verified (col 44, Zeilen 4/16/28, 160 gens):
//   Solo MWSS row 7:  P1=149 → fails (< 150).
//   Solo MWSS row 14: P1=31  → fails.
//   Solo LWSS row 6:  P1=92  → fails.
//   MWSS(7,5)+MWSS(19,5): P1=212 → passes ✅.
//   MWSS(7,5)+MWSS(26,5): P1=180 → passes ✅.
//   MWSS(19,5)+LWSS(6,5): P1=234 → passes ✅.
//   Blinker/GliderDown: P1=0 → fails.
// ---------------------------------------------------------------------------
const P8: PuzzleDefinition = {
  id: "chain-reaction",
  title: "Clear the Path",
  objective: "Score at least 150 points. You may place up to 2 cards.",
  intro:
    "Something is blocking your way. A ship that crashes isn't wasted if it clears the path for the next one.",
  hint: "Your first ship doesn't have to score.",
  gridRows: P8_ROWS,
  gridCols: P8_COLS,
  playerSide: 1,

  // Three Blinkers in P2 zone, evenly spread top/middle/bottom.
  initialPlacements: [
    { patternIndex: BLINKER_INDEX, row: 4,  col: 44 },
    { patternIndex: BLINKER_INDEX, row: 16, col: 44 },
    { patternIndex: BLINKER_INDEX, row: 28, col: 44 },
  ],

  // Timeline: place up to 2 cards, then simulate 160 gens.
  timeline: [
    {
      kind: "place",
      pool: [
        MWSS_INDEX, MWSS_INDEX, MWSS_INDEX,
        LWSS_INDEX, LWSS_INDEX,
        GLIDER_DOWN_INDEX,
        BLINKER_INDEX,
      ],
      maxCards: 2,
    },
    { kind: "simulate", generations: 160 },
  ],

  criteria: { minOwnScore: 150 },

  placementRegion: { x: 3, y: 0, w: 18, h: P8_ROWS, color: "" },
};

// ---------------------------------------------------------------------------
// Exported list — order defines selection screen order (easiest first).
// ---------------------------------------------------------------------------
// P6 was folded into P7; the numbering stays so the verify notes still match.
export const PUZZLES: PuzzleDefinition[] = [W1, W2, B1, P1, P2, P3, P4, P5, P7, P8];
