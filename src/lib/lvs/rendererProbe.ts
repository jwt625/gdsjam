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
 *
 * In the viewer, clicks and hover come from the shared pick dispatcher (DevLog-008-06), and the
 * C3 highlight goes through the shared highlight compositor, so the hierarchy selection and the
 * LVS view use one listener and do not overwrite each other's highlight. The probe's own pointer
 * listeners and direct `setHighlight` remain as the standalone fallback (no picking layer on the
 * canvas, e.g. unit tests) and stand down while the dispatcher or compositor serves the viewer.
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
import { pickDispatcher } from "../picking/dispatcher";
import { highlightCompositor } from "../picking/highlight";
import type { PickEvent } from "../picking/types";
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
	private readonly bboxCache = new Map<string, WorldBox | null>();
	private down: { x: number; y: number; id: number } | null = null;
	private hoverPos: { x: number; y: number } | null = null;
	private hoverRaf = 0;
	private lastHoverPath: string | null | undefined = undefined;
	private pollRaf = 0;
	private lastView = "";
	private dirty = true;
	private destroyed = false;
	private readonly detachPointer: () => void;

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
		this.detachPointer = this.attachPointer(host.canvas);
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
		this.detachPointer();
		this.overlay.remove();
		this.pickListeners.clear();
		this.hoverListeners.clear();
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
		// Same pick as a click when the shared dispatcher serves this canvas.
		if (pickDispatcher.isAttachedTo(this.host.canvas))
			return this.layoutHit(pickDispatcher.pickAt(x, y).hits[0]);
		return this.pickAt(x, y);
	}

	// ---------- pointer ----------
	/**
	 * Subscribes to the shared pick dispatcher (DevLog-008-06): one click yields one pick for the
	 * hierarchy selection and the LVS view. The own listeners below only act while the dispatcher
	 * does not serve this canvas (standalone use).
	 */
	protected attachPointer(c: HTMLCanvasElement): () => void {
		const offDispatch = pickDispatcher.subscribe(this.onDispatch, { click: true, hover: true });
		const standalone =
			(fn: (ev: PointerEvent) => void) =>
			(ev: PointerEvent): void => {
				if (!pickDispatcher.isAttachedTo(c)) fn(ev);
			};
		const handlers: [string, (ev: PointerEvent) => void][] = [
			["pointerdown", standalone(this.onDown)],
			["pointerup", standalone(this.onUp)],
			["pointercancel", standalone(this.onCancel)],
			["pointermove", standalone(this.onMove)],
			["pointerleave", standalone(this.onLeave)],
		];
		for (const [type, fn] of handlers) c.addEventListener(type, fn as EventListener);
		return () => {
			offDispatch();
			for (const [type, fn] of handlers) c.removeEventListener(type, fn as EventListener);
		};
	}

	/** Dispatcher event to the probe's pick/hover listeners (leaf path of the best hit chain). */
	private readonly onDispatch = (event: PickEvent): void => {
		if (!pickDispatcher.isAttachedTo(this.host.canvas)) return;
		const suppressed = this.host.isPickSuppressed?.() ?? false;
		const hit = suppressed ? null : this.layoutHit(event.hits[0]);
		if (event.type === "click") {
			if (suppressed || this.pickListeners.size === 0) return;
			for (const cb of [...this.pickListeners]) cb(hit);
			return;
		}
		const key = hit ? hit.path : null;
		if (key === this.lastHoverPath) return;
		this.lastHoverPath = key;
		for (const cb of [...this.hoverListeners]) cb(hit);
	};

	/** Leaf of a dispatcher hit chain as a probe hit (paths are relative to the probe's top cell). */
	private layoutHit(leaf: PickEvent["hits"][number] | undefined): LayoutPickHit | null {
		const top = this.host.topCellName;
		return leaf && (top === null || leaf.rootCellName === top)
			? { path: leaf.path, level: leaf.level }
			: null;
	}

	private local(ev: PointerEvent): { x: number; y: number } {
		const r = this.host.canvas.getBoundingClientRect();
		return { x: ev.clientX - r.left, y: ev.clientY - r.top };
	}

	protected readonly onDown = (ev: PointerEvent): void => {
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

	protected readonly onUp = (ev: PointerEvent): void => {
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

	protected readonly onCancel = (): void => {
		this.down = null;
	};

	protected readonly onMove = (ev: PointerEvent): void => {
		if (ev.pointerType !== "mouse" || ev.buttons !== 0) return;
		if (this.down && Math.hypot(ev.clientX - this.down.x, ev.clientY - this.down.y) > CLICK_SLOP_PX)
			this.down = null;
		if (this.hoverListeners.size === 0) return;
		this.hoverPos = this.local(ev);
		if (!this.hoverRaf) this.hoverRaf = requestAnimationFrame(this.runHover);
	};

	protected readonly onLeave = (): void => {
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
		const sets = this.highlightSets.map((s) => ({
			paths: s.paths,
			style: {
				color: s.color,
				fillAlpha: s.style === "outline" ? 0 : 0.45,
				outlineWidthPx: s.style === "fill" ? 0 : 2,
			},
		}));
		const spotlight = this.spotlight && this.highlightSets.length > 0;
		// Shared compositor: merged with the hierarchy selection into one setHighlight call.
		highlightCompositor.set(
			"lvs",
			sets.map((s) => ({ paths: s.paths, ...s.style })),
			{ spotlight },
		);
		if (highlightCompositor.isAttachedTo(this.r)) return;
		this.r.setHighlight(sets);
		this.r.setSpotlight?.(spotlight);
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
