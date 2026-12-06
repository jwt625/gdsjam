/**
 * Mock LayoutProbe for the dev harness and tests: draws occurrence bounding boxes from a
 * `{ path: [x0, y0, x1, y1] }` map (layout units, Y up) on a Canvas2D with pan/zoom and picking.
 * It stands in for the WebGL renderer adapter until Wave 2.
 */

import { withAlpha } from "./color";
import { normalizePath, pathLevel } from "./paths";
import type {
	ClientRectLike,
	LayoutHighlightSet,
	LayoutPickHit,
	LayoutProbe,
	LvsBBox,
} from "./types";

interface Box {
	path: string;
	level: number;
	b: LvsBBox;
}

type Cb<T> = (v: T) => void;

export class MockLayoutProbe implements LayoutProbe {
	private canvas: HTMLCanvasElement;
	// biome-ignore lint/correctness/noUnusedPrivateClassMembers: used in draw(); false positive
	private ctx: CanvasRenderingContext2D;
	private boxes: Box[];
	private byPath = new Map<string, Box>();
	private sets: LayoutHighlightSet[] = [];
	private outlines: { paths: string[]; color: string }[] | null = null;
	private spotlight = false;
	private hovered: Box | null = null;
	private pickCbs = new Set<Cb<LayoutPickHit | null>>();
	private hoverCbs = new Set<Cb<LayoutPickHit | null>>();
	private viewCbs = new Set<() => void>();
	private cx = 0;
	private cy = 0;
	private scale = 1;
	private anim = 0;
	private raf = 0;
	private ro: ResizeObserver | null = null;
	private cleanup: (() => void)[] = [];
	private world: LvsBBox;

	constructor(container: HTMLElement, bboxes: Record<string, LvsBBox>) {
		this.canvas = document.createElement("canvas");
		this.canvas.style.cssText =
			"position:absolute;inset:0;width:100%;height:100%;display:block;cursor:crosshair";
		this.canvas.dataset.testid = "mock-layout-canvas";
		container.appendChild(this.canvas);
		const ctx = this.canvas.getContext("2d");
		if (!ctx) throw new Error("Canvas2D unavailable");
		this.ctx = ctx;
		this.boxes = Object.entries(bboxes).map(([p, b]) => {
			const path = normalizePath(p);
			const box = { path, level: pathLevel(path), b };
			this.byPath.set(path, box);
			return box;
		});
		// deepest first for picking
		this.boxes.sort((a, b) => b.level - a.level || area(a.b) - area(b.b));
		this.world = union(this.boxes.map((x) => x.b)) ?? [0, 0, 1, 1];
		this.bindInput();
		if (typeof ResizeObserver !== "undefined") {
			this.ro = new ResizeObserver(() => {
				this.resize();
			});
			this.ro.observe(container);
		}
		this.resize();
		this.fitView(false);
	}

	// ---------- LayoutProbe ----------
	highlight(sets: LayoutHighlightSet[]): void {
		this.sets = sets;
		this.schedule();
	}
	clear(): void {
		this.sets = [];
		this.schedule();
	}
	flyTo(paths: string[]): void {
		const b = union(paths.flatMap((p) => this.boxesFor(p).map((x) => x.b)));
		if (b) this.animateTo(b);
	}
	onPick(cb: Cb<LayoutPickHit | null>): () => void {
		this.pickCbs.add(cb);
		return () => this.pickCbs.delete(cb);
	}
	onHover(cb: Cb<LayoutPickHit | null>): () => void {
		this.hoverCbs.add(cb);
		return () => this.hoverCbs.delete(cb);
	}
	setSpotlight(enabled: boolean): void {
		this.spotlight = enabled;
		this.schedule();
	}
	setOutlines(sets: { paths: string[]; color: string }[] | null): void {
		this.outlines = sets;
		this.schedule();
	}
	getClientRect(path: string): ClientRectLike | null {
		const b = union(this.boxesFor(path).map((x) => x.b));
		if (!b) return null;
		const r = this.canvas.getBoundingClientRect();
		const [x0, y0] = this.toScreen(b[0], b[3]);
		const [x1, y1] = this.toScreen(b[2], b[1]);
		return { x: r.left + x0, y: r.top + y0, width: x1 - x0, height: y1 - y0 };
	}
	onViewChange(cb: () => void): () => void {
		this.viewCbs.add(cb);
		return () => this.viewCbs.delete(cb);
	}

	// ---------- extras ----------
	fitView(animate = true): void {
		if (animate) this.animateTo(this.world);
		else this.setView(this.viewFor(this.world));
	}
	hasPath(path: string): boolean {
		return this.boxesFor(path).length > 0;
	}
	destroy(): void {
		cancelAnimationFrame(this.anim);
		cancelAnimationFrame(this.raf);
		this.ro?.disconnect();
		for (const f of this.cleanup) f();
		this.canvas.remove();
		this.pickCbs.clear();
		this.hoverCbs.clear();
		this.viewCbs.clear();
	}

