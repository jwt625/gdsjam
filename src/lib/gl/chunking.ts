/**
 * Spatial chunks for large flat cells (DevLog-008-02, Wave 1).
 *
 * A cell with many local polygons or a large local extent is split into
 * tiles. Every tile becomes a draw unit with its own float64 origin, so
 * - the traversal culls (or proxies) each chunk on its own, and
 * - float32 positions stay relative to a nearby origin: they are exact for
 *   integer DBU while a chunk's extent stays below 2^24 DBU.
 *
 * Polygons are never split: a polygon belongs to the tile that contains its
 * bbox center, and a chunk's bbox is the union of its polygons' bboxes.
 */

import type { RenderBatch } from "./renderSource";

/** Cells with fewer local polygons and a smaller extent are not chunked. */
export const CHUNK_MIN_POLYGONS = 16_384;
/** Largest tile side, DBU (float32 is exact for integers up to 2^24). */
export const CHUNK_MAX_TILE_DBU = 2 ** 22;
/** Target polygons per chunk. */
export const CHUNK_TARGET_POLYGONS = 4_096;
/** At most CHUNK_MAX_TILES_PER_AXIS^2 tiles per cell. */
export const CHUNK_MAX_TILES_PER_AXIS = 64;

export interface TileGrid {
	minX: number;
	minY: number;
	size: number;
	nx: number;
	ny: number;
}

/** Tile grid for a cell, or null when the cell does not need chunks. */
export function chunkGrid(bbox: ArrayLike<number>, polygonCount: number): TileGrid | null {
	const minX = bbox[0] as number;
	const minY = bbox[1] as number;
	const width = (bbox[2] as number) - minX;
	const height = (bbox[3] as number) - minY;
	if (!(width >= 0 && height >= 0) || polygonCount <= 1) return null;
	const extent = Math.max(width, height);
	if (polygonCount < CHUNK_MIN_POLYGONS && extent <= CHUNK_MAX_TILE_DBU) return null;
	const chunks = Math.max(1, Math.ceil(polygonCount / CHUNK_TARGET_POLYGONS));
	let size = Math.sqrt((Math.max(width, 1) * Math.max(height, 1)) / chunks);
	size = Math.min(size, CHUNK_MAX_TILE_DBU);
	size = Math.max(size, extent / CHUNK_MAX_TILES_PER_AXIS, 1);
	const nx = Math.max(1, Math.ceil(width / size));
	const ny = Math.max(1, Math.ceil(height / size));
	if (nx * ny <= 1) return null;
	return { minX, minY, size, nx, ny };
}

export function tileOf(grid: TileGrid, x: number, y: number): number {
	const i = Math.min(grid.nx - 1, Math.max(0, Math.floor((x - grid.minX) / grid.size)));
	const j = Math.min(grid.ny - 1, Math.max(0, Math.floor((y - grid.minY) / grid.size)));
	return j * grid.nx + i;
}

export interface Chunk {
	/** Float64 origin of the chunk's positions (cell-local DBU). */
	origin: Float64Array;
	/** Union of the chunk's polygon bboxes (cell-local DBU). */
	bbox: Float64Array;
	batches: RenderBatch[];
	polygons: number;
}

/** Index p such that starts[p] <= v < starts[p + 1]. */
function polygonOfVertex(starts: Uint32Array, v: number): number {
	let lo = 0;
	let hi = starts.length - 2;
	while (lo < hi) {
		const mid = (lo + hi + 1) >>> 1;
		if ((starts[mid] as number) <= v) lo = mid;
		else hi = mid - 1;
	}
	return lo;
}

/**
 * Split `batches` (positions relative to `baseOrigin`) into per-tile batches
 * with per-chunk origins. Rebasing runs in float64, so it is exact whenever
 * the input positions are.
 */
