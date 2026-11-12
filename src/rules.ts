// The rules as shown in the tutorial's last step and in the README's
// "How to play" section. One text for both: a test checks the README
// contains rulesMarkdown() verbatim, so neither the wording nor the numbers
// (read from CONFIG) can drift apart.

import { CONFIG } from "./config.js";

export interface RulePhase {
  name: string;
  text: string;
}

export interface Rules {
  goal: string;
  phasesLead: string;
  phases: RulePhase[];
  closing: string;
}

export const RULES: Rules = {
  goal:
    "Get more cells into your opponent's score zone than they get into yours. " +
    `After ${CONFIG.PHASE_COUNT} rounds the higher score wins; draws are possible.`,
  phasesLead: "Each round has three phases:",
  phases: [
    {
      name: "Buy",
      text:
        "Spend your budget on pattern cards: " +
        `${CONFIG.BUDGET_PER_PHASE + CONFIG.ADDITIONAL_INITIAL_BUDGET} in round 1, ` +
        `then +${CONFIG.BUDGET_PER_PHASE} each round. Unspent budget carries over. ` +
        `Up to ${CONFIG.MAX_SLOTS} cards, at most ${CONFIG.MAX_COPIES_PER_TYPE} of each pattern.`,
    },
    {
      name: "Place",
      text:
        "Take turns placing cards in your own zone. Every card you bought must be played. " +
        "Your opponent's cards stay face-down until played.",
    },
    {
      name: "Simulate",
      text:
        "The board runs on Conway's rules: " +
        `${CONFIG.SIM_GENERATIONS_PHASE_1} generations in round 1, ` +
        `+${CONFIG.SIM_GENERATIONS_PHASE_STEP} each round. ` +
        "Every cell that reaches the opponent's score zone is a point.",
    },
  ],
  closing:
    "All living cells are equal: your pieces and your opponent's interact, and you can " +
    "score against yourself. Whatever is left on the board stays for the next round.",
};

// The body of the README's "How to play" section.
export function rulesMarkdown(rules: Rules = RULES): string {
  return [
    `**Goal** — ${rules.goal}`,
    rules.phasesLead,
    rules.phases.map((p, i) => `${i + 1}. **${p.name}** — ${p.text}`).join("\n"),
    rules.closing,
  ].join("\n\n");
}
