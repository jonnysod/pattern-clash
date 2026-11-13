// Tests for Game (state machine, buy/place logic, simulation, scoring).

import { describe, it, expect, beforeEach } from "vitest";
import {
  Game,
  firstStarterFromGameCode,
  randomFirstStarter,
} from "../src/game.js";
import { CONFIG, simGenerationsForPhase } from "../src/config.js";
import { PATTERNS } from "../src/patterns.js";
import {
  clearGrid,
  makeGame,
  TEST_ROWS,
  TEST_COLS,
  BLOCK_INDEX,
  BLINKER_INDEX,
  LWSS_INDEX,
} from "./_helpers.js";

const INITIAL_BUDGET =
  CONFIG.BUDGET_PER_PHASE + CONFIG.ADDITIONAL_INITIAL_BUDGET;

describe("Game — Buy Logic", () => {
  let game: Game;
  beforeEach(() => {
    game = makeGame();
  });

  it("starts both players with the initial budget", () => {
    expect(game.getBudget(1)).toBe(INITIAL_BUDGET);
    expect(game.getBudget(2)).toBe(INITIAL_BUDGET);
  });

  it("buyPattern reduces budget and increases inventory count", () => {
    const price = game.getPatternPrice(BLOCK_INDEX);
    const ok = game.buyPattern(1, BLOCK_INDEX);
    expect(ok).toBe(true);
    expect(game.getBudget(1)).toBe(INITIAL_BUDGET - price);
    expect(game.getCopyCount(1, BLOCK_INDEX)).toBe(1);
    expect(game.getSlotCount(1)).toBe(1);
  });

  it("buyPattern fails when budget is too low", () => {
    // Drain budget down to under the price of a Block (4 cells)
    game.budgetPlayer1 = 2;
    const ok = game.buyPattern(1, BLOCK_INDEX);
    expect(ok).toBe(false);
    expect(game.getCopyCount(1, BLOCK_INDEX)).toBe(0);
    expect(game.getBudget(1)).toBe(2);
  });

  it("canBuy returns false when MAX_SLOTS is reached", () => {
    // Fill up slots with the cheapest pattern (Blinker = 3 cells)
    game.budgetPlayer1 = 1000;
    for (let i = 0; i < CONFIG.MAX_SLOTS; i++) {
      // Cycle through a few patterns to avoid hitting copy limit
      const idx =
        i % 4 === 0
          ? BLINKER_INDEX
          : i % 4 === 1
            ? BLOCK_INDEX
            : i % 4 === 2
              ? 3
              : 4;
      game.buyPattern(1, idx);
    }
    expect(game.getSlotCount(1)).toBe(CONFIG.MAX_SLOTS);
    expect(game.canBuy(1, BLINKER_INDEX)).toBe(false);
  });

  it("canBuy returns false when MAX_COPIES_PER_TYPE is reached", () => {
    game.budgetPlayer1 = 1000;
    for (let i = 0; i < CONFIG.MAX_COPIES_PER_TYPE; i++) {
      expect(game.buyPattern(1, BLINKER_INDEX)).toBe(true);
    }
    expect(game.canBuy(1, BLINKER_INDEX)).toBe(false);
    expect(game.buyPattern(1, BLINKER_INDEX)).toBe(false);
  });

  it("sellPattern refunds budget and decrements count", () => {
    const price = game.getPatternPrice(BLOCK_INDEX);
    game.buyPattern(1, BLOCK_INDEX);
    game.buyPattern(1, BLOCK_INDEX);
    const budgetAfterBuys = game.getBudget(1);

    const ok = game.sellPattern(1, BLOCK_INDEX);
    expect(ok).toBe(true);
    expect(game.getBudget(1)).toBe(budgetAfterBuys + price);
    expect(game.getCopyCount(1, BLOCK_INDEX)).toBe(1);
  });

  it("sellPattern removes the inventory entry when count reaches 0", () => {
    game.buyPattern(1, BLOCK_INDEX);
    game.sellPattern(1, BLOCK_INDEX);
    expect(game.getInventory(1)).toEqual([]);
    expect(game.getCopyCount(1, BLOCK_INDEX)).toBe(0);
  });

  it("canSell is false without any purchased copy", () => {
    expect(game.canSell(1, BLOCK_INDEX)).toBe(false);
    expect(game.sellPattern(1, BLOCK_INDEX)).toBe(false);
  });

  it("applyBuyConfirm sets the flag and bothPlayersConfirmed reflects state", () => {
    expect(game.bothPlayersConfirmed()).toBe(false);
    game.applyBuyConfirm(1, 0, INITIAL_BUDGET);
    expect(game.isBuyConfirmed(1)).toBe(true);
    expect(game.bothPlayersConfirmed()).toBe(false);
    game.applyBuyConfirm(2, 0, INITIAL_BUDGET);
    expect(game.bothPlayersConfirmed()).toBe(true);
  });

  it("finalizeBuyPhase expands inventory to hand, clears inventory, and transitions to place phase", () => {
    game.buyPattern(1, BLOCK_INDEX);
    game.buyPattern(1, BLOCK_INDEX);
    game.buyPattern(1, BLINKER_INDEX);
    game.buyPattern(2, LWSS_INDEX);

    game.applyBuyConfirm(1, 3, game.getBudget(1));
    game.applyBuyConfirm(2, 1, game.getBudget(2));
    game.finalizeBuyPhase();

    expect(game.getHand(1)).toHaveLength(3);
    expect(game.getHand(2)).toHaveLength(1);
    expect(game.getInventory(1)).toEqual([]);
    expect(game.getInventory(2)).toEqual([]);
    expect(game.isBuyConfirmed(1)).toBe(false);
    expect(game.isBuyConfirmed(2)).toBe(false);
    expect(game.phase).toBe("tactical-place");

    // Each card must have a unique ID
    const ids = game.getHand(1).map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Real cards have real patternIndex (≥ 0), not placeholders
    for (const card of game.getHand(1)) {
      expect(card.patternIndex).toBeGreaterThanOrEqual(0);
    }
  });

  it("finalizeBuyPhase builds placeholder cards when inventory is empty (online: remote player)", () => {
    // Simulate the online case for player 2: this client has no
    // local inventory for P2, only the cardCount that arrived via sync.
    game.buyPattern(1, BLOCK_INDEX);
    game.applyBuyConfirm(1, 1, game.getBudget(1));
    game.applyBuyConfirm(2, 4, INITIAL_BUDGET - 30); // remote, no inventory
    game.finalizeBuyPhase();

    expect(game.getHand(1)).toHaveLength(1);
    expect(game.getHand(2)).toHaveLength(4);
    // Player 1's card is real
    expect(game.getHand(1)[0]!.patternIndex).toBe(BLOCK_INDEX);
    // Player 2's cards are placeholders
    for (const card of game.getHand(2)) {
      expect(card.patternIndex).toBe(-1);
    }
  });
});

