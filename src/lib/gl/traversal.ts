/**
 * Per-frame hierarchy traversal (DevLog-008-00 contract C3, DevLog-008-02).
 *
 * Pure TypeScript, no GL. Float64 composed transforms, hierarchical-bbox
 * culling, proxy boxes below `proxyPx`, AREF visible ranges, a safety cap
 * that coarsens (raises proxyPx) instead of dropping geometry, and packed
 * relative-to-eye float32 instance lists grouped by cell.
 *
 * Completeness: every visible piece of geometry is either emitted as an
 * exact instance or covered by a proxy box (no budget, no depth limit).
 */

import { axisRange, intervalAt, type LatticeQuery, latticeRegion } from "./lattice";
import { exactCosSin } from "./math";
import { maskIntersects, type PreparedScene, proxyLayerFor } from "./prepareScene";
import {
	REF_FLAG_ABS_MAGNIFICATION,
	REF_FLAG_ABS_ROTATION,
	REF_FLAG_MIRROR_X,
	REF_KIND_AREF,
	type RenderCell,
	type RenderReferences,
} from "./renderSource";

export const DEFAULT_PROXY_PX = 3;
export const DEFAULT_MAX_FRAME_ITEMS = 400_000;

/**
 * Packed instance stride in float32: a, b, c, d, txHi, tyHi, txLo, tyLo.
 * The relative-to-eye translation is split into a float32 high part and the
 * float32 residual, so the shader recovers ~48-bit translation precision.
 */
export const INSTANCE_STRIDE = 8;

/** Camera in world DBU; `scale` is CSS px per DBU. */
export interface Camera {
	centerX: number;
	centerY: number;
	scale: number;
	widthCss: number;
	heightCss: number;
}

/** Frame entry: 9 numbers (a, b, c, d, tx, ty, rotationDeg, magnification, parity). */
export const FRAME_STRIDE = 9;

export interface TraversalRoot {
	cellId: number;
	/** a, b, c, d, tx, ty; identity when omitted. */
	affine?: ArrayLike<number>;
	rotation?: number;
	magnification?: number;
	parity?: number;
	/**
	 * Traverse only this reference of `cellId` (no local geometry, no other
	 * references). Used to highlight a whole AREF occurrence.
	 */
	onlyRef?: number;
}

export interface TraversalOptions {
	proxyPx: number;
	maxFrameItems: number;
	/** Visible-layer bitset (see `visibilityMask`). */
	visible: Uint32Array;
	/** Cull margin in CSS px around the viewport. */
	marginPx?: number;
	/** Doubling attempts before the cap is ignored. */
	maxCapRetries?: number;
}

export interface FrameTelemetry {
	instances: number;
	proxies: number;
	/** Cells with at least one instance this frame. */
	instancedCells: number;
	visitedNodes: number;
	culledNodes: number;
	arefElementsVisited: number;
	latticeProxies: number;
	/** Local polygons covered by exact instances (instances x local polygon count). */
	drawnPolygons: number;
	traversalMs: number;
	capHits: number;
	effectiveProxyPx: number;
	/** True when a cap hit switched proxies to screen-bin coalescing. */
	proxiesCoalesced: boolean;
}

function grow<T extends Float64Array | Float32Array | Int32Array | Uint32Array>(
	array: T,
	needed: number,
): T {
	if (array.length >= needed) return array;
	let size = Math.max(16, array.length);
	while (size < needed) size *= 2;
	const next = new (array.constructor as new (n: number) => T)(size);
	next.set(array);
	return next;
}

/**
 * Compose child frame = parent * reference (with an extra parent-space
 * lattice offset). Absolute rotation/magnification replace the accumulated
 * parent values; mirror parity always composes.
 */
