/**
 * Imperative RenderSource builder for synthetic scenes, tests, and the legacy
 * GDSDocument adapter (DevLog-008-02). Polygons are triangulated once here.
 */

import { chunkGrid, tileOf } from "./chunking";
import { analyzeHierarchy } from "./hierarchy";
import { affineFromGds } from "./math";
import {
	emptyBBox,
	NO_CELL,
	REF_FLAG_ABS_MAGNIFICATION,
	REF_FLAG_ABS_ROTATION,
	REF_FLAG_MIRROR_X,
	REF_KIND_AREF,
	REF_KIND_SREF,
	type RenderBatch,
	type RenderCell,
	type RenderLayer,
	type RenderReferences,
	type RenderSource,
	type RenderUnits,
} from "./renderSource";
import { triangulateRing } from "./triangulate";

/** Same mapping as `generateLayerColor` in GDSParser.ts (HSL 70%, 60%). */
export function defaultLayerColor(layer: number, datatype: number): string {
	const hue = (layer * 137 + datatype * 53) % 360;
	const h = hue / 360;
	const s = 0.7;
	const l = 0.6;
	const hue2rgb = (p: number, q: number, t: number) => {
		let x = t;
		if (x < 0) x += 1;
		if (x > 1) x -= 1;
		if (x < 1 / 6) return p + (q - p) * 6 * x;
		if (x < 1 / 2) return q;
		if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
		return p;
	};
	const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
	const p = 2 * l - q;
	const r = Math.round(hue2rgb(p, q, h + 1 / 3) * 255);
	const g = Math.round(hue2rgb(p, q, h) * 255);
	const b = Math.round(hue2rgb(p, q, h - 1 / 3) * 255);
	return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function ringBBox(xy: ArrayLike<number>): [number, number, number, number] {
	let minX = Number.POSITIVE_INFINITY;
	let minY = Number.POSITIVE_INFINITY;
	let maxX = Number.NEGATIVE_INFINITY;
	let maxY = Number.NEGATIVE_INFINITY;
	for (let i = 0; i + 1 < xy.length; i += 2) {
		const x = xy[i] as number;
		const y = xy[i + 1] as number;
		if (x < minX) minX = x;
		if (y < minY) minY = y;
		if (x > maxX) maxX = x;
		if (y > maxY) maxY = y;
	}
	return [minX, minY, maxX, maxY];
}

export interface ReferenceOptions {
	x?: number;
	y?: number;
	rotation?: number;
	mirror?: boolean;
	magnification?: number;
	absoluteRotation?: boolean;
	absoluteMagnification?: boolean;
	name?: string;
}

export interface ArrayOptions extends ReferenceOptions {
	cols: number;
	rows: number;
	/** Per-element column step. */
	colPitch: [number, number];
	/** Per-element row step. */
	rowPitch: [number, number];
}

interface DraftPolygon {
	xy: number[];
}

interface DraftRef {
	child: number;
	kind: number;
	opts: ReferenceOptions;
	cols: number;
	rows: number;
	colPitch: [number, number];
	rowPitch: [number, number];
}

interface DraftCell {
	name: string;
	polygonsByLayer: Map<number, DraftPolygon[]>;
	refs: DraftRef[];
}

export class RenderSourceBuilder {
	private layers: RenderLayer[] = [];
	private layerIndex = new Map<string, number>();
	private cells: DraftCell[] = [];
	private cellIndex = new Map<string, number>();
	private strings: string[] = [];
	private stringIndex = new Map<string, number>();
	/** Rings the triangulator could not ear-clip (self-intersecting input). */
	triangulationFallbacks = 0;

	constructor(
		private readonly name: string,
		private readonly units: RenderUnits = { database: 1e-9, user: 1e-6 },
		/** Emit spatial chunks with per-batch origins for large cells (default true). */
		private readonly chunkLargeCells = true,
	) {}

	layer(layer: number, datatype = 0, color?: string): number {
		const key = `${layer}:${datatype}`;
		const existing = this.layerIndex.get(key);
		if (existing !== undefined) return existing;
		const id = this.layers.length;
		this.layers.push({ layer, datatype, color: color ?? defaultLayerColor(layer, datatype) });
		this.layerIndex.set(key, id);
		return id;
	}

	cell(name: string): number {
		const existing = this.cellIndex.get(name);
		if (existing !== undefined) return existing;
		const id = this.cells.length;
		this.cells.push({ name, polygonsByLayer: new Map(), refs: [] });
		this.cellIndex.set(name, id);
		return id;
	}

	cellId(name: string): number | undefined {
		return this.cellIndex.get(name);
	}

	/** Flat xy ring, closing vertex not repeated. */
	polygon(cellId: number, layerId: number, xy: number[]): void {
		const cell = this.cells[cellId];
		if (!cell) throw new Error(`Unknown cell ${cellId}`);
		let list = cell.polygonsByLayer.get(layerId);
		if (!list) {
			list = [];
			cell.polygonsByLayer.set(layerId, list);
		}
		list.push({ xy });
	}

	rect(cellId: number, layerId: number, x0: number, y0: number, x1: number, y1: number): void {
		this.polygon(cellId, layerId, [x0, y0, x1, y0, x1, y1, x0, y1]);
	}

	private stringId(name: string | undefined): number {
		if (name === undefined) return -1;
		const existing = this.stringIndex.get(name);
		if (existing !== undefined) return existing;
		const id = this.strings.length;
		this.strings.push(name);
		this.stringIndex.set(name, id);
		return id;
	}

	sref(parentId: number, childId: number, opts: ReferenceOptions = {}): void {
		const cell = this.cells[parentId];
		if (!cell) throw new Error(`Unknown cell ${parentId}`);
		cell.refs.push({
			child: childId,
			kind: REF_KIND_SREF,
			opts,
			cols: 1,
			rows: 1,
			colPitch: [0, 0],
			rowPitch: [0, 0],
		});
	}

	aref(parentId: number, childId: number, opts: ArrayOptions): void {
		const cell = this.cells[parentId];
		if (!cell) throw new Error(`Unknown cell ${parentId}`);
		cell.refs.push({
			child: childId,
			kind: REF_KIND_AREF,
			opts,
			cols: opts.cols,
			rows: opts.rows,
			colPitch: opts.colPitch,
			rowPitch: opts.rowPitch,
		});
	}

	/** Reference to a cell name that does not exist (unresolved). */
	unresolved(parentId: number, opts: ReferenceOptions = {}): void {
		const cell = this.cells[parentId];
		if (!cell) throw new Error(`Unknown cell ${parentId}`);
		cell.refs.push({
			child: NO_CELL,
			kind: REF_KIND_SREF,
			opts,
			cols: 1,
			rows: 1,
			colPitch: [0, 0],
			rowPitch: [0, 0],
		});
	}

	/**
	 * Finish the source. `topCellNames` (e.g. the parser's `document.topCells`)
	 * overrides the default "not referenced by any cell" rule; unknown names
	 * are ignored.
	 */
	build(topCellNames?: readonly string[]): RenderSource {
		const cells: RenderCell[] = this.cells.map((draft) => this.buildCell(draft));
		const info = analyzeHierarchy(cells);
		for (let i = 0; i < cells.length; i++) {
			(cells[i] as RenderCell).hierarchicalBBox = info.hbbox.slice(4 * i, 4 * i + 4);
		}
		const referenced = new Uint8Array(cells.length);
		for (const cell of cells) {
			for (let r = 0; r < cell.refs.count; r++) {
				const child = cell.refs.child[r] as number;
				if (child !== NO_CELL) referenced[child] = 1;
			}
		}
		let topCellIds: number[] = [];
		for (let i = 0; i < cells.length; i++) if (!referenced[i]) topCellIds.push(i);
		if (topCellNames) {
			const idByName = new Map(this.cells.map((cell, id) => [cell.name, id]));
			const named = topCellNames
				.map((name) => idByName.get(name))
				.filter((id): id is number => id !== undefined);
			if (named.length > 0) topCellIds = named;
		}
		return {
			name: this.name,
			units: { ...this.units },
			layers: this.layers.map((layer) => ({ ...layer })),
			cellNames: this.cells.map((cell) => cell.name),
			cells,
			strings: [...this.strings],
			topCellIds,
		};
	}

	private buildCell(draft: DraftCell): RenderCell {
		const localBBox = emptyBBox();
		for (const polygons of draft.polygonsByLayer.values()) {
			for (const polygon of polygons) {
				for (let i = 0; i < polygon.xy.length; i += 2) {
					const x = polygon.xy[i] as number;
					const y = polygon.xy[i + 1] as number;
					if (x < (localBBox[0] as number)) localBBox[0] = x;
					if (y < (localBBox[1] as number)) localBBox[1] = y;
					if (x > (localBBox[2] as number)) localBBox[2] = x;
					if (y > (localBBox[3] as number)) localBBox[3] = y;
				}
			}
		}
		const hasLocal = Number.isFinite(localBBox[0] as number);
		const origin = new Float64Array([
			hasLocal ? (localBBox[0] as number) : 0,
			hasLocal ? (localBBox[1] as number) : 0,
		]);
		const ox = origin[0] as number;
		const oy = origin[1] as number;

		const layerIds = [...draft.polygonsByLayer.keys()].sort((a, b) => a - b);
		let polygonCount = 0;
		for (const polygons of draft.polygonsByLayer.values()) polygonCount += polygons.length;
		const grid = hasLocal && this.chunkLargeCells ? chunkGrid(localBBox, polygonCount) : null;
		const batches: RenderBatch[] = [];
		if (!grid) {
			for (const layerId of layerIds) {
				const polygons = draft.polygonsByLayer.get(layerId) as DraftPolygon[];
				batches.push(this.buildBatch(layerId, polygons, ox, oy));
			}
		} else {
			// Large cell: spatial chunks with exact float64 origins (DevLog-008-02 chunking).
			const tiles = grid.nx * grid.ny;
			const tileMin = new Float64Array(2 * tiles).fill(Number.POSITIVE_INFINITY);
			const tileOfPolygon = new Map<DraftPolygon, number>();
			for (const polygons of draft.polygonsByLayer.values()) {
				for (const polygon of polygons) {
					const [minX, minY, maxX, maxY] = ringBBox(polygon.xy);
					const t = tileOf(grid, (minX + maxX) / 2, (minY + maxY) / 2);
					tileOfPolygon.set(polygon, t);
					tileMin[2 * t] = Math.min(tileMin[2 * t] as number, minX);
					tileMin[2 * t + 1] = Math.min(tileMin[2 * t + 1] as number, minY);
				}
			}
			const tileOrigins = new Map<number, Float64Array>();
			for (const layerId of layerIds) {
				const byTile = new Map<number, DraftPolygon[]>();
				for (const polygon of draft.polygonsByLayer.get(layerId) as DraftPolygon[]) {
					const t = tileOfPolygon.get(polygon) as number;
					let list = byTile.get(t);
					if (!list) {
						list = [];
						byTile.set(t, list);
					}
					list.push(polygon);
				}
				for (const t of [...byTile.keys()].sort((a, b) => a - b)) {
					let origin = tileOrigins.get(t);
					if (!origin) {
						origin = new Float64Array([tileMin[2 * t] as number, tileMin[2 * t + 1] as number]);
						tileOrigins.set(t, origin);
					}
					const batch = this.buildBatch(
						layerId,
						byTile.get(t) as DraftPolygon[],
						origin[0] as number,
						origin[1] as number,
					);
					batch.origin = origin;
					batches.push(batch);
				}
			}
		}

		const n = draft.refs.length;
		const refs: RenderReferences = {
			count: n,
			child: new Uint32Array(n),
			affine: new Float64Array(6 * n),
			kind: new Uint8Array(n),
			cols: new Uint32Array(n),
			rows: new Uint32Array(n),
			colPitch: new Float64Array(2 * n),
			rowPitch: new Float64Array(2 * n),
			nameIndex: new Int32Array(n),
			ordinal: new Uint32Array(n),
			flags: new Uint8Array(n),
			rotation: new Float64Array(n),
			magnification: new Float64Array(n),
		};
		for (let r = 0; r < n; r++) {
			const ref = draft.refs[r] as DraftRef;
			const o = ref.opts;
			const rotation = o.rotation ?? 0;
			const magnification = o.magnification ?? 1;
			const mirror = o.mirror ?? false;
			refs.child[r] = ref.child;
			refs.affine.set(affineFromGds(o.x ?? 0, o.y ?? 0, rotation, mirror, magnification), 6 * r);
			refs.kind[r] = ref.kind;
			refs.cols[r] = ref.cols;
			refs.rows[r] = ref.rows;
			refs.colPitch[2 * r] = ref.colPitch[0];
			refs.colPitch[2 * r + 1] = ref.colPitch[1];
			refs.rowPitch[2 * r] = ref.rowPitch[0];
			refs.rowPitch[2 * r + 1] = ref.rowPitch[1];
			refs.nameIndex[r] = this.stringId(o.name);
			refs.ordinal[r] = r;
			refs.flags[r] =
				(mirror ? REF_FLAG_MIRROR_X : 0) |
				(o.absoluteRotation ? REF_FLAG_ABS_ROTATION : 0) |
				(o.absoluteMagnification ? REF_FLAG_ABS_MAGNIFICATION : 0);
			refs.rotation[r] = rotation;
			refs.magnification[r] = magnification;
		}
		return { origin, localBBox, hierarchicalBBox: emptyBBox(), batches, refs };
	}

	/** One layer batch, positions relative to (ox, oy) (float64 subtraction, then float32). */
	private buildBatch(
		layerId: number,
		polygons: readonly DraftPolygon[],
		ox: number,
		oy: number,
	): RenderBatch {
		let vertexCount = 0;
		for (const polygon of polygons) vertexCount += polygon.xy.length / 2;
		const positions = new Float32Array(2 * vertexCount);
		const triangles: number[] = [];
		const edges: number[] = [];
		const polygonVertexStart = new Uint32Array(polygons.length + 1);
		const polygonTriangleStart = new Uint32Array(polygons.length + 1);
		const polygonBBox = new Float64Array(4 * polygons.length);
		let v = 0;
		for (let p = 0; p < polygons.length; p++) {
			const xy = (polygons[p] as DraftPolygon).xy;
			const count = xy.length / 2;
			polygonVertexStart[p] = v;
			polygonTriangleStart[p] = triangles.length;
			let minX = Number.POSITIVE_INFINITY;
			let minY = Number.POSITIVE_INFINITY;
			let maxX = Number.NEGATIVE_INFINITY;
			let maxY = Number.NEGATIVE_INFINITY;
			for (let i = 0; i < count; i++) {
				const x = xy[2 * i] as number;
				const y = xy[2 * i + 1] as number;
				positions[2 * (v + i)] = x - ox;
				positions[2 * (v + i) + 1] = y - oy;
				minX = Math.min(minX, x);
				minY = Math.min(minY, y);
				maxX = Math.max(maxX, x);
				maxY = Math.max(maxY, y);
			}
			polygonBBox[4 * p] = minX;
			polygonBBox[4 * p + 1] = minY;
			polygonBBox[4 * p + 2] = maxX;
			polygonBBox[4 * p + 3] = maxY;
			if (count >= 3) {
				const result = triangulateRing(xy);
				if (result.fallback) this.triangulationFallbacks++;
				for (const index of result.indices) triangles.push(v + index);
				for (let i = 0; i < count; i++) edges.push(v + i, v + ((i + 1) % count));
			} else if (count === 2) {
				edges.push(v, v + 1);
			}
			v += count;
		}
		polygonVertexStart[polygons.length] = v;
		polygonTriangleStart[polygons.length] = triangles.length;
		return {
			layerId,
			positions,
			triangles: Uint32Array.from(triangles),
			edges: Uint32Array.from(edges),
			polygonVertexStart,
			polygonTriangleStart,
			polygonBBox,
		};
	}
}