describe("Game — Phase budget award", () => {
  let game: Game;
  beforeEach(() => {
    game = makeGame();
  });

  it("phase 1: no award on top of the initial budget", () => {
    game.awardPhaseBudget();
    expect(game.getBudget(1)).toBe(INITIAL_BUDGET);
    expect(game.getBudget(2)).toBe(INITIAL_BUDGET);
  });

  it("phase 2+: adds BUDGET_PER_PHASE to each player's leftover", () => {
    game.currentPhaseNumber = 2;
    game.budgetPlayer1 = 10;
    game.budgetPlayer2 = 3;
    game.awardPhaseBudget();
    expect(game.getBudget(1)).toBe(10 + CONFIG.BUDGET_PER_PHASE);
    expect(game.getBudget(2)).toBe(3 + CONFIG.BUDGET_PER_PHASE);
  });

  it("online: an opponent confirm that arrived early is not awarded twice", () => {
    // The opponent finished simulating first, bought and confirmed. Their
    // remainingBudget already includes this phase's award.
    game.currentPhaseNumber = 2;
    game.budgetPlayer1 = 10;
    game.applyBuyConfirm(2, 3, 40);
    game.awardPhaseBudget();
    expect(game.getBudget(2)).toBe(40);
    expect(game.getBudget(1)).toBe(10 + CONFIG.BUDGET_PER_PHASE);
  });
});