export function splitBatchesByTile(
	batches: readonly RenderBatch[],
	baseOrigin: ArrayLike<number>,
	grid: TileGrid,
): Chunk[] {
	const tiles = grid.nx * grid.ny;
	const tileBBox = new Float64Array(4 * tiles);
	for (let t = 0; t < tiles; t++) {
		tileBBox[4 * t] = Number.POSITIVE_INFINITY;
		tileBBox[4 * t + 1] = Number.POSITIVE_INFINITY;
		tileBBox[4 * t + 2] = Number.NEGATIVE_INFINITY;
		tileBBox[4 * t + 3] = Number.NEGATIVE_INFINITY;
	}
	const tilePolygons = new Uint32Array(tiles);
	// Pass 1: tile of every polygon, tile bboxes.
	const polygonTiles = batches.map((batch) => {
		const count = Math.max(0, batch.polygonVertexStart.length - 1);
		const out = new Uint32Array(count);
		const bb = batch.polygonBBox;
		for (let p = 0; p < count; p++) {
			const minX = bb[4 * p] as number;
			const minY = bb[4 * p + 1] as number;
			const maxX = bb[4 * p + 2] as number;
			const maxY = bb[4 * p + 3] as number;
			const t = tileOf(grid, (minX + maxX) / 2, (minY + maxY) / 2);
			out[p] = t;
			tilePolygons[t] = (tilePolygons[t] as number) + 1;
			if (minX < (tileBBox[4 * t] as number)) tileBBox[4 * t] = minX;
			if (minY < (tileBBox[4 * t + 1] as number)) tileBBox[4 * t + 1] = minY;
			if (maxX > (tileBBox[4 * t + 2] as number)) tileBBox[4 * t + 2] = maxX;
			if (maxY > (tileBBox[4 * t + 3] as number)) tileBBox[4 * t + 3] = maxY;
		}
		return out;
	});

	const chunkOfTile = new Int32Array(tiles).fill(-1);
	const chunks: Chunk[] = [];
	for (let t = 0; t < tiles; t++) {
		if (tilePolygons[t] === 0) continue;
		chunkOfTile[t] = chunks.length;
		chunks.push({
			origin: new Float64Array([tileBBox[4 * t] as number, tileBBox[4 * t + 1] as number]),
			bbox: tileBBox.slice(4 * t, 4 * t + 4),
			batches: [],
			polygons: tilePolygons[t] as number,
		});
	}

	const bx = baseOrigin[0] as number;
	const by = baseOrigin[1] as number;
	batches.forEach((batch, b) => {
		const tilesOf = polygonTiles[b] as Uint32Array;
		const count = tilesOf.length;
		if (count === 0) return;
		const vs = batch.polygonVertexStart;
		const ts = batch.polygonTriangleStart;
		// Pass 2: sizes per chunk for this layer.
		const nChunks = chunks.length;
		const polys = new Uint32Array(nChunks);
		const verts = new Uint32Array(nChunks);
		const tris = new Uint32Array(nChunks);
		const edgeCounts = new Uint32Array(nChunks);
		for (let p = 0; p < count; p++) {
			const c = chunkOfTile[tilesOf[p] as number] as number;
			polys[c] = (polys[c] as number) + 1;
			verts[c] = (verts[c] as number) + (vs[p + 1] as number) - (vs[p] as number);
			tris[c] = (tris[c] as number) + (ts[p + 1] as number) - (ts[p] as number);
		}
		const edges = batch.edges;
		const edgeChunk = new Int32Array(edges.length / 2);
		for (let e = 0; e < edgeChunk.length; e++) {
			const p = polygonOfVertex(vs, edges[2 * e] as number);
			const c = chunkOfTile[tilesOf[p] as number] as number;
			edgeChunk[e] = c;
			edgeCounts[c] = (edgeCounts[c] as number) + 1;
		}
		// Allocate the per-chunk batches of this layer.
		const out: (RenderBatch & { cursorP: number; cursorV: number; cursorT: number })[] = [];
		const outIndex = new Int32Array(nChunks).fill(-1);
		for (let c = 0; c < nChunks; c++) {
			if (polys[c] === 0) continue;
			outIndex[c] = out.length;
			out.push({
				layerId: batch.layerId,
				origin: (chunks[c] as Chunk).origin,
				positions: new Float32Array(2 * (verts[c] as number)),
				triangles: new Uint32Array(tris[c] as number),
				edges: new Uint32Array(2 * (edgeCounts[c] as number)),
				polygonVertexStart: new Uint32Array((polys[c] as number) + 1),
				polygonTriangleStart: new Uint32Array((polys[c] as number) + 1),
				polygonBBox: new Float64Array(4 * (polys[c] as number)),
				cursorP: 0,
				cursorV: 0,
				cursorT: 0,
			});
		}
		// Vertex remap old -> new index within its chunk batch.
		const remap = new Uint32Array(batch.positions.length / 2);
		const pos = batch.positions;
		const tri = batch.triangles;
		for (let p = 0; p < count; p++) {
			const c = chunkOfTile[tilesOf[p] as number] as number;
			const target = out[outIndex[c] as number] as (typeof out)[number];
			const ox = (target.origin as Float64Array)[0] as number;
			const oy = (target.origin as Float64Array)[1] as number;
			const k = target.cursorP;
			target.polygonVertexStart[k] = target.cursorV;
			target.polygonTriangleStart[k] = target.cursorT;
			for (let q = 0; q < 4; q++)
				target.polygonBBox[4 * k + q] = batch.polygonBBox[4 * p + q] as number;
			const v0 = vs[p] as number;
			const v1 = vs[p + 1] as number;
			for (let v = v0; v < v1; v++) {
				const nv = target.cursorV + (v - v0);
				remap[v] = nv;
				// Float64 rebase: exact for integer DBU when the input was exact.
				target.positions[2 * nv] = bx + (pos[2 * v] as number) - ox;
				target.positions[2 * nv + 1] = by + (pos[2 * v + 1] as number) - oy;
			}
			const t0 = ts[p] as number;
			const t1 = ts[p + 1] as number;
			for (let t = t0; t < t1; t++) {
				target.triangles[target.cursorT + (t - t0)] = remap[tri[t] as number] as number;
			}
			target.cursorP = k + 1;
			target.cursorV += v1 - v0;
			target.cursorT += t1 - t0;
		}
		const edgeCursor = new Uint32Array(nChunks);
		for (let e = 0; e < edgeChunk.length; e++) {
			const c = edgeChunk[e] as number;
			const target = out[outIndex[c] as number] as (typeof out)[number];
			const slot = edgeCursor[c] as number;
			target.edges[2 * slot] = remap[edges[2 * e] as number] as number;
			target.edges[2 * slot + 1] = remap[edges[2 * e + 1] as number] as number;
			edgeCursor[c] = slot + 1;
		}
		for (let c = 0; c < nChunks; c++) {
			const index = outIndex[c] as number;
			if (index < 0) continue;
			const target = out[index] as (typeof out)[number];
			target.polygonVertexStart[target.cursorP] = target.cursorV;
			target.polygonTriangleStart[target.cursorP] = target.cursorT;
			const { cursorP: _p, cursorV: _v, cursorT: _t, ...result } = target;
			(chunks[c] as Chunk).batches.push(result);
		}
	});
	return chunks;
}
