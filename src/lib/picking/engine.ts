/**
 * Pick engine (DevLog-008-06): one interface over the two capabilities.
 *
 * - exact: the renderer implements C3 `pickAll`/`setHighlight` (WebGL2).
 * - box: bounding-box containment on the geometry store (Pixi fallback).
 * - none: nothing to pick from.
 */

import { isContextCellName } from "../gds/contextCells";
import { occurrenceBBox, resolveInstancePath } from "../geometry/instancePath";
import { isEmptyBBox, type LayoutGeometry } from "../geometry/types";
import type { PreparedScene } from "../gl/prepareScene";
import type { RenderBatch } from "../gl/renderSource";
import { pickByBoxes } from "./geometryPick";
import { rankCandidates } from "./levels";
import type { PickCapability, PickHit, SelectionEntry, WorldBox } from "./types";

export interface ViewportLike {
	x: number;
	y: number;
	scale: number;
}

/** WebGL2 C3 pick hit (structural; see src/lib/gl/picking.ts). */
interface RendererPickHit {
	path: string;
	level: number;
	cellId: number;
	cellName: string;
	rootCellId: number;
	layerId?: number;
	batchIndex?: number;
	polygonIndex?: number;
	kind: "polygon" | "proxy" | "occurrence";
	worldBBox: WorldBox;
}

/** Structural subset of the viewer renderer used by picking (both renderers). */
export interface PickRendererLike {
	getViewportState(): ViewportLike;
	setPublicViewportBounds?(bounds: WorldBox): void;
	pickAll?(
		screenX: number,
		screenY: number,
		options?: { tolerancePx?: number },
	): RendererPickHit[][];
	setHighlight?(
		sets: {
			paths: string[];
			style: { color: string; fillAlpha?: number; outlineWidthPx?: number };
			rootCellName?: string;
		}[],
	): unknown;
	setSpotlight?(enabled: boolean): void;
	getOccurrenceBBox?(path: string, rootCellName?: string): WorldBox | null;
	flyTo?(
		bbox: WorldBox,
		options?: { animate?: boolean; durationMs?: number; padding?: number },
	): unknown;
	getPreparedScene?(): PreparedScene | null;
}

export function hasExactPicking(renderer: unknown): boolean {
	if (!renderer || typeof renderer !== "object") return false;
	const r = renderer as Record<string, unknown>;
	return (
		typeof r.pickAll === "function" &&
		typeof r.setHighlight === "function" &&
		typeof r.getOccurrenceBBox === "function" &&
		typeof r.flyTo === "function"
	);
}

/** Tolerance radius for picks, CSS px. */
export const PICK_TOLERANCE_PX = 3;
/** Margin left around a fly-to target, fraction of the view. */
export const FLY_PADDING = 0.15;

export interface PolygonInfo {
	layer: number;
	datatype: number;
	/** "boundary" | "path" | "box" when the geometry store is available. */
	shape?: string;
	vertexCount: number;
	/** Index among the cell's BOUNDARY/PATH/BOX elements (source order). */
	ordinal?: number;
}

export interface PickEngine {
	readonly capability: PickCapability;
	/** Render-scope root cell names (context cells excluded). */
	readonly rootCellNames: readonly string[];
	screenToWorld(x: number, y: number): { x: number; y: number };
	worldToScreen(x: number, y: number): { x: number; y: number };
	/** Every candidate chain at a canvas-local point, best first. */
	pickAll(x: number, y: number): PickHit[][];
	/** Best chain only (hover). */
	pick(x: number, y: number): PickHit[];
	/** World bbox of an occurrence path (null when it does not resolve). */
	occurrenceBBox(path: string, rootCellName: string): WorldBox | null;
	/** World-space ring of a polygon entry (x, y pairs), or null. */
	polygonRing(entry: SelectionEntry): Float64Array | null;
	polygonInfo(entry: SelectionEntry): PolygonInfo | null;
	flyTo(box: WorldBox): void;
}

const SHAPE_NAMES = ["boundary", "path", "box"];

