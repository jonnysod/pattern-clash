// Pattern Clash — Main entry point.
//
// Lobby flow:
//   - Local Game: starts a hotseat game with LocalSyncManager
//   - Online Game: Create or Join via Firebase
//       - Create: generates lobby code, waits for opponent
//       - Join: prompts for code, claims player 2 slot
//     Once both players are connected, the actual online game starts
//     in Checkpoint 3. For now, we just confirm the connection.

import {
  Game,
  firstStarterFromGameCode,
  randomFirstStarter,
} from "./game.js";
import { Renderer } from "./rendering.js";
import { UIController } from "./ui.js";
import { BotController } from "./botController.js";
import { createBotPolicy } from "./botDifficulty.js";
import { BUY_PROFILES } from "./botBuy.js";
import type { BuyProfile } from "./botBuy.js";
import type { BotDifficultyLevel } from "./botDifficulty.js";
import { LocalSyncManager, OnlineSyncManager } from "./syncManager.js";
import { FirebaseTransport } from "./firebaseTransport.js";
import { createDOMRefs } from "./domRefs.js";
import { CONFIG } from "./config.js";
import { logInfo } from "./logger.js";
import { PuzzleRunner } from "./puzzleRunner.js";
import type { PuzzleDOMRefs } from "./puzzleRunner.js";
import { PUZZLES, hasGoal } from "./puzzles.js";
import { RULES } from "./rules.js";
import type { PuzzleDefinition } from "./types.js";
import { getBestScore, isSolved } from "./puzzleHighscores.js";
import {
  HighscoresView,
  fillPuzzleHighscore,
  recordHighscore,
} from "./highscoresUi.js";
import {
  LEADERBOARD_BOARDS,
  botBoardId,
  puzzleBoard,
  puzzleBoardScore,
} from "./leaderboardBoards.js";

//#region Initialization
const dom = createDOMRefs();

const COLS = CONFIG.CANVAS_WIDTH / CONFIG.CELL_SIZE;
const ROWS = CONFIG.CANVAS_HEIGHT / CONFIG.CELL_SIZE;

const game = new Game(ROWS, COLS);
const renderer = new Renderer(dom.gameCanvas, CONFIG.CELL_SIZE, game);

let uiController: UIController | null = null;
let transport: FirebaseTransport | null = null;

// Re-enable the online button (was disabled before Checkpoint 2).
dom.onlineGameBtn.disabled = false;
dom.onlineGameBtn.style.cursor = "pointer";
dom.onlineGameBtn.style.opacity = "1";
dom.onlineGameBtn.textContent = "Online Game";

renderer.drawGrid();
//#endregion

//#region Game Lifecycle
function startLocalGame(): void {
  dom.startOverlay.style.display = "none";
  game.reset();
  game.firstStarter = randomFirstStarter();
  renderer.drawGrid();

  const syncManager = new LocalSyncManager();
  uiController = new UIController(
    game,
    dom,
    renderer,
    syncManager,
    "both", // hotseat
    CONFIG.CELL_SIZE,
  );
  uiController.onRestartRequested = () => {
    uiController = null;
    showLobby();
  };
}

// Playtest switch: `?persona=defender` (or aggressor/balanced) pins the bot's
// buying persona for levels 3-4. Never shown in the UI — the persona stays a
// hidden trait in normal play, and an unknown name falls back to the draw.
function playtestProfile(): BuyProfile | undefined {
  const name = new URLSearchParams(window.location.search).get("persona");
  return BUY_PROFILES.find((p) => p.name === name);
}

