/**
 * LayoutProbe adapters over the live viewer (DevLog-008-05, Wave 2).
 *
 * - `C3LayoutProbe`: renderers that implement the C3 pick/highlight API (WebGL2 renderer).
 *   Highlight and pick are polygon-exact; spotlight and fly-to come from the renderer.
 * - `GeometryLayoutProbe`: renderers without pick/highlight (Pixi). Occurrence bounding boxes
 *   are computed from the geometry store (`gdsStore.geometry`) through the C1 path utilities in
 *   `src/lib/geometry/instancePath.ts`; highlight boxes are drawn on an overlay canvas and picks
 *   use bounding-box containment. It never claims polygon-exact results: `capabilities` says `box`.
 *
 * Both draw "outlines" (bounds of every matched component) on the overlay canvas, and both share
 * pointer handling: a click is a pointerup within CLICK_SLOP_PX of its pointerdown; hover is
 * mouse-only and throttled to one pick per animation frame.
 */

import { composeReferenceAffine, identityAffine } from "../geometry/affine";
import { subtreeBBoxInContext, unionLatticeBBox } from "../geometry/hierarchy";
import {
	arrayElementAffine,
	childrenOf,
	occurrenceBBox,
	resolveInstancePath,
} from "../geometry/instancePath";
import {
	type CellGeometry,
	emptyBBox,
	isEmptyBBox,
	type LayoutGeometry,
	UNRESOLVED_CELL,
} from "../geometry/types";
import type {
	ClientRectLike,
	LayoutHighlightSet,
	LayoutPickHit,
	LayoutProbe,
	LayoutProbeCapabilities,
} from "./types";

