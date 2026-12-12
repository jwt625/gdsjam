import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readGDSGeometry } from "../../src/lib/geometry/binaryReader";
import { splitKeyholeLoops, trianglesDoubleArea } from "../../src/lib/geometry/keyhole";
import { triangulateRing } from "../../src/lib/geometry/triangulate";
import { POLY_FLAG_AREA_MISMATCH } from "../../src/lib/geometry/types";
import { triangulateRing as earClipRing } from "../../src/lib/gl/triangulate";
import { GDSWriter, type XY } from "./gdsWriter";

/** Square ring 10 x 10 um with a 4 x 4 um hole: outer CCW, cut in at y = 5, hole CW, back out. */
const SQUARE_KEYHOLE: XY[] = [
	[0, 0],
	[10_000, 0],
	[10_000, 5000],
	[7000, 5000],
	[7000, 3000],
	[3000, 3000],
	[3000, 7000],
	[7000, 7000],
	[7000, 5000],
	[10_000, 5000],
	[10_000, 10_000],
	[0, 10_000],
];
const SQUARE_AREA = 100e6 - 16e6;

/** Diamond ring, outer half-diagonal 10 um, inner 5 um, cut along +x. */
const DIAMOND_KEYHOLE: XY[] = [
	[10_000, 0],
	[0, 10_000],
	[-10_000, 0],
	[0, -10_000],
	[10_000, 0],
	[5000, 0],
	[0, -5000],
	[-5000, 0],
	[0, 5000],
	[5000, 0],
];
const DIAMOND_AREA = 200e6 - 50e6;

const trench = JSON.parse(
	readFileSync(
		join(process.cwd(), "tests/fixtures/devlog-008/hu2025a_crossing_trench_keyhole.json"),
		"utf8",
	),
) as { area_nm2: number; points: XY[] };

function flat(points: readonly XY[]): Float64Array {
	return Float64Array.from(points.flat());
}

function covers(
	xy: ArrayLike<number>,
	indices: ArrayLike<number>,
	px: number,
	py: number,
): boolean {
	for (let t = 0; t + 2 < indices.length; t += 3) {
		const v = [indices[t], indices[t + 1], indices[t + 2]].map((i) => [
			xy[2 * (i as number)] as number,
			xy[2 * (i as number) + 1] as number,
		]) as [number, number][];
		const [a, b, c] = v as [[number, number], [number, number], [number, number]];
		const d1 = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
		const d2 = (c[0] - b[0]) * (py - b[1]) - (c[1] - b[1]) * (px - b[0]);
		const d3 = (a[0] - c[0]) * (py - c[1]) - (a[1] - c[1]) * (px - c[0]);
		if ((d1 > 0 && d2 > 0 && d3 > 0) || (d1 < 0 && d2 < 0 && d3 < 0)) return true;
	}
	return false;
}

const CASES = [
	{ name: "square ring", points: SQUARE_KEYHOLE, area: SQUARE_AREA, centre: [5000, 5000] },
	{ name: "diamond ring", points: DIAMOND_KEYHOLE, area: DIAMOND_AREA, centre: [0, 0] },
	{
		name: "hu2025a crossing trench (earcut filled its hole)",
		points: trench.points,
		area: trench.area_nm2,
		centre: [0, 0],
	},
] as const;

describe("keyhole rings", () => {
	it("splits a keyhole at its cut into the outer loop and the hole", () => {
		const loops = splitKeyholeLoops(flat(SQUARE_KEYHOLE), SQUARE_KEYHOLE.length);
		expect(loops).toEqual([
			[0, 1, 9, 10, 11],
			[3, 4, 5, 6, 7],
		]);
		expect(splitKeyholeLoops(flat(SQUARE_KEYHOLE.slice(0, 4)), 4)).toBeNull();
	});

	for (const { name, points, area, centre } of CASES) {
		it(`${name}: both triangulators cover the ring area and leave the centre empty`, () => {
			const xy = flat(points);
			const result = triangulateRing(xy, points.length);
			expect(result.triangleDoubleArea / 2).toBeCloseTo(area, -1);
			expect(covers(xy, result.indices, centre[0], centre[1])).toBe(false);
			const legacy = earClipRing(xy);
			expect(legacy.fallback).toBe(false);
			expect(trianglesDoubleArea(xy, legacy.indices) / 2).toBeCloseTo(area, -1);
			expect(covers(xy, legacy.indices, centre[0], centre[1])).toBe(false);
		});
	}

	it("a GDS with keyhole rings loads as rings: no area mismatch, empty centres", () => {
		const gds = new GDSWriter().beginLibrary().beginCell("TOP");
		gds.boundary(2, 6, SQUARE_KEYHOLE);
		gds.boundary(
			2,
			6,
			DIAMOND_KEYHOLE.map(([x, y]) => [x + 30_000, y] as XY),
		);
		gds.boundary(
			2,
			6,
			trench.points.map(([x, y]) => [x, y + 30_000] as XY),
		);
		gds.endCell();
		const geometry = readGDSGeometry(gds.endLibrary().bytes());
		const id = geometry.idByName.get("TOP") as number;
		const batch = geometry.cells[id]?.batches[0];
		if (!batch) throw new Error("no batch");
		expect(batch.polygonCount).toBe(3);
		const centres = [
			[5000, 5000],
			[30_000, 0],
			[0, 30_000],
		] as const;
		for (let p = 0; p < 3; p++) {
			expect((batch.polygonFlags[p] as number) & POLY_FLAG_AREA_MISMATCH).toBe(0);
			// Positions are cell-local minus the cell origin; locate the centre through the bbox.
			const v0 = batch.polygonVertexStart[p] as number;
			const v1 = batch.polygonVertexStart[p + 1] as number;
			let minX = Number.POSITIVE_INFINITY;
			let minY = Number.POSITIVE_INFINITY;
			for (let v = v0; v < v1; v++) {
				minX = Math.min(minX, batch.positions[2 * v] as number);
				minY = Math.min(minY, batch.positions[2 * v + 1] as number);
			}
			const cx = minX + (centres[p]?.[0] as number) - (batch.polygonBBox[4 * p] as number);
			const cy = minY + (centres[p]?.[1] as number) - (batch.polygonBBox[4 * p + 1] as number);
			const tris = batch.triangles.subarray(
				batch.polygonTriangleStart[p] as number,
				batch.polygonTriangleStart[p + 1] as number,
			);
			expect(covers(batch.positions, tris, cx, cy)).toBe(false);
			expect(tris.length).toBeGreaterThan(0);
		}
	});
});
