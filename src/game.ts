// Game state, phase management, buy/place logic.
// Conway simulation, grid operations, and score-bucket aggregation are
// delegated to Engine (src/engine.ts).

import type {
  Pattern,
  Player,
  GamePhase,
  ScoreEvent,
  BuyInventoryEntry,
  Card,
} from "./types.js";
import { Zones } from "./zones.js";
import { PATTERNS } from "./patterns.js";
import { CONFIG, simGenerationsForPhase } from "./config.js";
import { getPatternForPlayer } from "./patternUtils.js";
import { Engine } from "./engine.js";

// Valid phase transitions
const VALID_TRANSITIONS: Record<GamePhase, GamePhase[]> = {
  "tactical-buy": ["tactical-place", "ended"],
  "tactical-place": ["simulation", "ended"],
  simulation: ["tactical-buy", "ended"],
  ended: ["tactical-buy"], // restart
};

export class Game {
  readonly rows: number;
  readonly cols: number;
  readonly zones: Zones;

  private engine: Engine;

  // Phase state
  private _phase: GamePhase = "tactical-buy";
  currentPhaseNumber: number = 1;
  readonly totalPhases: number = CONFIG.PHASE_COUNT;

  // Score (win metric, decoupled from budget)
  scorePlayer1: number = 0;
  scorePlayer2: number = 0;

  // Budget (spending resource, accumulates across phases)
  budgetPlayer1: number =
    CONFIG.BUDGET_PER_PHASE + CONFIG.ADDITIONAL_INITIAL_BUDGET;
  budgetPlayer2: number =
    CONFIG.BUDGET_PER_PHASE + CONFIG.ADDITIONAL_INITIAL_BUDGET;

  // Buy inventory — reset at start of each buy phase
  inventoryPlayer1: BuyInventoryEntry[] = [];
  inventoryPlayer2: BuyInventoryEntry[] = [];

  // Buy-phase confirmation state
  buyConfirmedPlayer1: boolean = false;
  buyConfirmedPlayer2: boolean = false;

  // Card-count of each player's hand at confirm time. Set by
  // applyBuyConfirm. Used at finalizeBuyPhase to size the placeholder
  // hand for a remote player whose inventory we never saw (online).
  expectedHandSizePlayer1: number = 0;
  expectedHandSizePlayer2: number = 0;

  // Hand (for place phase — populated at finalizeBuyPhase)
  handPlayer1: Card[] = [];
  handPlayer2: Card[] = [];

  // Surrender tracking
  surrenderedPlayer: Player | null = null;

  // Internal counter for unique card IDs
  private _nextCardId: number = 1;

  constructor(rows: number, cols: number) {
    this.rows = rows;
    this.cols = cols;
    this.zones = new Zones(cols, rows);
    this.engine = new Engine(rows, cols, this.zones, simGenerationsForPhase(1));
  }

  // Sync the engine's simulation length to the current phase. Called on
  // construction-equivalent paths (reset) and at every phase advance, so
  // simGenerations always matches currentPhaseNumber.
  private applyPhaseGenerations(): void {
    this.engine.simGenerations = simGenerationsForPhase(
      this.currentPhaseNumber,
    );
  }

  //#region Engine delegation
  // grid is owned by the engine. Exposed as a getter so existing callers
  // (ui.ts, tests, rendering) keep working without changes. Direct cell
  // writes (e.g. game.grid[r][c] = true) still work because the getter
  // returns the live array reference — mutation, not reassignment.
  get grid(): boolean[][] {
    return this.engine.grid;
  }

  // currentGeneration is owned by the engine. The setter lets tests and
  // advanceAfterSimulation() assign to it directly.
  get currentGeneration(): number {
    return this.engine.currentGeneration;
  }
  set currentGeneration(v: number) {
    this.engine.currentGeneration = v;
  }

  get simGenerations(): number {
    return this.engine.simGenerations;
  }

  // scoreEvents are produced by the engine each tick. Getter returns the
  // live reference — callers read it after computeNextGeneration().
  get scoreEvents(): ScoreEvent[] {
    return this.engine.scoreEvents;
  }
  //#endregion

  //#region Phase State Machine
  get phase(): GamePhase {
    return this._phase;
  }

  setPhase(newPhase: GamePhase): void {
    const allowed = VALID_TRANSITIONS[this._phase];
    if (!allowed?.includes(newPhase)) {
      console.warn(
        `Invalid phase transition: ${this._phase} → ${newPhase}. Allowed: ${allowed?.join(", ")}`,
      );
      return;
    }
    this._phase = newPhase;
  }