function padBox(b: WorldBox, fraction: number): WorldBox {
	const w = Math.max(b.maxX - b.minX, 1);
	const h = Math.max(b.maxY - b.minY, 1);
	const cx = (b.minX + b.maxX) / 2;
	const cy = (b.minY + b.maxY) / 2;
	return {
		minX: cx - (w * (1 + 2 * fraction)) / 2,
		maxX: cx + (w * (1 + 2 * fraction)) / 2,
		minY: cy - (h * (1 + 2 * fraction)) / 2,
		maxY: cy + (h * (1 + 2 * fraction)) / 2,
	};
}

function toBox(b: ArrayLike<number>): WorldBox | null {
	if (isEmptyBBox(b)) return null;
	return { minX: b[0] as number, minY: b[1] as number, maxX: b[2] as number, maxY: b[3] as number };
}

/** Root names of the render scope: the scope's top cells minus context cells. */
export function scopeRootNames(topCells: readonly string[]): string[] {
	const roots = topCells.filter((name) => !isContextCellName(name));
	return roots.length > 0 ? roots : [...topCells];
}

/** Ring of polygon `index` in `batch` under the affine `w` (6 numbers), relative origin `ox, oy`. */
function transformRing(
	batch: Pick<RenderBatch, "positions" | "polygonVertexStart">,
	index: number,
	ox: number,
	oy: number,
	w: ArrayLike<number>,
): Float64Array | null {
	const start = batch.polygonVertexStart[index];
	const end = batch.polygonVertexStart[index + 1];
	if (start === undefined || end === undefined || end <= start) return null;
	const out = new Float64Array(2 * (end - start));
	const [a, b, c, d, tx, ty] = [w[0], w[1], w[2], w[3], w[4], w[5]] as number[];
	for (let v = start, k = 0; v < end; v++, k += 2) {
		const x = (batch.positions[2 * v] as number) + ox;
		const y = (batch.positions[2 * v + 1] as number) + oy;
		out[k] = (a as number) * x + (c as number) * y + (tx as number);
		out[k + 1] = (b as number) * x + (d as number) * y + (ty as number);
	}
	return out;
}

export interface EngineInputs {
	renderer: PickRendererLike | null;
	geometry: LayoutGeometry | null;
	/** Render-scope top cells (gdsStore.renderDocument.topCells). */
	topCells: readonly string[];
}

