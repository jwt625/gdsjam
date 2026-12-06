/**
 * Picking core (DevLog-008-00 C3 `pick`, DevLog-008-02).
 *
 * Traverses with the same culling and proxy rules as the frame, against a
 * tolerance box around the pick point. Occurrences below proxyPx are proxy
 * hits; otherwise polygons are tested in cell-local coordinates on the
 * typed arrays (even-odd containment, edge distance within tolerance), with a
 * lazily built uniform grid for batches with many polygons.
 */

import { axisRange, intervalAt, latticeRegion } from "./lattice";
import { invertAffine } from "./math";
import { cellSegments, occurrenceWorldBBox, type WorldBBox } from "./paths";
import { maskIntersects, type PreparedScene } from "./prepareScene";
import {
	batchPolygonCount,
	REF_KIND_AREF,
	type RenderBatch,
	type RenderCell,
} from "./renderSource";
import { composeChildFrame, FRAME_STRIDE, transformBBox } from "./traversal";

export interface PickHit {
	/** C1 path from the root cell ("/" for the root itself). */
	path: string;
	level: number;
	cellId: number;
	cellName: string;
	/** Root (top) cell the path is relative to. */
	rootCellId: number;
	/** Present on the leaf hit when a polygon was hit. */
	layerId?: number;
	/** Index into the source cell's `batches` (a layer may have several spatial batches). */
	batchIndex?: number;
	/** Polygon index within that batch. */
	polygonIndex?: number;
	/** "polygon" leaf, "proxy" leaf (occurrence below proxyPx), or an ancestor "occurrence". */
	kind: "polygon" | "proxy" | "occurrence";
	worldBBox: WorldBBox;
}

export interface PickOptions {
	/** Tolerance radius in CSS px (default 3). */
	tolerancePx?: number;
	/** Report proxy hits for occurrences below proxyPx (default true). */
	includeProxies?: boolean;
}

export interface PickContext {
	scene: PreparedScene;
	roots: readonly number[];
	/** World point (DBU). */
	worldX: number;
	worldY: number;
	/** CSS px per DBU. */
	scale: number;
	proxyPx: number;
	visible: Uint32Array;
	/** Layer draw rank (higher = drawn later). */
	layerRank: Int32Array;
}

interface Candidate {
	chain: ChainEntry[];
	leaf: PickHit;
	inside: boolean;
	distance: number;
	area: number;
	rank: number;
}

interface ChainEntry {
	segment: string;
	cellId: number;
	frame: Float64Array;
}

// ---------------------------------------------------------------- polygon grid

interface PolygonGrid {
	minX: number;
	minY: number;
	cellW: number;
	cellH: number;
	nx: number;
	ny: number;
	start: Uint32Array;
	items: Uint32Array;
}

const gridCache = new WeakMap<RenderBatch, PolygonGrid | null>();
const GRID_MIN_POLYGONS = 64;

function buildGrid(batch: RenderBatch): PolygonGrid | null {
	const count = batchPolygonCount(batch);
	if (count < GRID_MIN_POLYGONS) return null;
	const bb = batch.polygonBBox;
	let minX = Number.POSITIVE_INFINITY;
	let minY = Number.POSITIVE_INFINITY;
	let maxX = Number.NEGATIVE_INFINITY;
	let maxY = Number.NEGATIVE_INFINITY;
	for (let p = 0; p < count; p++) {
		minX = Math.min(minX, bb[4 * p] as number);
		minY = Math.min(minY, bb[4 * p + 1] as number);
		maxX = Math.max(maxX, bb[4 * p + 2] as number);
		maxY = Math.max(maxY, bb[4 * p + 3] as number);
	}
	const side = Math.max(1, Math.ceil(Math.sqrt(count / 4)));
	const nx = Math.min(side, 1024);
	const ny = Math.min(side, 1024);
	const cellW = Math.max((maxX - minX) / nx, 1e-9);
	const cellH = Math.max((maxY - minY) / ny, 1e-9);
	const binOf = (v: number, min: number, size: number, n: number) =>
		Math.min(n - 1, Math.max(0, Math.floor((v - min) / size)));
	const counts = new Uint32Array(nx * ny + 1);
	let items = new Uint32Array(0);
	let cursor = new Uint32Array(0);
	for (let pass = 0; pass < 2; pass++) {
		for (let p = 0; p < count; p++) {
			const x0 = binOf(bb[4 * p] as number, minX, cellW, nx);
			const x1 = binOf(bb[4 * p + 2] as number, minX, cellW, nx);
			const y0 = binOf(bb[4 * p + 1] as number, minY, cellH, ny);
			const y1 = binOf(bb[4 * p + 3] as number, minY, cellH, ny);
			for (let y = y0; y <= y1; y++) {
				for (let x = x0; x <= x1; x++) {
					const bin = y * nx + x;
					if (pass === 0) counts[bin + 1] = (counts[bin + 1] as number) + 1;
					else {
						items[cursor[bin] as number] = p;
						cursor[bin] = (cursor[bin] as number) + 1;
					}
				}
			}
		}
		if (pass === 0) {
			for (let i = 1; i < counts.length; i++)
				counts[i] = (counts[i] as number) + (counts[i - 1] as number);
			items = new Uint32Array(counts[counts.length - 1] as number);
			cursor = counts.slice(0, nx * ny);
		}
	}
	return { minX, minY, cellW, cellH, nx, ny, start: counts, items };
}
function gridFor(batch: RenderBatch): PolygonGrid | null {
	if (gridCache.has(batch)) return gridCache.get(batch) ?? null;
	const grid = buildGrid(batch);
	gridCache.set(batch, grid);
	return grid;
}