function startBotGame(level: BotDifficultyLevel): void {
  dom.startOverlay.style.display = "none";
  game.reset();
  game.firstStarter = randomFirstStarter();
  renderer.drawGrid();

  const syncManager = new LocalSyncManager();
  // Real entropy only here: the policies default to a fixed seed so the test
  // suite stays deterministic (see mulberry32 in botPolicy.ts).
  const policy = createBotPolicy(
    level,
    game,
    Math.random,
    playtestProfile(),
  );
  const botController = new BotController(game, syncManager, policy);

  uiController = new UIController(
    game,
    dom,
    renderer,
    syncManager,
    1, // human is P1, bot is P2
    CONFIG.CELL_SIZE,
    botController,
  );
  uiController.onRestartRequested = () => {
    uiController = null;
    showLobby();
  };
  // Regular finishes only: a surrender (either side) isn't a result worth
  // ranking. Quitting to the menu never reaches onGameEnded at all.
  uiController.onGameEnded = () => {
    if (game.surrenderedPlayer !== null) return;
    const board = LEADERBOARD_BOARDS.find((b) => b.id === botBoardId(level));
    if (!board) return;
    void recordHighscore(
      board,
      game.scorePlayer1 - game.scorePlayer2,
      dom.winnerHighscore,
    );
  };
}

function showLobby(): void {
  // Tear down any active online transport
  if (transport) {
    transport.disconnect();
    transport = null;
  }
  showLobbySection("lobbyModeSelect");
  dom.startOverlay.style.display = "flex";
  // The winner overlay is reused by the next game; drop the last result.
  dom.winnerHighscore.style.display = "none";
}

function showLobbySection(sectionId: string): void {
  dom.lobbyModeSelect.style.display = "none";
  dom.lobbyBotDifficulty.style.display = "none";
  dom.lobbyOnlineChoice.style.display = "none";
  dom.lobbyWaiting.style.display = "none";
  dom.lobbyJoin.style.display = "none";
  const target = document.getElementById(sectionId);
  if (target) target.style.display = "block";
}
//#endregion

//#region Puzzle Mode
let puzzleRunner: PuzzleRunner | null = null;
let currentPuzzle: PuzzleDefinition | null = null;

function buildPuzzleDOMRefs(): PuzzleDOMRefs {
  return {
    canvas: dom.puzzleCanvas,
    cardHand1: dom.puzzleCardHand1,
    cardHand2: dom.puzzleCardHand2,
    objective: dom.puzzleObjective,
    hint: dom.puzzleHint,
    doneBtn: dom.puzzleDoneBtn,
    generationCounter: dom.puzzleGenerationCounter,
    maxGenerations: dom.puzzleMaxGenerations,
    simSkipHint: dom.puzzleSimSkipHint,
    pauseBtn: dom.puzzlePauseBtn,
    stepBtn: dom.puzzleStepBtn,
    backStepBtn: dom.puzzleBackStepBtn,
    historyRange: dom.puzzleHistoryRange,
    ownScore: dom.puzzleOwnScore,
    opponentScore: dom.puzzleOpponentScore,
    resultOverlay: dom.puzzleResultOverlay,
    resultTitle: dom.puzzleResultTitle,
    resultText: dom.puzzleResultText,
    retryBtn: dom.puzzleRetryBtn,
    backBtn: dom.puzzleBackBtn,
  };
}

function showPuzzleSelect(): void {
  dom.startOverlay.style.display = "none";
  dom.puzzleSelectOverlay.style.display = "flex";

  // Rebuild list on every entry in case PUZZLES changes in the future.
  dom.puzzleList.innerHTML = "";
  for (const puzzle of PUZZLES) {
    const item = document.createElement("div");
    item.style.cssText = "display: flex; flex-direction: column; align-items: center; gap: 4px;";

    const btn = document.createElement("button");
    btn.textContent = puzzle.title;
    btn.style.cssText =
      "padding: 12px 24px; font-size: 18px; background-color: #00ff00; " +
      "color: #1a1a1a; border: none; border-radius: 5px; cursor: pointer; " +
      "font-weight: bold; width: 250px;";
    btn.addEventListener("click", () => startPuzzle(puzzle));

    const indicator = document.createElement("span");
    indicator.style.cssText = "font-size: 13px; color: #aaa; min-height: 18px;";
    fillPuzzleHighscore(puzzle, getBestScore(puzzle.id), isSolved(puzzle.id), indicator);

    item.appendChild(btn);
    item.appendChild(indicator);
    dom.puzzleList.appendChild(item);
  }

  // The tutorial ends with the rules and the way into a real match.
  const rulesBtn = document.createElement("button");
  rulesBtn.textContent = "Ready for a real match";
  rulesBtn.style.cssText =
    "padding: 12px 24px; font-size: 18px; background-color: transparent; " +
    "color: #00ff00; border: 2px solid #00ff00; border-radius: 5px; cursor: pointer; " +
    "font-weight: bold; width: 250px; margin-top: 6px;";
  rulesBtn.addEventListener("click", showRules);
  dom.puzzleList.appendChild(rulesBtn);
}

