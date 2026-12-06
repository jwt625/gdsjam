import { describe, expect, it } from "vitest";
import { CHUNK_MAX_TILE_DBU, chunkGrid } from "../../src/lib/gl/chunking";
import { pickAll } from "../../src/lib/gl/picking";
import { type PreparedScene, prepareScene, visibilityMask } from "../../src/lib/gl/prepareScene";
import type { RenderBatch, RenderSource } from "../../src/lib/gl/renderSource";
import { validateRenderSource } from "../../src/lib/gl/renderSource";
import { flatScene } from "../../src/lib/gl/syntheticScenes";
import { type Camera, FrameBuilder, INSTANCE_STRIDE } from "../../src/lib/gl/traversal";

// DevLog-008-02 Wave 1: spatial chunks for large flat cells. flatScene(708) is
// one ~30 mm cell at 1 nm DBU (3e7 DBU > 2^24) with 501,264 rectangles.
const GRID = 708;
const POLYGONS = GRID * GRID;
const chunked = flatScene(GRID, true);
const plain = flatScene(GRID, false);

function allVisible(scene: PreparedScene): Uint32Array {
	return visibilityMask(scene, () => true);
}

function traverse(scene: PreparedScene, camera: Camera): FrameBuilder {
	const frame = new FrameBuilder();
	frame.traverse(scene, [{ cellId: 0 }], camera, {
		proxyPx: 3,
		maxFrameItems: 400_000,
		visible: allVisible(scene),
	});
	return frame;
}

/**
 * Max |reconstructed - exact| over the min corners of every drawn polygon:
 * world = camera + (hi + lo) + position, as the vertex shader adds it
 * (identity instance transform), compared with the float64 polygon bbox.
 */
function maxVertexError(scene: PreparedScene, frame: FrameBuilder, camera: Camera): number {
	let worst = 0;
	for (let run = 0; run < frame.runCount; run++) {
		const unit = frame.cellRuns[3 * run] as number;
		const first = frame.cellRuns[3 * run + 1] as number;
		const o = first * INSTANCE_STRIDE;
		const d = frame.instanceData;
		const tx = (d[o + 4] as number) + (d[o + 6] as number);
		const ty = (d[o + 5] as number) + (d[o + 7] as number);
		for (const batch of scene.unitBatches[unit] as RenderBatch[]) {
			const starts = batch.polygonVertexStart;
			for (let p = 0; p + 1 < starts.length; p++) {
				let minX = Number.POSITIVE_INFINITY;
				let minY = Number.POSITIVE_INFINITY;
				for (let v = starts[p] as number; v < (starts[p + 1] as number); v++) {
					minX = Math.min(minX, camera.centerX + tx + (batch.positions[2 * v] as number));
					minY = Math.min(minY, camera.centerY + ty + (batch.positions[2 * v + 1] as number));
				}
				worst = Math.max(
					worst,
					Math.abs(minX - (batch.polygonBBox[4 * p] as number)),
					Math.abs(minY - (batch.polygonBBox[4 * p + 1] as number)),
				);
			}
		}
	}
	return worst;
}

function farCornerCamera(source: RenderSource): Camera {
	const bb = source.cells[0]?.localBBox as Float64Array;
	return {
		centerX: (bb[2] as number) - 30_000,
		centerY: (bb[3] as number) - 20_000,
		scale: 0.01,
		widthCss: 1440,
		heightCss: 900,
	};
}

