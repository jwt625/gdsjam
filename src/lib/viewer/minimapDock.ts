/**
 * Minimap docking (DevLog-008-15): the minimap can sit flush in the viewer's bottom-right corner,
 * or at the bottom of the right dock column when the layer panel is docked there
 * (DevLog-008-12). This module holds the shared stores and the pure rules.
 */
import { type Readable, writable } from "svelte/store";
import type { Rect } from "../layers/layerPanelDock";

/** Pointer distance from the dock corner that snaps a dragged minimap docked. */
export const MINIMAP_SNAP_PX = 24;
/** Canvas height range of the minimap docked in the column (CSS px). */
export const COLUMN_MINIMAP_MIN_HEIGHT = 160;
export const COLUMN_MINIMAP_MAX_HEIGHT = 260;
/** Gap and minimum height for a floating panel kept above the corner-docked minimap. */
export const RESERVED_GAP_PX = 8;
export const RESERVED_MIN_PANEL_HEIGHT = 120;

/** What the docked layer panel offers: an expanded column, the collapsed rail, or nothing. */
export type LayerDockColumn = "none" | "column" | "rail";
export type MinimapPlacement = "floating" | "corner" | "column";

/** Set by the layer panel; the minimap joins the column only when it is expanded. */
export const layerDockColumn = writable<LayerDockColumn>("none");

export interface ReservedRect extends Rect {
	width: number;
	height: number;
}

const reserved = writable<ReservedRect | null>(null);
let reservedValue: ReservedRect | null = null;

/**
 * Window coordinates (CSS px) of the minimap docked in the viewer's bottom-right corner, or null
 * when it is floating, hidden or in the dock column. Floating controls near the bottom-right
 * corner (menu button, panels) keep out of this rectangle. In the column the minimap is outside
 * the viewer and `viewerRightInset` already accounts for it.
 */
export const dockedMinimapRect: Readable<ReservedRect | null> = { subscribe: reserved.subscribe };

/** Minimap only: publish the corner-docked rectangle (null to clear). Unchanged values are not sent. */
export function setDockedMinimapRect(rect: Rect | null): void {
	const old = reservedValue;
	if (!rect) {
		if (old === null) return;
		reservedValue = null;
		reserved.set(null);
		return;
	}
	if (
		old &&
		old.left === rect.left &&
		old.top === rect.top &&
		old.right === rect.right &&
		old.bottom === rect.bottom
	)
		return;
	reservedValue = {
		left: rect.left,
		top: rect.top,
		right: rect.right,
		bottom: rect.bottom,
		width: rect.right - rect.left,
		height: rect.bottom - rect.top,
	};
	reserved.set(reservedValue);
}

const anyPlacement = writable<Rect | null>(null);
let anyPlacementValue: Rect | null = null;

/**
 * Window rect of the minimap while it is visible inside the viewer (floating or corner-docked), or
 * null (hidden, or in the dock column). Floating panels keep their bottom above it when they share
 * columns (DevLog-008-18).
 */
export const minimapRect: Readable<Rect | null> = { subscribe: anyPlacement.subscribe };

/** Minimap only: publish the in-viewer rectangle (null to clear). Unchanged values are not sent. */
export function setMinimapRect(rect: Rect | null): void {
	const old = anyPlacementValue;
	if (
		old === rect ||
		(old &&
			rect &&
			old.left === rect.left &&
			old.top === rect.top &&
			old.right === rect.right &&
			old.bottom === rect.bottom)
	)
		return;
	anyPlacementValue = rect
		? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
		: null;
	anyPlacement.set(anyPlacementValue);
}

export interface MinimapState {
	position: { x: number; y: number };
	size: { width: number; height: number } | null;
	/** Floating only: collapsed to its header strip. */
	collapsed: boolean;
	docked: boolean;
	/** Docked only: minimized to an icon on the right rail (DevLog-008-22). */
	minimized: boolean;
}

/**
 * Version written with `minimap-state` (DevLog-008-25). States without it were saved before the
 * minimap docked by default (most of them floating only because floating was the old default);
 * they load docked once, and the next dock or undock is saved with this version and kept.
 */
export const MINIMAP_STATE_VERSION = 2;

/**
 * Parse the saved `minimap-state`; fields that are absent or malformed get defaults. Default and
 * older-version states (no `version`) are docked; an older floating state is also shown (not
 * minimized). States saved before the right rail (no `minimized` field) with a docked, collapsed
 * minimap load as minimized to the rail (the docked minimap no longer collapses to a header
 * strip); `collapsed` stays for the floating minimap.
 */
