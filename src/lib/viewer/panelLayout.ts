/**
 * Default placement of floating panels (DevLog-008-18): shared rules so panels, the minimap, the
 * menu button and the canvas readouts do not cover each other by default.
 *
 * All coordinates are CSS px in window (client) space unless stated otherwise.
 */
import { type Readable, readable } from "svelte/store";
import type { Rect } from "../layers/layerPanelDock";

/** Floating panels start this far below the viewer top: below the FPS and memory readout. */
export const FLOATING_TOP_OFFSET = 48;
/** Bottom band of the viewer kept free for the scale bar and the coordinate readout. */
export const BOTTOM_ROW_PX = 72;
/** Distance from the window bottom kept free for the menu button's default spot (56 + 20 + 8). */
export const MENU_BUTTON_ROW_PX = 84;
/** Gap between neighbouring panels and between a panel and the viewer edge. */
export const PANEL_GAP_PX = 10;
/** Gap kept above a reserved rectangle (minimap) by a panel above it. */
export const RESERVED_GAP = 8;
/** A capped panel keeps at least this height. */
export const MIN_PANEL_HEIGHT = 120;
/** Height of the top strip a newly opened panel must find free. */
export const SLOT_STRIP_PX = 120;
/** Margin kept from the viewer's left edge when looking for a slot. */
export const SLOT_MARGIN_PX = 8;

export interface ViewerArea {
	rect: Rect;
	windowWidth: number;
	windowHeight: number;
}

/** Default top of a floating panel. */
export function floatingTop(viewer: Rect): number {
	return viewer.top + FLOATING_TOP_OFFSET;
}

/** Lowest bottom edge for a floating panel: above the bottom readout row and the menu button. */
export function floatingBottomLimit(viewer: Rect, windowHeight: number): number {
	return Math.min(viewer.bottom - BOTTOM_ROW_PX, windowHeight - MENU_BUTTON_ROW_PX);
}

function sharesColumns(a: { left: number; right: number }, b: Rect): boolean {
	return a.left < b.right && b.left < a.right;
}

/**
 * Max height of a floating panel at (x, y) with `width`: down to `bottomLimit`, and RESERVED_GAP
 * above each reserved rect that shares columns with it and starts below the panel top. Never less
 * than MIN_PANEL_HEIGHT.
 */
export function capPanelHeight(
	panel: { x: number; y: number; width: number },
	bottomLimit: number | null,
	reserved: readonly (Rect | null)[] = [],
): number | null {
	let bottom = bottomLimit ?? Number.POSITIVE_INFINITY;
	const cols = { left: panel.x, right: panel.x + panel.width };
	for (const r of reserved) {
		if (!r || !sharesColumns(cols, r) || r.top <= panel.y) continue;
		bottom = Math.min(bottom, r.top - RESERVED_GAP);
	}
	if (!Number.isFinite(bottom)) return null;
	return Math.max(MIN_PANEL_HEIGHT, Math.floor(bottom - panel.y));
}

