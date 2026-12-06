<script lang="ts">
/**
 * Schematic pane: SVG built from sanitized manifest items, with pan/zoom, a hit layer,
 * category-colored highlight swap and zoom-to-selection ("schematic level").
 * Item fragments are expected to paint with currentColor; each item group's `color` is a muted
 * blend by default and the full highlight color while its component is highlighted.
 */
import { onDestroy, onMount } from "svelte";
import { mutedColor } from "../../lib/lvs/color";
import type { LvsIndex } from "../../lib/lvs/lvsIndex";
import { SVG_NS, sanitizedItem, svgNodesToDom } from "../../lib/lvs/sanitize";
import { type LvsSel, schematicGroupFor } from "../../lib/lvs/selection";
import type { LvsSchematicItem } from "../../lib/lvs/types";

type VB = [number, number, number, number];

interface Props {
	index: LvsIndex;
	/** Component id -> highlight color for the active selection. */
	lit: Map<string, string>;
	spotlight: boolean;
	onHoverComp: (id: string | null, ev: MouseEvent | null) => void;
	onClickComp: (id: string | null) => void;
	onViewChange?: (vb: VB) => void;
	initialViewBox?: VB | null;
}

const {
	index,
	lit,
	spotlight,
	onHoverComp,
	onClickComp,
	onViewChange,
	initialViewBox = null,
}: Props = $props();

let pane: HTMLDivElement;
let svg: SVGSVGElement;
let body: SVGGElement;
let hiLayer: SVGGElement;
let hitLayer: SVGGElement;
let panning = $state(false);
let empty = $state(false);

const NEUTRAL_UNLINKED = "#6b7380";
let vb: VB = [0, 0, 1, 1];
/** The view last asked for, before aspect correction; a pane resize re-fits this one, so resizing
 * back and forth does not keep zooming out. */
let want: VB = [0, 0, 1, 1];
let full: VB = [0, 0, 1, 1];
let anim = 0;
let itemEls: { item: LvsSchematicItem; g: SVGGElement; base: string; bbox: VB | null }[] = [];
let litEls: number[] = [];
let builtFor: LvsIndex | null = null;

function rect(): DOMRect {
	return pane.getBoundingClientRect();
}

function aspect(v: VB): VB {
	const r = rect();
	const a = r.height / Math.max(r.width, 1);
	let [x, y, w, h] = v;
	const cx = x + w / 2;
	const cy = y + h / 2;
	if (!(a > 0)) return v;
	if (h / w > a) w = h / a;
	else h = w * a;
	x = cx - w / 2;
	y = cy - h / 2;
	return [x, y, w, h];
}

/**
 * Shows `v` grown to the pane's aspect ratio; `asked` is the box the user framed (kept for resizes
 * and reported to `onViewChange`, so a link stores the framed box, not this pane's grown one, and
 * stays the same when opened on a screen of another shape; DevLog-008-20).
 */
function setVB(v: VB, notify = true, asked: VB = v): void {
	want = asked.slice() as VB;
	vb = aspect(v);
	svg?.setAttribute("viewBox", vb.join(" "));
	if (notify) onViewChange?.(want.slice() as VB);
}

/** `w` moved by the same pan and zoom that takes the shown box `from` to `to`. */
function follow(from: VB, to: VB, w: VB): VB {
	const kx = to[2] / from[2];
	const ky = to[3] / from[3];
	return [to[0] + (w[0] - from[0]) * kx, to[1] + (w[1] - from[1]) * ky, w[2] * kx, w[3] * ky];
}

function animateTo(to: VB, ms = 450): void {
	cancelAnimationFrame(anim);
	const from = vb.slice() as VB;
	const tgt = aspect(to);
	const t0 = performance.now();
	const step = (t: number) => {
		const u = Math.min(1, (t - t0) / ms);
		const q = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
		const w = Math.exp(Math.log(from[2]) + (Math.log(tgt[2]) - Math.log(from[2])) * q);
		const cx = from[0] + from[2] / 2 + (tgt[0] + tgt[2] / 2 - from[0] - from[2] / 2) * q;
		const cy = from[1] + from[3] / 2 + (tgt[1] + tgt[3] / 2 - from[1] - from[3] / 2) * q;
		const h = (w * tgt[3]) / tgt[2];
		if (u < 1) {
			setVB([cx - w / 2, cy - h / 2, w, h]);
			anim = requestAnimationFrame(step);
		} else setVB([cx - w / 2, cy - h / 2, w, h], true, to);
	};
	anim = requestAnimationFrame(step);
}