export function composeChildFrame(
	parent: Float64Array,
	po: number,
	refs: RenderReferences,
	r: number,
	offsetX: number,
	offsetY: number,
	out: Float64Array,
	oo: number,
): void {
	const a = parent[po] as number;
	const b = parent[po + 1] as number;
	const c = parent[po + 2] as number;
	const d = parent[po + 3] as number;
	const tx = parent[po + 4] as number;
	const ty = parent[po + 5] as number;
	const pRot = parent[po + 6] as number;
	const pMag = parent[po + 7] as number;
	const pPar = parent[po + 8] as number;
	const ra = 6 * r;
	const flags = refs.flags[r] as number;
	const rRot = refs.rotation[r] as number;
	const rMag = refs.magnification[r] as number;
	const rMirror = (flags & REF_FLAG_MIRROR_X) !== 0 ? 1 : 0;
	const lx = (refs.affine[ra + 4] as number) + offsetX;
	const ly = (refs.affine[ra + 5] as number) + offsetY;
	const rotation = (flags & REF_FLAG_ABS_ROTATION) !== 0 ? rRot : pPar ? pRot - rRot : pRot + rRot;
	const magnification = (flags & REF_FLAG_ABS_MAGNIFICATION) !== 0 ? rMag : pMag * rMag;
	const parity = pPar ^ rMirror;
	out[oo + 4] = a * lx + c * ly + tx;
	out[oo + 5] = b * lx + d * ly + ty;
	out[oo + 6] = rotation;
	out[oo + 7] = magnification;
	out[oo + 8] = parity;
	if ((flags & (REF_FLAG_ABS_ROTATION | REF_FLAG_ABS_MAGNIFICATION)) === 0) {
		const ia = refs.affine[ra] as number;
		const ib = refs.affine[ra + 1] as number;
		const ic = refs.affine[ra + 2] as number;
		const id = refs.affine[ra + 3] as number;
		out[oo] = a * ia + c * ib;
		out[oo + 1] = b * ia + d * ib;
		out[oo + 2] = a * ic + c * id;
		out[oo + 3] = b * ic + d * id;
		return;
	}
	const [cos, sin] = exactCosSin(rotation);
	const f = parity ? -1 : 1;
	out[oo] = magnification * cos;
	out[oo + 1] = magnification * sin;
	out[oo + 2] = -magnification * sin * f;
	out[oo + 3] = magnification * cos * f;
}

/**
 * Reusable frame builder. Scratch and output arrays grow on demand and are
 * reused across frames, so steady-state frames do not allocate.
 */
export class FrameBuilder {
	// Traversal stack.
	private stackCell = new Int32Array(1024);
	private stackFrame = new Float64Array(1024 * FRAME_STRIDE);
	private sp = 0;
	// Scratch emission (float64, unsorted).
	private instCell = new Uint32Array(1024);
	private instW = new Float64Array(1024 * 6);
	private proxyLayerScratch = new Int32Array(1024);
	private proxyBoxScratch = new Float64Array(1024 * 4);
	private instCount = 0;
	private proxyCount = 0;
	private aborted = false;
	// Per-cell bucket counts (reset via touched list).
	private cellCounts = new Uint32Array(0);
	private cellOffsets = new Uint32Array(0);
	private touched = new Int32Array(1024);
	private touchedCount = 0;

	/** Packed instances, INSTANCE_STRIDE float32 each (relative to the camera center). */
	instanceData = new Float32Array(1024 * INSTANCE_STRIDE);
	/** Triples (cellId, firstInstance, instanceCount). */
	cellRuns = new Int32Array(1024 * 3);
	runCount = 0;
	/** Packed proxy boxes: 4 float32 per proxy, relative to the camera center. */
	proxyData = new Float32Array(1024 * 4);
	/** Triples (layerId, firstProxy, proxyCount). */
	proxyRuns = new Int32Array(64 * 3);
	proxyRunCount = 0;

	/**
	 * Coalesced proxies (after a cap hit): per-layer screen-bin occupancy, so
	 * the proxy count is bounded by the bin grid regardless of occurrence count.
	 */
	private coalesce = false;
	private binPx = 4;
	private binCols = 0;
	private binRows = 0;
	private bins = new Map<number, Uint8Array>();

	// Scratch buffers (internal; not private only to keep the linter quiet about aliasing).
	protected readonly tmpFrame = new Float64Array(FRAME_STRIDE);
	protected readonly view = new Float64Array(4);
	protected readonly wb = new Float64Array(4);

