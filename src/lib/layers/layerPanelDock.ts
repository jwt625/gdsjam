/**
 * Layer panel docking (DevLog-008-12): the panel can sit as a full-height column right of the
 * viewer. This module holds the pieces shared with other components and the pure rules.
 */
import { derived, writable } from "svelte/store";

/** CSS px taken by the docked layer column (written by the layer panel); 0 when none. */
export const dockColumnInset = writable(0);
/** CSS px taken by the right icon rail (written by the rail, DevLog-008-22); 0 when hidden. */
export const railInset = writable(0);
/** CSS px taken from the viewer's right side: the docked layer column plus the right rail. */
export const viewerRightInset = derived(
	[dockColumnInset, railInset],
	([column, rail]) => column + rail,
);

/** Docking is offered only at or above the app's mobile breakpoint. */
export const DOCK_MIN_WINDOW_WIDTH = 1024;
/** Pointer distance from the viewer's right edge that snaps a dragged panel docked. */
export const DOCK_SNAP_PX = 24;
/** A floating panel whose right edge is this close to the viewer's edge follows the edge. */
export const DOCK_GLUE_PX = 24;

export interface LayerPanelState {
	position: { x: number; y: number };
	collapsed: boolean;
	docked: boolean;
}

/** Parse the saved `layer-panel-state`; fields that are absent or malformed get defaults. */
export function parseLayerPanelState(raw: string | null): LayerPanelState {
	const state: LayerPanelState = { position: { x: -1, y: -1 }, collapsed: false, docked: false };
	if (!raw) return state;
	try {
		const saved = JSON.parse(raw) as Record<string, unknown> | null;
		if (!saved || typeof saved !== "object") return state;
		const p = saved.position as { x?: unknown; y?: unknown } | undefined;
		if (p && Number.isFinite(p.x) && Number.isFinite(p.y))
			state.position = { x: p.x as number, y: p.y as number };
		if (typeof saved.collapsed === "boolean") state.collapsed = saved.collapsed;
		state.docked = saved.docked === true;
	} catch {
		// unreadable state: defaults
	}
	return state;
}

export function dockAllowed(windowWidth: number): boolean {
	return windowWidth >= DOCK_MIN_WINDOW_WIDTH;
}

export interface Rect {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/** True when a drag released at (x, y) should dock: near the viewer's right edge, inside it vertically. */
export function isSnapToDock(x: number, y: number, viewer: Rect): boolean {
	return (
		x >= viewer.right - DOCK_SNAP_PX &&
		x <= viewer.right + DOCK_SNAP_PX &&
		y >= viewer.top &&
		y <= viewer.bottom
	);
}

/**
 * New left `x` of a floating panel when the viewer's right edge moves from `oldRight` to
 * `newRight` (all in the same coordinates). Edge moving left: a panel overlapping the new column
 * shifts left by the same amount. Edge moving right: a panel whose right edge was within
 * DOCK_GLUE_PX of the old edge shifts right with it. Others stay. Idempotent for a fixed edge.
 */
export function followRightEdge(
	x: number,
	width: number,
	oldRight: number,
	newRight: number,
): number {
	const delta = newRight - oldRight;
	if (delta === 0) return x;
	const right = x + width;
	if (delta < 0) return right > newRight ? Math.max(0, x + delta) : x;
	return right <= oldRight && right >= oldRight - DOCK_GLUE_PX ? x + delta : x;
}

/**
 * Keep a floating panel with the viewer's right edge as the docked column comes and goes.
 * `getBox` returns the panel's left x and width in window coordinates; `setX` stores a new x.
 * Returns the unsubscribe function.
 */
export function followViewerRightInset(
	getBox: () => { x: number; width: number } | null,
	setX: (x: number) => void,
	options: { glueOnlyAfterShift?: boolean } = {},
): () => void {
	let previous = 0;
	/** The rule moved the panel left (it overlapped the column); only then does it move back. */
	let shifted = false;
	return viewerRightInset.subscribe((inset) => {
		const old = previous;
		previous = inset;
		if (inset === old || typeof window === "undefined") return;
		const box = getBox();
		if (!box) return;
		const w = window.innerWidth;
		if (inset < old && options.glueOnlyAfterShift && !shifted) return;
		const x = followRightEdge(box.x, box.width, w - old, w - inset);
		if (inset > old) shifted = x !== box.x || shifted;
		else shifted = false;
		if (x !== box.x) setX(x);
	});
}

// ---------------------------------------------------------------- docked column width (DevLog-008-15)

/** Default, minimum and maximum share of the window for the docked column width (CSS px). */
export const DOCK_WIDTH_DEFAULT = 300;
export const DOCK_WIDTH_MIN = 220;
export const DOCK_WIDTH_MAX_FRACTION = 0.5;
/** The viewer keeps at least this width next to the docked column (the docked viewer minimum). */
export const DOCK_VIEWER_MIN = 240;
/** Width of the docked column folded to its rail: 32 px rail plus the 1 px divider. */
export const DOCK_RAIL_WIDTH = 33;
/** Splitter keyboard steps (px), like the side panel and the LVS pane. */
export const DOCK_WIDTH_STEP = 16;
export const DOCK_WIDTH_STEP_LARGE = 64;

/** Saved docked column width in `layer-panel-state`; missing or invalid = the default. */
export function parseDockWidth(raw: string | null): number {
	try {
		const saved = raw ? (JSON.parse(raw) as { dockWidth?: unknown } | null) : null;
		const w = saved?.dockWidth;
		return typeof w === "number" && Number.isFinite(w) && w >= DOCK_WIDTH_MIN
			? Math.round(w)
			: DOCK_WIDTH_DEFAULT;
	} catch {
		return DOCK_WIDTH_DEFAULT;
	}
}

/**
 * Displayed docked column width for a preferred width `px`. `available` is the width shared by
 * the viewer and the column (window right edge minus the viewer's left edge). Upper bound: half
 * the window, and the viewer keeps DOCK_VIEWER_MIN; the minimum wins when both do not fit. Before
 * layout (`available` <= 0) only the window share applies.
 */
export function clampDockWidth(px: number, windowWidth: number, available: number): number {
	let max = windowWidth * DOCK_WIDTH_MAX_FRACTION;
	if (available > 0) max = Math.min(max, available - DOCK_VIEWER_MIN);
	return Math.round(Math.min(Math.max(px, DOCK_WIDTH_MIN), Math.max(DOCK_WIDTH_MIN, max)));
}

/**
 * Width the docked column could have next to the viewer area starting at `viewerLeft`: the window
 * right edge minus the viewer's left edge, less the viewer's DOCK_VIEWER_MIN (DevLog-008-18) and
 * `reserve` (the right rail beside the column, DevLog-008-22).
 */
export function dockColumnSpace(windowWidth: number, viewerLeft: number, reserve = 0): number {
	return windowWidth - viewerLeft - DOCK_VIEWER_MIN - reserve;
}

/**
 * Collapsed state of the docked column given the space next to the viewer: below DOCK_WIDTH_MIN
 * an expanded column folds to its rail (automatically); when space returns, only an automatic
 * fold is undone. A user's own collapse is never changed.
 */
export function autoCollapse(
	state: { collapsed: boolean; auto: boolean },
	space: number,
): { collapsed: boolean; auto: boolean } {
	if (!state.collapsed && space < DOCK_WIDTH_MIN) return { collapsed: true, auto: true };
	if (state.collapsed && state.auto && space >= DOCK_WIDTH_MIN)
		return { collapsed: false, auto: false };
	return state;
}