/** World-space box in database units, Y up (same frame as both renderers). */
export interface WorldBox {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

export interface ViewportStateLike {
	x: number;
	y: number;
	scale: number;
}

/** What every viewer renderer offers (Pixi and WebGL2). */
export interface ViewportRendererLike {
	getViewportState(): ViewportStateLike;
	setPublicViewportBounds?(bounds: WorldBox): void;
}

/** Structural subset of the C3 renderer API used by the LVS view. */
export interface C3RendererLike extends ViewportRendererLike {
	pick(screenX: number, screenY: number, options?: { tolerancePx?: number }): LayoutPickHit[];
	setHighlight(
		sets: {
			paths: string[];
			style: { color: string; fillAlpha?: number; outlineWidthPx?: number };
		}[],
	): unknown;
	getOccurrenceBBox(path: string): WorldBox | null;
	flyTo(
		bbox: WorldBox,
		options?: { animate?: boolean; durationMs?: number; padding?: number },
	): unknown;
	setSpotlight?(enabled: boolean): void;
}

/** True when the renderer implements C3 pick, highlight, occurrence bbox and fly-to. */
export function isC3Renderer(renderer: unknown): renderer is C3RendererLike {
	if (!renderer || typeof renderer !== "object") return false;
	const r = renderer as Record<string, unknown>;
	return (
		typeof r.pick === "function" &&
		typeof r.setHighlight === "function" &&
		typeof r.getOccurrenceBBox === "function" &&
		typeof r.flyTo === "function" &&
		typeof r.getViewportState === "function"
	);
}

export interface ProbeHost {
	renderer: ViewportRendererLike;
	/** The viewer canvas: pointer events and the screen frame of the viewport state. */
	canvas: HTMLCanvasElement;
	/** Positioned element that receives the overlay canvas (the viewer container). */
	overlayParent: HTMLElement;
	/** Geometry store of the loaded layout (required by the geometry probe). */
	geometry: LayoutGeometry | null;
	/** Selected top cell: the root of every instance path. */
	topCellName: string | null;
	/** True while clicks belong to another tool (comment placement, measurement). */
	isPickSuppressed?: () => boolean;
}

export const CLICK_SLOP_PX = 5;
export const FLY_PADDING = 0.15;
/** Visit budget for one geometry pick (keeps hover cheap on very large layouts). */
export const GEOMETRY_PICK_VISIT_LIMIT = 50_000;
/** AREFs with more elements than this are picked as a whole array. */
export const GEOMETRY_PICK_MAX_ARRAY_ELEMENTS = 4096;

type Listener<T> = (value: T) => void;

/** Union of boxes, or null. */
export function unionBoxes(boxes: Iterable<WorldBox | null>): WorldBox | null {
	let u: WorldBox | null = null;
	for (const b of boxes) {
		if (!b) continue;
		u = u
			? {
					minX: Math.min(u.minX, b.minX),
					minY: Math.min(u.minY, b.minY),
					maxX: Math.max(u.maxX, b.maxX),
					maxY: Math.max(u.maxY, b.maxY),
				}
			: { ...b };
	}
	return u;
}

/** Grow a box by `fraction` of its size on every side (degenerate boxes get a minimum extent). */
export function padBox(b: WorldBox, fraction: number, minExtent = 1): WorldBox {
	const w = Math.max(b.maxX - b.minX, minExtent);
	const h = Math.max(b.maxY - b.minY, minExtent);
	const cx = (b.minX + b.maxX) / 2;
	const cy = (b.minY + b.maxY) / 2;
	const hw = (w * (1 + 2 * fraction)) / 2;
	const hh = (h * (1 + 2 * fraction)) / 2;
	return { minX: cx - hw, minY: cy - hh, maxX: cx + hw, maxY: cy + hh };
}

/** World box to canvas-local CSS px (both renderers: sx = x + wx*s, sy = y - wy*s). */
export function worldBoxToScreen(b: WorldBox, v: ViewportStateLike): ClientRectLike {
	const x0 = v.x + b.minX * v.scale;
	const x1 = v.x + b.maxX * v.scale;
	const y0 = v.y - b.maxY * v.scale;
	const y1 = v.y - b.minY * v.scale;
	return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function boxFromArray(a: ArrayLike<number>): WorldBox | null {
	if (isEmptyBBox(a)) return null;
	return { minX: a[0] as number, minY: a[1] as number, maxX: a[2] as number, maxY: a[3] as number };
}

/** Colors for the overlay: `#rgb`, `#rrggbb` or `#rrggbbaa` with an extra alpha. */
export function withAlpha(color: string, alpha: number): string {
	let hex = color.trim().replace(/^#/, "");
	if (hex.length === 3)
		hex = hex
			.split("")
			.map((ch) => ch + ch)
			.join("");
	if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) return color;
	const r = Number.parseInt(hex.slice(0, 2), 16);
	const g = Number.parseInt(hex.slice(2, 4), 16);
	const bl = Number.parseInt(hex.slice(4, 6), 16);
	return `rgba(${r},${g},${bl},${alpha})`;
}

/**
 * Shared base: overlay canvas, pointer handling, view-change polling, box drawing.
 * Subclasses supply bounding boxes, picks and the highlight back end.
 */
abstract class OverlayProbe implements LayoutProbe {
	abstract readonly capabilities: LayoutProbeCapabilities;
	protected readonly host: ProbeHost;
	protected highlightSets: LayoutHighlightSet[] = [];
	protected outlineSets: { paths: string[]; color: string }[] | null = null;
	protected spotlight = false;
	private readonly overlay: HTMLCanvasElement;
	protected readonly ctx: CanvasRenderingContext2D | null;
	private readonly pickListeners = new Set<Listener<LayoutPickHit | null>>();
	private readonly hoverListeners = new Set<Listener<LayoutPickHit | null>>();
	private readonly viewListeners = new Set<() => void>();
	private readonly bboxCache = new Map<string, WorldBox | null>();
	private down: { x: number; y: number; id: number } | null = null;
	private hoverPos: { x: number; y: number } | null = null;
	private hoverRaf = 0;
	private lastHoverPath: string | null | undefined = undefined;
	private pollRaf = 0;
	private lastView = "";
	private dirty = true;
	private destroyed = false;

	constructor(host: ProbeHost) {
		this.host = host;
		const overlay = document.createElement("canvas");
		overlay.className = "lvs-probe-overlay";
		overlay.dataset.testid = "lvs-probe-overlay";
		overlay.setAttribute("aria-hidden", "true");
		Object.assign(overlay.style, {
			position: "absolute",
			left: "0px",
			top: "0px",
			pointerEvents: "none",
		});
		// Directly above the layout canvas and below the Canvas2D overlays (grid, scale bar,
		// measurements) and the viewer panels: positioned siblings stack in DOM order.
		if (host.canvas.parentElement === host.overlayParent)
			host.overlayParent.insertBefore(overlay, host.canvas.nextSibling);
		else host.overlayParent.appendChild(overlay);
		this.overlay = overlay;
		this.ctx = overlay.getContext("2d");
		const c = host.canvas;
		c.addEventListener("pointerdown", this.onDown);
		c.addEventListener("pointerup", this.onUp);
		c.addEventListener("pointercancel", this.onCancel);
		c.addEventListener("pointermove", this.onMove);
		c.addEventListener("pointerleave", this.onLeave);
		this.pollRaf = requestAnimationFrame(this.poll);
	}

	// ---------- subclass hooks ----------
	protected abstract computeBBox(path: string): WorldBox | null;
	protected abstract pickAt(x: number, y: number): LayoutPickHit | null;
	/** Push highlight and spotlight state to the back end (renderer or overlay). */
	protected abstract applyHighlight(): void;
	protected abstract flyToBox(box: WorldBox): void;
	/** Whether the overlay draws the highlight sets (box mode). */
	protected abstract readonly overlayDrawsHighlight: boolean;

	// ---------- LayoutProbe ----------
	highlight(sets: LayoutHighlightSet[]): void {
		this.highlightSets = sets;
		this.applyHighlight();
		this.invalidate();
	}

	clear(): void {
		this.highlight([]);
	}

	/** Current highlight sets (read-only view for tests and diagnostics). */
	get activeHighlight(): readonly LayoutHighlightSet[] {
		return this.highlightSets;
	}

	flyTo(paths: string[]): void {
		const box = unionBoxes(paths.map((p) => this.bbox(p)));
		if (box) this.flyToBox(box);
	}

	onPick(cb: Listener<LayoutPickHit | null>): () => void {
		this.pickListeners.add(cb);
		return () => this.pickListeners.delete(cb);
	}

	onHover(cb: Listener<LayoutPickHit | null>): () => void {
		this.hoverListeners.add(cb);
		return () => this.hoverListeners.delete(cb);
	}

	setSpotlight(enabled: boolean): void {
		if (this.spotlight === enabled) return;
		this.spotlight = enabled;
		this.applyHighlight();
		this.invalidate();
	}

	setOutlines(sets: { paths: string[]; color: string }[] | null): void {
		this.outlineSets = sets;
		this.invalidate();
	}

	getClientRect(path: string): ClientRectLike | null {
		const b = this.bbox(path);
		if (!b) return null;
		const r = worldBoxToScreen(b, this.host.renderer.getViewportState());
		const cr = this.host.canvas.getBoundingClientRect();
		return { x: r.x + cr.left, y: r.y + cr.top, width: r.width, height: r.height };
	}

	getViewClientRect(): ClientRectLike | null {
		const r = this.host.canvas.getBoundingClientRect();
		return { x: r.left, y: r.top, width: r.width, height: r.height };
	}

	onViewChange(cb: () => void): () => void {
		this.viewListeners.add(cb);
		return () => this.viewListeners.delete(cb);
	}

	pathExists(path: string): boolean {
		return this.bbox(path) !== null;
	}

	destroy(): void {
		if (this.destroyed) return;
		this.destroyed = true;
		this.highlightSets = [];
		this.spotlight = false;
		this.applyHighlight();
		cancelAnimationFrame(this.pollRaf);
		cancelAnimationFrame(this.hoverRaf);
		const c = this.host.canvas;
		c.removeEventListener("pointerdown", this.onDown);
		c.removeEventListener("pointerup", this.onUp);
		c.removeEventListener("pointercancel", this.onCancel);
		c.removeEventListener("pointermove", this.onMove);
		c.removeEventListener("pointerleave", this.onLeave);
		this.overlay.remove();
		this.pickListeners.clear();
		this.hoverListeners.clear();
		this.viewListeners.clear();
	}

	/** Cached occurrence bbox (null when the path does not resolve). */
	bbox(path: string): WorldBox | null {
		if (this.bboxCache.has(path)) return this.bboxCache.get(path) ?? null;
		let b: WorldBox | null = null;
		try {
			b = this.computeBBox(path);
		} catch {
			b = null;
		}
		this.bboxCache.set(path, b);
		return b;
	}

	/** What a click at a client position would pick (null outside the layout canvas or on nothing). */
	pickClient(clientX: number, clientY: number): LayoutPickHit | null {
		const r = this.host.canvas.getBoundingClientRect();
		const x = clientX - r.left;
		const y = clientY - r.top;
		if (x < 0 || y < 0 || x > r.width || y > r.height) return null;
		return this.pickAt(x, y);
	}

	// ---------- pointer ----------
	private local(ev: PointerEvent): { x: number; y: number } {
		const r = this.host.canvas.getBoundingClientRect();
		return { x: ev.clientX - r.left, y: ev.clientY - r.top };
	}

	private readonly onDown = (ev: PointerEvent): void => {
		if (ev.pointerType === "mouse" && ev.button !== 0) {
			this.down = null;
			return;
		}
		if (!ev.isPrimary) {
			// a second finger turns the gesture into a pinch
			this.down = null;
			return;
		}
		this.down = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
	};

	private readonly onUp = (ev: PointerEvent): void => {
		const d = this.down;
		this.down = null;
		if (!d || d.id !== ev.pointerId) return;
		if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > CLICK_SLOP_PX) return;
		if (this.host.isPickSuppressed?.()) return;
		if (this.pickListeners.size === 0) return;
		const p = this.local(ev);
		const hit = this.pickAt(p.x, p.y);
		for (const cb of [...this.pickListeners]) cb(hit);
	};

	private readonly onCancel = (): void => {
		this.down = null;
	};

	private readonly onMove = (ev: PointerEvent): void => {
		if (ev.pointerType !== "mouse" || ev.buttons !== 0) return;
		if (this.down && Math.hypot(ev.clientX - this.down.x, ev.clientY - this.down.y) > CLICK_SLOP_PX)
			this.down = null;
		if (this.hoverListeners.size === 0) return;
		this.hoverPos = this.local(ev);
		if (!this.hoverRaf) this.hoverRaf = requestAnimationFrame(this.runHover);
	};

	private readonly onLeave = (): void => {
		this.hoverPos = null;
		if (!this.hoverRaf) this.hoverRaf = requestAnimationFrame(this.runHover);
	};

	private readonly runHover = (): void => {
		this.hoverRaf = 0;
		const pos = this.hoverPos;
		const hit = pos && !this.host.isPickSuppressed?.() ? this.pickAt(pos.x, pos.y) : null;
		const key = hit ? hit.path : null;
		if (key === this.lastHoverPath) return;
		this.lastHoverPath = key;
		for (const cb of [...this.hoverListeners]) cb(hit);
	};

	// ---------- view polling and overlay ----------
	protected invalidate(): void {
		this.dirty = true;
	}

	private readonly poll = (): void => {
		if (this.destroyed) return;
		this.pollRaf = requestAnimationFrame(this.poll);
		const v = this.host.renderer.getViewportState();
		const c = this.host.canvas;
		const key = `${v.x},${v.y},${v.scale},${c.clientWidth},${c.clientHeight},${c.offsetLeft},${c.offsetTop}`;
		if (key !== this.lastView) {
			this.lastView = key;
			this.dirty = true;
			for (const cb of [...this.viewListeners]) cb();
		}
		if (this.dirty) {
			this.dirty = false;
			this.draw(v);
		}
	};

	private draw(v: ViewportStateLike): void {
		const ctx = this.ctx;
		if (!ctx) return;
		const c = this.host.canvas;
		const w = c.clientWidth;
		const h = c.clientHeight;
		const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
		const o = this.overlay;
		if (o.width !== Math.round(w * dpr) || o.height !== Math.round(h * dpr)) {
			o.width = Math.round(w * dpr);
			o.height = Math.round(h * dpr);
		}
		o.style.left = `${c.offsetLeft}px`;
		o.style.top = `${c.offsetTop}px`;
		o.style.width = `${w}px`;
		o.style.height = `${h}px`;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, w, h);

		const toRect = (path: string): ClientRectLike | null => {
			const b = this.bbox(path);
			if (!b) return null;
			const r = worldBoxToScreen(b, v);
			if (r.x > w || r.y > h || r.x + r.width < 0 || r.y + r.height < 0) return null;
			// keep sub-pixel occurrences visible
			if (r.width < 2) {
				r.x -= (2 - r.width) / 2;
				r.width = 2;
			}
			if (r.height < 2) {
				r.y -= (2 - r.height) / 2;
				r.height = 2;
			}
			return r;
		};

		if (this.outlineSets) {
			ctx.lineWidth = 1;
			for (const set of this.outlineSets) {
				ctx.strokeStyle = withAlpha(set.color, 0.45);
				ctx.beginPath();
				for (const p of set.paths) {
					const r = toRect(p);
					if (r) ctx.rect(r.x + 0.5, r.y + 0.5, r.width, r.height);
				}
				ctx.stroke();
			}
		}

		if (!this.overlayDrawsHighlight || this.highlightSets.length === 0) return;
		const rects = this.highlightSets.map((s) => ({
			set: s,
			rects: s.paths.map(toRect).filter((r): r is ClientRectLike => r !== null),
		}));
		if (this.spotlight) {
			ctx.save();
			ctx.fillStyle = "rgba(0,0,0,0.55)";
			ctx.beginPath();
			ctx.rect(0, 0, w, h);
			for (const { rects: rs } of rects) for (const r of rs) ctx.rect(r.x, r.y, r.width, r.height);
			// even-odd: the highlight boxes are holes in the dimming layer
			ctx.fill("evenodd");
			ctx.restore();
		}
		for (const { set, rects: rs } of rects) {
			if (set.style !== "outline") {
				ctx.fillStyle = withAlpha(set.color, 0.16);
				for (const r of rs) ctx.fillRect(r.x, r.y, r.width, r.height);
			}
			if (set.style !== "fill") {
				ctx.strokeStyle = set.color;
				ctx.lineWidth = 2;
				ctx.beginPath();
				for (const r of rs) ctx.rect(r.x, r.y, r.width, r.height);
				ctx.stroke();
			}
		}
	}
}