describe("Game — Place Logic", () => {
  let game: Game;
  beforeEach(() => {
    game = makeGame();
  });

  it("placePattern succeeds in the player's own zone", () => {
    const block = PATTERNS[BLOCK_INDEX]!;
    // P1 zone: cols [goalZoneLeftEnd, leftEnd) — well inside that range.
    const startCol = game.zones.goalZoneLeftEnd + 5;
    const ok = game.placePattern(20, startCol, block, 1);
    expect(ok).toBe(true);
    expect(game.grid[20]![startCol]).toBe(true);
    expect(game.grid[21]![startCol + 1]).toBe(true);
  });

  it("placePattern symmetrically succeeds for P2 in their own zone", () => {
    const block = PATTERNS[BLOCK_INDEX]!;
    const startCol = game.zones.rightStart + 5;
    const ok = game.placePattern(20, startCol, block, 2);
    expect(ok).toBe(true);
    expect(game.grid[20]![startCol]).toBe(true);
  });

  it("placePattern fails when placing in the opponent's zone", () => {
    const block = PATTERNS[BLOCK_INDEX]!;
    const startCol = game.zones.rightStart + 5; // P2's zone
    const ok = game.placePattern(20, startCol, block, 1); // P1 trying
    expect(ok).toBe(false);
    expect(game.grid[20]![startCol]).toBe(false);
  });

  it("placePattern fails when the pattern would extend out of the player's zone", () => {
    const block = PATTERNS[BLOCK_INDEX]!;
    // Block has cells [0,0],[0,1],[1,0],[1,1] → maxOffset=1.
    // Place such that rightCol == leftEnd (just outside P1 zone).
    const startCol = game.zones.leftEnd - 1;
    const ok = game.placePattern(20, startCol, block, 1);
    expect(ok).toBe(false);
  });

  it("removeCardById removes a card from the hand", () => {
    game.buyPattern(1, BLOCK_INDEX);
    game.finalizeBuyPhase();
    const card = game.getHand(1)[0]!;
    expect(game.removeCardById(1, card.id)).toBe(true);
    expect(game.getHand(1)).toHaveLength(0);
    expect(game.removeCardById(1, card.id)).toBe(false); // gone now
  });

  it("isPlacePhaseDone is true only when both hands are empty", () => {
    game.buyPattern(1, BLOCK_INDEX);
    game.buyPattern(2, BLOCK_INDEX);
    game.finalizeBuyPhase();
    expect(game.isPlacePhaseDone()).toBe(false);

    const c1 = game.getHand(1)[0]!;
    game.removeCardById(1, c1.id);
    expect(game.isPlacePhaseDone()).toBe(false);

    const c2 = game.getHand(2)[0]!;
    game.removeCardById(2, c2.id);
    expect(game.isPlacePhaseDone()).toBe(true);
  });

  it("getPhaseStarter alternates: P1 in odd phases, P2 in even phases", () => {
    game.currentPhaseNumber = 1;
    expect(game.getPhaseStarter()).toBe(1);
    game.currentPhaseNumber = 2;
    expect(game.getPhaseStarter()).toBe(2);
    game.currentPhaseNumber = 3;
    expect(game.getPhaseStarter()).toBe(1);
    game.currentPhaseNumber = 4;
    expect(game.getPhaseStarter()).toBe(2);
    game.currentPhaseNumber = 5;
    expect(game.getPhaseStarter()).toBe(1);
    game.currentPhaseNumber = 6;
    expect(game.getPhaseStarter()).toBe(2);
  });

  it("getPhaseStarter follows firstStarter, each player starts three phases", () => {
    game.firstStarter = 2;
    const starters = [1, 2, 3, 4, 5, 6].map((phase) => {
      game.currentPhaseNumber = phase;
      return game.getPhaseStarter();
    });
    expect(starters).toEqual([2, 1, 2, 1, 2, 1]);
  });

  it("reset() restores the default first starter", () => {
    game.firstStarter = 2;
    game.reset();
    expect(game.firstStarter).toBe(1);
  });

  it("randomFirstStarter maps the coin flip to both players", () => {
    expect(randomFirstStarter(() => 0.2)).toBe(1);
    expect(randomFirstStarter(() => 0.7)).toBe(2);
  });

  it("firstStarterFromGameCode is deterministic and reaches both players", () => {
    expect(firstStarterFromGameCode("ABCD")).toBe(firstStarterFromGameCode("ABCD"));
    // Neighbouring letters differ by one char code → opposite parity.
    expect(firstStarterFromGameCode("ABCD")).not.toBe(
      firstStarterFromGameCode("ABCE"),
    );
  });

  it("applyPlacement resolves a placeholder card's patternIndex", () => {
    // Build a hand with a placeholder for player 2 (online-style)
    game.buyPattern(1, BLOCK_INDEX);
    game.applyBuyConfirm(1, 1, game.getBudget(1));
    game.applyBuyConfirm(2, 1, INITIAL_BUDGET);
    game.finalizeBuyPhase();

    const placeholder = game.getHand(2)[0]!;
    expect(placeholder.patternIndex).toBe(-1);

    // Apply remote placement action — patternIndex arrives in the action.
    const startCol = game.zones.rightStart + 5;
    const ok = game.applyPlacement(
      2,
      placeholder.id,
      BLOCK_INDEX,
      20,
      startCol,
    );
    expect(ok).toBe(true);
    // Card removed from hand after successful placement
    expect(game.getHand(2)).toHaveLength(0);
    // Pattern was actually placed
    expect(game.grid[20]![startCol]).toBe(true);
  });

  it("applyPlacement rejects unknown cardId", () => {
    game.buyPattern(1, BLOCK_INDEX);
    game.applyBuyConfirm(1, 1, game.getBudget(1));
    game.applyBuyConfirm(2, 0, INITIAL_BUDGET);
    game.finalizeBuyPhase();
    const ok = game.applyPlacement(1, "nonexistent", BLOCK_INDEX, 20, 10);
    expect(ok).toBe(false);
  });

  it("applyPlacement rejects placement in opponent zone (does not consume card)", () => {
    game.buyPattern(1, BLOCK_INDEX);
    game.applyBuyConfirm(1, 1, game.getBudget(1));
    game.applyBuyConfirm(2, 0, INITIAL_BUDGET);
    game.finalizeBuyPhase();

    const card = game.getHand(1)[0]!;
    const opponentCol = game.zones.rightStart + 5;
    const ok = game.applyPlacement(1, card.id, BLOCK_INDEX, 20, opponentCol);
    expect(ok).toBe(false);
    // Card must still be in hand — failed placement doesn't consume it
    expect(game.getHand(1)).toHaveLength(1);
  });
});