	traverse(
		scene: PreparedScene,
		roots: readonly TraversalRoot[],
		camera: Camera,
		options: TraversalOptions,
	): FrameTelemetry {
		const start = performance.now();
		const telemetry: FrameTelemetry = {
			instances: 0,
			proxies: 0,
			instancedCells: 0,
			visitedNodes: 0,
			culledNodes: 0,
			arefElementsVisited: 0,
			latticeProxies: 0,
			drawnPolygons: 0,
			traversalMs: 0,
			capHits: 0,
			effectiveProxyPx: options.proxyPx,
			proxiesCoalesced: false,
		};
		if (this.cellCounts.length < scene.cellCount) {
			this.cellCounts = new Uint32Array(scene.cellCount);
			this.cellOffsets = new Uint32Array(scene.cellCount);
		}
		const margin = (options.marginPx ?? 1) / camera.scale;
		const halfW = camera.widthCss / (2 * camera.scale);
		const halfH = camera.heightCss / (2 * camera.scale);
		this.view[0] = camera.centerX - halfW - margin;
		this.view[1] = camera.centerY - halfH - margin;
		this.view[2] = camera.centerX + halfW + margin;
		this.view[3] = camera.centerY + halfH + margin;

		let proxyPx = options.proxyPx;
		const retries = options.maxCapRetries ?? 12;
		this.coalesce = false;
		for (let attempt = 0; ; attempt++) {
			const enforceCap = attempt < retries;
			if (this.coalesce) this.resetBins(camera, proxyPx);
			this.run(
				scene,
				roots,
				camera,
				options,
				proxyPx,
				enforceCap ? options.maxFrameItems : Infinity,
				telemetry,
			);
			if (!this.aborted) break;
			telemetry.capHits++;
			// Coarsen: larger proxy threshold, and proxies coalesced into screen bins.
			proxyPx = Math.max(proxyPx * 2, 1);
			this.coalesce = true;
		}
		telemetry.effectiveProxyPx = proxyPx;
		if (this.coalesce) this.flushBins();
		telemetry.proxiesCoalesced = this.coalesce;
		this.pack(scene, camera, telemetry);
		telemetry.traversalMs = performance.now() - start;
		return telemetry;
	}

	private push(cellId: number, frame: Float64Array, fo: number): void {
		const sp = this.sp;
		if (sp >= this.stackCell.length) {
			this.stackCell = grow(this.stackCell, sp + 1);
			this.stackFrame = grow(this.stackFrame, (sp + 1) * FRAME_STRIDE);
		}
		this.stackCell[sp] = cellId;
		const base = sp * FRAME_STRIDE;
		for (let k = 0; k < FRAME_STRIDE; k++) this.stackFrame[base + k] = frame[fo + k] as number;
		this.sp = sp + 1;
	}

	private emitInstance(cellId: number, frame: Float64Array, fo: number, cap: number): void {
		const n = this.instCount;
		if (n >= this.instCell.length) {
			this.instCell = grow(this.instCell, n + 1);
			this.instW = grow(this.instW, (n + 1) * 6);
		}
		this.instCell[n] = cellId;
		const base = n * 6;
		for (let k = 0; k < 6; k++) this.instW[base + k] = frame[fo + k] as number;
		this.instCount = n + 1;
		if (this.instCount + this.proxyCount > cap) this.aborted = true;
	}

	private emitProxy(
		layerId: number,
		minX: number,
		minY: number,
		maxX: number,
		maxY: number,
		cap: number,
	): void {
		if (layerId < 0) return;
		const view = this.view;
		const x0 = Math.max(minX, view[0] as number);
		const y0 = Math.max(minY, view[1] as number);
		const x1 = Math.min(maxX, view[2] as number);
		const y1 = Math.min(maxY, view[3] as number);
		if (x0 > x1 || y0 > y1) return;
		if (this.coalesce) {
			this.markBins(layerId, x0, y0, x1, y1);
			return;
		}
		this.pushProxy(layerId, x0, y0, x1, y1);
		if (this.instCount + this.proxyCount > cap) this.aborted = true;
	}

	private pushProxy(layerId: number, x0: number, y0: number, x1: number, y1: number): void {
		const n = this.proxyCount;
		if (n >= this.proxyLayerScratch.length) {
			this.proxyLayerScratch = grow(this.proxyLayerScratch, n + 1);
			this.proxyBoxScratch = grow(this.proxyBoxScratch, (n + 1) * 4);
		}
		this.proxyLayerScratch[n] = layerId;
		this.proxyBoxScratch[4 * n] = x0;
		this.proxyBoxScratch[4 * n + 1] = y0;
		this.proxyBoxScratch[4 * n + 2] = x1;
		this.proxyBoxScratch[4 * n + 3] = y1;
		this.proxyCount = n + 1;
	}

	private binScale = 1;

	private resetBins(camera: Camera, proxyPx: number): void {
		this.binPx = Math.max(2, Math.min(proxyPx, 64));
		const view = this.view;
		this.binScale = camera.scale / this.binPx;
		this.binCols = Math.max(
			1,
			Math.ceil(((view[2] as number) - (view[0] as number)) * this.binScale),
		);
		this.binRows = Math.max(
			1,
			Math.ceil(((view[3] as number) - (view[1] as number)) * this.binScale),
		);
		for (const bitmap of this.bins.values()) bitmap.fill(0);
	}

