# Pattern Clash

A competitive, browser-based strategy game based on Conway's Game of Life. Two
players buy pattern cards, place them on a shared grid, and try to send cells
across into the opponent's score zone.

🎮 **[Play it live](https://jonnysod.github.io/pattern-clash/)** — works in any modern browser, no install needed.

![Pattern Clash gameplay](docs/gameplay.gif)

## How to play

**Goal** — Get more cells into your opponent's score zone than they get into yours. After 6 rounds the higher score wins; draws are possible.

Each round has three phases:

1. **Buy** — Spend your budget on pattern cards: 65 in round 1, then +25 each round. Unspent budget carries over. Up to 10 cards, at most 3 of each pattern.
2. **Place** — Take turns placing cards in your own zone. Every card you bought must be played. Your opponent's cards stay face-down until played.
3. **Simulate** — The board runs on Conway's rules: 150 generations in round 1, +20 each round. Every cell that reaches the opponent's score zone is a point.

All living cells are equal: your pieces and your opponent's interact, and you can score against yourself. Whatever is left on the board stays for the next round.

## Modes

- **Local** — hotseat on one device
- **vs Bot** — an opponent that reads threats off the board and simulates its options before placing
- **Online** — two browsers via a 4-character lobby code
- **Tutorial** — step-by-step puzzles, from watching single patterns to the rules of a full match, with global highscores

## Tech

TypeScript · Canvas 2D · Firebase Realtime Database (online multiplayer) · Vitest

No bundler — native ES modules with an import map. A single `SyncManager` interface drives both local hotseat and online mode from the same UI code.

Built side-by-side with Claude as a development partner.

## Local setup

```bash
git clone https://github.com/jonnysod/pattern-clash.git
cd pattern-clash
npm install
npm run watch   # TypeScript compiler in watch mode
```

Open `index.html` with the **Live Server** extension in VSCode. Run tests with `npm test`.

## Forking & online play

If you fork this repo, online multiplayer defaults to my Firebase project. To use your own:

1. Create a free Firebase project and enable Realtime Database
2. Replace the config in `src/firebase.ts` with your own
3. Deploy `security-rules.json` with `firebase deploy --only database`

Local hotseat works without any of this.

## License

MIT — see [LICENSE](LICENSE).