function measure(g: SVGGElement): VB | null {
	try {
		const b = g.getBBox();
		if (b.width === 0 && b.height === 0) return null;
		return [b.x, b.y, b.x + b.width, b.y + b.height];
	} catch {
		return null;
	}
}

function build(): void {
	if (!body) return;
	cancelAnimationFrame(anim);
	body.replaceChildren();
	hiLayer.replaceChildren();
	hitLayer.replaceChildren();
	itemEls = [];
	litEls = [];
	const sch = index.manifest.schematic;
	empty = !sch || sch.items.length === 0;
	if (!sch) return;
	full = sch.viewBox.slice() as VB;
	sch.items.forEach((item, i) => {
		const nodes = sanitizedItem(item);
		const comp = item.comps.map((id) => index.compById.get(id)).find((c) => c !== undefined);
		const base = comp ? mutedColor(index.category(comp.category).color) : NEUTRAL_UNLINKED;
		const g = document.createElementNS(SVG_NS, "g") as SVGGElement;
		g.setAttribute("color", base);
		svgNodesToDom(nodes.draw, g);
		body.appendChild(g);
		itemEls.push({ item, g, base, bbox: null });
		if (comp) {
			const h = document.createElementNS(SVG_NS, "g") as SVGGElement;
			h.dataset.i = String(i);
			h.dataset.comp = comp.id;
			if (nodes.hit) svgNodesToDom(nodes.hit, h);
			else {
				h.setAttribute("opacity", "0");
				h.setAttribute("pointer-events", "all");
				svgNodesToDom(nodes.draw, h);
			}
			hitLayer.appendChild(h);
		}
	});
	for (const el of itemEls) el.bbox = measure(el.g);
	builtFor = index;
	setVB(initialViewBox ?? full);
	applyLit();
}

function applyLit(): void {
	if (!body) return;
	for (const i of litEls) {
		const el = itemEls[i];
		if (el) {
			el.g.setAttribute("color", el.base);
			el.g.classList.remove("lit");
		}
	}
	litEls = [];
	hiLayer.replaceChildren();
	itemEls.forEach((el, i) => {
		let col: string | undefined;
		for (const id of el.item.comps) {
			col = lit.get(id);
			if (col) break;
		}
		if (!col) return;
		litEls.push(i);
		el.g.setAttribute("color", col);
		el.g.classList.add("lit");
		const hl = sanitizedItem(el.item).highlight;
		if (hl) {
			const h = document.createElementNS(SVG_NS, "g");
			h.setAttribute("color", col);
			svgNodesToDom(hl, h);
			hiLayer.appendChild(h);
		}
	});
	body.classList.toggle("dim", spotlight && litEls.length > 0);
}

$effect(() => {
	// rebuild when the index changes
	if (index !== builtFor) build();
});

$effect(() => {
	// re-run on highlight or spotlight changes
	void lit;
	void spotlight;
	applyLit();
});

function itemFromEvent(ev: Event): LvsSchematicItem | null {
	return itemFromElement(ev.target as Element | null);
}

function itemFromElement(t: Element | null): LvsSchematicItem | null {
	const g = t?.closest?.("[data-i]") as SVGGElement | null;
	if (!g) return null;
	return index.manifest.schematic?.items[Number(g.dataset.i)] ?? null;
}

function compOf(item: LvsSchematicItem | null): string | null {
	return item?.comps.find((id) => index.compById.has(id)) ?? null;
}

let hoverId: string | null = null;
function onMove(ev: MouseEvent): void {
	if (drag?.moved) return;
	const id = compOf(itemFromEvent(ev));
	if (id !== hoverId || id) {
		hoverId = id;
		onHoverComp(id, ev);
	}
}
function onLeave(): void {
	if (hoverId !== null) {
		hoverId = null;
		onHoverComp(null, null);
	}
}

// Pointer gestures: one pointer pans (a press without movement is a click or tap), two pointers
// pinch-zoom around their midpoint. Mouse, pen and touch share the same path.
let drag: { x: number; y: number; vb: VB; want: VB; moved: boolean } | null = null;
let pinch: { d0: number; world: [number, number]; vb: VB; want: VB } | null = null;
const pointers = new Map<number, { x: number; y: number }>();