export function createPickEngine(inputs: EngineInputs): PickEngine {
	const { renderer, geometry } = inputs;
	const rootCellNames = scopeRootNames(inputs.topCells);
	const exact = hasExactPicking(renderer);
	const capability: PickCapability = !renderer
		? "none"
		: exact
			? "exact"
			: geometry && rootCellNames.some((n) => geometry.idByName.has(n))
				? "box"
				: "none";
	const view = () => renderer?.getViewportState() ?? { x: 0, y: 0, scale: 1 };
	const screenToWorld = (x: number, y: number) => {
		const v = view();
		return { x: (x - v.x) / v.scale, y: (v.y - y) / v.scale };
	};
	const worldToScreen = (x: number, y: number) => {
		const v = view();
		return { x: v.x + x * v.scale, y: v.y - y * v.scale };
	};
	const rootIds = geometry
		? rootCellNames
				.map((n) => geometry.idByName.get(n))
				.filter((id): id is number => id !== undefined)
		: [];

	const scene = (): PreparedScene | null => renderer?.getPreparedScene?.() ?? null;

	const fromRenderer = (hit: RendererPickHit, s: PreparedScene | null): PickHit => {
		const out: PickHit = {
			path: hit.path,
			level: hit.level,
			kind: hit.kind,
			cellId: hit.cellId,
			cellName: hit.cellName,
			rootCellId: hit.rootCellId,
			rootCellName: s?.source.cellNames[hit.rootCellId] ?? rootCellNames[0] ?? "",
			worldBBox: { ...hit.worldBBox },
		};
		if (hit.layerId !== undefined) out.layerId = hit.layerId;
		if (hit.batchIndex !== undefined) out.batchIndex = hit.batchIndex;
		if (hit.polygonIndex !== undefined) out.polygonIndex = hit.polygonIndex;
		return out;
	};

	const pickAll = (x: number, y: number): PickHit[][] => {
		if (capability === "exact" && renderer?.pickAll) {
			const s = scene();
			const chains = renderer
				.pickAll(x, y, { tolerancePx: PICK_TOLERANCE_PX })
				.map((chain) => chain.map((hit) => fromRenderer(hit, s)));
			if (chains.length === 0 || !geometry || rootIds.length === 0) return chains;
			// Auto rule: smallest named target first; background polygons yield to a named
			// occurrence under the cursor (levels.ts rankCandidates).
			const v = view();
			if (!(v.scale > 0)) return chains;
			const w = screenToWorld(x, y);
			const boxes = pickByBoxes(geometry, rootIds, w.x, w.y, {
				tolerance: PICK_TOLERANCE_PX / v.scale,
			});
			return rankCandidates(chains, boxes);
		}
		if (capability === "box" && geometry) {
			const v = view();
			if (!(v.scale > 0)) return [];
			const w = screenToWorld(x, y);
			return pickByBoxes(geometry, rootIds, w.x, w.y, { tolerance: PICK_TOLERANCE_PX / v.scale });
		}
		return [];
	};

	const geometryBBox = (path: string, rootCellName: string): WorldBox | null => {
		if (!geometry) return null;
		const rootId = geometry.idByName.get(rootCellName);
		if (rootId === undefined) return null;
		const res = resolveInstancePath(geometry, rootId, path);
		return res.ok ? toBox(occurrenceBBox(geometry, res.value)) : null;
	};

	const resolveRing = (entry: SelectionEntry): Float64Array | null => {
		// The geometry store's batches are the render source's batches (zero-copy), so the
		// renderer's batch/polygon indices address the store directly.
		if (!geometry || entry.polygonIndex === undefined) return null;
		const rootId = geometry.idByName.get(entry.rootCellName);
		if (rootId === undefined) return null;
		const res = resolveInstancePath(geometry, rootId, entry.path);
		if (!res.ok || res.value.wholeArray || res.value.cellId !== entry.cellId) return null;
		const cell = geometry.cells[entry.cellId];
		const batch = cell?.batches[entry.batchIndex ?? -1];
		if (!cell || !batch || batch.layerId !== entry.layerId) return null;
		return transformRing(
			batch,
			entry.polygonIndex,
			cell.origin[0] as number,
			cell.origin[1] as number,
			res.value.worldAffine,
		);
	};

	return {
		capability,
		rootCellNames,
		screenToWorld,
		worldToScreen,
		pickAll,
		pick(x, y) {
			return pickAll(x, y)[0] ?? [];
		},
		occurrenceBBox(path, rootCellName) {
			if (capability === "exact" && renderer?.getOccurrenceBBox) {
				const b = renderer.getOccurrenceBBox(path, rootCellName);
				if (b) return { ...b };
			}
			return geometryBBox(path, rootCellName);
		},
		polygonRing(entry) {
			if (entry.kind !== "polygon") return null;
			return resolveRing(entry);
		},
		polygonInfo(entry) {
			if (entry.kind !== "polygon" || entry.layerId === undefined) return null;
			const s = scene();
			const layer = s?.source.layers[entry.layerId] ?? geometry?.layers[entry.layerId];
			if (!layer) return null;
			const info: PolygonInfo = { layer: layer.layer, datatype: layer.datatype, vertexCount: 0 };
			const batch = (geometry?.cells[entry.cellId]?.batches[entry.batchIndex ?? -1] ??
				s?.source.cells[entry.cellId]?.batches[entry.batchIndex ?? -1]) as
				| (RenderBatch & { polygonKind?: Uint8Array; polygonOrdinal?: Uint32Array })
				| undefined;
			if (batch && entry.polygonIndex !== undefined) {
				const start = batch.polygonVertexStart[entry.polygonIndex] ?? 0;
				const end = batch.polygonVertexStart[entry.polygonIndex + 1] ?? start;
				info.vertexCount = end - start;
				const kind = batch.polygonKind?.[entry.polygonIndex];
				if (kind !== undefined) info.shape = SHAPE_NAMES[kind];
				const ordinal = batch.polygonOrdinal?.[entry.polygonIndex];
				if (ordinal !== undefined) info.ordinal = ordinal;
			}
			return info;
		},
		flyTo(box) {
			if (!renderer) return;
			if (capability === "exact" && renderer.flyTo) {
				renderer.flyTo(box, { animate: true, durationMs: 300, padding: FLY_PADDING });
				return;
			}
			renderer.setPublicViewportBounds?.(padBox(box, FLY_PADDING));
		},
	};
}
