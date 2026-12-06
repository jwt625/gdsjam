/**
 * Derived, render-time data for a RenderSource (DevLog-008-02): hierarchy
 * guards, recomputed hierarchical bboxes, subtree layer masks, dominant
 * proxy layer, layer draw order and colors.
 */

import { type Chunk, chunkGrid, splitBatchesByTile } from "./chunking";
import { analyzeHierarchy } from "./hierarchy";
import {
	batchPolygonCount,
	REF_KIND_AREF,
	type RenderBatch,
	type RenderCell,
	type RenderSource,
} from "./renderSource";

export interface PreparedScene {
	source: RenderSource;
	cellCount: number;
	layerCount: number;
	/** 4 per cell (cell as root, identity parent). */
	hbbox: Float64Array;
	skipRef: Uint8Array[];
	unresolvedRefs: number;
	cycleRefs: number;
	tainted: Uint8Array;
	/** 1 when the cell has local geometry. */
	hasLocal: Uint8Array;
	/** 1 when the cell has no usable references (leaf). */
	isLeaf: Uint8Array;
	/** Layer bitset words per cell. */
	maskWords: number;
	/** Local layers, `maskWords` words per cell. */
	localMask: Uint32Array;
	/** Local and descendant layers, `maskWords` words per cell. */
	subtreeMask: Uint32Array;
	/** Proxy color layer per cell (largest area estimate), -1 when the subtree is empty. */
	dominantLayer: Int32Array;
	/** Draw order: layer ids sorted by (layer, datatype). */
	layerDrawOrder: Int32Array;
	/** Linear RGB in 0..1, 3 per layer. */
	layerRGB: Float32Array;
	/** Local polygon count per cell (all layers). */
	localPolygons: Uint32Array;
	/**
	 * Draw units. Unit u < cellCount is cell u's unchunked local geometry
	 * (positions relative to the cell origin); units >= cellCount are spatial
	 * chunks of large cells (own origin, own bbox). Instance runs, GPU batches
	 * and the minimap are keyed by unit.
	 */
	unitCount: number;
	unitBatches: RenderBatch[][];
	/** 2 per unit: float64 origin of the unit's positions (cell-local DBU). */
	unitOrigin: Float64Array;
	/** 4 per unit: cell-local bbox of the unit's geometry. */
	unitBBox: Float64Array;
	unitPolygons: Uint32Array;
	/** Layer bitset words per unit (`maskWords` each). */
	unitLocalMask: Uint32Array;
	/** Proxy layer per unit (largest polygon-bbox area), -1 when empty. */
	unitDominantLayer: Int32Array;
	/** Chunk units of cell c: unit ids [cellCount + chunkStart[c], cellCount + chunkStart[c + 1]). */
	chunkStart: Uint32Array;
}

export interface PrepareSceneOptions {
	/** Split large flat cells into spatial chunks (default true). */
	chunking?: boolean;
}