/** C3 renderer: exact pick and highlight, renderer spotlight and animated fly-to. */
export class C3LayoutProbe extends OverlayProbe {
	readonly capabilities: LayoutProbeCapabilities = { highlight: "exact", pick: "exact" };
	protected readonly overlayDrawsHighlight = false;
	private readonly r: C3RendererLike;

	constructor(host: ProbeHost & { renderer: C3RendererLike }) {
		super(host);
		this.r = host.renderer;
	}

	protected computeBBox(path: string): WorldBox | null {
		return this.r.getOccurrenceBBox(path);
	}

	protected pickAt(x: number, y: number): LayoutPickHit | null {
		const hits = this.r.pick(x, y, { tolerancePx: 3 });
		const leaf = hits[0];
		return leaf ? { path: leaf.path, level: leaf.level } : null;
	}

	protected applyHighlight(): void {
		this.r.setHighlight(
			this.highlightSets.map((s) => ({
				paths: s.paths,
				style: {
					color: s.color,
					fillAlpha: s.style === "outline" ? 0 : 0.45,
					outlineWidthPx: s.style === "fill" ? 0 : 2,
				},
			})),
		);
		this.r.setSpotlight?.(this.spotlight && this.highlightSets.length > 0);
	}

	protected flyToBox(box: WorldBox): void {
		this.r.flyTo(box, { animate: true, durationMs: 300, padding: FLY_PADDING });
	}
}

