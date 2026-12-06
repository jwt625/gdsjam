/**
 * Pure viewport and overlay math shared by the Canvas2D overlay layer and the minimap.
 *
 * Viewport convention (identical to the Pixi main container used since DevLog-001):
 *   screenX = x + worldX * scale
 *   screenY = y - worldY * scale        (Y-up world, Y-down screen)
 * World coordinates are integer database units (DBU). Screen coordinates are CSS pixels from the
 * top-left corner of the layout canvas. `units.database` is the physical size of one DBU in meters.
 */

import type { BoundingBox } from "../../types/gds";

export interface OverlayViewport {
	x: number;
	y: number;
	scale: number;
}

export interface OverlayUnits {
	/** Physical size of one database unit, in meters */
	database: number;
	/** Physical size of one user unit, in meters */
	user: number;
}

export interface ScaleBarSpec {
	widthMicrometers: number;
	widthPx: number;
	label: string;
}

/** Visible world bounds of a `widthPx x heightPx` CSS px view (same as ViewportManager with scaleY = -scale). */
export function viewportWorldBounds(
	viewport: OverlayViewport,
	widthPx: number,
	heightPx: number,
): BoundingBox {
	const minX = -viewport.x / viewport.scale;
	const maxY = viewport.y / viewport.scale;
	return {
		minX,
		minY: maxY - heightPx / viewport.scale,
		maxX: minX + widthPx / viewport.scale,
		maxY,
	};
}

export function worldToScreenPoint(
	viewport: OverlayViewport,
	worldX: number,
	worldY: number,
): { x: number; y: number } {
	return { x: viewport.x + worldX * viewport.scale, y: viewport.y - worldY * viewport.scale };
}

export function screenToWorldPoint(
	viewport: OverlayViewport,
	screenX: number,
	screenY: number,
): { x: number; y: number } {
	return {
		x: (screenX - viewport.x) / viewport.scale,
		y: -((screenY - viewport.y) / viewport.scale),
	};
}

/** Grid spacing in DBU: 10^floor(log10(viewWidth / 10)). Returns null when undefined. */
export function gridSpacingDBU(bounds: BoundingBox): number | null {
	const viewWidth = bounds.maxX - bounds.minX;
	if (!Number.isFinite(viewWidth) || viewWidth <= 0) return null;
	const spacing = 10 ** Math.floor(Math.log10(viewWidth / 10));
	return Number.isFinite(spacing) && spacing > 0 ? spacing : null;
}

/** World positions of grid lines along one axis, accumulated exactly like the Pixi grid. */
export function gridLinePositions(min: number, max: number, spacing: number): number[] {
	const positions: number[] = [];
	const start = Math.floor(min / spacing) * spacing;
	// Bound the loop: the spacing rule yields at most ~100 lines per view width.
	const limit = Math.ceil((max - start) / spacing) + 2;
	if (!Number.isFinite(limit) || limit > 100_000) return positions;
	for (let value = start; value <= max; value += spacing) positions.push(value);
	return positions;
}

/** Scale bar: 10^floor(log10(viewWidthMicrometers / 4)) µm, labelled in nm / µm / mm. */
export function scaleBarSpec(
	bounds: BoundingBox,
	scale: number,
	units: OverlayUnits,
): ScaleBarSpec | null {
	const viewWidthMicrometers = ((bounds.maxX - bounds.minX) * units.database) / 1e-6;
	if (!Number.isFinite(viewWidthMicrometers) || viewWidthMicrometers <= 0) return null;
	const widthMicrometers = 10 ** Math.floor(Math.log10(viewWidthMicrometers / 4));
	const widthDBU = (widthMicrometers * 1e-6) / units.database;
	const widthPx = widthDBU * scale;
	let label: string;
	if (widthMicrometers >= 1000) {
		label = `${(widthMicrometers / 1000).toFixed(0)} mm`;
	} else if (widthMicrometers >= 1) {
		label = `${widthMicrometers.toFixed(0)} µm`;
	} else {
		label = `${(widthMicrometers * 1000).toFixed(0)} nm`;
	}
	return { widthMicrometers, widthPx, label };
}

/** Cursor readout in µm with nm precision. */
export function formatCoordinates(
	viewport: OverlayViewport,
	screenX: number,
	screenY: number,
	units: OverlayUnits,
): string {
	const world = screenToWorldPoint(viewport, screenX, screenY);
	return formatWorldCoordinates(world.x, world.y, units);
}

/** Readout for a world point in DBU, in µm with nm precision. */
export function formatWorldCoordinates(
	worldX: number,
	worldY: number,
	units: OverlayUnits,
): string {
	const xMicrometers = (worldX * units.database) / 1e-6;
	const yMicrometers = (worldY * units.database) / 1e-6;
	return `X: ${xMicrometers.toFixed(3)} µm, Y: ${yMicrometers.toFixed(3)} µm`;
}

/** Initial readout text before the first pointer move (as shown by the Pixi overlay). */
export const INITIAL_COORDINATES_TEXT = "X: 0.00 µm, Y: 0.00 µm";

export function cssColor(color: number, alpha = 1): string {
	const r = (color >> 16) & 0xff;
	const g = (color >> 8) & 0xff;
	const b = color & 0xff;
	return alpha >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