function showRules(): void {
  dom.puzzleSelectOverlay.style.display = "none";
  dom.puzzleScreen.style.display = "none";
  dom.rulesContent.replaceChildren(...renderRules());
  dom.rulesOverlay.style.display = "flex";
}

// The same text as the README's "How to play" (see rules.ts).
function renderRules(): HTMLElement[] {
  const para = (term: string | null, text: string): HTMLParagraphElement => {
    const p = document.createElement("p");
    p.style.margin = "0 0 12px 0";
    if (term) {
      const strong = document.createElement("strong");
      strong.textContent = term;
      strong.style.color = "#00ff00";
      p.append(strong, " — ");
    }
    p.append(text);
    return p;
  };
  const list = document.createElement("ol");
  list.style.cssText = "margin: 0 0 12px 0; padding-left: 22px;";
  for (const phase of RULES.phases) {
    const li = document.createElement("li");
    li.style.marginBottom = "6px";
    const strong = document.createElement("strong");
    strong.textContent = phase.name;
    li.append(strong, ` — ${phase.text}`);
    list.appendChild(li);
  }
  return [
    para("Goal", RULES.goal),
    para(null, RULES.phasesLead),
    list,
    para(null, RULES.closing),
  ];
}

// The same line as under the puzzle in the selection list. A fresh element
// per call: a world value still loading for an earlier puzzle or run then
// lands in a detached node instead of overwriting the current line.
function showPuzzleScoreLine(puzzle: PuzzleDefinition): void {
  const line = document.createElement("span");
  dom.puzzleScoreLine.replaceChildren(line);
  fillPuzzleHighscore(puzzle, getBestScore(puzzle.id), isSolved(puzzle.id), line);
}

function nextPuzzle(puzzle: PuzzleDefinition): PuzzleDefinition | undefined {
  return PUZZLES[PUZZLES.indexOf(puzzle) + 1];
}

function startPuzzle(puzzle: PuzzleDefinition): void {
  currentPuzzle = puzzle;
  dom.puzzleSelectOverlay.style.display = "none";
  dom.puzzleScreen.style.display = "flex";
  dom.puzzleTitle.textContent = puzzle.title;

  // Create the runner once; reuse across retries and puzzle switches.
  if (!puzzleRunner) {
    puzzleRunner = new PuzzleRunner(buildPuzzleDOMRefs());
    puzzleRunner.onExit = () => {
      dom.puzzleScreen.style.display = "none";
      showPuzzleSelect();
    };
    puzzleRunner.onResult = (solvedPuzzle, success, p1Score, p2Score) => {
      dom.puzzleResultHighscore.style.display = "none";
      // A puzzle without a goal updates its "✓ Done" line, nothing global.
      if (!hasGoal(solvedPuzzle)) {
        showPuzzleScoreLine(solvedPuzzle);
        return;
      }
      if (!success) return;
      void recordHighscore(
        puzzleBoard(solvedPuzzle),
        puzzleBoardScore(solvedPuzzle, p1Score, p2Score),
        dom.puzzleResultHighscore,
      ).then(() => {
        // The entry may have moved the world best or the solved count.
        if (currentPuzzle === solvedPuzzle) showPuzzleScoreLine(solvedPuzzle);
      });
    };
  }

  showPuzzleScoreLine(puzzle);
  // The board is laid out behind the intro; nothing runs until Start.
  puzzleRunner.show(puzzle);
  dom.puzzleIntroTitle.textContent = puzzle.title;
  dom.puzzleIntroText.textContent = puzzle.intro;
  dom.puzzleIntroObjective.textContent = `Goal: ${puzzle.objective}`;
  dom.puzzleIntroOverlay.style.display = "flex";
  logInfo(`[Puzzle] started: ${puzzle.id}`);
}
//#endregion