	private markBins(layerId: number, x0: number, y0: number, x1: number, y1: number): void {
		let bitmap = this.bins.get(layerId);
		const size = this.binCols * this.binRows;
		if (!bitmap || bitmap.length < size) {
			bitmap = new Uint8Array(size);
			this.bins.set(layerId, bitmap);
		}
		const view = this.view;
		const s = this.binScale;
		const c0 = Math.max(0, Math.floor((x0 - (view[0] as number)) * s));
		const c1 = Math.min(this.binCols - 1, Math.floor((x1 - (view[0] as number)) * s));
		const r0 = Math.max(0, Math.floor((y0 - (view[1] as number)) * s));
		const r1 = Math.min(this.binRows - 1, Math.floor((y1 - (view[1] as number)) * s));
		for (let r = r0; r <= r1; r++) {
			const row = r * this.binCols;
			bitmap.fill(1, row + c0, row + c1 + 1);
		}
	}

	/** Convert bin occupancy into horizontal-run proxy boxes (conservative). */
	private flushBins(): void {
		const view = this.view;
		const size = 1 / this.binScale;
		const cols = this.binCols;
		for (const [layerId, bitmap] of this.bins) {
			for (let r = 0; r < this.binRows; r++) {
				const row = r * cols;
				let c = 0;
				while (c < cols) {
					if (!bitmap[row + c]) {
						c++;
						continue;
					}
					const start = c;
					while (c < cols && bitmap[row + c]) c++;
					this.pushProxy(
						layerId,
						(view[0] as number) + start * size,
						(view[1] as number) + r * size,
						(view[0] as number) + c * size,
						(view[1] as number) + (r + 1) * size,
					);
				}
			}
		}
	}

	private run(
		scene: PreparedScene,
		roots: readonly TraversalRoot[],
		camera: Camera,
		options: TraversalOptions,
		proxyPx: number,
		cap: number,
		telemetry: FrameTelemetry,
	): void {
		this.instCount = 0;
		this.proxyCount = 0;
		this.aborted = false;
		this.sp = 0;
		telemetry.visitedNodes = 0;
		telemetry.culledNodes = 0;
		telemetry.arefElementsVisited = 0;
		telemetry.latticeProxies = 0;
		const visible = options.visible;
		const words = scene.maskWords;
		const scale = camera.scale;
		const view = this.view;
		const wb = this.wb;
		const tmp = this.tmpFrame;
		const cells = scene.source.cells;

		for (const root of roots) {
			if (root.cellId < 0 || root.cellId >= scene.cellCount) continue;
			const affine = root.affine ?? [1, 0, 0, 1, 0, 0];
			for (let k = 0; k < 6; k++) tmp[k] = affine[k] as number;
			tmp[6] = root.rotation ?? 0;
			tmp[7] = root.magnification ?? 1;
			tmp[8] = root.parity ?? 0;
			if (root.onlyRef === undefined) {
				this.push(root.cellId, tmp, 0);
				continue;
			}
			const refs = (cells[root.cellId] as RenderCell).refs;
			const r = root.onlyRef;
			if (r < 0 || r >= refs.count || (scene.skipRef[root.cellId] as Uint8Array)[r]) continue;
			const child = refs.child[r] as number;
			const frame = this.frameCopy;
			frame.set(tmp);
			if (
				refs.kind[r] !== REF_KIND_AREF ||
				((refs.cols[r] as number) === 1 && (refs.rows[r] as number) === 1)
			) {
				composeChildFrame(frame, 0, refs, r, 0, 0, tmp, 0);
				this.push(child, tmp, 0);
			} else {
				this.visitArray(scene, frame, refs, r, child, camera, options, proxyPx, cap, telemetry);
			}
		}

		while (this.sp > 0 && !this.aborted) {
			this.sp--;
			const cellId = this.stackCell[this.sp] as number;
			const fo = this.sp * FRAME_STRIDE;
			// Copy the frame out: pushes below may reallocate the stack.
			const frame = this.frameCopy;
			for (let k = 0; k < FRAME_STRIDE; k++) frame[k] = this.stackFrame[fo + k] as number;
			telemetry.visitedNodes++;
			if (!maskIntersects(scene.subtreeMask, cellId, words, visible)) {
				telemetry.culledNodes++;
				continue;
			}
			const hb = scene.hbbox;
			const hbo = 4 * cellId;
			if (!((hb[hbo] as number) <= (hb[hbo + 2] as number))) continue;
			const cell = cells[cellId] as RenderCell;
			if (!scene.tainted[cellId]) {
				transformBBox(frame, hb, hbo, wb);
				if (
					(wb[0] as number) > (view[2] as number) ||
					(wb[2] as number) < (view[0] as number) ||
					(wb[1] as number) > (view[3] as number) ||
					(wb[3] as number) < (view[1] as number)
				) {
					telemetry.culledNodes++;
					continue;
				}
				const sizePx =
					Math.max((wb[2] as number) - (wb[0] as number), (wb[3] as number) - (wb[1] as number)) *
					scale;
				if (sizePx < proxyPx) {
					this.emitProxy(
						proxyLayerFor(scene, cellId, visible),
						wb[0] as number,
						wb[1] as number,
						wb[2] as number,
						wb[3] as number,
						cap,
					);
					continue;
				}
			}
			if (scene.hasLocal[cellId] && maskIntersects(scene.localMask, cellId, words, visible)) {
				// Local geometry may be off-screen even when descendants are visible.
				transformBBox(frame, cell.localBBox, 0, wb);
				if (
					(wb[0] as number) <= (view[2] as number) &&
					(wb[2] as number) >= (view[0] as number) &&
					(wb[1] as number) <= (view[3] as number) &&
					(wb[3] as number) >= (view[1] as number)
				) {
					this.emitInstance(cellId, frame, 0, cap);
				}
			}
			const refs = cell.refs;
			const skips = scene.skipRef[cellId] as Uint8Array;
			for (let r = 0; r < refs.count && !this.aborted; r++) {
				if (skips[r]) continue;
				const child = refs.child[r] as number;
				if (!maskIntersects(scene.subtreeMask, child, words, visible)) continue;
				if (
					refs.kind[r] !== REF_KIND_AREF ||
					((refs.cols[r] as number) === 1 && (refs.rows[r] as number) === 1)
				) {
					composeChildFrame(frame, 0, refs, r, 0, 0, tmp, 0);
					this.push(child, tmp, 0);
					continue;
				}
				this.visitArray(scene, frame, refs, r, child, camera, options, proxyPx, cap, telemetry);
			}
		}
	}

