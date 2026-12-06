/**
 * Layer panel docking (DevLog-008-12): the panel can sit as a full-height column right of the
 * viewer. This module holds the pieces shared with other components and the pure rules.
 */
import { writable } from "svelte/store";

/** CSS px taken from the viewer's right side by the docked layer column; 0 when none. */
export const viewerRightInset = writable(0);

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
): () => void {
	let previous = 0;
	return viewerRightInset.subscribe((inset) => {
		const old = previous;
		previous = inset;
		if (inset === old || typeof window === "undefined") return;
		const box = getBox();
		if (!box) return;
		const w = window.innerWidth;
		const x = followRightEdge(box.x, box.width, w - old, w - inset);
		if (x !== box.x) setX(x);
	});
}