//#region Online Lobby
async function onCreateGame(): Promise<void> {
  transport = new FirebaseTransport();
  try {
    const code = await transport.createGame();
    dom.gameCodeDisplay.textContent = code;
    dom.lobbyStatus.textContent = "Waiting for opponent…";
    showLobbySection("lobbyWaiting");

    transport.onGameActive = () => {
      logInfo("[Lobby] Both players connected — starting online game");
      onOnlineGameReady();
    };
  } catch (err) {
    logInfo("[Lobby] createGame failed:", err);
    alert(
      "Could not create online game. Check your internet connection or try again.",
    );
    transport.disconnect();
    transport = null;
    showLobbySection("lobbyModeSelect");
  }
}

async function onJoinConfirm(): Promise<void> {
  const rawCode = dom.joinCodeInput.value.trim().toUpperCase();
  if (rawCode.length === 0) {
    showJoinError("Please enter a game code");
    return;
  }

  transport = new FirebaseTransport();
  try {
    const result = await transport.joinGame(rawCode);
    if (!result.ok) {
      showJoinError(result.error);
      transport.disconnect();
      transport = null;
      return;
    }
    logInfo("[Lobby] Joined successfully — starting online game");
    onOnlineGameReady();
  } catch (err) {
    logInfo("[Lobby] joinGame failed:", err);
    showJoinError("Connection failed. Try again.");
    transport?.disconnect();
    transport = null;
  }
}

function showJoinError(msg: string): void {
  dom.joinError.textContent = msg;
  dom.joinError.style.display = "block";
  dom.joinError.style.color = "#ff6666";
}

// Called once both players are connected via Firebase.
// Starts the actual online game with OnlineSyncManager.
function onOnlineGameReady(): void {
  if (!transport) return;
  const me = transport.getLocalPlayer();
  if (me === null) {
    logInfo("[Lobby] onOnlineGameReady but no local player — aborting");
    return;
  }

  dom.startOverlay.style.display = "none";
  game.reset();
  const code = transport.getGameCode();
  if (code !== null) game.firstStarter = firstStarterFromGameCode(code);
  renderer.drawGrid();

  const syncManager = new OnlineSyncManager(transport, me);
  uiController = new UIController(
    game,
    dom,
    renderer,
    syncManager,
    me,
    CONFIG.CELL_SIZE,
  );

  // Cleanup the Firebase game node as soon as the game ends
  // (regular finish, surrender, or connection loss).
  uiController.onGameEnded = () => {
    void transport?.cleanup();
  };

  // Return to lobby on restart click.
  uiController.onRestartRequested = () => {
    transport?.disconnect();
    transport = null;
    uiController = null;
    showLobby();
  };
}

async function onCancelWaiting(): Promise<void> {
  if (transport) {
    await transport.cancelGame();
    transport = null;
  }
  showLobbySection("lobbyOnlineChoice");
}
//#endregion

//#region Lobby & Puzzle Event Handlers
dom.localGameBtn.addEventListener("click", () => {
  startLocalGame();
});

dom.botGameBtn.addEventListener("click", () => {
  showLobbySection("lobbyBotDifficulty");
});

const botLevelButtons: [HTMLButtonElement, BotDifficultyLevel][] = [
  [dom.botLevel1Btn, 1],
  [dom.botLevel2Btn, 2],
  [dom.botLevel3Btn, 3],
  [dom.botLevel4Btn, 4],
];
for (const [btn, level] of botLevelButtons) {
  btn.addEventListener("click", () => startBotGame(level));
}
dom.lobbyBackBtn4.addEventListener("click", () => {
  showLobbySection("lobbyModeSelect");
});

dom.onlineGameBtn.addEventListener("click", () => {
  showLobbySection("lobbyOnlineChoice");
});