	private frameCopy = new Float64Array(FRAME_STRIDE);
	protected readonly elemFrame = new Float64Array(FRAME_STRIDE);

	private visitArray(
		scene: PreparedScene,
		frame: Float64Array,
		refs: RenderReferences,
		r: number,
		child: number,
		camera: Camera,
		options: TraversalOptions,
		proxyPx: number,
		cap: number,
		telemetry: FrameTelemetry,
	): void {
		const cols = refs.cols[r] as number;
		const rows = refs.rows[r] as number;
		const a = frame[0] as number;
		const b = frame[1] as number;
		const c = frame[2] as number;
		const d = frame[3] as number;
		const pcx = refs.colPitch[2 * r] as number;
		const pcy = refs.colPitch[2 * r + 1] as number;
		const prx = refs.rowPitch[2 * r] as number;
		const pry = refs.rowPitch[2 * r + 1] as number;
		const cpx = a * pcx + c * pcy;
		const cpy = b * pcx + d * pcy;
		const rpx = a * prx + c * pry;
		const rpy = b * prx + d * pry;
		const ef = this.elemFrame;
		const tmp = this.tmpFrame;
		const scale = camera.scale;
		const visible = options.visible;
		const childLeaf = scene.isLeaf[child] === 1;
		const childLocalVisible =
			scene.hasLocal[child] === 1 &&
			maskIntersects(scene.localMask, child, scene.maskWords, visible);

		if (scene.tainted[child]) {
			// Context-dependent child bbox: no lattice culling; children cull themselves.
			for (let j = 0; j < rows && !this.aborted; j++) {
				for (let i = 0; i < cols && !this.aborted; i++) {
					composeChildFrame(frame, 0, refs, r, i * pcx + j * prx, i * pcy + j * pry, tmp, 0);
					this.push(child, tmp, 0);
				}
			}
			return;
		}

		// Element [0, 0] world frame and world AABB.
		composeChildFrame(frame, 0, refs, r, 0, 0, ef, 0);
		const wb = this.wb;
		transformBBox(ef, scene.hbbox, 4 * child, wb);
		const boxMinX = wb[0] as number;
		const boxMinY = wb[1] as number;
		const boxMaxX = wb[2] as number;
		const boxMaxY = wb[3] as number;
		const view = this.view;
		const q: LatticeQuery = {
			cols,
			rows,
			cpx,
			cpy,
			rpx,
			rpy,
			boxMinX,
			boxMinY,
			boxMaxX,
			boxMaxY,
			viewMinX: view[0] as number,
			viewMinY: view[1] as number,
			viewMaxX: view[2] as number,
			viewMaxY: view[3] as number,
		};
		const region = latticeRegion(q);
		const proxyLayer = proxyLayerFor(scene, child, visible);
		const elemPx = Math.max(boxMaxX - boxMinX, boxMaxY - boxMinY) * scale;

		if (!region.ok) {
			// Degenerate lattice (collinear vectors with both counts > 1).
			if (cols * rows > 1_000_000) {
				// Whole-array AABB as one proxy: coarse, never a gap.
				let minX = Number.POSITIVE_INFINITY;
				let minY = Number.POSITIVE_INFINITY;
				let maxX = Number.NEGATIVE_INFINITY;
				let maxY = Number.NEGATIVE_INFINITY;
				for (const [i, j] of [
					[0, 0],
					[cols - 1, 0],
					[0, rows - 1],
					[cols - 1, rows - 1],
				] as const) {
					const ox = i * cpx + j * rpx;
					const oy = i * cpy + j * rpy;
					minX = Math.min(minX, boxMinX + ox);
					minY = Math.min(minY, boxMinY + oy);
					maxX = Math.max(maxX, boxMaxX + ox);
					maxY = Math.max(maxY, boxMaxY + oy);
				}
				this.emitProxy(proxyLayer, minX, minY, maxX, maxY, cap);
				telemetry.latticeProxies++;
				return;
			}
			for (let j = 0; j < rows && !this.aborted; j++) {
				for (let i = 0; i < cols && !this.aborted; i++) {
					composeChildFrame(frame, 0, refs, r, i * pcx + j * prx, i * pcy + j * pry, tmp, 0);
					this.push(child, tmp, 0);
				}
			}
			return;
		}

		const [j0, j1] = axisRange(region, "v", rows);
		if (j0 > j1) return;
		const colPx = cols > 1 ? Math.hypot(cpx, cpy) * scale : Number.POSITIVE_INFINITY;
		const rowPx = rows > 1 ? Math.hypot(rpx, rpy) * scale : Number.POSITIVE_INFINITY;

		if (elemPx >= proxyPx) {
			// Exact descent for every visible element.
			for (let j = j0; j <= j1 && !this.aborted; j++) {
				const [i0, i1] = intervalAt(region, "v", j, cols);
				for (let i = i0; i <= i1 && !this.aborted; i++) {
					telemetry.arefElementsVisited++;
					const ox = i * pcx + j * prx;
					const oy = i * pcy + j * pry;
					if (childLeaf) {
						if (!childLocalVisible) continue;
						// Translation-only offset from element [0, 0].
						for (let k = 0; k < FRAME_STRIDE; k++) tmp[k] = ef[k] as number;
						tmp[4] = (ef[4] as number) + a * ox + c * oy;
						tmp[5] = (ef[5] as number) + b * ox + d * oy;
						this.emitInstance(child, tmp, 0, cap);
					} else {
						composeChildFrame(frame, 0, refs, r, ox, oy, tmp, 0);
						this.push(child, tmp, 0);
					}
				}
			}
			return;
		}

		// Elements are proxy-sized.
		if (colPx < proxyPx && rowPx < proxyPx) {
			let minX = Number.POSITIVE_INFINITY;
			let minY = Number.POSITIVE_INFINITY;
			let maxX = Number.NEGATIVE_INFINITY;
			let maxY = Number.NEGATIVE_INFINITY;
			for (let j = j0; j <= j1; j++) {
				const [i0, i1] = intervalAt(region, "v", j, cols);
				if (i0 > i1) continue;
				const sx0 = i0 * cpx + j * rpx;
				const sy0 = i0 * cpy + j * rpy;
				const sx1 = i1 * cpx + j * rpx;
				const sy1 = i1 * cpy + j * rpy;
				minX = Math.min(minX, boxMinX + Math.min(sx0, sx1));
				minY = Math.min(minY, boxMinY + Math.min(sy0, sy1));
				maxX = Math.max(maxX, boxMaxX + Math.max(sx0, sx1));
				maxY = Math.max(maxY, boxMaxY + Math.max(sy0, sy1));
			}
			if (minX <= maxX) {
				this.emitProxy(proxyLayer, minX, minY, maxX, maxY, cap);
				telemetry.latticeProxies++;
			}
			return;
		}
		if (colPx < proxyPx) {
			// One strip per visible row.
			for (let j = j0; j <= j1 && !this.aborted; j++) {
				const [i0, i1] = intervalAt(region, "v", j, cols);
				if (i0 > i1) continue;
				const sx0 = i0 * cpx + j * rpx;
				const sy0 = i0 * cpy + j * rpy;
				const sx1 = i1 * cpx + j * rpx;
				const sy1 = i1 * cpy + j * rpy;
				this.emitProxy(
					proxyLayer,
					boxMinX + Math.min(sx0, sx1),
					boxMinY + Math.min(sy0, sy1),
					boxMaxX + Math.max(sx0, sx1),
					boxMaxY + Math.max(sy0, sy1),
					cap,
				);
				telemetry.latticeProxies++;
			}
			return;
		}
		if (rowPx < proxyPx) {
			// One strip per visible column.
			const [i0, i1] = axisRange(region, "u", cols);
			for (let i = i0; i <= i1 && !this.aborted; i++) {
				const [jj0, jj1] = intervalAt(region, "u", i, rows);
				if (jj0 > jj1) continue;
				const sx0 = i * cpx + jj0 * rpx;
				const sy0 = i * cpy + jj0 * rpy;
				const sx1 = i * cpx + jj1 * rpx;
				const sy1 = i * cpy + jj1 * rpy;
				this.emitProxy(
					proxyLayer,
					boxMinX + Math.min(sx0, sx1),
					boxMinY + Math.min(sy0, sy1),
					boxMaxX + Math.max(sx0, sx1),
					boxMaxY + Math.max(sy0, sy1),
					cap,
				);
				telemetry.latticeProxies++;
			}
			return;
		}
		// Sparse lattice of tiny elements: one proxy per visible element.
		for (let j = j0; j <= j1 && !this.aborted; j++) {
			const [i0, i1] = intervalAt(region, "v", j, cols);
			for (let i = i0; i <= i1 && !this.aborted; i++) {
				const ox = i * cpx + j * rpx;
				const oy = i * cpy + j * rpy;
				this.emitProxy(proxyLayer, boxMinX + ox, boxMinY + oy, boxMaxX + ox, boxMaxY + oy, cap);
			}
		}
	}

