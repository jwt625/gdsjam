/**
 * Movable menu button (DevLog-008-16): pure rules for where the floating menu button sits.
 *
 * Coordinates are CSS px in window (client) space. The button's position is kept as offsets
 * from the viewer area's bottom-right corner, so it stays in the same corner region when the
 * window or the viewer area (docked layer column, LVS split, footer) changes size.
 */
import type { Rect } from "../layers/layerPanelDock";

export type { Rect };

/** localStorage key holding the moved position; absent = default spot. */
export const FAB_STORAGE_KEY = "gdsjam_menu_button_position";
/** Button edge length. */
export const FAB_SIZE_PX = 56;
/** Distance kept from the viewer area's edges (and from rects to avoid) after a move. */
export const FAB_MARGIN_PX = 8;
/** Default distance from the viewer's right edge and from the window's bottom edge. */
export const FAB_DEFAULT_INSET_PX = 20;
/** A press that moves less than this (Euclidean, px) is a click, not a drag. */
export const FAB_DRAG_THRESHOLD_PX = 5;
/**
 * Weight of a vertical move against a horizontal one when the button is pushed out of a rect to
 * avoid (DevLog-008-18): the button stays in its row, so the default spot moves left of the
 * corner-docked minimap rather than up the right edge.
 */
export const FAB_VERTICAL_MOVE_COST = 2;
/** Gap between the button and its menu (the menu sits 70 px from the button's far edge). */
export const FAB_MENU_GAP_PX = 14;

/** Px from the viewer area's right and bottom edges to the button's right and bottom edges. */
export interface FabOffset {
	right: number;
	bottom: number;
}

export interface Size {
	width: number;
	height: number;
}

/** Parse the saved offset; anything absent or malformed means "default spot" (null). */
export function parseFabOffset(raw: string | null): FabOffset | null {
	if (!raw) return null;
	try {
		const saved = JSON.parse(raw) as { right?: unknown; bottom?: unknown } | null;
		if (!saved || typeof saved !== "object") return null;
		if (!Number.isFinite(saved.right) || !Number.isFinite(saved.bottom)) return null;
		return { right: saved.right as number, bottom: saved.bottom as number };
	} catch {
		return null;
	}
}

export function serializeFabOffset(offset: FabOffset): string {
	return JSON.stringify({ right: Math.round(offset.right), bottom: Math.round(offset.bottom) });
}

/**
 * The spot the button has always had: 20 px from the viewer's right edge (the viewer already
 * excludes a docked layer column) and 20 px from the window's bottom edge (so it overlaps the
 * footer, when there is one, as before).
 */
export function defaultFabOffset(viewer: Rect, windowHeight: number): FabOffset {
	return {
		right: FAB_DEFAULT_INSET_PX,
		bottom: FAB_DEFAULT_INSET_PX - (windowHeight - viewer.bottom),
	};
}

export function offsetToRect(offset: FabOffset, viewer: Rect, size = FAB_SIZE_PX): Rect {
	const right = viewer.right - offset.right;
	const bottom = viewer.bottom - offset.bottom;
	return { left: right - size, top: bottom - size, right, bottom };
}

export function rectToOffset(rect: Rect, viewer: Rect): FabOffset {
	return { right: viewer.right - rect.right, bottom: viewer.bottom - rect.bottom };
}

export function translateRect(rect: Rect, dx: number, dy: number): Rect {
	return {
		left: rect.left + dx,
		top: rect.top + dy,
		right: rect.right + dx,
		bottom: rect.bottom + dy,
	};
}

/**
 * Region the button may occupy: the viewer area shrunk by `margin`, extended to contain the
 * default spot (so the default stays reachable and a drag starting there does not jump).
 */
export function fabBounds(viewer: Rect, defaultRect: Rect, margin = FAB_MARGIN_PX): Rect {
	return {
		left: Math.min(viewer.left + margin, defaultRect.left),
		top: Math.min(viewer.top + margin, defaultRect.top),
		right: Math.max(viewer.right - margin, defaultRect.right),
		bottom: Math.max(viewer.bottom - margin, defaultRect.bottom),
	};
}

/** Move `rect` (same size) inside `bounds`; when it does not fit, the right/bottom edge wins. */
export function clampRectInto(rect: Rect, bounds: Rect): Rect {
	const w = rect.right - rect.left;
	const h = rect.bottom - rect.top;
	const left = Math.min(bounds.right - w, Math.max(rect.left, bounds.left));
	const top = Math.min(bounds.bottom - h, Math.max(rect.top, bounds.top));
	return { left, top, right: left + w, bottom: top + h };
}