function twoPointers(): [{ x: number; y: number }, { x: number; y: number }] | null {
	const it = [...pointers.values()];
	return it.length >= 2
		? [it[0] as { x: number; y: number }, it[1] as { x: number; y: number }]
		: null;
}
function startPinch(): void {
	const pp = twoPointers();
	if (!pp) return;
	const r = rect();
	const mx = (pp[0].x + pp[1].x) / 2;
	const my = (pp[0].y + pp[1].y) / 2;
	pinch = {
		d0: Math.max(Math.hypot(pp[0].x - pp[1].x, pp[0].y - pp[1].y), 1),
		world: [vb[0] + ((mx - r.left) * vb[2]) / r.width, vb[1] + ((my - r.top) * vb[3]) / r.height],
		vb: vb.slice() as VB,
		want: want.slice() as VB,
	};
	drag = null;
	panning = true;
	cancelAnimationFrame(anim);
}
function onPointerDown(ev: PointerEvent): void {
	if (ev.pointerType === "mouse" && ev.button !== 0) return;
	pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
	try {
		pane.setPointerCapture(ev.pointerId);
	} catch {
		// synthetic events in tests have no active pointer
	}
	if (pointers.size === 1)
		drag = {
			x: ev.clientX,
			y: ev.clientY,
			vb: vb.slice() as VB,
			want: want.slice() as VB,
			moved: false,
		};
	else if (pointers.size === 2) startPinch();
}
function onPointerMove(ev: PointerEvent): void {
	if (!pointers.has(ev.pointerId)) return;
	pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
	if (pinch) {
		const pp = twoPointers();
		if (!pp) return;
		const r = rect();
		const d = Math.max(Math.hypot(pp[0].x - pp[1].x, pp[0].y - pp[1].y), 1);
		const nw = Math.min(Math.max((pinch.vb[2] * pinch.d0) / d, full[2] / 40), full[2] * 2);
		const nh = (nw * pinch.vb[3]) / pinch.vb[2];
		const mx = (pp[0].x + pp[1].x) / 2 - r.left;
		const my = (pp[0].y + pp[1].y) / 2 - r.top;
		const next: VB = [
			pinch.world[0] - (mx * nw) / r.width,
			pinch.world[1] - (my * nh) / r.height,
			nw,
			nh,
		];
		setVB(next, true, follow(pinch.vb, next, pinch.want));
		return;
	}
	if (!drag) return;
	const dx = ev.clientX - drag.x;
	const dy = ev.clientY - drag.y;
	if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 3) {
		drag.moved = true;
		panning = true;
		cancelAnimationFrame(anim);
	}
	if (drag.moved) {
		const k = drag.vb[2] / Math.max(rect().width, 1);
		const next: VB = [drag.vb[0] - dx * k, drag.vb[1] - dy * k, drag.vb[2], drag.vb[3]];
		setVB(next, true, follow(drag.vb, next, drag.want));
	}
}
function onPointerUp(ev: PointerEvent): void {
	if (!pointers.delete(ev.pointerId)) return;
	if (pinch) {
		if (pointers.size < 2) {
			pinch = null;
			// the remaining finger keeps panning without producing a tap
			const rest = [...pointers.values()][0];
			drag = rest
				? { x: rest.x, y: rest.y, vb: vb.slice() as VB, want: want.slice() as VB, moved: true }
				: null;
			panning = !!rest;
		}
		return;
	}
	const d = drag;
	drag = null;
	panning = false;
	if (!d || d.moved || ev.type === "pointercancel") return;
	const el = document.elementFromPoint(ev.clientX, ev.clientY);
	if (el && pane.contains(el)) onClickComp(compOf(itemFromElement(el)));
}

function onWheel(ev: WheelEvent): void {
	ev.preventDefault();
	cancelAnimationFrame(anim);
	const r = rect();
	const px = vb[0] + ((ev.clientX - r.left) * vb[2]) / r.width;
	const py = vb[1] + ((ev.clientY - r.top) * vb[3]) / r.height;
	const f = Math.exp(ev.deltaY * 0.0015);
	const nw = Math.min(Math.max(vb[2] * f, full[2] / 40), full[2] * 2);
	const nh = (nw * vb[3]) / vb[2];
	const next: VB = [px - ((px - vb[0]) * nw) / vb[2], py - ((py - vb[1]) * nh) / vb[3], nw, nh];
	setVB(next, true, follow(vb, next, want));
}

