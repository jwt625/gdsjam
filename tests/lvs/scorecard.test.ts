import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../../src/lib/examples/examples";
import { scorecardForManifestUrl } from "../../src/lib/examples/scorecard";
import { SCORECARDS } from "../../src/lib/examples/scorecards";

const KEYS = ["scale", "placement", "geometry", "optical", "electrical", "completeness", "review"];

describe("reconstruction scorecards", () => {
	it("belong to examples that ship an LVS manifest", () => {
		for (const id of Object.keys(SCORECARDS)) {
			const ex = EXAMPLES.find((e) => e.id === id);
			expect(ex?.lvsUrl, id).toBeTruthy();
		}
	});

	it("score seven aspects 1-5 with a note, overall = mean", () => {
		for (const [id, sc] of Object.entries(SCORECARDS)) {
			expect(
				sc.items.map((i) => i.key),
				id,
			).toEqual(KEYS);
			for (const i of sc.items) {
				expect(i.score >= 1 && i.score <= 5, `${id} ${i.key}`).toBe(true);
				expect(i.note.length, `${id} ${i.key}`).toBeGreaterThan(0);
			}
			const mean = sc.items.reduce((a, i) => a + i.score, 0) / sc.items.length;
			expect(sc.overall, id).toBeCloseTo(Math.round(mean * 10) / 10, 5);
			expect(sc.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
			expect(sc.rubric_url).toMatch(/^https:\/\//);
		}
	});

	it("is found from the manifest URL of the example or the same file elsewhere", () => {
		const id = Object.keys(SCORECARDS)[0] as string;
		const ex = EXAMPLES.find((e) => e.id === id);
		const url = ex?.lvsUrl as string;
		expect(scorecardForManifestUrl(url)).toBe(SCORECARDS[id]);
		const name = url.slice(url.lastIndexOf("/") + 1);
		expect(scorecardForManifestUrl(`https://example.org/files/${name}?download=1`)).toBe(
			SCORECARDS[id],
		);
	});

	it("is absent for other manifests", () => {
		expect(scorecardForManifestUrl(null)).toBeNull();
		expect(scorecardForManifestUrl(undefined)).toBeNull();
		expect(scorecardForManifestUrl("https://example.org/other_layout.lvs.json")).toBeNull();
		expect(scorecardForManifestUrl("https://example.org/dir/")).toBeNull();
	});
});