	/** Counting-sort scratch emissions into packed RTE float32 runs. */
	private pack(scene: PreparedScene, camera: Camera, telemetry: FrameTelemetry): void {
		const n = this.instCount;
		const counts = this.cellCounts;
		this.touchedCount = 0;
		for (let k = 0; k < n; k++) {
			const cellId = this.instCell[k] as number;
			if (counts[cellId] === 0) {
				if (this.touchedCount >= this.touched.length) {
					this.touched = grow(this.touched, this.touchedCount + 1);
				}
				this.touched[this.touchedCount++] = cellId;
			}
			counts[cellId] = (counts[cellId] as number) + 1;
		}
		this.cellRuns = grow(this.cellRuns, this.touchedCount * 3);
		let offset = 0;
		let drawnPolygons = 0;
		for (let t = 0; t < this.touchedCount; t++) {
			const cellId = this.touched[t] as number;
			const count = counts[cellId] as number;
			this.cellRuns[3 * t] = cellId;
			this.cellRuns[3 * t + 1] = offset;
			this.cellRuns[3 * t + 2] = count;
			this.cellOffsets[cellId] = offset;
			offset += count;
			drawnPolygons += count * (scene.localPolygons[cellId] as number);
		}
		this.runCount = this.touchedCount;
		this.instanceData = grow(this.instanceData, n * INSTANCE_STRIDE);
		const out = this.instanceData;
		const camX = camera.centerX;
		const camY = camera.centerY;
		const cells = scene.source.cells;
		for (let k = 0; k < n; k++) {
			const cellId = this.instCell[k] as number;
			const slot = this.cellOffsets[cellId] as number;
			this.cellOffsets[cellId] = slot + 1;
			const w = k * 6;
			const a = this.instW[w] as number;
			const b = this.instW[w + 1] as number;
			const c = this.instW[w + 2] as number;
			const d = this.instW[w + 3] as number;
			const origin = (cells[cellId] as RenderCell).origin;
			const ox = origin[0] as number;
			const oy = origin[1] as number;
			const o = slot * INSTANCE_STRIDE;
			out[o] = a;
			out[o + 1] = b;
			out[o + 2] = c;
			out[o + 3] = d;
			// Relative to eye: subtract the camera center in float64, then split hi/lo float32.
			const tx = a * ox + c * oy + (this.instW[w + 4] as number) - camX;
			const ty = b * ox + d * oy + (this.instW[w + 5] as number) - camY;
			const txHi = Math.fround(tx);
			const tyHi = Math.fround(ty);
			out[o + 4] = txHi;
			out[o + 5] = tyHi;
			out[o + 6] = tx - txHi;
			out[o + 7] = ty - tyHi;
		}
		for (let t = 0; t < this.touchedCount; t++) counts[this.touched[t] as number] = 0;

		// Proxies grouped by layer.
		const layerCount = scene.layerCount;
		const p = this.proxyCount;
		const layerCounts = new Uint32Array(layerCount);
		for (let k = 0; k < p; k++) {
			const layer = this.proxyLayerScratch[k] as number;
			layerCounts[layer] = (layerCounts[layer] as number) + 1;
		}
		this.proxyRuns = grow(this.proxyRuns, layerCount * 3);
		const layerOffsets = new Uint32Array(layerCount);
		let runs = 0;
		let proxyOffset = 0;
		for (let l = 0; l < layerCount; l++) {
			const count = layerCounts[l] as number;
			layerOffsets[l] = proxyOffset;
			if (count === 0) continue;
			this.proxyRuns[3 * runs] = l;
			this.proxyRuns[3 * runs + 1] = proxyOffset;
			this.proxyRuns[3 * runs + 2] = count;
			runs++;
			proxyOffset += count;
		}
		this.proxyRunCount = runs;
		this.proxyData = grow(this.proxyData, p * 4);
		const pd = this.proxyData;
		for (let k = 0; k < p; k++) {
			const layer = this.proxyLayerScratch[k] as number;
			const slot = layerOffsets[layer] as number;
			layerOffsets[layer] = slot + 1;
			pd[4 * slot] = (this.proxyBoxScratch[4 * k] as number) - camX;
			pd[4 * slot + 1] = (this.proxyBoxScratch[4 * k + 1] as number) - camY;
			pd[4 * slot + 2] = (this.proxyBoxScratch[4 * k + 2] as number) - camX;
			pd[4 * slot + 3] = (this.proxyBoxScratch[4 * k + 3] as number) - camY;
		}

		telemetry.instances = n;
		telemetry.proxies = p;
		telemetry.instancedCells = this.touchedCount;
		telemetry.drawnPolygons = drawnPolygons;
	}

