/**
 * Picking overlay (DevLog-008-06): a Canvas2D layer directly above the layout
 * canvas, below the measurement/scale-bar overlay.
 *
 * - Box mode (renderer without C3 highlight): draws every highlight set of the
 *   compositor as occurrence bounding boxes, with spotlight as an even-odd
 *   dimming layer.
 * - Both modes: polygon-level selections as exact polygon outlines (the
 *   renderer highlights whole occurrences only).
 *
 * Redraws only while it has content, polling the viewport once per frame. The
 * canvas element is in the DOM only while it has content, so the viewer's
 * canvas stack is unchanged when nothing is drawn.
 */

import type { PickEngine } from "./engine";
import type { HighlightCompositor } from "./highlight";
import type { SelectionEntry, WorldBox } from "./types";

export interface OverlayPolygon {
	entry: SelectionEntry;
	color: string;
	fillAlpha: number;
	widthPx: number;
}

export function withAlpha(color: string, alpha: number): string {
	let hex = color.trim().replace(/^#/, "");
	if (hex.length === 3)
		hex = hex
			.split("")
			.map((ch) => ch + ch)
			.join("");
	if (!/^[0-9a-f]{6}$/i.test(hex)) return color;
	const r = Number.parseInt(hex.slice(0, 2), 16);
	const g = Number.parseInt(hex.slice(2, 4), 16);
	const b = Number.parseInt(hex.slice(4, 6), 16);
	return `rgba(${r},${g},${b},${alpha})`;
}

export class PickOverlay {
	readonly element: HTMLCanvasElement;
	private readonly layout: HTMLCanvasElement;
	readonly ctx: CanvasRenderingContext2D | null;
	private engine: PickEngine | null = null;
	private boxMode = false;
	private polygons: OverlayPolygon[] = [];
	private readonly bboxCache = new Map<string, WorldBox | null>();
	private readonly ringCache = new Map<string, Float64Array | null>();
	private raf = 0;
	private lastKey = "";
	private dirty = true;
	private destroyed = false;
	private hadContent = false;
	private readonly unsubscribe: () => void;
	private readonly compositor: HighlightCompositor;

	constructor(layoutCanvas: HTMLCanvasElement, compositor: HighlightCompositor) {
		this.layout = layoutCanvas;
		this.compositor = compositor;
		const el = document.createElement("canvas");
		el.className = "picking-overlay";
		el.dataset.testid = "picking-overlay";
		el.setAttribute("aria-hidden", "true");
		Object.assign(el.style, {
			position: "absolute",
			left: "0px",
			top: "0px",
			pointerEvents: "none",
		});
		this.element = el;
		this.ctx = el.getContext("2d");
		this.unsubscribe = compositor.subscribe(() => this.invalidate());
	}

	setEngine(engine: PickEngine | null): void {
		this.engine = engine;
		this.boxMode = engine?.capability === "box";
		this.bboxCache.clear();
		this.ringCache.clear();
		this.invalidate();
	}

	setPolygons(polygons: OverlayPolygon[]): void {
		this.polygons = polygons;
		this.invalidate();
	}

	/** Number of boxes and polygons drawn in the last frame (tests). */
	lastDrawn = { boxes: 0, polygons: 0 };

	invalidate(): void {
		this.dirty = true;
		if (!this.raf && !this.destroyed) this.raf = requestAnimationFrame(this.tick);
	}

	destroy(): void {
		this.destroyed = true;
		if (this.raf) cancelAnimationFrame(this.raf);
		this.raf = 0;
		this.unsubscribe();
		this.element.remove();
	}

	private hasContent(): boolean {
		return this.polygons.length > 0 || (this.boxMode && this.compositor.merged().length > 0);
	}

	private readonly tick = (): void => {
		this.raf = 0;
		if (this.destroyed) return;
		const content = this.hasContent();
		const engine = this.engine;
		const view = engine ? engine.worldToScreen(0, 0) : { x: 0, y: 0 };
		const unit = engine ? engine.worldToScreen(1, 0) : { x: 1, y: 0 };
		const l = this.layout;
		const key = `${view.x},${view.y},${unit.x},${l.clientWidth},${l.clientHeight},${l.offsetLeft},${l.offsetTop}`;
		if (key !== this.lastKey) {
			this.lastKey = key;
			this.dirty = true;
		}
		if (content && !this.element.isConnected)
			l.parentElement?.insertBefore(this.element, l.nextSibling);
		if (this.dirty && (content || this.hadContent)) this.draw();
		if (!content && this.element.isConnected) this.element.remove();
		this.dirty = false;
		this.hadContent = content;
		// Keep polling the viewport only while something is drawn.
		if (content) this.raf = requestAnimationFrame(this.tick);
	};

	private bbox(path: string, root: string): WorldBox | null {
		const key = `${root}|${path}`;
		if (this.bboxCache.has(key)) return this.bboxCache.get(key) ?? null;
		const b = this.engine?.occurrenceBBox(path, root) ?? null;
		this.bboxCache.set(key, b);
		return b;
	}

	private ring(entry: SelectionEntry): Float64Array | null {
		const key = `${entry.rootCellName}|${entry.path}|${entry.layerId}:${entry.batchIndex}:${entry.polygonIndex}`;
		if (this.ringCache.has(key)) return this.ringCache.get(key) ?? null;
		const r = this.engine?.polygonRing(entry) ?? null;
		this.ringCache.set(key, r);
		return r;
	}

	private draw(): void {
		const ctx = this.ctx;
		const engine = this.engine;
		const l = this.layout;
		const el = this.element;
		const w = l.clientWidth;
		const h = l.clientHeight;
		const dpr = window.devicePixelRatio || 1;
		if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
			el.width = Math.round(w * dpr);
			el.height = Math.round(h * dpr);
		}
		el.style.left = `${l.offsetLeft}px`;
		el.style.top = `${l.offsetTop}px`;
		el.style.width = `${w}px`;
		el.style.height = `${h}px`;
		this.lastDrawn = { boxes: 0, polygons: 0 };
		if (!ctx) return;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, w, h);
		if (!engine) return;

		const toRect = (b: WorldBox) => {
			const p0 = engine.worldToScreen(b.minX, b.maxY);
			const p1 = engine.worldToScreen(b.maxX, b.minY);
			let x = Math.min(p0.x, p1.x);
			let y = Math.min(p0.y, p1.y);
			let rw = Math.abs(p1.x - p0.x);
			let rh = Math.abs(p1.y - p0.y);
			// Keep sub-pixel occurrences visible.
			if (rw < 2) {
				x -= (2 - rw) / 2;
				rw = 2;
			}
			if (rh < 2) {
				y -= (2 - rh) / 2;
				rh = 2;
			}
			return { x, y, w: rw, h: rh };
		};

		if (this.boxMode) {
			const sets = this.compositor.merged();
			const fallbackRoot = engine.rootCellNames[0] ?? "";
			const drawn = sets.map((set) => ({
				set,
				rects: set.paths
					.map((p) => this.bbox(p, set.rootCellName ?? fallbackRoot))
					.filter((b): b is WorldBox => b !== null)
					.map(toRect)
					.filter((r) => r.x < w && r.y < h && r.x + r.w > 0 && r.y + r.h > 0),
			}));
			if (this.compositor.spotlight() && sets.length > 0) {
				ctx.save();
				ctx.fillStyle = "rgba(0,0,0,0.55)";
				ctx.beginPath();
				ctx.rect(0, 0, w, h);
				for (const { rects } of drawn) for (const r of rects) ctx.rect(r.x, r.y, r.w, r.h);
				ctx.fill("evenodd");
				ctx.restore();
			}
			for (const { set, rects } of drawn) {
				const fill = set.fillAlpha ?? 0.35;
				const width = set.outlineWidthPx ?? 2;
				if (fill > 0) {
					ctx.fillStyle = withAlpha(set.color, Math.min(fill, 0.35));
					for (const r of rects) ctx.fillRect(r.x, r.y, r.w, r.h);
				}
				if (width > 0) {
					ctx.strokeStyle = set.color;
					ctx.lineWidth = width;
					ctx.beginPath();
					for (const r of rects) ctx.rect(r.x, r.y, r.w, r.h);
					ctx.stroke();
				}
				this.lastDrawn.boxes += rects.length;
			}
		}

		for (const polygon of this.polygons) {
			const ring = this.ring(polygon.entry);
			if (!ring || ring.length < 4) continue;
			ctx.beginPath();
			for (let k = 0; k < ring.length; k += 2) {
				const p = engine.worldToScreen(ring[k] as number, ring[k + 1] as number);
				if (k === 0) ctx.moveTo(p.x, p.y);
				else ctx.lineTo(p.x, p.y);
			}
			ctx.closePath();
			if (polygon.fillAlpha > 0) {
				ctx.fillStyle = withAlpha(polygon.color, polygon.fillAlpha);
				ctx.fill("evenodd");
			}
			ctx.strokeStyle = polygon.color;
			ctx.lineWidth = polygon.widthPx;
			ctx.stroke();
			this.lastDrawn.polygons++;
		}
	}
}