/** Candidate polygon indices whose bbox may touch the local box. */
export function candidatePolygons(
	batch: RenderBatch,
	minX: number,
	minY: number,
	maxX: number,
	maxY: number,
): number[] {
	const bb = batch.polygonBBox;
	const out: number[] = [];
	const test = (p: number) =>
		(bb[4 * p] as number) <= maxX &&
		(bb[4 * p + 2] as number) >= minX &&
		(bb[4 * p + 1] as number) <= maxY &&
		(bb[4 * p + 3] as number) >= minY;
	const grid = gridFor(batch);
	if (!grid) {
		const count = batchPolygonCount(batch);
		for (let p = 0; p < count; p++) if (test(p)) out.push(p);
		return out;
	}
	const bin = (v: number, min: number, size: number, n: number) =>
		Math.min(n - 1, Math.max(0, Math.floor((v - min) / size)));
	const x0 = bin(minX, grid.minX, grid.cellW, grid.nx);
	const x1 = bin(maxX, grid.minX, grid.cellW, grid.nx);
	const y0 = bin(minY, grid.minY, grid.cellH, grid.ny);
	const y1 = bin(maxY, grid.minY, grid.cellH, grid.ny);
	const seen = new Set<number>();
	for (let y = y0; y <= y1; y++) {
		for (let x = x0; x <= x1; x++) {
			const b = y * grid.nx + x;
			for (let k = grid.start[b] as number; k < (grid.start[b + 1] as number); k++) {
				const p = grid.items[k] as number;
				if (seen.has(p)) continue;
				seen.add(p);
				if (test(p)) out.push(p);
			}
		}
	}
	return out;
}

/**
 * Containment (even-odd) and distance to the ring boundary for polygon p;
 * the point is relative to the cell origin, like the positions.
 */
export function polygonPointQuery(
	batch: RenderBatch,
	p: number,
	x: number,
	y: number,
): { inside: boolean; distance: number } {
	const vs = batch.polygonVertexStart[p] as number;
	const ve = batch.polygonVertexStart[p + 1] as number;
	const pos = batch.positions;
	const n = ve - vs;
	let inside = false;
	let best = Number.POSITIVE_INFINITY;
	const closed = n >= 3;
	const segments = closed ? n : n - 1;
	for (let k = 0; k < segments; k++) {
		const i = vs + k;
		const j = vs + ((k + 1) % n);
		const xi = pos[2 * i] as number;
		const yi = pos[2 * i + 1] as number;
		const xj = pos[2 * j] as number;
		const yj = pos[2 * j + 1] as number;
		if (closed && yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
			inside = !inside;
		const dx = xj - xi;
		const dy = yj - yi;
		const len2 = dx * dx + dy * dy;
		const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - xi) * dx + (y - yi) * dy) / len2)) : 0;
		const ex = xi + t * dx - x;
		const ey = yi + t * dy - y;
		best = Math.min(best, Math.sqrt(ex * ex + ey * ey));
	}
	return { inside, distance: best };
}

// ---------------------------------------------------------------- traversal