	/** World affine of packed instance k, translation of the cell origin (for tests). */
	instanceWorldAffine(k: number, camera: Camera): number[] {
		const o = k * INSTANCE_STRIDE;
		const d = this.instanceData;
		return [
			d[o] as number,
			d[o + 1] as number,
			d[o + 2] as number,
			d[o + 3] as number,
			(d[o + 4] as number) + (d[o + 6] as number) + camera.centerX,
			(d[o + 5] as number) + (d[o + 7] as number) + camera.centerY,
		];
	}

	/** World-space proxy boxes of the last frame (for tests and picking). */
	proxyWorldBoxes(camera: Camera): { layerId: number; box: [number, number, number, number] }[] {
		const out: { layerId: number; box: [number, number, number, number] }[] = [];
		for (let r = 0; r < this.proxyRunCount; r++) {
			const layerId = this.proxyRuns[3 * r] as number;
			const first = this.proxyRuns[3 * r + 1] as number;
			const count = this.proxyRuns[3 * r + 2] as number;
			for (let k = first; k < first + count; k++) {
				out.push({
					layerId,
					box: [
						(this.proxyData[4 * k] as number) + camera.centerX,
						(this.proxyData[4 * k + 1] as number) + camera.centerY,
						(this.proxyData[4 * k + 2] as number) + camera.centerX,
						(this.proxyData[4 * k + 3] as number) + camera.centerY,
					],
				});
			}
		}
		return out;
	}
}

