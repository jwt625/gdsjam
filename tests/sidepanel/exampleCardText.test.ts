import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../../src/lib/examples/examples";

// Gallery cards show description and attribution on one line each; full credits live in EXAMPLES_README.md
const MAX_WORDS = 15;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

describe("example card text", () => {
	for (const ex of EXAMPLES) {
		it(`${ex.id}: description and attribution at most ${MAX_WORDS} words`, () => {
			expect(words(ex.description)).toBeLessThanOrEqual(MAX_WORDS);
			expect(words(ex.attribution)).toBeLessThanOrEqual(MAX_WORDS);
		});
	}
});