describe("Game — Simulation & Scoring", () => {
  let game: Game;
  beforeEach(() => {
    game = makeGame();
  });

  it("a horizontal blinker oscillates back to horizontal after 2 generations", () => {
    // Place horizontal blinker at row 20, cols 10–12 (inside P1 zone, well clear of borders)
    game.grid[20]![10] = true;
    game.grid[20]![11] = true;
    game.grid[20]![12] = true;

    game.computeNextGeneration();
    // Now vertical: (19,11), (20,11), (21,11)
    expect(game.grid[19]![11]).toBe(true);
    expect(game.grid[20]![11]).toBe(true);
    expect(game.grid[21]![11]).toBe(true);
    expect(game.grid[20]![10]).toBe(false);
    expect(game.grid[20]![12]).toBe(false);

    game.computeNextGeneration();
    // Back to horizontal
    expect(game.grid[20]![10]).toBe(true);
    expect(game.grid[20]![11]).toBe(true);
    expect(game.grid[20]![12]).toBe(true);
  });

  it("a cell born in the right score zone awards P1 a point and emits a ScoreEvent", () => {
    // Place 3 cells one column left of the right score column so that
    // the cell at (50, scoreColumnRight) is born next generation.
    const sc = game.zones.scoreColumnRight;
    game.grid[49]![sc - 1] = true;
    game.grid[50]![sc - 1] = true;
    game.grid[51]![sc - 1] = true;

    const beforeScore = game.scorePlayer1;
    game.computeNextGeneration();

    // Cell is born in the score zone, but the point isn't credited
    // yet — it's pending in a bucket.
    expect(game.grid[50]![sc]).toBe(true);
    expect(game.scorePlayer1).toBe(beforeScore);
    expect(game.scoreEvents).toHaveLength(0);

    // Clear the grid so no further hits hit this region; bucket flushes
    // after SILENCE_LIMIT generations of quiet.
    clearGrid(game);
    for (let i = 0; i < CONFIG.SCORE_BUCKET_SILENCE_LIMIT; i++) {
      game.computeNextGeneration();
    }

    expect(game.scorePlayer1).toBe(beforeScore + CONFIG.SCORE_POINTS);
    expect(game.scoreEvents).toHaveLength(1);
    expect(game.scoreEvents[0]).toMatchObject({
      row: 50,
      col: sc,
      scorer: 1,
      points: CONFIG.SCORE_POINTS,
    });
  });

  it("a cell born in the left score zone awards P2 a point", () => {
    const sc = game.zones.scoreColumnLeft;
    game.grid[49]![sc + 1] = true;
    game.grid[50]![sc + 1] = true;
    game.grid[51]![sc + 1] = true;

    game.computeNextGeneration();
    expect(game.grid[50]![sc]).toBe(true);
    // Score not yet credited — flush after silence
    expect(game.scorePlayer2).toBe(0);

    clearGrid(game);
    for (let i = 0; i < CONFIG.SCORE_BUCKET_SILENCE_LIMIT; i++) {
      game.computeNextGeneration();
    }
    expect(game.scorePlayer2).toBe(CONFIG.SCORE_POINTS);
    expect(game.scoreEvents[0]?.scorer).toBe(2);
  });

  it("isSimulationComplete is true after exactly simGenerations ticks", () => {
    expect(game.isSimulationComplete()).toBe(false);
    for (let i = 0; i < game.simGenerations; i++) {
      game.computeNextGeneration();
    }
    expect(game.currentGeneration).toBe(game.simGenerations);
    expect(game.isSimulationComplete()).toBe(true);
  });

  it("scoreEvents is reset at the start of each generation", () => {
    // Prime a bucket flush so scoreEvents has something in it.
    const sc = game.zones.scoreColumnRight;
    game.grid[49]![sc - 1] = true;
    game.grid[50]![sc - 1] = true;
    game.grid[51]![sc - 1] = true;
    game.computeNextGeneration();
    clearGrid(game);
    for (let i = 0; i < CONFIG.SCORE_BUCKET_SILENCE_LIMIT; i++) {
      game.computeNextGeneration();
    }
    expect(game.scoreEvents.length).toBeGreaterThan(0);

    // Next gen with empty grid: no births anywhere, scoreEvents resets.
    game.computeNextGeneration();
    expect(game.scoreEvents).toEqual([]);
  });

  it("score is not credited on the hit-tick — only on flush", () => {
    const sc = game.zones.scoreColumnRight;
    game.grid[49]![sc - 1] = true;
    game.grid[50]![sc - 1] = true;
    game.grid[51]![sc - 1] = true;

    game.computeNextGeneration();
    // Hit landed but bucket still pending: score unchanged, no event.
    expect(game.scorePlayer1).toBe(0);
    expect(game.scoreEvents).toEqual([]);
  });

  it("multiple hits in the same region aggregate into one ScoreEvent on flush", () => {
    const sc = game.zones.scoreColumnRight;
    // Tick A: score (50, sc) via vertical blinker on sc-1
    game.grid[49]![sc - 1] = true;
    game.grid[50]![sc - 1] = true;
    game.grid[51]![sc - 1] = true;
    game.computeNextGeneration();
    // Tick B: re-prime same region with another blinker setup so a
    // second hit lands within the same regionKey.
    clearGrid(game);
    game.grid[52]![sc - 1] = true;
    game.grid[53]![sc - 1] = true;
    game.grid[54]![sc - 1] = true;
    game.computeNextGeneration();

    // Now go silent for SILENCE_LIMIT generations to trigger flush.
    clearGrid(game);
    for (let i = 0; i < CONFIG.SCORE_BUCKET_SILENCE_LIMIT; i++) {
      game.computeNextGeneration();
    }

    // Both hits aggregated into one event with combined points.
    expect(game.scorePlayer1).toBe(2 * CONFIG.SCORE_POINTS);
    expect(game.scoreEvents).toHaveLength(1);
    expect(game.scoreEvents[0]?.points).toBe(2 * CONFIG.SCORE_POINTS);
  });

  it("hits in different regions go to separate buckets and emit separate events", () => {
    const sc = game.zones.scoreColumnRight;
    // Two hits far apart vertically — well beyond SCORE_BUCKET_REGION_SIZE.
    // Region 1: around row 10
    game.grid[9]![sc - 1] = true;
    game.grid[10]![sc - 1] = true;
    game.grid[11]![sc - 1] = true;
    // Region 2: around row 50
    game.grid[49]![sc - 1] = true;
    game.grid[50]![sc - 1] = true;
    game.grid[51]![sc - 1] = true;

    game.computeNextGeneration();
    clearGrid(game);
    for (let i = 0; i < CONFIG.SCORE_BUCKET_SILENCE_LIMIT; i++) {
      game.computeNextGeneration();
    }

    // Two separate events, one per region.
    expect(game.scoreEvents).toHaveLength(2);
    expect(game.scorePlayer1).toBe(2 * CONFIG.SCORE_POINTS);
  });

  it("a continuously-fed bucket force-flushes once it reaches AGE_LIMIT", () => {
    const sc = game.zones.scoreColumnRight;
    // Vertical blinker keeps oscillating — every other tick births a
    // cell at (50, sc), so the bucket gets re-hit before silence ever
    // hits SILENCE_LIMIT. Only the age cap can flush this stream.
    game.grid[49]![sc - 1] = true;
    game.grid[50]![sc - 1] = true;
    game.grid[51]![sc - 1] = true;

    // Run up to the age limit. Score must have flushed at least once.
    for (let i = 0; i < CONFIG.SCORE_BUCKET_AGE_LIMIT; i++) {
      game.computeNextGeneration();
    }
    expect(game.scorePlayer1).toBeGreaterThan(0);
  });

  it("simulation end force-flushes any pending bucket", () => {
    // Set up a pending bucket just before the last tick, then run the
    // last tick with a quiet grid. The bucket would normally still be
    // pending (silence < SILENCE_LIMIT), but end-of-sim flushes it.
    const sc = game.zones.scoreColumnRight;
    game.grid[49]![sc - 1] = true;
    game.grid[50]![sc - 1] = true;
    game.grid[51]![sc - 1] = true;
    game.computeNextGeneration(); // bucket created, score still 0
    expect(game.scorePlayer1).toBe(0);

    clearGrid(game);
    // Jump currentGeneration to one tick before the end.
    game.currentGeneration = game.simGenerations - 1;
    game.computeNextGeneration();

    expect(game.isSimulationComplete()).toBe(true);
    expect(game.scorePlayer1).toBe(CONFIG.SCORE_POINTS);
    expect(game.scoreEvents).toHaveLength(1);
  });
});