/**
 * Geometry fallback for renderers without pick/highlight: bounding boxes from the geometry store,
 * highlight boxes on the overlay, picks by bounding-box containment (the smallest containing
 * occurrence wins, deeper on ties).
 */
export class GeometryLayoutProbe extends OverlayProbe {
	readonly capabilities: LayoutProbeCapabilities;
	protected readonly overlayDrawsHighlight = true;
	protected readonly geometry: LayoutGeometry | null;
	protected readonly topCellId: number | undefined;

	constructor(host: ProbeHost) {
		super(host);
		this.geometry = host.geometry;
		this.topCellId =
			host.geometry && host.topCellName !== null
				? host.geometry.idByName.get(host.topCellName)
				: undefined;
		const ok = this.topCellId !== undefined;
		this.capabilities = { highlight: ok ? "box" : "none", pick: ok ? "box" : "none" };
	}

	protected computeBBox(path: string): WorldBox | null {
		const g = this.geometry;
		if (!g || this.topCellId === undefined) return null;
		const res = resolveInstancePath(g, this.topCellId, path);
		return res.ok ? boxFromArray(occurrenceBBox(g, res.value)) : null;
	}

	protected pickAt(x: number, y: number): LayoutPickHit | null {
		const g = this.geometry;
		if (!g || this.topCellId === undefined) return null;
		const v = this.host.renderer.getViewportState();
		if (!(v.scale > 0)) return null;
		const wx = (x - v.x) / v.scale;
		const wy = (v.y - y) / v.scale;
		return pickByBBox(g, this.topCellId, wx, wy, 3 / v.scale);
	}