function overlaps(a: Rect, b: Rect): boolean {
	return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/**
 * Left x for a panel of `width` opened at top `y`: the rightmost position whose top strip
 * (SLOT_STRIP_PX high) is clear of every `occupied` rect, PANEL_GAP_PX from the viewer's right
 * edge or from the occupied rect to its right, and at least SLOT_MARGIN_PX inside the viewer's
 * left edge. When no such slot exists (viewer narrower than the panels), the position in that
 * range with the least strip overlap (rightmost on ties).
 */
export function defaultPanelX(
	width: number,
	y: number,
	viewer: Rect,
	occupied: readonly (Rect | null)[],
): number {
	const minX = viewer.left + SLOT_MARGIN_PX;
	const first = Math.max(minX, viewer.right - PANEL_GAP_PX - width);
	const others = occupied.filter((r): r is Rect => r !== null);
	const candidates = [first, minX, ...others.map((r) => r.left - PANEL_GAP_PX - width)]
		.filter((x) => x <= first && x >= minX)
		.sort((a, b) => b - a);
	const stripOverlap = (x: number) => {
		const strip = { left: x, top: y, right: x + width, bottom: y + SLOT_STRIP_PX };
		let area = 0;
		for (const r of others) {
			if (!overlaps(strip, r)) continue;
			area +=
				(Math.min(strip.right, r.right) - Math.max(strip.left, r.left)) *
				(Math.min(strip.bottom, r.bottom) - Math.max(strip.top, r.top));
		}
		return area;
	};
	let best = first;
	let bestArea = Number.POSITIVE_INFINITY;
	for (const x of candidates) {
		const area = stripOverlap(x);
		if (area === 0) return Math.round(x);
		if (area < bestArea) {
			best = x;
			bestArea = area;
		}
	}
	return Math.round(best);
}

/** Default top-left of the floating minimap: right edge 10 px from the window, bottom at the limit. */
export function defaultMinimapPosition(
	panel: { width: number; height: number },
	viewer: Rect,
	windowWidth: number,
	windowHeight: number,
): { x: number; y: number } {
	return {
		x: Math.round(windowWidth - panel.width - PANEL_GAP_PX),
		y: Math.round(Math.max(viewer.top, floatingBottomLimit(viewer, windowHeight) - panel.height)),
	};
}

function measureViewer(): ViewerArea | null {
	if (typeof window === "undefined" || typeof document === "undefined") return null;
	const el = document.querySelector(".viewer-wrapper");
	const r = el?.getBoundingClientRect();
	const rect = r
		? { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
		: { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
	return { rect, windowWidth: window.innerWidth, windowHeight: window.innerHeight };
}

function sameArea(a: ViewerArea | null, b: ViewerArea | null): boolean {
	if (!a || !b) return a === b;
	return (
		a.windowWidth === b.windowWidth &&
		a.windowHeight === b.windowHeight &&
		a.rect.left === b.rect.left &&
		a.rect.top === b.rect.top &&
		a.rect.right === b.rect.right &&
		a.rect.bottom === b.rect.bottom
	);
}

/**
 * The viewer area (`.viewer-wrapper`) and window size, kept current while subscribed. The viewer
 * can move without changing size (it sits at its minimum width while a pane beside it grows), so
 * every pane in its row is observed (side panel, LVS pane, viewer, dock column), plus the row's
 * child list (panes mount later), the row itself (header fold) and window resizes. Unchanged values
 * are not re-sent.
 */
export const viewerArea: Readable<ViewerArea | null> = readable<ViewerArea | null>(null, (set) => {
	if (typeof window === "undefined") return;
	let last: ViewerArea | null = null;
	let row: Element | null = null;
	const observed = new Set<Element>();
	const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => update()) : null;
	const children =
		typeof MutationObserver !== "undefined" ? new MutationObserver(() => update()) : null;
	function observe() {
		const viewer = document.querySelector(".viewer-wrapper");
		const parent = viewer?.parentElement ?? null;
		if (parent && parent !== row) {
			children?.disconnect();
			children?.observe(parent, { childList: true });
			row = parent;
		}
		if (!resize || !parent) return;
		// The row's panes and the row itself (its height follows the header fold).
		const targets = new Set<Element>([parent, ...parent.children]);
		for (const el of observed) {
			if (!targets.has(el)) {
				resize.unobserve(el);
				observed.delete(el);
			}
		}
		for (const el of targets) {
			if (!observed.has(el)) {
				resize.observe(el);
				observed.add(el);
			}
		}
	}
	function update() {
		observe();
		const next = measureViewer();
		if (sameArea(last, next)) return;
		last = next;
		set(next);
	}
	update();
	window.addEventListener("resize", update);
	return () => {
		window.removeEventListener("resize", update);
		resize?.disconnect();
		children?.disconnect();
	};
});

/** Current viewer area, measured now (for code that runs once, e.g. a default on first show). */
export function viewerAreaNow(): ViewerArea | null {
	return measureViewer();
}

/** Floating panels and controls a newly opened panel looks for a free slot around. */
const OCCUPIED_SELECTORS = [
	"[data-testid='layer-panel'][data-docked='false']",
	".performance-panel",
	".comment-panel",
	"[data-testid='minimap-panel']:not([data-placement='column'])",
	"[data-testid='menu-button']",
];

/** Window rects of the visible floating panels and controls, other than `self`. */
export function occupiedRects(self: Element | null = null): Rect[] {
	if (typeof document === "undefined") return [];
	const rects: Rect[] = [];
	for (const el of document.querySelectorAll(OCCUPIED_SELECTORS.join(","))) {
		if (self && (el === self || self.contains(el))) continue;
		const r = el.getBoundingClientRect();
		if (r.width < 1 || r.height < 1) continue;
		rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
	}
	return rects;
}