export function pickAll(context: PickContext, options: PickOptions = {}): PickHit[][] {
	const scene = context.scene;
	const tolerance = (options.tolerancePx ?? 3) / context.scale;
	const includeProxies = options.includeProxies ?? true;
	const pickBox = new Float64Array([
		context.worldX - tolerance,
		context.worldY - tolerance,
		context.worldX + tolerance,
		context.worldY + tolerance,
	]);
	const candidates: Candidate[] = [];
	const wb = new Float64Array(4);
	const cells = scene.source.cells;
	const words = scene.maskWords;

	const visit = (rootCellId: number, cellId: number, frame: Float64Array, chain: ChainEntry[]) => {
		if (!maskIntersects(scene.subtreeMask, cellId, words, context.visible)) return;
		const hb = scene.hbbox;
		if (!((hb[4 * cellId] as number) <= (hb[4 * cellId + 2] as number))) return;
		const cell = cells[cellId] as RenderCell;
		if (!scene.tainted[cellId]) {
			transformBBox(frame, hb, 4 * cellId, wb);
			if (
				(wb[0] as number) > (pickBox[2] as number) ||
				(wb[2] as number) < (pickBox[0] as number) ||
				(wb[1] as number) > (pickBox[3] as number) ||
				(wb[3] as number) < (pickBox[1] as number)
			) {
				return;
			}
			const sizePx =
				Math.max((wb[2] as number) - (wb[0] as number), (wb[3] as number) - (wb[1] as number)) *
				context.scale;
			if (sizePx < context.proxyPx) {
				if (includeProxies) {
					const box = {
						minX: wb[0] as number,
						minY: wb[1] as number,
						maxX: wb[2] as number,
						maxY: wb[3] as number,
					};
					candidates.push({
						chain: [...chain],
						leaf: leafHit(scene, rootCellId, chain, cellId, "proxy", box),
						inside: false,
						distance: distanceToBox(context.worldX, context.worldY, box),
						area: (box.maxX - box.minX) * (box.maxY - box.minY),
						rank: -1,
					});
				}
				return;
			}
		}
		// Local polygons.
		if (scene.hasLocal[cellId] && maskIntersects(scene.localMask, cellId, words, context.visible)) {
			const inverse = invertAffine(frame, 0);
			if (inverse) {
				const det = Math.abs(
					(frame[0] as number) * (frame[3] as number) - (frame[1] as number) * (frame[2] as number),
				);
				const localTol = tolerance / Math.sqrt(det);
				const lx =
					(inverse[0] as number) * context.worldX +
					(inverse[2] as number) * context.worldY +
					(inverse[4] as number);
				const ly =
					(inverse[1] as number) * context.worldX +
					(inverse[3] as number) * context.worldY +
					(inverse[5] as number);
				for (let batchIndex = 0; batchIndex < cell.batches.length; batchIndex++) {
					const batch = cell.batches[batchIndex] as RenderBatch;
					const origin = batch.origin ?? cell.origin;
					const ox = origin[0] as number;
					const oy = origin[1] as number;
					const layer = batch.layerId;
					if (((context.visible[layer >>> 5] as number) & (1 << (layer & 31))) === 0) continue;
					const list = candidatePolygons(
						batch,
						lx - localTol,
						ly - localTol,
						lx + localTol,
						ly + localTol,
					);
					for (const p of list) {
						const q = polygonPointQuery(batch, p, lx - ox, ly - oy);
						if (!q.inside && q.distance > localTol) continue;
						const bb = batch.polygonBBox;
						const lbb = new Float64Array([
							bb[4 * p] as number,
							bb[4 * p + 1] as number,
							bb[4 * p + 2] as number,
							bb[4 * p + 3] as number,
						]);
						transformBBox(frame, lbb, 0, wb);
						const box = {
							minX: wb[0] as number,
							minY: wb[1] as number,
							maxX: wb[2] as number,
							maxY: wb[3] as number,
						};
						const leaf = leafHit(scene, rootCellId, chain, cellId, "polygon", box);
						leaf.layerId = layer;
						leaf.batchIndex = batchIndex;
						leaf.polygonIndex = p;
						candidates.push({
							chain: [...chain],
							leaf,
							inside: q.inside,
							distance: q.inside ? 0 : q.distance * Math.sqrt(det),
							area: (box.maxX - box.minX) * (box.maxY - box.minY),
							rank: context.layerRank[layer] ?? 0,
						});
					}
				}
			}
		}
		// Children.
		const refs = cell.refs;
		const skips = scene.skipRef[cellId] as Uint8Array;
		const segments = cellSegments(scene, cellId);
		for (let r = 0; r < refs.count; r++) {
			if (skips[r]) continue;
			const child = refs.child[r] as number;
			const isArray =
				refs.kind[r] === REF_KIND_AREF &&
				((refs.cols[r] as number) > 1 || (refs.rows[r] as number) > 1);
			if (!isArray) {
				const next = new Float64Array(FRAME_STRIDE);
				composeChildFrame(frame, 0, refs, r, 0, 0, next, 0);
				const segment =
					refs.kind[r] === REF_KIND_AREF
						? `${segments[r] as string}[0,0]`
						: (segments[r] as string);
				visit(rootCellId, child, next, [...chain, { segment, cellId: child, frame: next }]);
				continue;
			}
			const cols = refs.cols[r] as number;
			const rows = refs.rows[r] as number;
			const pcx = refs.colPitch[2 * r] as number;
			const pcy = refs.colPitch[2 * r + 1] as number;
			const prx = refs.rowPitch[2 * r] as number;
			const pry = refs.rowPitch[2 * r + 1] as number;
			const enumerate = (i: number, j: number) => {
				const next = new Float64Array(FRAME_STRIDE);
				composeChildFrame(frame, 0, refs, r, i * pcx + j * prx, i * pcy + j * pry, next, 0);
				visit(rootCellId, child, next, [
					...chain,
					{ segment: `${segments[r] as string}[${i},${j}]`, cellId: child, frame: next },
				]);
			};
			if (scene.tainted[child]) {
				for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) enumerate(i, j);
				continue;
			}
			const e0 = new Float64Array(FRAME_STRIDE);
			composeChildFrame(frame, 0, refs, r, 0, 0, e0, 0);
			transformBBox(e0, scene.hbbox, 4 * child, wb);
			const a = frame[0] as number;
			const b = frame[1] as number;
			const c = frame[2] as number;
			const d = frame[3] as number;
			const cpx = a * pcx + c * pcy;
			const cpy = b * pcx + d * pcy;
			const rpx = a * prx + c * pry;
			const rpy = b * prx + d * pry;
			const elemPx =
				Math.max((wb[2] as number) - (wb[0] as number), (wb[3] as number) - (wb[1] as number)) *
				context.scale;
			const colPx = cols > 1 ? Math.hypot(cpx, cpy) * context.scale : Number.POSITIVE_INFINITY;
			const rowPx = rows > 1 ? Math.hypot(rpx, rpy) * context.scale : Number.POSITIVE_INFINITY;
			const region = latticeRegion({
				cols,
				rows,
				cpx,
				cpy,
				rpx,
				rpy,
				boxMinX: wb[0] as number,
				boxMinY: wb[1] as number,
				boxMaxX: wb[2] as number,
				boxMaxY: wb[3] as number,
				viewMinX: pickBox[0] as number,
				viewMinY: pickBox[1] as number,
				viewMaxX: pickBox[2] as number,
				viewMaxY: pickBox[3] as number,
			});
			if (!region.ok) {
				for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) enumerate(i, j);
				continue;
			}
			const [j0, j1] = axisRange(region, "v", rows);
			if (j0 > j1) continue;
			if (elemPx < context.proxyPx && (colPx < context.proxyPx || rowPx < context.proxyPx)) {
				// Collapsed lattice region: the hit is the whole array occurrence, but
				// only when an element box actually meets the tolerance box (same
				// per-row intervals as the frame traversal).
				if (!includeProxies) continue;
				let nearest: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
				for (let j = j0; j <= Math.min(j1, j0 + 256) && !nearest; j++) {
					const [i0, i1] = intervalAt(region, "v", j, cols);
					if (i0 > i1) continue;
					const ox = i0 * cpx + j * rpx;
					const oy = i0 * cpy + j * rpy;
					nearest = {
						minX: (wb[0] as number) + ox,
						minY: (wb[1] as number) + oy,
						maxX: (wb[2] as number) + ox,
						maxY: (wb[3] as number) + oy,
					};
				}
				if (!nearest) continue;
				const e = new Float64Array(FRAME_STRIDE);
				composeChildFrame(frame, 0, refs, r, 0, 0, e, 0);
				const whole = arrayWorldBox(wb, cpx, cpy, rpx, rpy, cols, rows);
				const arrayChain = [...chain, { segment: segments[r] as string, cellId: child, frame: e }];
				candidates.push({
					chain: arrayChain.slice(0, -1),
					leaf: leafHit(
						scene,
						rootCellId,
						arrayChain.slice(0, -1),
						child,
						"proxy",
						whole,
						segments[r] as string,
					),
					inside: false,
					distance: distanceToBox(context.worldX, context.worldY, nearest),
					area: (whole.maxX - whole.minX) * (whole.maxY - whole.minY),
					rank: -1,
				});
				continue;
			}
			for (let j = j0; j <= j1; j++) {
				const [i0, i1] = intervalAt(region, "v", j, cols);
				for (let i = i0; i <= i1; i++) enumerate(i, j);
			}
		}
	};

	for (const rootCellId of context.roots) {
		const frame = new Float64Array([1, 0, 0, 1, 0, 0, 0, 1, 0]);
		visit(rootCellId, rootCellId, frame, []);
	}

	candidates.sort((x, y) => {
		if (x.inside !== y.inside) return x.inside ? -1 : 1;
		const xProxy = x.leaf.kind === "proxy";
		const yProxy = y.leaf.kind === "proxy";
		if (xProxy !== yProxy) return xProxy ? 1 : -1;
		if (!x.inside && x.distance !== y.distance) return x.distance - y.distance;
		if (x.area !== y.area) return x.area - y.area;
		return y.rank - x.rank;
	});
	return candidates.map((candidate) => buildChain(scene, candidate));
}

