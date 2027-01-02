import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../../src/lib/examples/examples";
import {
	builderLabel,
	builderTitle,
	reviewedTitle,
	scorecardForManifestUrl,
	versionTitle,
} from "../../src/lib/examples/scorecard";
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

	it("carry a version (published layout count), its date and an optional hand-review date", () => {
		for (const [id, sc] of Object.entries(SCORECARDS)) {
			expect(Number.isInteger(sc.version) && sc.version >= 1, id).toBe(true);
			expect(sc.version_date, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
			// the last published layout is the one the example opens (file name `<name>_layout_YYYYMMDD[rN]`)
			const ex = EXAMPLES.find((e) => e.id === id);
			const m = /_layout_(\d{4})(\d{2})(\d{2})(?:r\d+)?\.gds/.exec(ex?.url ?? "");
			expect(m && `${m[1]}-${m[2]}-${m[3]}`, id).toBe(sc.version_date);
			expect(sc.built_by, id).toMatch(/^Claude [A-Z][a-z]+ \d+(\.\d+)?$/);
			if (sc.reviewed !== undefined) expect(sc.reviewed, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		}
	});

	it("format the version and review hover texts with unbroken dates", () => {
		const nb = (s: string) => s.replaceAll("\u2011", "-");
		expect(nb(versionTitle(3, "2026-12-12"))).toBe(
			"Version 3: the third published layout (2026-12-12)",
		);
		expect(versionTitle(3, "2026-12-12")).not.toContain("2026-12");
		expect(versionTitle(1)).toBe("Version 1: the first published layout");
		expect(versionTitle(11)).toBe("Version 11: the 11th published layout");
		expect(versionTitle(22)).toBe("Version 22: the 22nd published layout");
		expect(builderLabel("Claude Opus 5.6")).toBe("Opus 5.6");
		expect(builderTitle("Claude Opus 5.6")).toBe("Reconstructed by Claude Opus 5.6");
		expect(nb(reviewedTitle("2026-12-11"))).toBe(
			"Checked by hand by Wentao Jiang against the source, last on 2026-12-11",
		);
	});
});
