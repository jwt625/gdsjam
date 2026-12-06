import { describe, expect, it } from "vitest";
import {
	ancestorPaths,
	isNamedSegment,
	pathPrefix,
	rankCandidates,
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

describe("Auto ranking", () => {
	const b = (minX: number, minY: number, maxX: number, maxY: number) => ({
		minX,
		minY,
		maxX,
		maxY,
	});
	const die = b(0, 0, 10_000, 10_000);
	const pad = b(100, 100, 200, 200);
	const mod = b(0, 0, 1000, 1000);
	// die outline polygon: covers the die, its occurrence is the whole die
	const outline: PickHit[] = [
		hit("/die_frame/misc_die_outline", 2, "polygon", {
			worldBBox: die,
			layerId: 1,
			batchIndex: 0,
			polygonIndex: 0,
		}),
		hit("/die_frame/misc_die_outline", 2, "occurrence", { worldBBox: die }),
		hit("/die_frame", 1, "occurrence", { worldBBox: die }),
		hit("/", 0, "occurrence", { worldBBox: die }),
	];
	const padPolygon: PickHit[] = [
		hit("/tx1/mod_te/pad_q2p/@0", 4, "polygon", {
			worldBBox: b(120, 120, 180, 180),
			layerId: 3,
			batchIndex: 0,
			polygonIndex: 7,
		}),
		hit("/tx1/mod_te/pad_q2p/@0", 4, "occurrence", { worldBBox: pad }),
		hit("/tx1/mod_te/pad_q2p", 3, "occurrence", { worldBBox: pad }),
		hit("/tx1/mod_te", 2, "occurrence", { worldBBox: mod }),
		hit("/tx1", 1, "occurrence", { worldBBox: mod }),
		hit("/", 0, "occurrence", { worldBBox: die }),
	];
	const padBox: PickHit[] = padPolygon.slice(1);

	it("puts the smallest named target first among hit polygons", () => {
		const ranked = rankCandidates([outline, padPolygon]);
		expect(ranked[0]).toBe(padPolygon);
		expect(ranked[1]).toBe(outline);
	});

	it("background polygon yields to a smaller named occurrence under the cursor", () => {
		// cursor in a gap of the pad: only the die outline polygon is hit
		const ranked = rankCandidates([outline], [padBox, outline.slice(1)]);
		expect(ranked[0]).toBe(padBox);
		expect(ranked).toContain(outline);
		expect(targetForLevel(ranked[0] as PickHit[], "auto")?.path).toBe("/tx1/mod_te/pad_q2p");
	});

	it("a hit polygon that does not enclose the occurrence keeps its place", () => {
		const neighbour: PickHit[] = [
			hit("/tx1/mod_te/ct_q", 3, "polygon", {
				worldBBox: b(150, 150, 400, 160),
				layerId: 2,
				batchIndex: 0,
				polygonIndex: 2,
			}),
			hit("/tx1/mod_te/ct_q", 3, "occurrence", { worldBBox: b(150, 150, 400, 160) }),
			hit("/tx1/mod_te", 2, "occurrence", { worldBBox: mod }),
			hit("/", 0, "occurrence", { worldBBox: die }),
		];
		const ranked = rankCandidates([neighbour], [padBox]);
		expect(ranked).toEqual([neighbour]);
	});

	it("polygon level prefers chains with a polygon leaf", () => {
		const next = resolveClick(empty, click([padBox, padPolygon]), "polygon");
		expect(next.selected[0]?.kind).toBe("polygon");
	});
});
