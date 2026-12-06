/**
 * Picking overlay (DevLog-008-06): a Canvas2D layer directly above the layout
 * canvas, below the measurement/scale-bar overlay.
 *
 * Draws polygon-level selections as exact polygon outlines (the renderer
 * highlights whole occurrences only).
 *
 * Redraws only while it has content, polling the viewport once per frame. The
 * canvas element is in the DOM only while it has content, so the viewer's
 * canvas stack is unchanged when nothing is drawn.
 */

import type { PickEngine } from "./engine";
import type { SelectionEntry } from "./types";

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
	private polygons: OverlayPolygon[] = [];
	private readonly ringCache = new Map<string, Float64Array | null>();
	private raf = 0;
	private lastKey = "";
	private dirty = true;
	private destroyed = false;
	private hadContent = false;

	constructor(layoutCanvas: HTMLCanvasElement) {
		this.layout = layoutCanvas;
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
	}

	setEngine(engine: PickEngine | null): void {
		this.engine = engine;
		this.ringCache.clear();
		this.invalidate();
	}

	setPolygons(polygons: OverlayPolygon[]): void {
		this.polygons = polygons;
		this.invalidate();
	}

	/** Number of polygons drawn in the last frame (tests). */
	lastDrawn = { polygons: 0 };

	invalidate(): void {
		this.dirty = true;
		if (!this.raf && !this.destroyed) this.raf = requestAnimationFrame(this.tick);
	}

	destroy(): void {
		this.destroyed = true;
		if (this.raf) cancelAnimationFrame(this.raf);
		this.raf = 0;
		this.element.remove();
	}

	private hasContent(): boolean {
		return this.polygons.length > 0;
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
		this.lastDrawn = { polygons: 0 };
		if (!ctx) return;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, w, h);
		if (!engine) return;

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