  get isBuyPhase(): boolean {
    return this._phase === "tactical-buy";
  }
  get isPlacePhase(): boolean {
    return this._phase === "tactical-place";
  }
  get isSimulation(): boolean {
    return this._phase === "simulation";
  }
  get isEnded(): boolean {
    return this._phase === "ended";
  }

  // Who places first in phase 1. The starter then alternates every phase,
  // so over 6 phases each player starts exactly three times either way.
  // Set by main.ts right after reset(): random locally, derived from the
  // lobby code online (see firstStarterFromGameCode).
  firstStarter: Player = 1;

  getPhaseStarter(): Player {
    const other: Player = this.firstStarter === 1 ? 2 : 1;
    return this.currentPhaseNumber % 2 === 1 ? this.firstStarter : other;
  }
  //#endregion

  //#region Reset
  reset(): void {
    this.engine.reset();
    this._phase = "tactical-buy";
    this.currentPhaseNumber = 1;
    this.applyPhaseGenerations();
    this.scorePlayer1 = 0;
    this.scorePlayer2 = 0;
    this.budgetPlayer1 =
      CONFIG.BUDGET_PER_PHASE + CONFIG.ADDITIONAL_INITIAL_BUDGET;
    this.budgetPlayer2 =
      CONFIG.BUDGET_PER_PHASE + CONFIG.ADDITIONAL_INITIAL_BUDGET;
    this.inventoryPlayer1 = [];
    this.inventoryPlayer2 = [];
    this.buyConfirmedPlayer1 = false;
    this.buyConfirmedPlayer2 = false;
    this.expectedHandSizePlayer1 = 0;
    this.expectedHandSizePlayer2 = 0;
    this.handPlayer1 = [];
    this.handPlayer2 = [];
    this.surrenderedPlayer = null;
    this._nextCardId = 1;
    this.firstStarter = 1;
  }
  //#endregion

  //#region Simulation
  computeNextGeneration(): void {
    const events = this.engine.computeNextGeneration();
    this.creditEvents(events);
  }

  isSimulationComplete(): boolean {
    return this.engine.isSimulationComplete();
  }

  detectStablePeriod(): 0 | 1 | 2 {
    return this.engine.detectStablePeriod();
  }

  // Score-free Conway step for the post-game freerun sandbox.
  // No hit-detection, no buckets, no ScoreEvents — score stays frozen.
  stepOnly(): void {
    this.engine.stepOnly();
  }

  // Skip forward to a target generation once the engine has detected a
  // stable period, crediting every score event collected along the way
  // (parity-tick flushes plus the trailing force-flush) to the player
  // scores. Drives the engine's consolidated skip path.
  skipToGeneration(target: number, period: 1 | 2): ScoreEvent[] {
    const events = this.engine.skipToGeneration(target, period);
    this.creditEvents(events);
    return events;
  }

  private creditEvents(events: ScoreEvent[]): void {
    for (const e of events) {
      if (e.scorer === 1) {
        this.scorePlayer1 += e.points;
      } else {
        this.scorePlayer2 += e.points;
      }
    }
  }

  // Fast grid hash (kept for sync debugging).
  gridHash(): number {
    return this.engine.gridHash();
  }
  //#endregion

  //#region Pattern Placement
  placePattern(
    startRow: number,
    startCol: number,
    pattern: Pattern,
    player: Player,
  ): boolean {
    if (!this.zones.isValidPatternPlacement(pattern, startRow, startCol, player)) {
      return false;
    }
    this.engine.stampCells(startRow, startCol, pattern.cells);
    return true;
  }
  //#endregion

  //#region Buy Phase: Queries
  getBudget(player: Player): number {
    return player === 1 ? this.budgetPlayer1 : this.budgetPlayer2;
  }

  getInventory(player: Player): BuyInventoryEntry[] {
    return player === 1 ? this.inventoryPlayer1 : this.inventoryPlayer2;
  }

  getSlotCount(player: Player): number {
    return this.getInventory(player).reduce((sum, e) => sum + e.count, 0);
  }

  getCopyCount(player: Player, patternIndex: number): number {
    const entry = this.getInventory(player).find(
      (e) => e.patternIndex === patternIndex,
    );
    return entry?.count ?? 0;
  }

  getPatternPrice(patternIndex: number): number {
    const p = PATTERNS[patternIndex];
    return p ? p.cells.length : 0;
  }

  canBuy(player: Player, patternIndex: number): boolean {
    const price = this.getPatternPrice(patternIndex);
    if (price <= 0) return false;
    if (this.getBudget(player) < price) return false;
    if (this.getSlotCount(player) >= CONFIG.MAX_SLOTS) return false;
    if (this.getCopyCount(player, patternIndex) >= CONFIG.MAX_COPIES_PER_TYPE) {
      return false;
    }
    return true;
  }

