import { describe, expect, it } from "vitest";
import { latticeCandidateRange, pickByBoxes } from "../../src/lib/picking/geometryPick";
import { pickingFixture } from "./fixtures";

describe("box-mode picking on the geometry store", () => {
	const { geometry, top } = pickingFixture();

	it("returns leaf-to-root chains for a named instance", () => {
		const chains = pickByBoxes(geometry, [top], 1005, 5);
		const chain = chains[0];
		expect(chain?.map((h) => h.path)).toEqual(["/tx1/mmi", "/tx1", "/"]);
		expect(chain?.map((h) => h.level)).toEqual([2, 1, 0]);
		expect(chain?.every((h) => h.kind === "occurrence")).toBe(true);
		expect(chain?.[0]?.cellName).toBe("LEAF");
		expect(chain?.[0]?.rootCellName).toBe("TOP");
		expect(chain?.[0]?.worldBBox).toEqual({ minX: 1000, minY: 0, maxX: 1010, maxY: 10 });
	});

	it("solves the AREF lattice instead of enumerating 100,000 elements", () => {
		const x = 1000 + 100 + 3 * 20 + 5;
		const y = 2 * 20 + 5;
		const chains = pickByBoxes(geometry, [top], x, y);
		expect(chains[0]?.[0]?.path).toBe("/tx1/dots[3,2]");
		expect(chains[0]?.[1]?.path).toBe("/tx1");
		// Far corner element.
		const far = pickByBoxes(geometry, [top], 1000 + 100 + 999 * 20 + 1, 99 * 20 + 1);
		expect(far[0]?.[0]?.path).toBe("/tx1/dots[999,99]");
	});

	it("a gap between elements falls back to the parent occurrence", () => {
		const chains = pickByBoxes(geometry, [top], 1000 + 100 + 3 * 20 + 15, 5);
		expect(chains[0]?.[0]?.path).toBe("/tx1");
	});

	it("unnamed segments and rotated instances", () => {
		const chains = pickByBoxes(geometry, [top], 1000 + 2, 5000 + 2);
		const paths = chains.map((c) => c[0]?.path);
		expect(paths).toContain("/tx1/@2/core");
		// lo1 is MID rotated 90 deg at (0, 100000): MID (x, y) -> (-y, x) + offset.
		const rotated = pickByBoxes(geometry, [top], -5, 100000 + 5);
		expect(rotated[0]?.[0]?.path).toBe("/lo1/mmi");
	});

	it("orders candidates smallest leaf first and reports overlaps", () => {
		// SUB's own 25 x 25 box contains core (10 x 10); the deepest containing leaves are listed.
		const chains = pickByBoxes(geometry, [top], 1000 + 2, 5000 + 2);
		expect(chains[0]?.[0]?.path).toBe("/tx1/@2/core");
	});

	it("an oversized candidate range becomes one whole-array hit", () => {
		const chains = pickByBoxes(geometry, [top], 1000 + 5000, 1000, { tolerance: 3000 });
		expect(chains.some((c) => c[0]?.path === "/tx1/dots")).toBe(true);
	});

	it("misses outside every root", () => {
		expect(pickByBoxes(geometry, [top], -1e7, -1e7)).toEqual([]);
	});

	it("lattice ranges: 1-D, 2-D and degenerate", () => {
		expect(latticeCandidateRange([10, 0], [0, 0], 100, 1, 25, -1, 35, 1)).toEqual({
			i0: 3,
			i1: 3,
			j0: 0,
			j1: 0,
		});
		expect(latticeCandidateRange([10, 0], [0, 10], 100, 100, 15, 25, 35, 45)).toEqual({
			i0: 2,
			i1: 3,
			j0: 3,
			j1: 4,
		});
		expect(latticeCandidateRange([10, 0], [0, 10], 5, 5, 100, 100, 110, 110)).toBeNull();
		expect(latticeCandidateRange([10, 0], [20, 0], 3, 3, 0, 0, 1, 1)).toEqual({
			i0: 0,
			i1: 2,
			j0: 0,
			j1: 2,
		});
	});
});