/** World AABB of bbox (b[bo..bo+3]) under frame (a..ty at f[0..5]). */
export function transformBBox(
	f: Float64Array,
	b: ArrayLike<number>,
	bo: number,
	out: Float64Array,
): void {
	const a = f[0] as number;
	const bb = f[1] as number;
	const c = f[2] as number;
	const d = f[3] as number;
	const minX = b[bo] as number;
	const minY = b[bo + 1] as number;
	const maxX = b[bo + 2] as number;
	const maxY = b[bo + 3] as number;
	const cx = (minX + maxX) * 0.5;
	const cy = (minY + maxY) * 0.5;
	const hx = (maxX - minX) * 0.5;
	const hy = (maxY - minY) * 0.5;
	const wx = a * cx + c * cy + (f[4] as number);
	const wy = bb * cx + d * cy + (f[5] as number);
	const ex = Math.abs(a) * hx + Math.abs(c) * hy;
	const ey = Math.abs(bb) * hx + Math.abs(d) * hy;
	out[0] = wx - ex;
	out[1] = wy - ey;
	out[2] = wx + ex;
	out[3] = wy + ey;
}

export function cameraFromViewport(
	state: { x: number; y: number; scale: number },
	widthCss: number,
	heightCss: number,
): Camera {
	return {
		centerX: (widthCss / 2 - state.x) / state.scale,
		centerY: (state.y - heightCss / 2) / state.scale,
		scale: state.scale,
		widthCss,
		heightCss,
	};
}