  canSell(player: Player, patternIndex: number): boolean {
    return this.getCopyCount(player, patternIndex) > 0;
  }
  //#endregion

  //#region Buy Phase: Mutations
  buyPattern(player: Player, patternIndex: number): boolean {
    if (!this.canBuy(player, patternIndex)) return false;

    const price = this.getPatternPrice(patternIndex);
    const inv = this.getInventory(player);
    const existing = inv.find((e) => e.patternIndex === patternIndex);
    if (existing) {
      existing.count++;
    } else {
      inv.push({ patternIndex, count: 1 });
    }

    if (player === 1) {
      this.budgetPlayer1 -= price;
    } else {
      this.budgetPlayer2 -= price;
    }

    return true;
  }

  sellPattern(player: Player, patternIndex: number): boolean {
    if (!this.canSell(player, patternIndex)) return false;

    const price = this.getPatternPrice(patternIndex);
    const inv = this.getInventory(player);
    const existing = inv.find((e) => e.patternIndex === patternIndex);
    if (!existing) return false;

    existing.count--;
    if (existing.count <= 0) {
      const idx = inv.indexOf(existing);
      inv.splice(idx, 1);
    }

    if (player === 1) {
      this.budgetPlayer1 += price;
    } else {
      this.budgetPlayer2 += price;
    }

    return true;
  }
  //#endregion

  //#region Buy Phase: Budget Award
  // Called once when a buy phase opens. Phase 1's budget is set by reset();
  // phases 2+ add BUDGET_PER_PHASE to whatever was saved.
  //
  // A player whose buyConfirm already arrived is skipped: online, a faster
  // opponent can finish simulating, buy and confirm while this client is
  // still simulating, and that confirm carries their *final* budget
  // (remainingBudget), award already included. Adding it again showed
  // their budget 25 too high until their next confirm.
  awardPhaseBudget(): void {
    if (this.currentPhaseNumber <= 1) return;
    if (!this.buyConfirmedPlayer1) this.budgetPlayer1 += CONFIG.BUDGET_PER_PHASE;
    if (!this.buyConfirmedPlayer2) this.budgetPlayer2 += CONFIG.BUDGET_PER_PHASE;
  }
  //#endregion

  //#region Buy Phase: Confirmation
  isBuyConfirmed(player: Player): boolean {
    return player === 1 ? this.buyConfirmedPlayer1 : this.buyConfirmedPlayer2;
  }

  // Apply a buyConfirm action. Sets the confirmed flag, stores the
  // declared cardCount, and updates the player's budget to the declared
  // remainder. Idempotent: a second call for the same player is a no-op
  // (protects against accidental double-apply).
  //
  // Note: this client may or may not have the player's full inventory.
  // - In hotseat, both players' inventories are local (set via buyPattern),
  //   so remainingBudget equals the already-correct local budget (no-op).
  // - In online, only the local player's inventory is present; the remote
  //   player's inventory stays empty here, and finalizeBuyPhase uses
  //   cardCount instead to build placeholder cards. remainingBudget is
  //   how the remote opponent's budget gets updated to reflect their spend.
  applyBuyConfirm(
    player: Player,
    cardCount: number,
    remainingBudget: number,
  ): void {
    if (this.isBuyConfirmed(player)) return;
    if (player === 1) {
      this.buyConfirmedPlayer1 = true;
      this.expectedHandSizePlayer1 = cardCount;
      this.budgetPlayer1 = remainingBudget;
    } else {
      this.buyConfirmedPlayer2 = true;
      this.expectedHandSizePlayer2 = cardCount;
      this.budgetPlayer2 = remainingBudget;
    }
  }

  bothPlayersConfirmed(): boolean {
    return this.buyConfirmedPlayer1 && this.buyConfirmedPlayer2;
  }

  // Expand both players' inventories into hand cards and transition to
  // place phase. Called by the UI once bothPlayersConfirmed() is true.
  //
  // Card-ID assignment is hardcoded P1 → P2. This is independent of
  // getPhaseStarter(): even if the starter ever becomes configurable
  // (random/manual/loser-starts), card IDs are always assigned in
  // P1→P2 order so they match across clients deterministically.
  finalizeBuyPhase(): void {
    this.handPlayer1 = this.buildHand(
      this.inventoryPlayer1,
      this.expectedHandSizePlayer1,
    );
    this.handPlayer2 = this.buildHand(
      this.inventoryPlayer2,
      this.expectedHandSizePlayer2,
    );
    this.inventoryPlayer1 = [];
    this.inventoryPlayer2 = [];
    this.buyConfirmedPlayer1 = false;
    this.buyConfirmedPlayer2 = false;
    this.expectedHandSizePlayer1 = 0;
    this.expectedHandSizePlayer2 = 0;
    this.setPhase("tactical-place");
  }