export function parseMinimapState(raw: string | null): MinimapState {
	const state: MinimapState = {
		position: { x: -1, y: -1 },
		size: null,
		collapsed: false,
		docked: true,
		minimized: false,
	};
	if (!raw) return state;
	try {
		const saved = JSON.parse(raw) as Record<string, unknown> | null;
		if (!saved || typeof saved !== "object") return state;
		const p = saved.position as { x?: unknown; y?: unknown } | undefined;
		if (p && Number.isFinite(p.x) && Number.isFinite(p.y))
			state.position = { x: p.x as number, y: p.y as number };
		const s = saved.size as { width?: unknown; height?: unknown } | undefined;
		if (
			s &&
			Number.isFinite(s.width) &&
			Number.isFinite(s.height) &&
			(s.width as number) > 0 &&
			(s.height as number) > 0
		)
			state.size = { width: s.width as number, height: s.height as number };
		if (typeof saved.collapsed === "boolean") state.collapsed = saved.collapsed;
		const savedDocked = saved.docked === true;
		state.docked = saved.version === MINIMAP_STATE_VERSION ? savedDocked : true;
		// An older floating state starts docked and shown (its minimized flag was not in use).
		if (!savedDocked && state.docked) return state;
		if (typeof saved.minimized === "boolean") state.minimized = saved.minimized;
		// `collapsed` is kept: it applies again when the minimap floats (narrow window, undock).
		else if (state.docked && state.collapsed) state.minimized = true;
	} catch {
		// unreadable state: defaults
	}
	return state;
}

/** Where the minimap is shown: docking needs a wide window; the column needs an expanded layer column. */
export function minimapPlacement(
	docked: boolean,
	canDock: boolean,
	layerColumn: LayerDockColumn,
): MinimapPlacement {
	if (!docked || !canDock) return "floating";
	return layerColumn === "column" ? "column" : "corner";
}

/** Canvas height in the column: column width times the layout aspect, clamped to 160-260 px. */
export function columnMinimapHeight(
	width: number,
	bounds: { minX: number; minY: number; maxX: number; maxY: number } | null,
): number {
	const w = bounds ? bounds.maxX - bounds.minX : 0;
	const h = bounds ? bounds.maxY - bounds.minY : 0;
	const ideal = w > 0 && h > 0 && Number.isFinite(h / w) ? (width * h) / w : width * 0.75;
	return Math.round(
		Math.min(COLUMN_MINIMAP_MAX_HEIGHT, Math.max(COLUMN_MINIMAP_MIN_HEIGHT, ideal)),
	);
}

/** True when the pointer at (x, y) is within MINIMAP_SNAP_PX of the corner point on both axes. */
export function isSnapToCorner(x: number, y: number, corner: { x: number; y: number }): boolean {
	return Math.abs(x - corner.x) <= MINIMAP_SNAP_PX && Math.abs(y - corner.y) <= MINIMAP_SNAP_PX;
}

/**
 * Max height for a floating panel (left x, top y, width) so its bottom stays RESERVED_GAP_PX above
 * the reserved rectangle, or null when the panel does not share columns with it or starts below
 * its top. Never less than RESERVED_MIN_PANEL_HEIGHT.
 */
export function maxHeightAboveReserved(
	panel: { x: number; y: number; width: number },
	rect: Rect | null,
): number | null {
	if (!rect) return null;
	if (panel.x >= rect.right || panel.x + panel.width <= rect.left) return null;
	if (panel.y >= rect.top) return null;
	return Math.max(RESERVED_MIN_PANEL_HEIGHT, rect.top - RESERVED_GAP_PX - panel.y);
}

/** Margin kept between the corner-docked minimap and the viewer's left and top edges (CSS px). */
export const CORNER_VIEWER_MARGIN = 40;

/**
 * Canvas size of the corner-docked minimap: within [min, max] and inside the viewer (`viewer`
 * size, `header` = header strip height), keeping CORNER_VIEWER_MARGIN to its left and top edges.
 * The minimum wins when the viewer is too small.
 */
export function clampCornerSize(
	size: { width: number; height: number },
	viewer: { width: number; height: number } | null,
	header: number,
	limits: { min: number; max: number },
): { width: number; height: number } {
	let maxW = limits.max;
	let maxH = limits.max;
	if (viewer) {
		maxW = Math.min(maxW, viewer.width - CORNER_VIEWER_MARGIN - 1);
		maxH = Math.min(maxH, viewer.height - CORNER_VIEWER_MARGIN - header - 1);
	}
	return {
		width: Math.min(Math.max(size.width, limits.min), Math.max(limits.min, maxW)),
		height: Math.min(Math.max(size.height, limits.min), Math.max(limits.min, maxH)),
	};
}