	// ---------- internals ----------
	/** The box for a path, or the boxes of its descendants when the path itself has none. */
	private boxesFor(path: string): Box[] {
		const p = normalizePath(path);
		const own = this.byPath.get(p);
		if (own) return [own];
		const pre = p === "/" ? "/" : `${p}/`;
		return this.boxes.filter((x) => x.path.startsWith(pre) || x.path.startsWith(`${p}[`));
	}

	private size(): [number, number] {
		return [this.canvas.clientWidth || 1, this.canvas.clientHeight || 1];
	}
	private toScreen(x: number, y: number): [number, number] {
		const [w, h] = this.size();
		return [w / 2 + (x - this.cx) * this.scale, h / 2 - (y - this.cy) * this.scale];
	}
	private toWorld(sx: number, sy: number): [number, number] {
		const [w, h] = this.size();
		return [this.cx + (sx - w / 2) / this.scale, this.cy - (sy - h / 2) / this.scale];
	}
	private viewFor(b: LvsBBox, pad = 0.08): [number, number, number] {
		const [w, h] = this.size();
		const bw = Math.max(b[2] - b[0], 1e-6);
		const bh = Math.max(b[3] - b[1], 1e-6);
		const s = Math.min(w / (bw * (1 + 2 * pad)), h / (bh * (1 + 2 * pad)));
		return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2, s];
	}
	private setView([cx, cy, s]: [number, number, number]): void {
		this.cx = cx;
		this.cy = cy;
		this.scale = s;
		this.schedule();
		for (const f of this.viewCbs) f();
	}
	private animateTo(b: LvsBBox): void {
		cancelAnimationFrame(this.anim);
		const from: [number, number, number] = [this.cx, this.cy, this.scale];
		const to = this.viewFor(b, 0.25);
		const t0 = performance.now();
		const ms = 450;
		const step = (t: number) => {
			const u = Math.min(1, (t - t0) / ms);
			const q = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
			const s = Math.exp(Math.log(from[2]) + (Math.log(to[2]) - Math.log(from[2])) * q);
			this.setView([from[0] + (to[0] - from[0]) * q, from[1] + (to[1] - from[1]) * q, s]);
			if (u < 1) this.anim = requestAnimationFrame(step);
		};
		this.anim = requestAnimationFrame(step);
	}
	private resize(): void {
		const dpr = window.devicePixelRatio || 1;
		const [w, h] = this.size();
		this.canvas.width = Math.round(w * dpr);
		this.canvas.height = Math.round(h * dpr);
		this.draw();
		for (const f of this.viewCbs) f();
	}
	private pickAt(sx: number, sy: number): Box | null {
		const [x, y] = this.toWorld(sx, sy);
		for (const bx of this.boxes) {
			const b = bx.b;
			if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]) return bx;
		}
		return null;
	}
	// biome-ignore lint/correctness/noUnusedPrivateClassMembers: called from the constructor; false positive
	private bindInput(): void {
		const c = this.canvas;
		let drag: { x: number; y: number; cx: number; cy: number; moved: boolean } | null = null;
		const local = (e: MouseEvent): [number, number] => {
			const r = c.getBoundingClientRect();
			return [e.clientX - r.left, e.clientY - r.top];
		};
		const down = (e: MouseEvent) => {
			if (e.button !== 0) return;
			drag = { x: e.clientX, y: e.clientY, cx: this.cx, cy: this.cy, moved: false };
		};
		const move = (e: MouseEvent) => {
			if (drag) {
				const dx = e.clientX - drag.x;
				const dy = e.clientY - drag.y;
				if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
				if (drag.moved) {
					cancelAnimationFrame(this.anim);
					this.setView([drag.cx - dx / this.scale, drag.cy + dy / this.scale, this.scale]);
					return;
				}
			}
			if (e.target !== c) return;
			const [sx, sy] = local(e);
			const hit = this.pickAt(sx, sy);
			if (hit !== this.hovered) {
				this.hovered = hit;
				this.schedule();
				const h = hit ? { path: hit.path, level: hit.level } : null;
				for (const f of this.hoverCbs) f(h);
			}
		};
		const up = (e: MouseEvent) => {
			if (!drag) return;
			const moved = drag.moved;
			drag = null;
			if (moved || e.target !== c) return;
			const [sx, sy] = local(e);
			const hit = this.pickAt(sx, sy);
			const h = hit ? { path: hit.path, level: hit.level } : null;
			for (const f of this.pickCbs) f(h);
		};
		const leave = () => {
			if (this.hovered) {
				this.hovered = null;
				this.schedule();
				for (const f of this.hoverCbs) f(null);
			}
		};
		const wheel = (e: WheelEvent) => {
			e.preventDefault();
			cancelAnimationFrame(this.anim);
			const [sx, sy] = local(e);
			const [wx, wy] = this.toWorld(sx, sy);
			const s = this.scale * Math.exp(-e.deltaY * 0.0015);
			const [w, h] = this.size();
			this.setView([wx - (sx - w / 2) / s, wy + (sy - h / 2) / s, s]);
		};
		const dbl = () => this.fitView();
		c.addEventListener("mousedown", down);
		window.addEventListener("mousemove", move);
		window.addEventListener("mouseup", up);
		c.addEventListener("mouseleave", leave);
		c.addEventListener("wheel", wheel, { passive: false });
		c.addEventListener("dblclick", dbl);
		this.cleanup.push(() => {
			c.removeEventListener("mousedown", down);
			window.removeEventListener("mousemove", move);
			window.removeEventListener("mouseup", up);
			c.removeEventListener("mouseleave", leave);
			c.removeEventListener("wheel", wheel);
			c.removeEventListener("dblclick", dbl);
		});
	}
	private schedule(): void {
		if (this.raf) return;
		this.raf = requestAnimationFrame(() => {
			this.raf = 0;
			this.draw();
		});
	}
	private rect(b: LvsBBox): [number, number, number, number] {
		const [x0, y0] = this.toScreen(b[0], b[3]);
		const [x1, y1] = this.toScreen(b[2], b[1]);
		return [x0, y0, Math.max(x1 - x0, 1), Math.max(y1 - y0, 1)];
	}
	private draw(): void {
		const ctx = this.ctx;
		const dpr = window.devicePixelRatio || 1;
		const [w, h] = this.size();
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.fillStyle = "#08090b";
		ctx.fillRect(0, 0, w, h);
		// all occurrences, shallow first
		ctx.lineWidth = 1;
		for (let i = this.boxes.length - 1; i >= 0; i--) {
			const bx = this.boxes[i] as Box;
			const [x, y, rw, rh] = this.rect(bx.b);
			if (x > w || y > h || x + rw < 0 || y + rh < 0) continue;
			ctx.strokeStyle = bx.level <= 1 ? "#3a414d" : "#262b33";
			ctx.strokeRect(x + 0.5, y + 0.5, rw, rh);
		}
		if (this.outlines)
			for (const s of this.outlines) {
				ctx.strokeStyle = withAlpha(s.color, 0.55);
				for (const p of s.paths)
					for (const bx of this.boxesFor(p)) {
						const [x, y, rw, rh] = this.rect(bx.b);
						ctx.strokeRect(x + 0.5, y + 0.5, rw, rh);
					}
			}
		const lit = this.sets.flatMap((s) =>
			s.paths.flatMap((p) => this.boxesFor(p).map((bx) => ({ bx, s }))),
		);
		if (this.spotlight && lit.length) {
			ctx.fillStyle = "rgba(0,0,0,0.55)";
			ctx.beginPath();
			ctx.rect(0, 0, w, h);
			for (const { bx } of lit) {
				const [x, y, rw, rh] = this.rect(bx.b);
				ctx.rect(x - 3, y - 3, rw + 6, rh + 6);
			}
			ctx.fill("evenodd");
		}
		for (const { bx, s } of lit) {
			const [x, y, rw, rh] = this.rect(bx.b);
			if (s.style !== "outline") {
				ctx.fillStyle = withAlpha(s.color, 0.2);
				ctx.fillRect(x, y, rw, rh);
			}
			ctx.strokeStyle = s.color;
			ctx.lineWidth = 2;
			ctx.strokeRect(x, y, rw, rh);
			ctx.lineWidth = 1;
		}
		if (this.hovered) {
			const [x, y, rw, rh] = this.rect(this.hovered.b);
			ctx.strokeStyle = "#ffffff";
			ctx.setLineDash([4, 3]);
			ctx.strokeRect(x + 0.5, y + 0.5, rw, rh);
			ctx.setLineDash([]);
			ctx.fillStyle = "rgba(14,16,19,0.9)";
			ctx.font = "11px monospace";
			const t = this.hovered.path;
			const tw = ctx.measureText(t).width + 8;
			ctx.fillRect(4, h - 20, tw, 16);
			ctx.fillStyle = "#d7dbe0";
			ctx.fillText(t, 8, h - 8);
		}
		ctx.fillStyle = "#8a929e";
		ctx.font = "11px monospace";
		ctx.fillText("Mock layout: occurrence bounding boxes", 6, 14);
	}
}

function area(b: LvsBBox): number {
	return (b[2] - b[0]) * (b[3] - b[1]);
}

function union(bs: LvsBBox[]): LvsBBox | null {
	if (!bs.length) return null;
	const u: LvsBBox = [Infinity, Infinity, -Infinity, -Infinity];
	for (const b of bs) {
		u[0] = Math.min(u[0], b[0]);
		u[1] = Math.min(u[1], b[1]);
		u[2] = Math.max(u[2], b[2]);
		u[3] = Math.max(u[3], b[3]);
	}
	return u;
}