  // If the inventory has entries, expand it to real cards (local player
  // or hotseat). Otherwise, build placeholder cards from cardCount
  // (online: this is the remote player whose inventory we never saw).
  // Either way, IDs come from the same _nextCardId counter, so they
  // match across clients.
  private buildHand(inventory: BuyInventoryEntry[], cardCount: number): Card[] {
    if (inventory.length > 0) {
      return this.expandInventoryToHand(inventory);
    }
    const placeholders: Card[] = [];
    for (let i = 0; i < cardCount; i++) {
      placeholders.push({
        id: `c${this._nextCardId++}`,
        patternIndex: -1, // resolved when its placement action arrives
      });
    }
    return placeholders;
  }

  private expandInventoryToHand(inventory: BuyInventoryEntry[]): Card[] {
    const cards: Card[] = [];
    for (const entry of inventory) {
      for (let i = 0; i < entry.count; i++) {
        cards.push({
          id: `c${this._nextCardId++}`,
          patternIndex: entry.patternIndex,
        });
      }
    }
    return cards;
  }
  //#endregion

  //#region Place Phase
  getHand(player: Player): Card[] {
    return player === 1 ? this.handPlayer1 : this.handPlayer2;
  }

  getCardById(player: Player, cardId: string): Card | null {
    return this.getHand(player).find((c) => c.id === cardId) ?? null;
  }

  removeCardById(player: Player, cardId: string): boolean {
    const hand = this.getHand(player);
    const idx = hand.findIndex((c) => c.id === cardId);
    if (idx < 0) return false;
    hand.splice(idx, 1);
    return true;
  }

  // Apply a placement action atomically: resolve the card's
  // patternIndex if it was a placeholder, mirror the pattern for the
  // player, place it on the grid, and remove the card from the hand.
  //
  // `col` is the placement column (already adjusted for player 2 by
  // the caller via getPlacementCol). `patternIndex` is the action's
  // patternIndex; for the local player's own cards it equals the
  // card's patternIndex, and for an unresolved placeholder it sets it.
  applyPlacement(
    player: Player,
    cardId: string,
    patternIndex: number,
    row: number,
    col: number,
  ): boolean {
    const card = this.getCardById(player, cardId);
    if (!card) return false;

    const basePattern = PATTERNS[patternIndex];
    if (!basePattern) return false;

    const pattern = getPatternForPlayer(basePattern, player);
    if (!this.placePattern(row, col, pattern, player)) {
      return false;
    }
    // Resolve placeholder if needed (no-op for already-resolved cards).
    card.patternIndex = patternIndex;
    this.removeCardById(player, cardId);
    return true;
  }

  isPlacePhaseDone(): boolean {
    return this.handPlayer1.length === 0 && this.handPlayer2.length === 0;
  }

  // Called by the UI after the final simulation tick of a phase.
  // Advances currentPhaseNumber or ends the game.
  advanceAfterSimulation(): void {
    if (this.currentPhaseNumber >= this.totalPhases) {
      this._phase = "ended";
      return;
    }
    this.currentPhaseNumber++;
    this.currentGeneration = 0;
    this.applyPhaseGenerations();
    this.setPhase("tactical-buy");
  }
  //#endregion

  //#region End Conditions
  applySurrender(player: Player): void {
    if (this.surrenderedPlayer !== null) return; // idempotent
    this.surrenderedPlayer = player;
    this._phase = "ended";
  }

  getWinner(): {
    winner: Player | null; // null = draw
    player1Score: number;
    player2Score: number;
  } {
    if (this.surrenderedPlayer === 1) {
      return {
        winner: 2,
        player1Score: this.scorePlayer1,
        player2Score: this.scorePlayer2,
      };
    }
    if (this.surrenderedPlayer === 2) {
      return {
        winner: 1,
        player1Score: this.scorePlayer1,
        player2Score: this.scorePlayer2,
      };
    }

    const diff = this.scorePlayer1 - this.scorePlayer2;
    return {
      winner: diff > 0 ? 1 : diff < 0 ? 2 : null, // null = draw
      player1Score: this.scorePlayer1,
      player2Score: this.scorePlayer2,
    };
  }
  //#endregion
}

// Local games: a coin flip per game.
export function randomFirstStarter(rng: () => number = Math.random): Player {
  return rng() < 0.5 ? 1 : 2;
}

// Online both clients must agree on the starter without a protocol change:
// the lobby code is random and known to both, so its parity is the coin flip.
export function firstStarterFromGameCode(code: string): Player {
  let sum = 0;
  for (let i = 0; i < code.length; i++) sum += code.charCodeAt(i);
  return sum % 2 === 0 ? 1 : 2;
}