function overlaps(a: Rect, b: Rect): boolean {
	return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

function inside(rect: Rect, bounds: Rect): boolean {
	const eps = 1e-6;
	return (
		rect.left >= bounds.left - eps &&
		rect.top >= bounds.top - eps &&
		rect.right <= bounds.right + eps &&
		rect.bottom <= bounds.bottom + eps
	);
}

function grow(rect: Rect, by: number): Rect {
	return {
		left: rect.left - by,
		top: rect.top - by,
		right: rect.right + by,
		bottom: rect.bottom + by,
	};
}

/**
 * Clamp the button rect into `bounds`, then keep it clear of every rect in `avoid` (each grown
 * by `margin`): if it overlaps one, take the smallest move (one axis, or one horizontal plus
 * one vertical edge for corners) that stays inside `bounds` and clear of all of them; vertical
 * distance counts `verticalCost` times. When no such move exists the bounded rect is returned
 * unchanged (overlap accepted over hiding it).
 */
export function clampFabRect(
	rect: Rect,
	bounds: Rect,
	avoid: readonly Rect[] = [],
	margin = FAB_MARGIN_PX,
	verticalCost = 1,
): Rect {
	const r = clampRectInto(rect, bounds);
	if (avoid.length === 0) return r;
	const blocked = avoid.map((a) => grow(a, margin));
	const clear = (c: Rect) => blocked.every((b) => !overlaps(c, b));
	if (clear(r)) return r;

	const w = r.right - r.left;
	const h = r.bottom - r.top;
	const xs = new Set<number>([r.left]);
	const ys = new Set<number>([r.top]);
	for (const b of blocked) {
		xs.add(b.left - w);
		xs.add(b.right);
		ys.add(b.top - h);
		ys.add(b.bottom);
	}
	let best: Rect | null = null;
	let bestCost = Number.POSITIVE_INFINITY;
	for (const x of xs) {
		for (const y of ys) {
			const c = { left: x, top: y, right: x + w, bottom: y + h };
			if (!inside(c, bounds) || !clear(c)) continue;
			const cost = Math.hypot(x - r.left, (y - r.top) * verticalCost);
			if (cost < bestCost) {
				best = c;
				bestCost = cost;
			}
		}
	}
	return best ?? r;
}

/** Final rect for an offset (saved, live drag, or default) in the current viewer area. */
export function resolveFabRect(
	offset: FabOffset | null,
	viewer: Rect,
	windowHeight: number,
	avoid: readonly Rect[] = [],
	size = FAB_SIZE_PX,
	margin = FAB_MARGIN_PX,
): Rect {
	const def = offsetToRect(defaultFabOffset(viewer, windowHeight), viewer, size);
	const bounds = fabBounds(viewer, def, margin);
	const wanted = offset ? offsetToRect(offset, viewer, size) : def;
	return clampFabRect(wanted, bounds, avoid, margin, FAB_VERTICAL_MOVE_COST);
}

export function exceedsDragThreshold(
	dx: number,
	dy: number,
	threshold = FAB_DRAG_THRESHOLD_PX,
): boolean {
	return dx * dx + dy * dy >= threshold * threshold;
}

export interface MenuPlacement {
	/** Menu above the button (default) or below it. */
	above: boolean;
	/** Menu's right edge on the button's right edge (default, extends left) or left on left. */
	alignRight: boolean;
	/** Room for the menu in the chosen direction; the menu scrolls when it is taller. */
	maxHeight: number;
}

/**
 * Where the menu opens so it stays inside `viewport` (the window): above the button when it
 * fits there or there is at least as much room above as below, else below; right-aligned when
 * it fits that way or there is at least as much room to the left, else left-aligned.
 */
export function menuPlacement(
	button: Rect,
	menu: Size,
	viewport: Rect,
	gap = FAB_MENU_GAP_PX,
	margin = FAB_MARGIN_PX,
): MenuPlacement {
	const roomAbove = button.top - gap - (viewport.top + margin);
	const roomBelow = viewport.bottom - margin - (button.bottom + gap);
	const above = menu.height <= roomAbove || roomAbove >= roomBelow;
	const roomLeft = button.right - (viewport.left + margin);
	const roomRight = viewport.right - margin - button.left;
	const alignRight = menu.width <= roomLeft || roomLeft >= roomRight;
	return { above, alignRight, maxHeight: Math.max(0, above ? roomAbove : roomBelow) };
}
