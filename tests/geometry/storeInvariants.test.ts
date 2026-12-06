import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readGDSGeometry } from "../../src/lib/geometry/binaryReader";
import { ringDoubleArea } from "../../src/lib/geometry/triangulate";
import {
	type LayoutGeometry,
	POLY_FLAG_AREA_MISMATCH,
	POLY_FLAG_DUPLICATE_VERTEX,
	POLY_FLAG_POLYLINE,
	POLY_FLAG_UNCLOSED,
	POLY_FLAG_ZERO_AREA,
} from "../../src/lib/geometry/types";
import { GDSWriter, type XY } from "./gdsWriter";

async function gdsFiles(directory: string): Promise<string[]> {
	const out: string[] = [];
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const path = resolve(directory, entry.name);
		if (entry.isDirectory()) out.push(...(await gdsFiles(path)));
		else if (entry.name.endsWith(".gds")) out.push(path);
	}
	return out.sort();
}

interface AreaReport {
	polygons: number;
	checked: number;
	flagged: number;
	maxRelativeError: number;
}

/** Structural invariants of every batch plus triangle-area vs shoelace-area per polygon. */
function checkStore(geometry: LayoutGeometry): AreaReport {
	const report: AreaReport = { polygons: 0, checked: 0, flagged: 0, maxRelativeError: 0 };
	let ring = new Float64Array(64);
	for (const cell of geometry.cells) {
		let previousLayer = -1;
		let polygonsInCell = 0;
		for (const batch of cell.batches) {
			expect(batch.layerId).toBeGreaterThan(previousLayer);
			previousLayer = batch.layerId;
			const n = batch.polygonCount;
			polygonsInCell += n;
			expect(batch.polygonVertexStart.length).toBe(n + 1);
			expect(batch.polygonTriangleStart.length).toBe(n + 1);
			expect(batch.polygonVertexStart[n]).toBe(batch.vertexCount);
			expect(batch.positions.length).toBe(2 * batch.vertexCount);
			expect(batch.polygonTriangleStart[n]).toBe(batch.triangles.length);
			expect(batch.edges.length).toBe(2 * batch.vertexCount);
			for (const index of batch.triangles) expect(index).toBeLessThan(batch.vertexCount);
			for (let p = 0; p < n; p++) {
				report.polygons++;
				const v0 = batch.polygonVertexStart[p] as number;
				const v1 = batch.polygonVertexStart[p + 1] as number;
				const count = v1 - v0;
				const flags = batch.polygonFlags[p] as number;
				// Edges owned by polygon p stay inside its vertex range.
				for (let e = 2 * v0; e < 2 * v1; e++) {
					expect(batch.edges[e]).toBeGreaterThanOrEqual(v0);
					expect(batch.edges[e]).toBeLessThan(v1);
				}
				// Positions + origin reproduce the polygon bbox exactly (integer DBU, extent < 2^24).
				let minX = Number.POSITIVE_INFINITY;
				let maxX = Number.NEGATIVE_INFINITY;
				if (ring.length < 2 * count) ring = new Float64Array(4 * count);
				for (let v = 0; v < count; v++) {
					const x = (cell.origin[0] as number) + (batch.positions[2 * (v0 + v)] as number);
					const y = (cell.origin[1] as number) + (batch.positions[2 * (v0 + v) + 1] as number);
					ring[2 * v] = x;
					ring[2 * v + 1] = y;
					minX = Math.min(minX, x);
					maxX = Math.max(maxX, x);
				}
				expect(Math.abs(minX - (batch.polygonBBox[4 * p] as number))).toBeLessThan(1e-3);
				expect(Math.abs(maxX - (batch.polygonBBox[4 * p + 2] as number))).toBeLessThan(1e-3);
				if (flags & POLY_FLAG_POLYLINE) {
					expect(
						(batch.polygonTriangleStart[p + 1] as number) -
							(batch.polygonTriangleStart[p] as number),
					).toBe(0);
					continue;
				}
				const shoelace = Math.abs(ringDoubleArea(ring, 0, count)) / 2;
				let triangles = 0;
				for (
					let t = batch.polygonTriangleStart[p] as number;
					t < (batch.polygonTriangleStart[p + 1] as number);
					t += 3
				) {
					const a = batch.triangles[t] as number;
					const b = batch.triangles[t + 1] as number;
					const c = batch.triangles[t + 2] as number;
					const ax = batch.positions[2 * a] as number;
					const ay = batch.positions[2 * a + 1] as number;
					triangles +=
						Math.abs(
							((batch.positions[2 * b] as number) - ax) *
								((batch.positions[2 * c + 1] as number) - ay) -
								((batch.positions[2 * c] as number) - ax) *
									((batch.positions[2 * b + 1] as number) - ay),
						) / 2;
				}
				if (flags & (POLY_FLAG_AREA_MISMATCH | POLY_FLAG_ZERO_AREA)) {
					report.flagged++;
					continue;
				}
				report.checked++;
				const relative = Math.abs(triangles - shoelace) / shoelace;
				report.maxRelativeError = Math.max(report.maxRelativeError, relative);
				// Float32 positions: relative area error bounded by a few float32 ulps of the cell extent.
				expect(relative, `${cell.name} polygon ${batch.polygonOrdinal[p]}`).toBeLessThan(1e-4);
			}
		}
		expect(polygonsInCell).toBe(cell.polygonCount);
	}
	return report;
}

