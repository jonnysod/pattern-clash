import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { rulesMarkdown } from "../src/rules.js";

// The tutorial's last step and the README show the same rules. Comparing
// the whole section means a change to the text or to a game value fails
// here until the README is updated too.
describe("rules text", () => {
  it("is the README's How to play section, verbatim", () => {
    const readme = readFileSync("README.md", "utf8");
    const section = readme.match(/## How to play\n\n([\s\S]*?)\n\n## /);
    expect(section, "README has a How to play section").not.toBeNull();
    expect(section![1]).toBe(rulesMarkdown());
  });
});