/** Fit the whole schematic. */
export function fitAll(): void {
	animateTo(full);
}

/** Union bbox of the schematic items of the given components. */
function itemsBBox(ids: Set<string>): VB | null {
	let u: VB | null = null;
	for (const el of itemEls) {
		if (!el.item.comps.some((id) => ids.has(id))) continue;
		const b: VB | null =
			el.bbox ??
			(el.item.anchor
				? [el.item.anchor[0], el.item.anchor[1], el.item.anchor[0], el.item.anchor[1]]
				: null);
		if (!b) continue;
		u = u
			? [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.max(u[2], b[2]), Math.max(u[3], b[3])]
			: b;
	}
	return u;
}

/**
 * Zoom to the schematic level of a selection: the manifest group bbox for that node when present,
 * else the union of its members' items. Returns false when nothing is drawn for it.
 */
export function zoomTo(sel: LvsSel, memberIds: string[]): boolean {
	const gid = schematicGroupFor(index, sel);
	const g = gid !== null ? (index.groupBBox.get(gid)?.slice() as VB | undefined) : undefined;
	let b: VB | null = itemsBBox(new Set(memberIds));
	if (g)
		b = b
			? [Math.min(b[0], g[0]), Math.min(b[1], g[1]), Math.max(b[2], g[2]), Math.max(b[3], g[3])]
			: g;
	if (!b) return false;
	const minW = full[2] / 6;
	const pad = 0.15;
	let w = (b[2] - b[0]) * (1 + pad);
	let h = (b[3] - b[1]) * (1 + pad);
	w = Math.max(w, minW);
	h = Math.max(h, minW * 0.4);
	animateTo([(b[0] + b[2]) / 2 - w / 2, (b[1] + b[3]) / 2 - h / 2, w, h]);
	return true;
}

export function getViewBox(): VB {
	return vb.slice() as VB;
}

let ro: ResizeObserver | null = null;
onMount(() => {
	pane.addEventListener("wheel", onWheel, { passive: false });
	if (typeof ResizeObserver !== "undefined") {
		ro = new ResizeObserver(() => setVB(want));
		ro.observe(pane);
	}
	if (builtFor !== index) build();
});
onDestroy(() => {
	cancelAnimationFrame(anim);
	pane?.removeEventListener("wheel", onWheel);
	ro?.disconnect();
});
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (pan, zoom and pick surface) -->
<div
	class="schematic-pane"
	class:panning
	bind:this={pane}
	onpointerdown={onPointerDown}
	onpointermove={onPointerMove}
	onpointerup={onPointerUp}
	onpointercancel={onPointerUp}
	ondblclick={fitAll}
	role="application"
	aria-label="Schematic"
	data-testid="lvs-schematic"
>
	<span class="pane-tag">Schematic (functional, not to scale)</span>
	<svg bind:this={svg} class="stage" xmlns="http://www.w3.org/2000/svg">
		<g bind:this={body} class="body"></g>
		<g bind:this={hiLayer} class="hi" pointer-events="none"></g>
		<g
			bind:this={hitLayer}
			class="hit"
			role="presentation"
			onmousemove={onMove}
			onmouseleave={onLeave}
		></g>
	</svg>
	{#if empty}
		<div class="empty">No schematic in this manifest</div>
	{/if}
</div>

<style>
	.schematic-pane {
		position: relative;
		overflow: hidden;
		background: #08090b;
		min-width: 0;
		min-height: 0;
		height: 100%;
		cursor: crosshair;
		user-select: none;
		touch-action: none;
	}
	.schematic-pane.panning {
		cursor: grabbing;
	}
	.stage {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		display: block;
	}
	.stage :global(text) {
		font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
	}
	.body :global(g) {
		transition: opacity 0.12s;
	}
	.body:global(.dim) > :global(g:not(.lit)) {
		opacity: 0.3;
	}
	.pane-tag {
		position: absolute;
		left: 0;
		top: 0;
		padding: 2px 6px;
		background: rgba(8, 9, 11, 0.85);
		color: #8a929e;
		font-size: 11px;
		pointer-events: none;
		z-index: 2;
	}
	.empty {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		color: #8a929e;
		font-size: 12px;
		pointer-events: none;
	}
</style>