	protected applyHighlight(): void {
		// drawn by the overlay
	}

	protected flyToBox(box: WorldBox): void {
		try {
			this.host.renderer.setPublicViewportBounds?.(padBox(box, FLY_PADDING));
		} catch (error) {
			console.warn("[lvs] fly-to failed:", error);
		}
	}
}

/**
 * Smallest occurrence (by world bbox area) whose bbox contains (wx, wy) within `tol`, below the
 * top cell. Null when only the top cell itself contains the point.
 */
export function pickByBBox(
	geometry: LayoutGeometry,
	topCellId: number,
	wx: number,
	wy: number,
	tol = 0,
): LayoutPickHit | null {
	const cells = geometry.cells;
	const contains = (b: Float64Array) =>
		!isEmptyBBox(b) &&
		wx >= (b[0] as number) - tol &&
		wx <= (b[2] as number) + tol &&
		wy >= (b[1] as number) - tol &&
		wy <= (b[3] as number) + tol;
	let best: { path: string; level: number; area: number } | null = null;
	const consider = (path: string, level: number, b: Float64Array) => {
		const area = ((b[2] as number) - (b[0] as number)) * ((b[3] as number) - (b[1] as number));
		if (!best || area < best.area || (area === best.area && level > best.level))
			best = { path, level, area };
	};
	const root = cells[topCellId];
	if (!root || !contains(root.hierarchicalBBox)) return null;
	const stack: { cellId: number; world: Float64Array; path: string; level: number }[] = [
		{ cellId: topCellId, world: identityAffine(), path: "/", level: 0 },
	];
	let visits = 0;
	while (stack.length && visits < GEOMETRY_PICK_VISIT_LIMIT) {
		const node = stack.pop() as (typeof stack)[number];
		const cell = cells[node.cellId] as CellGeometry;
		const refs = cell.references;
		for (const entry of childrenOf(geometry, node.cellId, node.path)) {
			visits++;
			const child = entry.childCellId;
			if (child === UNRESOLVED_CELL || !cells[child]) continue;
			const i = entry.refIndex;
			const level = node.level + 1;
			if (!entry.isArray) {
				const w = composeReferenceAffine(node.world, refs, i, new Float64Array(6));
				const b = subtreeBBoxInContext(cells, child, w);
				if (!contains(b)) continue;
				consider(entry.path, level, b);
				stack.push({ cellId: child, world: w, path: entry.path, level });
				continue;
			}
			const e0 = arrayElementAffine(node.world, refs, i, 0, 0);
			const elem = subtreeBBoxInContext(cells, child, e0);
			const lattice = emptyBBox();
			unionLatticeBBox(lattice, elem, refs, i, node.world);
			if (!contains(lattice)) continue;
			const cols = refs.cols[i] as number;
			const rows = refs.rows[i] as number;
			if (cols * rows > GEOMETRY_PICK_MAX_ARRAY_ELEMENTS) {
				consider(entry.path, level, lattice);
				continue;
			}
			let any = false;
			for (let row = 0; row < rows; row++)
				for (let col = 0; col < cols; col++) {
					const w = arrayElementAffine(node.world, refs, i, col, row);
					const b = subtreeBBoxInContext(cells, child, w);
					if (!contains(b)) continue;
					any = true;
					const p = `${entry.path}[${col},${row}]`;
					consider(p, level, b);
					stack.push({ cellId: child, world: w, path: p, level });
				}
			if (!any) consider(entry.path, level, lattice);
		}
	}
	const found = best as { path: string; level: number } | null;
	return found ? { path: found.path, level: found.level } : null;
}

/** Probe for the live viewer: C3 adapter when the renderer supports it, else the geometry fallback. */
export function createRendererProbe(host: ProbeHost): C3LayoutProbe | GeometryLayoutProbe {
	if (isC3Renderer(host.renderer))
		return new C3LayoutProbe(host as ProbeHost & { renderer: C3RendererLike });
	return new GeometryLayoutProbe(host);
}

/** Short plain-words description of a probe's capabilities for the UI. */
export function describeCapabilities(caps: LayoutProbeCapabilities | undefined): {
	label: string;
	tip: string;
} {
	if (!caps || caps.highlight === "exact")
		return {
			label: "exact highlight",
			tip: "Layout highlight and picking use the renderer's polygons",
		};
	if (caps.highlight === "box")
		return {
			label: "box highlight",
			tip: "This renderer has no polygon picking or highlight: occurrences are shown as bounding boxes and picked by box containment",
		};
	return {
		label: "no layout link",
		tip: "The layout geometry is not available for this file, so the layout cannot be highlighted or picked",
	};
}