export function pick(context: PickContext, options: PickOptions = {}): PickHit[] {
	return pickAll(context, options)[0] ?? [];
}

function arrayWorldBox(
	elementBox: Float64Array,
	cpx: number,
	cpy: number,
	rpx: number,
	rpy: number,
	cols: number,
	rows: number,
): WorldBBox {
	const cx = cpx * (cols - 1);
	const cy = cpy * (cols - 1);
	const rx = rpx * (rows - 1);
	const ry = rpy * (rows - 1);
	return {
		minX: (elementBox[0] as number) + Math.min(0, cx) + Math.min(0, rx),
		minY: (elementBox[1] as number) + Math.min(0, cy) + Math.min(0, ry),
		maxX: (elementBox[2] as number) + Math.max(0, cx) + Math.max(0, rx),
		maxY: (elementBox[3] as number) + Math.max(0, cy) + Math.max(0, ry),
	};
}

function distanceToBox(x: number, y: number, box: WorldBBox): number {
	const dx = Math.max(box.minX - x, 0, x - box.maxX);
	const dy = Math.max(box.minY - y, 0, y - box.maxY);
	return Math.hypot(dx, dy);
}

function joinPath(chain: readonly ChainEntry[], extra?: string): string {
	const segments = chain.map((entry) => entry.segment);
	if (extra !== undefined) segments.push(extra);
	return `/${segments.join("/")}`;
}

