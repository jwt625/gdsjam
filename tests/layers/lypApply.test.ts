import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseLyp } from "../../src/lib/layers/lyp";
import { resolveLyp } from "../../src/lib/layers/lypApply";

const fixture = (name: string) =>
	readFileSync(resolve(process.cwd(), "tests/layers/lyp-fixtures", name), "utf8");
const L = (layer: number, datatype: number) => ({ layer, datatype });

describe("resolveLyp: wildcards and precedence", () => {
	const doc = parseLyp(fixture("wildcards.lyp"));
	const layers = [L(1, 0), L(2, 0), L(5, 3), L(5, 4), L(7, 2), L(9, 9)];
	const res = resolveLyp(doc, layers);

	it("exact beats one wildcard beats */*; first entry wins within a rank", () => {
		expect(res.byKey.get("1:0")?.fillColor).toBe(0xff0000); // exact, first of two
		expect(res.byKey.get("2:0")?.fillColor).toBe(0x00ff00); // */0
		expect(res.byKey.get("5:3")?.fillColor).toBe(0x0000ff); // 5/*
		expect(res.byKey.get("9:9")?.fillColor).toBe(0x112233); // */*
		expect(res.byKey.get("7:2")?.name).toBe("Named source"); // leading name ignored
		expect(res.overlapCount).toBe(1); // "Exact one again"
	});

	it("gives a wildcard's name only when it covers exactly one layer", () => {
		expect(res.byKey.get("2:0")?.name).toBeNull(); // */0 covers 1:0 and 2:0
		expect(res.byKey.get("5:3")?.name).toBeNull(); // 5/* covers two
		expect(res.byKey.get("9:9")?.name).toBeNull();
		expect(res.byKey.get("2:0")?.wildcard).toBe(true);
		const single = resolveLyp(doc, [L(1, 0), L(5, 3)]);
		expect(single.byKey.get("5:3")?.name).toBe("Layer 5 any datatype");
	});

	it("lists entries that match nothing, with reasons", () => {
		const unused = Object.fromEntries(res.unused.map((u) => [u.name, u.reason]));
		expect(unused["Missing layer"]).toBe("not in layout");
		expect(unused.Range).toMatch(/ranges/);
		expect(unused["Second layout"]).toMatch(/@2/);
		expect(unused.Transformed).toMatch(/transformations/);
		expect(unused["Exact one again"]).toBeUndefined(); // it covers 1:0, it just lost
	});
});

describe("resolveLyp: KLayout-saved file", () => {
	const doc = parseLyp(fixture("klayout_saved.lyp"));
	const res = resolveLyp(doc, [
		L(1, 0),
		L(2, 0),
		L(3, 6),
		L(41, 0),
		L(49, 0),
		L(64, 0),
		L(68, 0),
		L(4, 7),
	]);
	it("maps visibility = visible && valid and keeps groups", () => {
		expect(res.byKey.get("64:0")?.visible).toBe(false);
		expect(res.byKey.get("68:0")?.visible).toBe(false);
		expect(res.byKey.get("1:0")?.visible).toBe(true);
		expect(res.byKey.get("49:0")?.group).toBe("Metals / Top metal");
		expect(res.groups).toEqual(["Metals", "Metals / Top metal"]);
	});
	it("names a single-match wildcard and lists missing layers", () => {
		expect(res.byKey.get("4:7")?.name).toBe("Datatype 7 wildcard");
		expect(res.unused.map((u) => u.name).sort()).toEqual(["M2", "Second layout layer"]);
	});
});