dom.createGameBtn.addEventListener("click", () => {
  void onCreateGame();
});
dom.joinGameBtn.addEventListener("click", () => {
  dom.joinCodeInput.value = "";
  dom.joinError.style.display = "none";
  showLobbySection("lobbyJoin");
  // Slight delay so the focus happens after the section becomes visible
  // (focus on a hidden element is a no-op in some browsers).
  setTimeout(() => dom.joinCodeInput.focus(), 0);
});
dom.joinConfirmBtn.addEventListener("click", () => {
  void onJoinConfirm();
});

dom.joinCodeInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    void onJoinConfirm();
  }
});

// Back buttons (lobby)
dom.lobbyBackBtn1.addEventListener("click", () => {
  showLobbySection("lobbyModeSelect");
});
dom.lobbyBackBtn2.addEventListener("click", () => {
  void onCancelWaiting();
});
dom.lobbyBackBtn3.addEventListener("click", () => {
  showLobbySection("lobbyOnlineChoice");
});

// Global highscores
const highscoresView = new HighscoresView(dom);
highscoresView.onBack = () => {
  dom.startOverlay.style.display = "flex";
};
dom.highscoresBtn.addEventListener("click", () => {
  dom.startOverlay.style.display = "none";
  highscoresView.show();
});

// Puzzle routing
dom.tutorialBtn.addEventListener("click", () => {
  showPuzzleSelect();
});
dom.puzzleSelectBackBtn.addEventListener("click", () => {
  dom.puzzleSelectOverlay.style.display = "none";
  dom.startOverlay.style.display = "flex";
});
dom.puzzleDoneBtn.addEventListener("click", () => {
  puzzleRunner?.commitPlacements();
});
dom.puzzleRetryBtn.addEventListener("click", () => {
  if (currentPuzzle && puzzleRunner) {
    // start() already hides the result overlay — no pre-hide needed.
    showPuzzleScoreLine(currentPuzzle);
    puzzleRunner.start(currentPuzzle);
    logInfo(`[Puzzle] retrying: ${currentPuzzle.id}`);
  }
});
// Two ways out: the result overlay's button, and one that is always visible
// so a running puzzle can be left without finishing it.
function exitPuzzle(): void {
  puzzleRunner?.stop();
  dom.puzzleIntroOverlay.style.display = "none";
  dom.puzzleScreen.style.display = "none";
  showPuzzleSelect();
}
dom.puzzleBackBtn.addEventListener("click", exitPuzzle);
dom.puzzleExitBtn.addEventListener("click", exitPuzzle);
dom.puzzleIntroBackBtn.addEventListener("click", exitPuzzle);
// Next on the result overlay, and the same skip below a running puzzle.
// After the last puzzle, Next leads to the rules.
function goToNextPuzzle(): void {
  if (!currentPuzzle) return;
  const next = nextPuzzle(currentPuzzle);
  if (next) {
    startPuzzle(next);
    return;
  }
  puzzleRunner?.stop();
  dom.puzzleResultOverlay.style.display = "none";
  dom.puzzleIntroOverlay.style.display = "none";
  showRules();
}
dom.puzzleNextBtn.addEventListener("click", goToNextPuzzle);
dom.puzzleSkipBtn.addEventListener("click", goToNextPuzzle);
dom.rulesBackBtn.addEventListener("click", () => {
  dom.rulesOverlay.style.display = "none";
  showPuzzleSelect();
});
dom.rulesPlayBotBtn.addEventListener("click", () => {
  dom.rulesOverlay.style.display = "none";
  showLobbySection("lobbyBotDifficulty");
  dom.startOverlay.style.display = "flex";
});
dom.puzzleIntroStartBtn.addEventListener("click", () => {
  if (!currentPuzzle || !puzzleRunner) return;
  dom.puzzleIntroOverlay.style.display = "none";
  puzzleRunner.start(currentPuzzle);
});
//#endregion

logInfo("[Game] Pattern Clash ready");

// Debug references
(window as any).game = game;