describe("Game — End Conditions & Phase Flow", () => {
  let game: Game;
  beforeEach(() => {
    game = makeGame();
  });

  it("getWinner: higher score wins", () => {
    game.scorePlayer1 = 5;
    game.scorePlayer2 = 3;
    const r = game.getWinner();
    expect(r.winner).toBe(1);
    expect(r.player1Score).toBe(5);
    expect(r.player2Score).toBe(3);

    game.scorePlayer1 = 1;
    game.scorePlayer2 = 9;
    expect(game.getWinner().winner).toBe(2);
  });

  it("getWinner: equal scores produce a draw (winner = null)", () => {
    game.scorePlayer1 = 4;
    game.scorePlayer2 = 4;
    expect(game.getWinner().winner).toBe(null);
  });

  it("getWinner: a surrendered player loses, regardless of score", () => {
    game.scorePlayer1 = 100;
    game.scorePlayer2 = 0;
    game.applySurrender(1);
    expect(game.phase).toBe("ended");
    expect(game.getWinner().winner).toBe(2);
  });

  it("advanceAfterSimulation in a non-final phase increments and returns to buy phase", () => {
    game.currentPhaseNumber = 2;
    game.setPhase("tactical-place");
    game.setPhase("simulation");
    game.currentGeneration = 150;

    game.advanceAfterSimulation();
    expect(game.currentPhaseNumber).toBe(3);
    expect(game.currentGeneration).toBe(0);
    expect(game.phase).toBe("tactical-buy");
  });

  it("advanceAfterSimulation in the final phase ends the game", () => {
    game.currentPhaseNumber = game.totalPhases;
    game.setPhase("tactical-place");
    game.setPhase("simulation");

    game.advanceAfterSimulation();
    expect(game.phase).toBe("ended");
    expect(game.currentPhaseNumber).toBe(game.totalPhases);
  });
});

