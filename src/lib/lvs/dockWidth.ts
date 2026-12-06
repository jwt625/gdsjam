/**
 * Width of the LVS pane in the side panel's LVS tab (DevLog-008-19/20/21). `room` is the width
 * shared by the pane and the layout viewer: window width minus the pane's left edge, the side
 * panel's trailing border and the docked layer column's rail reserve.
 */

/** Pane floor, px. */
export const LVS_PANE_MIN = 320;
/** The viewer keeps this width beside the pane whenever the pane floor still fits, px. */
export const LVS_VIEWER_MIN = 240;
/**
 * Narrow windows (phones): the viewer gives way to this width to keep the pane floor; below that
 * the pane gives way instead, px.
 */
export const LVS_VIEWER_MIN_NARROW = 120;

/** Largest pane width for `room`. */
export function lvsPaneMax(room: number): number {
	const max = room - LVS_VIEWER_MIN;
	if (max >= LVS_PANE_MIN) return Math.floor(max);
	return Math.floor(Math.max(0, Math.min(LVS_PANE_MIN, room - LVS_VIEWER_MIN_NARROW)));
}

/** Shown pane width for a preferred width `px` and `room`. */
export function clampLvsPaneWidth(px: number, room: number): number {
	const max = lvsPaneMax(room);
	return Math.round(Math.min(max, Math.max(Math.min(LVS_PANE_MIN, max), px)));
}