function leafHit(
	scene: PreparedScene,
	rootCellId: number,
	chain: readonly ChainEntry[],
	cellId: number,
	kind: PickHit["kind"],
	worldBBox: WorldBBox,
	extraSegment?: string,
): PickHit {
	const path = joinPath(chain, extraSegment);
	return {
		path,
		level: chain.length + (extraSegment !== undefined ? 1 : 0),
		cellId,
		cellName: scene.source.cellNames[cellId] ?? "",
		rootCellId,
		kind,
		worldBBox,
	};
}

function buildChain(scene: PreparedScene, candidate: Candidate): PickHit[] {
	const hits: PickHit[] = [candidate.leaf];
	const chain = candidate.chain;
	const rootCellId = candidate.leaf.rootCellId;
	// For a polygon/proxy hit on a cell occurrence, the leaf path equals the
	// full chain; ancestors are its prefixes down to the root (level 0).
	for (let level = candidate.leaf.level - 1; level >= 0; level--) {
		const prefix = chain.slice(0, level);
		const entry = level === 0 ? null : (chain[level - 1] as ChainEntry);
		const cellId = entry ? entry.cellId : rootCellId;
		const frame = entry ? entry.frame : new Float64Array([1, 0, 0, 1, 0, 0, 0, 1, 0]);
		const box = occurrenceWorldBBox(scene, cellId, frame) ?? candidate.leaf.worldBBox;
		hits.push({
			path: joinPath(prefix),
			level,
			cellId,
			cellName: scene.source.cellNames[cellId] ?? "",
			rootCellId,
			kind: "occurrence",
			worldBBox: box,
		});
	}
	return hits;
}
