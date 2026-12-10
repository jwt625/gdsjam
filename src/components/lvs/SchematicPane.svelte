<script lang="ts">
/**
 * Schematic pane: SVG built from sanitized manifest items, with pan/zoom, a hit layer,
 * category-colored highlight swap and zoom-to-selection ("schematic level").
 * Item fragments are expected to paint with currentColor; each item group's `color` is a muted
 * blend by default and the full highlight color while its component is highlighted.
 *
 * Nested views (C4 amendment "schematic views", DevLog-008-24): the pane shows one view at a time,
 * with a view path (root > ... > current) and Up. Block items stand for hierarchy nodes: hover and
 * click act on the node, double-click or Enter opens the block's view. Pan and zoom are kept per
 * view (fit on first entry). Without nested views the pane is unchanged.
 */
import { onDestroy, onMount, untrack } from "svelte";
import { mutedColor } from "../../lib/lvs/color";
import { isDoubleTap, type Tap } from "../../lib/lvs/doubleTap";
import { type LvsIndex, ROOT_VIEW } from "../../lib/lvs/lvsIndex";
import { SVG_NS, sanitizedItem, svgNodesToDom } from "../../lib/lvs/sanitize";
import { type LvsSel, schematicGroupFor } from "../../lib/lvs/selection";
import type { LvsSchematicItem } from "../../lib/lvs/types";

type VB = [number, number, number, number];

interface Props {
	index: LvsIndex;
	/** Component id -> highlight color for the active selection. */
	lit: Map<string, string>;
	spotlight: boolean;
	/** Hover over a component item; `null` clears any hover (also a block's). */
	onHoverComp: (id: string | null, ev: MouseEvent | null) => void;
	onClickComp: (id: string | null) => void;
	/** Hover over a block: its hierarchy node, and whether the block opens a view. */
	onHoverHier?: (id: string, ev: MouseEvent | null, opens: boolean) => void;
	/** Click on a block: its hierarchy node. */
	onClickHier?: (id: string) => void;
	/** The framed box and the view it is in (`ROOT_VIEW` for the root). */
	onViewChange?: (vb: VB, view: string) => void;
	initialViewBox?: VB | null;
	/** View shown first (`initialViewBox` applies to it); unknown ids show the root. */
	initialView?: string;
}

const {
	index,
	lit,
	spotlight,
	onHoverComp,
	onClickComp,
	onHoverHier,
	onClickHier,
	onViewChange,
	initialViewBox = null,
	initialView = ROOT_VIEW,
}: Props = $props();

let pane: HTMLDivElement;
let svg: SVGSVGElement;
let body: SVGGElement;
let hiLayer: SVGGElement;
let hitLayer: SVGGElement;
let panning = $state(false);
let emptyText = $state<string | null>(null);
/** Current view id (`ROOT_VIEW` for the root). */
let view = $state(ROOT_VIEW);
/** Framed box per view left, restored on return. */
const saved = new Map<string, VB>();
const viewPath = $derived(index.hasViews ? index.viewPath(view) : []);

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