export function parseHexColor(color: string): [number, number, number] {
	const value = Number.parseInt(color.replace("#", ""), 16);
	if (!Number.isFinite(value)) return [0x4a / 255, 0x9e / 255, 1];
	return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

export function prepareScene(
	source: RenderSource,
	options: PrepareSceneOptions = {},
): PreparedScene {
	const cellCount = source.cells.length;
	const layerCount = source.layers.length;
	const info = analyzeHierarchy(source.cells);
	const maskWords = Math.max(1, Math.ceil(layerCount / 32));
	const localMask = new Uint32Array(cellCount * maskWords);
	const subtreeMask = new Uint32Array(cellCount * maskWords);
	const hasLocal = new Uint8Array(cellCount);
	const isLeaf = new Uint8Array(cellCount);
	const localPolygons = new Uint32Array(cellCount);
	const dominantLayer = new Int32Array(cellCount).fill(-1);
	const dominantArea = new Float64Array(cellCount);

	const layerArea = new Float64Array(layerCount);
	for (let k = 0; k < cellCount; k++) {
		const cellId = info.postOrder[k] as number;
		const cell = source.cells[cellId] as RenderCell;
		const base = cellId * maskWords;
		let bestLayer = -1;
		let bestArea = -1;
		layerArea.fill(0);
		let polygons = 0;
		for (const batch of cell.batches) {
			const count = Math.max(0, batch.polygonVertexStart.length - 1);
			if (count === 0 && batch.edges.length === 0) continue;
			polygons += count;
			localMask[base + (batch.layerId >>> 5)] =
				(localMask[base + (batch.layerId >>> 5)] as number) | (1 << (batch.layerId & 31));
			let area = 0;
			const bb = batch.polygonBBox;
			for (let p = 0; p < count; p++) {
				area +=
					Math.max(0, (bb[4 * p + 2] as number) - (bb[4 * p] as number)) *
						Math.max(0, (bb[4 * p + 3] as number) - (bb[4 * p + 1] as number)) +
					1e-12;
			}
			layerArea[batch.layerId] = (layerArea[batch.layerId] as number) + area;
		}
		localPolygons[cellId] = polygons;
		hasLocal[cellId] = polygons > 0 || cell.batches.some((b) => b.edges.length > 0) ? 1 : 0;
		for (let l = 0; l < layerCount; l++) {
			const area = layerArea[l] as number;
			if (area > bestArea && area > 0) {
				bestArea = area;
				bestLayer = l;
			}
		}
		for (let w = 0; w < maskWords; w++) subtreeMask[base + w] = localMask[base + w] as number;
		const refs = cell.refs;
		const skips = info.skipRef[cellId] as Uint8Array;
		let usableRefs = 0;
		for (let r = 0; r < refs.count; r++) {
			if (skips[r]) continue;
			const child = refs.child[r] as number;
			const childBase = child * maskWords;
			let any = 0;
			for (let w = 0; w < maskWords; w++) {
				const bits = subtreeMask[childBase + w] as number;
				any |= bits;
				subtreeMask[base + w] = (subtreeMask[base + w] as number) | bits;
			}
			if (!any) continue;
			usableRefs++;
			const childLayer = dominantLayer[child] as number;
			if (childLayer < 0) continue;
			const a = refs.affine;
			const det = Math.abs(
				(a[6 * r] as number) * (a[6 * r + 3] as number) -
					(a[6 * r + 1] as number) * (a[6 * r + 2] as number),
			);
			const elements =
				refs.kind[r] === REF_KIND_AREF ? (refs.cols[r] as number) * (refs.rows[r] as number) : 1;
			const area = (dominantArea[child] as number) * det * elements;
			if (area > bestArea) {
				bestArea = area;
				bestLayer = childLayer;
			}
		}
		isLeaf[cellId] = usableRefs === 0 ? 1 : 0;
		dominantLayer[cellId] = bestLayer;
		dominantArea[cellId] = Math.max(0, bestArea);
	}

	const layerDrawOrder = Int32Array.from(
		source.layers
			.map((layer, id) => ({ layer, id }))
			.sort((a, b) => a.layer.layer - b.layer.layer || a.layer.datatype - b.layer.datatype)
			.map((entry) => entry.id),
	);
	const layerRGB = new Float32Array(3 * layerCount);
	for (let l = 0; l < layerCount; l++) {
		const [r, g, b] = parseHexColor((source.layers[l] as { color: string }).color);
		layerRGB[3 * l] = r;
		layerRGB[3 * l + 1] = g;
		layerRGB[3 * l + 2] = b;
	}

	const units = buildUnits(source, maskWords, options.chunking ?? true);

	return {
		source,
		cellCount,
		layerCount,
		hbbox: info.hbbox,
		skipRef: info.skipRef,
		unresolvedRefs: info.unresolvedRefs,
		cycleRefs: info.cycleRefs,
		tainted: info.tainted,
		hasLocal,
		isLeaf,
		maskWords,
		localMask,
		subtreeMask,
		dominantLayer,
		layerDrawOrder,
		layerRGB,
		localPolygons,
		...units,
	};
}

type UnitFields = Pick<
	PreparedScene,
	| "unitCount"
	| "unitBatches"
	| "unitOrigin"
	| "unitBBox"
	| "unitPolygons"
	| "unitLocalMask"
	| "unitDominantLayer"
	| "chunkStart"
>;

function originKey(origin: Float64Array): string {
	return `${origin[0]},${origin[1]}`;
}

/** Group a cell's batches into draw units (see `PreparedScene.unitBatches`). */
function buildUnits(source: RenderSource, maskWords: number, chunking: boolean): UnitFields {
	const cellCount = source.cells.length;
	const own: RenderBatch[][] = [];
	const ownOrigin: Float64Array[] = [];
	const ownBBox: Float64Array[] = [];
	const chunkLists: Chunk[][] = [];
	for (let cellId = 0; cellId < cellCount; cellId++) {
		const cell = source.cells[cellId] as RenderCell;
		const plain: RenderBatch[] = [];
		const byOrigin = new Map<string, Chunk>();
		for (const batch of cell.batches) {
			if (!batch.origin) {
				plain.push(batch);
				continue;
			}
			const key = originKey(batch.origin);
			let chunk = byOrigin.get(key);
			if (!chunk) {
				chunk = {
					origin: batch.origin,
					bbox: new Float64Array([
						Number.POSITIVE_INFINITY,
						Number.POSITIVE_INFINITY,
						Number.NEGATIVE_INFINITY,
						Number.NEGATIVE_INFINITY,
					]),
					batches: [],
					polygons: 0,
				};
				byOrigin.set(key, chunk);
			}
			chunk.batches.push(batch);
			const count = batchPolygonCount(batch);
			chunk.polygons += count;
			const bb = batch.polygonBBox;
			for (let p = 0; p < count; p++) {
				chunk.bbox[0] = Math.min(chunk.bbox[0] as number, bb[4 * p] as number);
				chunk.bbox[1] = Math.min(chunk.bbox[1] as number, bb[4 * p + 1] as number);
				chunk.bbox[2] = Math.max(chunk.bbox[2] as number, bb[4 * p + 2] as number);
				chunk.bbox[3] = Math.max(chunk.bbox[3] as number, bb[4 * p + 3] as number);
			}
		}
		const chunks = [...byOrigin.values()];
		let plainPolygons = 0;
		for (const batch of plain) plainPolygons += batchPolygonCount(batch);
		const grid = chunking && plain.length > 0 ? chunkGrid(cell.localBBox, plainPolygons) : null;
		if (grid) {
			// Render-time split of an unchunked large cell (positions rebased in float64).
			const withEdgesOnly = plain.filter((batch) => batchPolygonCount(batch) === 0);
			chunks.push(...splitBatchesByTile(plain, cell.origin, grid));
			own.push(withEdgesOnly);
		} else {
			own.push(plain);
		}
		ownOrigin.push(cell.origin);
		ownBBox.push(cell.localBBox);
		chunkLists.push(chunks);
	}

	const chunkStart = new Uint32Array(cellCount + 1);
	let chunkTotal = 0;
	for (let c = 0; c < cellCount; c++) {
		chunkStart[c] = chunkTotal;
		chunkTotal += (chunkLists[c] as Chunk[]).length;
	}
	chunkStart[cellCount] = chunkTotal;
	const unitCount = cellCount + chunkTotal;
	const unitBatches: RenderBatch[][] = new Array(unitCount);
	const unitOrigin = new Float64Array(2 * unitCount);
	const unitBBox = new Float64Array(4 * unitCount);
	const unitPolygons = new Uint32Array(unitCount);
	const unitLocalMask = new Uint32Array(unitCount * maskWords);
	const unitDominantLayer = new Int32Array(unitCount).fill(-1);
	const area = new Float64Array(source.layers.length);
	const fill = (
		unit: number,
		batches: RenderBatch[],
		origin: ArrayLike<number>,
		bbox: ArrayLike<number>,
	) => {
		unitBatches[unit] = batches;
		unitOrigin[2 * unit] = origin[0] as number;
		unitOrigin[2 * unit + 1] = origin[1] as number;
		for (let k = 0; k < 4; k++) unitBBox[4 * unit + k] = bbox[k] as number;
		area.fill(0);
		let polygons = 0;
		for (const batch of batches) {
			const count = batchPolygonCount(batch);
			if (count === 0 && batch.edges.length === 0) continue;
			polygons += count;
			const w = unit * maskWords + (batch.layerId >>> 5);
			unitLocalMask[w] = (unitLocalMask[w] as number) | (1 << (batch.layerId & 31));
			const bb = batch.polygonBBox;
			let a = 0;
			for (let p = 0; p < count; p++) {
				a +=
					Math.max(0, (bb[4 * p + 2] as number) - (bb[4 * p] as number)) *
						Math.max(0, (bb[4 * p + 3] as number) - (bb[4 * p + 1] as number)) +
					1e-12;
			}
			area[batch.layerId] = (area[batch.layerId] as number) + a;
		}
		unitPolygons[unit] = polygons;
		let best = -1;
		let bestArea = 0;
		for (let l = 0; l < area.length; l++) {
			if ((area[l] as number) > bestArea) {
				bestArea = area[l] as number;
				best = l;
			}
		}
		unitDominantLayer[unit] = best;
	};
	for (let c = 0; c < cellCount; c++) {
		fill(c, own[c] as RenderBatch[], ownOrigin[c] as Float64Array, ownBBox[c] as Float64Array);
		const chunks = chunkLists[c] as Chunk[];
		for (let k = 0; k < chunks.length; k++) {
			const chunk = chunks[k] as Chunk;
			fill(cellCount + (chunkStart[c] as number) + k, chunk.batches, chunk.origin, chunk.bbox);
		}
	}
	return {
		unitCount,
		unitBatches,
		unitOrigin,
		unitBBox,
		unitPolygons,
		unitLocalMask,
		unitDominantLayer,
		chunkStart,
	};
}

/** Layer visibility as one bitset (same word layout as the cell masks). */
export function visibilityMask(
	scene: PreparedScene,
	visible: (layerId: number) => boolean,
): Uint32Array {
	const mask = new Uint32Array(scene.maskWords);
	for (let l = 0; l < scene.layerCount; l++) {
		if (visible(l)) mask[l >>> 5] = (mask[l >>> 5] as number) | (1 << (l & 31));
	}
	return mask;
}

export function maskIntersects(
	cellMask: Uint32Array,
	cellId: number,
	words: number,
	visible: Uint32Array,
): boolean {
	const base = cellId * words;
	for (let w = 0; w < words; w++) {
		if (((cellMask[base + w] as number) & (visible[w] as number)) !== 0) return true;
	}
	return false;
}

/** Proxy color layer: the dominant layer if visible, else the lowest visible subtree layer. */
export function proxyLayerFor(scene: PreparedScene, cellId: number, visible: Uint32Array): number {
	const dominant = scene.dominantLayer[cellId] as number;
	if (dominant >= 0 && ((visible[dominant >>> 5] as number) & (1 << (dominant & 31))) !== 0) {
		return dominant;
	}
	const base = cellId * scene.maskWords;
	for (let w = 0; w < scene.maskWords; w++) {
		const bits = (scene.subtreeMask[base + w] as number) & (visible[w] as number);
		if (bits !== 0) return w * 32 + (31 - Math.clz32(bits & -bits));
	}
	return -1;
}