describe("Game — Simulation length ramp", () => {
  let game: Game;
  beforeEach(() => {
    game = makeGame();
  });

  it("simGenerationsForPhase ramps linearly from phase 1", () => {
    expect(simGenerationsForPhase(1)).toBe(CONFIG.SIM_GENERATIONS_PHASE_1);
    expect(simGenerationsForPhase(2)).toBe(
      CONFIG.SIM_GENERATIONS_PHASE_1 + CONFIG.SIM_GENERATIONS_PHASE_STEP,
    );
    expect(simGenerationsForPhase(CONFIG.PHASE_COUNT)).toBe(
      CONFIG.SIM_GENERATIONS_PHASE_1 +
        (CONFIG.PHASE_COUNT - 1) * CONFIG.SIM_GENERATIONS_PHASE_STEP,
    );
  });

  it("a new game starts at the phase-1 length", () => {
    expect(game.simGenerations).toBe(simGenerationsForPhase(1));
  });

  it("advanceAfterSimulation raises simGenerations to the new phase's length", () => {
    game.setPhase("tactical-place");
    game.setPhase("simulation");
    game.advanceAfterSimulation();

    expect(game.currentPhaseNumber).toBe(2);
    expect(game.simGenerations).toBe(simGenerationsForPhase(2));
  });

  it("simGenerations tracks the phase across a full game", () => {
    for (let phase = 1; phase < CONFIG.PHASE_COUNT; phase++) {
      expect(game.simGenerations).toBe(simGenerationsForPhase(phase));
      game.setPhase("tactical-place");
      game.setPhase("simulation");
      game.advanceAfterSimulation();
    }
    expect(game.currentPhaseNumber).toBe(CONFIG.PHASE_COUNT);
    expect(game.simGenerations).toBe(
      simGenerationsForPhase(CONFIG.PHASE_COUNT),
    );
  });

  it("isSimulationComplete honours the ramped length, not the phase-1 one", () => {
    game.setPhase("tactical-place");
    game.setPhase("simulation");
    game.advanceAfterSimulation();
    game.setPhase("tactical-place");
    game.setPhase("simulation");

    for (let i = 0; i < simGenerationsForPhase(1); i++) {
      game.computeNextGeneration();
    }
    // Phase 1's length is reached but phase 2 runs longer — not done yet.
    expect(game.isSimulationComplete()).toBe(false);

    const remaining = simGenerationsForPhase(2) - simGenerationsForPhase(1);
    for (let i = 0; i < remaining; i++) {
      game.computeNextGeneration();
    }
    expect(game.isSimulationComplete()).toBe(true);
  });

  it("reset returns simGenerations to the phase-1 length", () => {
    game.setPhase("tactical-place");
    game.setPhase("simulation");
    game.advanceAfterSimulation();
    expect(game.simGenerations).toBe(simGenerationsForPhase(2));

    game.reset();
    expect(game.currentPhaseNumber).toBe(1);
    expect(game.simGenerations).toBe(simGenerationsForPhase(1));
  });
});
