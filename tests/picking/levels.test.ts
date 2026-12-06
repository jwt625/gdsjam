import { describe, expect, it } from "vitest";
import {
	ancestorPaths,
	isNamedSegment,
	pathPrefix,
	resolveClick,
	type SelectionSnapshot,
	targetForLevel,
} from "../../src/lib/picking/levels";
import type { PickHit } from "../../src/lib/picking/types";

const box = { minX: 0, minY: 0, maxX: 1, maxY: 1 };

function hit(
	path: string,
	level: number,
	kind: PickHit["kind"] = "occurrence",
	extra: Partial<PickHit> = {},
): PickHit {
	return {
		path,
		level,
		kind,
		cellId: level,
		cellName: `cell${level}`,
		rootCellId: 0,
		rootCellName: "TOP",
		worldBBox: box,
		...extra,
	};
}

// polygon in /tx1/mod_te/pad_q2p/@0 (unnamed leaf placement)
const chainA: PickHit[] = [
	hit("/tx1/mod_te/pad_q2p/@0", 4, "polygon", { layerId: 3, batchIndex: 0, polygonIndex: 7 }),
	hit("/tx1/mod_te/pad_q2p", 3),
	hit("/tx1/mod_te", 2),
	hit("/tx1", 1),
	hit("/", 0),
];
// overlapping metal route
const chainB: PickHit[] = [
	hit("/metal_tx1/@5", 2, "polygon", { layerId: 4, batchIndex: 0, polygonIndex: 1 }),
	hit("/metal_tx1", 1),
	hit("/", 0),
];

const empty: SelectionSnapshot = { selected: [], primary: -1, lastClick: null };
const noMods = { shift: false, alt: false, ctrl: false, meta: false };
const click = (candidates: PickHit[][], x = 10, y = 10, mods = {}) => ({
	candidates,
	hits: candidates[0] ?? [],
	modifiers: { ...noMods, ...mods },
	screen: { x, y },
});

describe("path helpers", () => {
	it("segments, prefixes and names", () => {
		expect(ancestorPaths("/a/b@2/c[1,2]")).toEqual(["/", "/a", "/a/b@2", "/a/b@2/c[1,2]"]);
		expect(pathPrefix("/a/b/c", 2)).toBe("/a/b");
		expect(pathPrefix("/a/b/c", 0)).toBe("/");
		expect(isNamedSegment("@3")).toBe(false);
		expect(isNamedSegment("@3[1,2]")).toBe(false);
		expect(isNamedSegment("arm@3")).toBe(true);
		expect(isNamedSegment("dots[1,2]")).toBe(true);
	});
});

describe("level targets", () => {
	it("auto picks the deepest named instance", () => {
		expect(targetForLevel(chainA, "auto")?.path).toBe("/tx1/mod_te/pad_q2p");
		expect(targetForLevel(chainA, "auto")?.kind).toBe("occurrence");
	});
	it("numeric levels and clamping", () => {
		expect(targetForLevel(chainA, 0)?.path).toBe("/");
		expect(targetForLevel(chainA, 1)?.path).toBe("/tx1");
		expect(targetForLevel(chainA, 9)?.path).toBe("/tx1/mod_te/pad_q2p/@0");
		expect(targetForLevel(chainA, 9)?.kind).toBe("occurrence");
	});
	it("polygon level keeps the polygon identity", () => {
		const t = targetForLevel(chainA, "polygon");
		expect(t?.kind).toBe("polygon");
		expect([t?.layerId, t?.batchIndex, t?.polygonIndex]).toEqual([3, 0, 7]);
	});
	it("auto without names falls back to the deepest occurrence", () => {
		const chain = [hit("/@1/@0", 2), hit("/@1", 1), hit("/", 0)];
		expect(targetForLevel(chain, "auto")?.path).toBe("/@1/@0");
	});
});

describe("click resolution", () => {
	it("plain click selects the level target; empty click clears", () => {
		const s = resolveClick(empty, click([chainA]), "auto");
		expect(s.selected.map((e) => e.path)).toEqual(["/tx1/mod_te/pad_q2p"]);
		expect(resolveClick(s, click([]), "auto").selected).toEqual([]);
		expect(resolveClick(s, click([], 10, 10, { shift: true }), "auto").selected).toHaveLength(1);
	});

	it("Alt or Ctrl click walks up from the selection", () => {
		let s = resolveClick(empty, click([chainA]), "auto");
		s = resolveClick(s, click([chainA], 10, 10, { alt: true }), "auto");
		expect(s.selected[0]?.path).toBe("/tx1/mod_te");
		s = resolveClick(s, click([chainA], 10, 10, { ctrl: true }), "auto");
		expect(s.selected[0]?.path).toBe("/tx1");
		s = resolveClick(s, click([chainA], 10, 10, { alt: true }), "auto");
		expect(s.selected[0]?.path).toBe("/");
		s = resolveClick(s, click([chainA], 10, 10, { alt: true }), "auto");
		expect(s.selected[0]?.path).toBe("/");
	});

	it("Alt click outside the selection goes one above the plain target", () => {
		const s = resolveClick(empty, click([chainB], 10, 10, { alt: true }), "polygon");
		// polygon -> its own occurrence
		expect(s.selected[0]).toMatchObject({ path: "/metal_tx1/@5", kind: "occurrence" });
	});

	it("Shift click toggles membership", () => {
		let s = resolveClick(empty, click([chainA]), "auto");
		s = resolveClick(s, click([chainB], 50, 50, { shift: true }), "auto");
		expect(s.selected.map((e) => e.path)).toEqual(["/tx1/mod_te/pad_q2p", "/metal_tx1"]);
		expect(s.primary).toBe(1);
		s = resolveClick(s, click([chainA], 10, 10, { shift: true }), "auto");
		expect(s.selected.map((e) => e.path)).toEqual(["/metal_tx1"]);
	});

	it("repeated clicks on the same spot cycle through overlapping candidates", () => {
		let s = resolveClick(empty, click([chainA, chainB]), "auto");
		expect(s.selected[0]?.path).toBe("/tx1/mod_te/pad_q2p");
		s = resolveClick(s, click([chainA, chainB], 11, 10), "auto");
		expect(s.selected[0]?.path).toBe("/metal_tx1");
		s = resolveClick(s, click([chainA, chainB], 10, 11), "auto");
		expect(s.selected[0]?.path).toBe("/tx1/mod_te/pad_q2p");
		// Moving away restarts at the best candidate.
		s = resolveClick(s, click([chainA, chainB], 10, 11), "auto");
		s = resolveClick(s, click([chainA, chainB], 40, 40), "auto");
		expect(s.selected[0]?.path).toBe("/tx1/mod_te/pad_q2p");
	});

	it("candidates that map to the same target are not cycled twice", () => {
		const twin = chainA.map((h, i) => (i === 0 ? { ...h, polygonIndex: 8 } : h));
		let s = resolveClick(empty, click([chainA, twin]), "auto");
		s = resolveClick(s, click([chainA, twin]), "auto");
		expect(s.selected[0]?.path).toBe("/tx1/mod_te/pad_q2p");
		s = resolveClick(empty, click([chainA, twin]), "polygon");
		s = resolveClick(s, click([chainA, twin]), "polygon");
		expect(s.selected[0]?.polygonIndex).toBe(8);
	});
});
