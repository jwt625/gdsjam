/**
 * Picking types (DevLog-008-06). Renderer-independent: the WebGL2 renderer's
 * `PickHit` (C3) maps onto `PickHit` here, and the box-mode fallback on the
 * geometry store produces the same shape.
 */

/** World-space box in database units, Y up. */
export interface WorldBox {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

/**
 * - `exact`: the renderer implements C3 `pick`/`setHighlight` (polygon-exact).
 * - `box`: no renderer picking; occurrences are picked and highlighted by bounding box.
 * - `none`: no geometry to pick from (no document, DXF or the legacy parser under Pixi).
 */
export type PickCapability = "exact" | "box" | "none";

export interface PickHit {
	/** C1 instance path relative to the root cell ("/" for the root itself). */
	path: string;
	/** Number of path segments (0 = root). */
	level: number;
	/** "polygon" leaf, "proxy" leaf (occurrence below the proxy size), or an "occurrence". */
	kind: "polygon" | "proxy" | "occurrence";
	cellId: number;
	cellName: string;
	rootCellId: number;
	rootCellName: string;
	/** Polygon leaf only. */
	layerId?: number;
	batchIndex?: number;
	polygonIndex?: number;
	worldBBox: WorldBox;
}

export interface PickModifiers {
	shift: boolean;
	alt: boolean;
	ctrl: boolean;
	meta: boolean;
}

export interface PickEvent {
	type: "click" | "hover";
	pointerType: "mouse" | "touch" | "pen";
	/** Best hit chain, leaf to root; empty on empty space. */
	hits: PickHit[];
	/** Click only: every candidate chain, best first. */
	candidates: PickHit[][];
	/** Canvas-local CSS px. */
	screen: { x: number; y: number };
	/** World DBU, Y up. */
	world: { x: number; y: number };
	modifiers: PickModifiers;
	capability: PickCapability;
}

/** "auto" = deepest named instance; a number = that level; "polygon" = leaf polygon. */
export type PickLevel = "auto" | "polygon" | number;

/** One selected (or hovered) occurrence or polygon. */
export interface SelectionEntry {
	path: string;
	level: number;
	rootCellName: string;
	cellId: number;
	cellName: string;
	kind: "occurrence" | "polygon";
	/** Polygon entries only. */
	layerId?: number;
	batchIndex?: number;
	polygonIndex?: number;
	/** Bounding box when known (from the pick or the geometry store). */
	worldBBox?: WorldBox;
}

/** Stable identity of a selection entry (path plus polygon identity at polygon level). */
export function selectionKey(entry: {
	rootCellName: string;
	path: string;
	kind: string;
	layerId?: number;
	batchIndex?: number;
	polygonIndex?: number;
}): string {
	const base = `${entry.rootCellName}|${entry.path}`;
	return entry.kind === "polygon"
		? `${base}|p${entry.layerId}:${entry.batchIndex}:${entry.polygonIndex}`
		: base;
}