/** The drawing area: the whole pane, or the part below the view path bar (nested views). */
function rect(): DOMRect {
	return (svg ?? pane).getBoundingClientRect();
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
	if (notify) onViewChange?.(want.slice() as VB, view);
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

/** Rebuild the DOM of the current view (does not set the view box). */
function build(): void {
	if (!body) return;
	cancelAnimationFrame(anim);
	body.replaceChildren();
	hiLayer.replaceChildren();
	hitLayer.replaceChildren();
	itemEls = [];
	litEls = [];
	if (hoverKey !== null) {
		hoverKey = null;
		onHoverComp(null, null);
	}
	const v = index.views.get(view);
	emptyText = !v
		? "No schematic in this manifest"
		: v.items.length > 0
			? null
			: view === ROOT_VIEW
				? "No schematic in this manifest"
				: "Empty view";
	if (!v) return;
	full = v.viewBox.slice() as VB;
	v.items.forEach((item, i) => {
		const nodes = sanitizedItem(item);
		const isBlock = item.kind === "block";
		const comp = isBlock
			? undefined
			: item.comps.map((id) => index.compById.get(id)).find((c) => c !== undefined);
		const base =
			isBlock && item.hier !== undefined
				? mutedColor(index.hierColor(item.hier))
				: comp
					? mutedColor(index.category(comp.category).color)
					: NEUTRAL_UNLINKED;
		const g = document.createElementNS(SVG_NS, "g") as SVGGElement;
		g.setAttribute("color", base);
		svgNodesToDom(nodes.draw, g);
		body.appendChild(g);
		itemEls.push({ item, g, base, bbox: null });
		// ports are not selectable on their own; blocks act on their hierarchy node
		const hitable =
			item.kind === "port"
				? false
				: isBlock
					? item.hier !== undefined || item.open !== undefined
					: !!comp;
		if (!hitable) return;
		const h = document.createElementNS(SVG_NS, "g") as SVGGElement;
		h.dataset.i = String(i);
		if (comp) h.dataset.comp = comp.id;
		if (isBlock) blockHit(h, item);
		if (nodes.hit) svgNodesToDom(nodes.hit, h);
		else {
			h.setAttribute("opacity", "0");
			h.setAttribute("pointer-events", "all");
			svgNodesToDom(nodes.draw, h);
		}
		hitLayer.appendChild(h);
	});
	for (const el of itemEls) el.bbox = measure(el.g);
	builtFor = index;
}

/** Block hit target: focusable, Enter opens its view, keyboard focus hovers its node. */
function blockHit(h: SVGGElement, item: LvsSchematicItem): void {
	h.dataset.block = "1";
	if (item.hier !== undefined) h.dataset.hier = item.hier;
	if (item.open !== undefined) h.dataset.open = item.open;
	h.setAttribute("tabindex", "0");
	h.setAttribute("role", "button");
	const name = item.hier !== undefined ? (index.hierById.get(item.hier)?.name ?? item.hier) : "";
	const target = item.open !== undefined ? index.views.get(item.open)?.title : undefined;
	h.setAttribute("aria-label", name || target || "Block");
	h.addEventListener("keydown", (ev) => {
		if (ev.key === " ") {
			// Space selects the block's node, like a click
			ev.preventDefault();
			if (item.hier !== undefined) onClickHier?.(item.hier);
			return;
		}
		if (ev.key !== "Enter" || item.open === undefined) return;
		ev.preventDefault();
		if (!openView(item.open)) return;
		// the focused block is gone: focus the first block of the new view, else the enclosing view
		const next =
			hitLayer.querySelector<SVGGElement>("[data-block]") ??
			pane.parentElement?.closest<HTMLElement>("[tabindex]");
		next?.focus({ preventScroll: true });
	});
	h.addEventListener("focus", () => {
		let visible = false;
		try {
			visible = h.matches(":focus-visible");
		} catch {
			visible = false;
		}
		if (!visible || item.hier === undefined) return;
		hoverKey = `h:${item.hier}`;
		onHoverHier?.(item.hier, null, item.open !== undefined);
	});
	h.addEventListener("blur", () => {
		if (hoverKey === `h:${item.hier}`) {
			hoverKey = null;
			onHoverComp(null, null);
		}
	});
}

/**
 * Show view `id`: its last framed box, else the given box, else the whole view. No-op when it is
 * the current view. Returns false for an unknown view.
 */
function enter(id: string, box: VB | null = null): boolean {
	if (!index.views.has(id)) return false;
	if (id === view && builtFor === index) return true;
	if (builtFor === index) saved.set(view, want.slice() as VB);
	view = id;
	build();
	setVB(saved.get(id) ?? box ?? full);
	applyLit();
	return true;
}

/** User navigation: open a view (block double-click or Enter, view path, Up). */
function openView(id: string): boolean {
	return enter(id);
}

/**
 * Keep keyboard focus inside the LVS view after view-path navigation: the clicked button may be
 * disabled (Up at the root) or rebuilt, which would drop focus to the page and hand F, Esc and 1-3
 * to the viewer's window shortcuts.
 */
function refocus(): void {
	pane.parentElement?.closest<HTMLElement>("[tabindex]")?.focus({ preventScroll: true });
}

/** Up one level (no-op at the root). */
function up(): void {
	const parent = index.views.get(view)?.parent;
	if (parent !== null && parent !== undefined) openView(parent);
	refocus();
}

/** A view-path entry. */
function goTo(id: string): void {
	openView(id);
	refocus();
}

/** Show the view a selection lives in (selection from outside the pane). */
export function showView(id: string): boolean {
	return enter(id);
}

/** First build for an index: the initial view and box, else the root fitted. */
function buildFirst(): void {
	saved.clear();
	const first = builtFor === null && index.views.has(initialView) ? initialView : ROOT_VIEW;
	// the initial box belongs to the initial view only (an index swap shows the root)
	const box = first === initialView ? initialViewBox : null;
	view = first;
	build();
	setVB(box ?? full);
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
	if (index !== builtFor) untrack(buildFirst);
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
	return itemEls[Number(g.dataset.i)]?.item ?? null;
}

function compOf(item: LvsSchematicItem | null): string | null {
	if (!item || item.kind === "block" || item.kind === "port") return null;
	return item.comps.find((id) => index.compById.has(id)) ?? null;
}

/** Hovered target: `c:<component id>`, `h:<hierarchy id>` (block) or null. */
let hoverKey: string | null = null;
function onMove(ev: MouseEvent): void {
	if (drag?.moved) return;
	const item = itemFromEvent(ev);
	if (item?.kind === "block" && item.hier !== undefined) {
		const key = `h:${item.hier}`;
		hoverKey = key;
		onHoverHier?.(item.hier, ev, item.open !== undefined);
		return;
	}
	const id = compOf(item);
	if (id !== null || hoverKey !== null) {
		hoverKey = id !== null ? `c:${id}` : null;
		onHoverComp(id, ev);
	}
}
function onLeave(): void {
	if (hoverKey !== null) {
		hoverKey = null;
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
	if ((ev.target as Element | null)?.closest?.(".view-path")) return;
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
	if (!el || !pane.contains(el) || el.closest(".view-path")) return;
	const item = itemFromElement(el);
	if (item?.kind === "block") {
		if (item.hier !== undefined) onClickHier?.(item.hier);
		// touch and pen: a double tap opens the block (mouse: `dblclick`)
		if (ev.pointerType !== "mouse" && item.open !== undefined) {
			const g = el.closest("[data-i]") as SVGGElement | null;
			const tap: Tap = {
				key: `${view}#${g?.dataset.i ?? ""}`,
				t: ev.timeStamp,
				x: ev.clientX,
				y: ev.clientY,
			};
			if (isDoubleTap(lastTap, tap)) {
				lastTap = null;
				if (openView(item.open)) tapOpenedAt = ev.timeStamp;
			} else lastTap = tap;
		}
		return;
	}
	lastTap = null;
	onClickComp(compOf(item));
}

/** Last single tap on a block (touch and pen), and when a double tap last opened a view. */
let lastTap: Tap | null = null;
let tapOpenedAt = Number.NEGATIVE_INFINITY;

/** Double-click: a block with a view opens it; elsewhere the view is fitted. */
function onDblClick(ev: MouseEvent): void {
	if ((ev.target as Element | null)?.closest?.(".view-path")) return;
	// a browser that also fires dblclick after a double tap must not act on the new view
	if (ev.timeStamp - tapOpenedAt < 1000) return;
	const el = document.elementFromPoint(ev.clientX, ev.clientY);
	const item = el && pane.contains(el) ? itemFromElement(el) : null;
	if (item?.kind === "block" && item.open !== undefined && openView(item.open)) return;
	fitAll();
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

/** Fit the whole view. */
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
	const groups = index.views.get(view)?.groupBBox ?? index.groupBBox;
	const gid = schematicGroupFor(index, sel, groups);
	const g = gid !== null ? (groups.get(gid)?.slice() as VB | undefined) : undefined;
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
	if (builtFor !== index) buildFirst();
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
	class:has-path={viewPath.length > 0}
	bind:this={pane}
	onpointerdown={onPointerDown}
	onpointermove={onPointerMove}
	onpointerup={onPointerUp}
	onpointercancel={onPointerUp}
	ondblclick={onDblClick}
	role="application"
	aria-label="Schematic"
	data-testid="lvs-schematic"
	data-view={view}
>
	{#if viewPath.length}
		<nav class="view-path" aria-label="Schematic view" title="Schematic (functional, not to scale)" data-testid="lvs-view-path">
			<button class="up" disabled={viewPath.length < 2} onclick={up} aria-label="Up" title={viewPath.length > 1 ? `Up to ${viewPath[viewPath.length - 2]?.title}` : "Top view"} data-testid="lvs-view-up">
				<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M5 2 L9 7 H1 Z" fill="currentColor" /></svg>
			</button>
			{#each viewPath as v, i (v.id)}
				{#if i > 0}<span class="sep">&gt;</span>{/if}
				<button class:cur={i === viewPath.length - 1} onclick={() => goTo(v.id)} title={v.title} data-view-id={v.id}>{v.title}</button>
			{/each}
		</nav>
	{:else}
		<span class="pane-tag">Schematic (functional, not to scale)</span>
	{/if}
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
	{#if emptyText}
		<div class="empty">{emptyText}</div>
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
	.hit :global([data-block]) {
		cursor: pointer;
	}
	.hit :global([data-block]:focus) {
		outline: none;
	}
	.view-path {
		position: absolute;
		left: 0;
		top: 0;
		right: 0;
		height: var(--path-h);
		box-sizing: border-box;
		display: flex;
		align-items: center;
		gap: 2px;
		padding: 2px 4px 2px 0;
		background: rgba(8, 9, 11, 0.85);
		border-bottom: 1px solid #2a2f38;
		font-size: 11px;
		white-space: nowrap;
		overflow: hidden;
		z-index: 2;
		cursor: default;
	}
	.view-path button {
		background: none;
		border: 0;
		border-radius: 0;
		color: #8a929e;
		padding: 1px 5px;
		font: inherit;
		cursor: pointer;
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
	}
	.view-path button:hover:not(:disabled) {
		color: #fff;
		background: #222833;
	}
	.view-path button.cur {
		color: #fff;
		background: #24384a;
	}
	.view-path button.up {
		display: flex;
		align-items: center;
		padding: 3px 6px;
		flex: none;
		border-right: 1px solid #2a2f38;
	}
	.view-path button.up:disabled {
		color: #3a404a;
		cursor: default;
	}
	.view-path .sep {
		color: #4a515c;
		flex: none;
	}
	.stage {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		display: block;
	}
	/* with a view path, the drawing starts below the bar: fits never put content under it */
	.schematic-pane {
		--path-h: 22px;
	}
	.schematic-pane.has-path .stage {
		top: var(--path-h);
		height: calc(100% - var(--path-h));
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