describe("spatial chunks for large flat cells", () => {
	it("the synthetic cell is beyond float32's exact-integer range", () => {
		const bb = plain.cells[0]?.localBBox as Float64Array;
		expect((bb[2] as number) - (bb[0] as number)).toBeGreaterThan(2 ** 24);
		expect(validateRenderSource(chunked)).toEqual([]);
		expect(validateRenderSource(plain)).toEqual([]);
		expect(chunkGrid(bb, 100)).not.toBeNull();
		expect(chunkGrid([0, 0, 1000, 1000], 100)).toBeNull();
	});

	it("builder chunks: every batch has an origin, positions are exact small integers", () => {
		const cell = chunked.cells[0];
		if (!cell) throw new Error("no cell");
		let polygons = 0;
		let missingOrigin = 0;
		let cornerMismatch = 0;
		let nonInteger = 0;
		let maxAbs = 0;
		for (const batch of cell.batches) {
			if (!batch.origin) {
				missingOrigin++;
				continue;
			}
			polygons += batch.polygonVertexStart.length - 1;
			const origin = batch.origin;
			for (let p = 0; p + 1 < batch.polygonVertexStart.length; p++) {
				const v = batch.polygonVertexStart[p] as number;
				// Rect vertex 0 is (x0, y0) = the polygon's bbox min corner.
				if (
					(origin[0] as number) + (batch.positions[2 * v] as number) !== batch.polygonBBox[4 * p] ||
					(origin[1] as number) + (batch.positions[2 * v + 1] as number) !==
						batch.polygonBBox[4 * p + 1]
				) {
					cornerMismatch++;
				}
			}
			for (const value of batch.positions) {
				if (!Number.isInteger(value)) nonInteger++;
				maxAbs = Math.max(maxAbs, Math.abs(value));
			}
		}
		expect({ missingOrigin, cornerMismatch, nonInteger }).toEqual({
			missingOrigin: 0,
			cornerMismatch: 0,
			nonInteger: 0,
		});
		expect(maxAbs).toBeLessThan(2 * CHUNK_MAX_TILE_DBU);
		expect(polygons).toBe(POLYGONS);
	});

	it("an unchunked float32 store is not exact beyond 2^24 DBU (why chunk origins matter)", () => {
		const cell = plain.cells[0];
		if (!cell) throw new Error("no cell");
		let inexact = 0;
		for (const batch of cell.batches) {
			expect(batch.origin).toBeUndefined();
			for (let p = 0; p + 1 < batch.polygonVertexStart.length; p++) {
				const v = batch.polygonVertexStart[p] as number;
				const x = (cell.origin[0] as number) + (batch.positions[2 * v] as number);
				if (x !== batch.polygonBBox[4 * p]) inexact++;
			}
		}
		expect(inexact).toBeGreaterThan(0);
	});

	it("prepareScene units: builder chunks become units, render-time split preserves geometry", () => {
		const a = prepareScene(chunked);
		expect(a.unitCount).toBeGreaterThan(a.cellCount + 100);
		expect(a.unitBatches[0]).toEqual([]);
		let total = 0;
		for (let u = a.cellCount; u < a.unitCount; u++) total += a.unitPolygons[u] as number;
		expect(total).toBe(POLYGONS);

		const b = prepareScene(plain);
		expect(b.unitCount).toBeGreaterThan(b.cellCount + 100);
		const source = plain.cells[0];
		if (!source) throw new Error("no cell");
		const sums = (
			batches: readonly RenderBatch[],
			origin: (batch: RenderBatch) => ArrayLike<number>,
		) => {
			let sx = 0;
			let sy = 0;
			let vertices = 0;
			let triangles = 0;
			let edges = 0;
			for (const batch of batches) {
				const o = origin(batch);
				for (let v = 0; v < batch.positions.length / 2; v++) {
					sx += (o[0] as number) + (batch.positions[2 * v] as number);
					sy += (o[1] as number) + (batch.positions[2 * v + 1] as number);
				}
				vertices += batch.positions.length / 2;
				triangles += batch.triangles.length;
				edges += batch.edges.length;
			}
			return { sx, sy, vertices, triangles, edges };
		};
		const before = sums(source.batches, () => source.origin);
		const chunkBatches: RenderBatch[] = [];
		for (let u = b.cellCount; u < b.unitCount; u++) chunkBatches.push(...(b.unitBatches[u] ?? []));
		const after = sums(chunkBatches, (batch) => batch.origin as Float64Array);
		expect(after).toEqual(before);
		// Rebased triangles still reference their own polygon's vertices.
		for (const batch of chunkBatches.slice(0, 50)) {
			for (let p = 0; p + 1 < batch.polygonVertexStart.length; p++) {
				const v0 = batch.polygonVertexStart[p] as number;
				const v1 = batch.polygonVertexStart[p + 1] as number;
				for (
					let t = batch.polygonTriangleStart[p] as number;
					t < (batch.polygonTriangleStart[p + 1] as number);
					t++
				) {
					const index = batch.triangles[t] as number;
					expect(index >= v0 && index < v1).toBe(true);
				}
			}
		}
	}, 60_000); // heavy correctness check; slow on shared CI runners

	it("per-chunk culling: a zoomed view draws a small fraction of the cell", () => {
		const camera = farCornerCamera(chunked);
		const whole = traverse(prepareScene(plain, { chunking: false }), camera);
		const parts = traverse(prepareScene(chunked), camera);
		let wholePolygons = 0;
		for (let run = 0; run < whole.runCount; run++)
			wholePolygons += POLYGONS * (whole.cellRuns[3 * run + 2] as number);
		const a = prepareScene(chunked);
		let partPolygons = 0;
		for (let run = 0; run < parts.runCount; run++) {
			partPolygons +=
				(a.unitPolygons[parts.cellRuns[3 * run] as number] as number) *
				(parts.cellRuns[3 * run + 2] as number);
		}
		expect(wholePolygons).toBe(POLYGONS);
		expect(partPolygons).toBeGreaterThan(0);
		expect(partPolygons).toBeLessThan(POLYGONS / 50);
	});

	it("relative-to-eye vertices at the far corner are exact with chunk origins", () => {
		const camera = { ...farCornerCamera(chunked), scale: 4 };
		const a = prepareScene(chunked);
		const frame = traverse(a, camera);
		expect(frame.runCount).toBeGreaterThan(0);
		expect(maxVertexError(a, frame, camera)).toBeLessThan(1e-3);
		// Without chunk origins the same view is off by whole DBU.
		const b = prepareScene(plain, { chunking: false });
		const frameB = traverse(b, camera);
		expect(maxVertexError(b, frameB, camera)).toBeGreaterThanOrEqual(1);
	});

	it("picking resolves polygons of a chunked cell with their batch origin", () => {
		const a = prepareScene(chunked);
		const bb = chunked.cells[0]?.localBBox as Float64Array;
		// Last rectangle (i = j = 707): x0 = 707*42373 + 1 + 2*(707 % 7), y0 = 707*42373 + 3 + 2*(707 % 5).
		const x0 = 707 * 42_373 + 1 + 2 * (707 % 7);
		const y0 = 707 * 42_373 + 3 + 2 * (707 % 5);
		expect(bb[0]).toBe(1);
		const layerRank = new Int32Array(a.layerCount);
		a.layerDrawOrder.forEach((layerId, rank) => {
			layerRank[layerId] = rank;
		});
		const chains = pickAll(
			{
				scene: a,
				roots: [0],
				worldX: x0 + 5,
				worldY: y0 + 5,
				scale: 4,
				proxyPx: 3,
				visible: allVisible(a),
				layerRank,
			},
			{ tolerancePx: 0 },
		);
		const leaf = chains[0]?.[0];
		expect(leaf?.kind).toBe("polygon");
		const batch = chunked.cells[0]?.batches[leaf?.batchIndex as number] as RenderBatch;
		expect(batch.polygonBBox[4 * (leaf?.polygonIndex as number)]).toBe(x0);
		expect(batch.polygonBBox[4 * (leaf?.polygonIndex as number) + 1]).toBe(y0);
	});
});
