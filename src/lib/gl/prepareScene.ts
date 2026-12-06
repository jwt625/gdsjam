/**
 * Derived, render-time data for a RenderSource (DevLog-008-02): hierarchy
 * guards, recomputed hierarchical bboxes, subtree layer masks, dominant
 * proxy layer, layer draw order and colors.
 */

import { analyzeHierarchy } from "./hierarchy";
import { REF_KIND_AREF, type RenderCell, type RenderSource } from "./renderSource";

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
}

export function parseHexColor(color: string): [number, number, number] {
	const value = Number.parseInt(color.replace("#", ""), 16);
	if (!Number.isFinite(value)) return [0x4a / 255, 0x9e / 255, 1];
	return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

export function prepareScene(source: RenderSource): PreparedScene {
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