const fixtureFiles = await gdsFiles(resolve(process.cwd(), "tests/fixtures"));

describe("store invariants and triangle-area = shoelace area", () => {
	for (const file of fixtureFiles) {
		it(basename(file), async () => {
			const report = checkStore(readGDSGeometry(new Uint8Array(await readFile(file))));
			expect(report.flagged).toBe(0);
		});
	}

	it("concave, keyhole, collinear, duplicate-vertex, and self-intersecting rings", () => {
		const gds = new GDSWriter().beginLibrary("SHAPES");
		const lShape: XY[] = [
			[0, 0],
			[300, 0],
			[300, 100],
			[100, 100],
			[100, 300],
			[0, 300],
		];
		const uShape: XY[] = [
			[0, 0],
			[300, 0],
			[300, 300],
			[200, 300],
			[200, 100],
			[100, 100],
			[100, 300],
			[0, 300],
		];
		// Square with a square hole, joined by a zero-width cut (self-touching keyhole as written by boolean tools).
		const keyhole: XY[] = [
			[0, 0],
			[400, 0],
			[400, 400],
			[0, 400],
			[0, 200],
			[100, 200],
			[100, 300],
			[300, 300],
			[300, 100],
			[100, 100],
			[100, 200],
			[0, 200],
		];
		const collinearEdge: XY[] = [
			[0, 0],
			[100, 0],
			[200, 0],
			[200, 100],
			[0, 100],
		];
		const duplicate: XY[] = [
			[0, 0],
			[100, 0],
			[100, 0],
			[100, 100],
			[0, 100],
		];
		const zeroArea: XY[] = [
			[0, 0],
			[100, 0],
			[200, 0],
			[50, 0],
		];
		const bowtie: XY[] = [
			[0, 0],
			[200, 200],
			[200, 0],
			[0, 100],
		];
		gds.beginCell("SHAPES");
		for (const ring of [lShape, uShape, keyhole, collinearEdge, duplicate, zeroArea, bowtie])
			gds.boundary(1, 0, ring);
		gds.boundary(
			1,
			0,
			[
				[0, 0],
				[50, 0],
				[50, 50],
			],
			false,
		);
		gds.endCell();
		const geometry = readGDSGeometry(gds.endLibrary().bytes());
		const report = checkStore(geometry);
		expect(report.polygons).toBe(8);
		expect(report.checked).toBe(6);
		const batch = geometry.cells[0]?.batches[0];
		const flags = [...(batch?.polygonFlags ?? [])].map((value) => value ?? 0);
		expect((flags[4] as number) & POLY_FLAG_DUPLICATE_VERTEX).toBeTruthy();
		expect((flags[5] as number) & POLY_FLAG_ZERO_AREA).toBeTruthy();
		expect((flags[6] as number) & POLY_FLAG_AREA_MISMATCH).toBeTruthy();
		expect((flags[7] as number) & POLY_FLAG_UNCLOSED).toBeTruthy();
		expect(geometry.issues.counts).toEqual({
			"duplicate-vertices": 1,
			"zero-area-polygon": 1,
			"self-intersecting-polygon": 1,
			"unclosed-boundary": 1,
		});
		// Keyhole: outer 400^2 minus hole 200^2.
		const v0 = batch?.polygonVertexStart[2] as number;
		const v1 = batch?.polygonVertexStart[3] as number;
		expect(v1 - v0).toBe(12);
		// Nothing dropped: every shape with three unique points is kept and reported.
		expect(geometry.cells[0]?.polygonCount).toBe(8);
		expect(geometry.statistics.closingVerticesRemoved).toBe(7);
	});

	const localFiles = (process.env.GDSJAM_LOCAL_GDS ?? "")
		.split(":")
		.filter((file) => file && existsSync(file));
	for (const file of localFiles) {
		it(`local: ${basename(file)}`, { timeout: 300_000 }, async () => {
			const report = checkStore(readGDSGeometry(new Uint8Array(await readFile(file))));
			console.log(`[area] ${basename(file)} ${JSON.stringify(report)}`);
		});
	}
});
