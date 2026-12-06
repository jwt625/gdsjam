/**
 * Size of the LVS view's side column (Hierarchy and Report) next to the schematic.
 * Side by side, the width is a pixel value; stacked (narrow view), the height is a fraction of the
 * available height. Stored values are preferences: the effective size is clamped to the pane at
 * render time, so a temporarily small pane does not overwrite them.
 */

/** Splitter thickness between the side column and the schematic, px. */
export const SIDE_SPLITTER_PX = 5;
export const SIDE_WIDTH_DEFAULT = 250;
export const SIDE_WIDTH_MIN = 160;
/** The schematic column keeps at least this width beside the side column, px. */
export const SCHEMATIC_MIN_WIDTH = 240;
export const SIDE_HEIGHT_FRAC_DEFAULT = 0.4;
export const SIDE_HEIGHT_MIN = 120;
/** Breadcrumb, schematic and info card keep at least this height below the side, px. */
export const CENTER_MIN_HEIGHT = 220;

export const SIDE_WIDTH_KEY = "gdsjam_lvs_side_width";
export const SIDE_HEIGHT_KEY = "gdsjam_lvs_side_height_frac";

function clamp(v: number, lo: number, hi: number): number {
	return Math.min(Math.max(v, lo), Math.max(lo, hi));
}

/**
 * Side column width for a `.left` width of `available` px. The minimum wins over the schematic
 * minimum when both do not fit. Before the pane is measured (`available` <= 0) only the minimum
 * applies.
 */
export function clampSideWidth(px: number, available: number): number {
	if (!(available > 0)) return Math.round(Math.max(px, SIDE_WIDTH_MIN));
	return Math.round(clamp(px, SIDE_WIDTH_MIN, available - SIDE_SPLITTER_PX - SCHEMATIC_MIN_WIDTH));
}

/** Side row height in px for a `.left` height of `available` px, same rules as the width. */
export function clampSideHeight(px: number, available: number): number {
	if (!(available > 0)) return Math.round(Math.max(px, SIDE_HEIGHT_MIN));
	return Math.round(clamp(px, SIDE_HEIGHT_MIN, available - SIDE_SPLITTER_PX - CENTER_MIN_HEIGHT));
}

/** Upper bound of the side width for `available` px (for `aria-valuemax`). */
export function maxSideWidth(available: number): number {
	return Math.max(SIDE_WIDTH_MIN, Math.round(available - SIDE_SPLITTER_PX - SCHEMATIC_MIN_WIDTH));
}

/** Upper bound of the side height for `available` px (for `aria-valuemax`). */
export function maxSideHeight(available: number): number {
	return Math.max(SIDE_HEIGHT_MIN, Math.round(available - SIDE_SPLITTER_PX - CENTER_MIN_HEIGHT));
}

/** Stored side width, or the default when missing or invalid. */
export function readSideWidth(storage: Pick<Storage, "getItem"> | null): number {
	const raw = safeGet(storage, SIDE_WIDTH_KEY);
	const v = raw === null ? Number.NaN : Number(raw);
	return Number.isFinite(v) && v >= SIDE_WIDTH_MIN ? v : SIDE_WIDTH_DEFAULT;
}

/** Stored side height fraction, or the default when missing or invalid. */
export function readSideHeightFrac(storage: Pick<Storage, "getItem"> | null): number {
	const raw = safeGet(storage, SIDE_HEIGHT_KEY);
	const v = raw === null ? Number.NaN : Number(raw);
	return Number.isFinite(v) && v > 0 && v < 1 ? v : SIDE_HEIGHT_FRAC_DEFAULT;
}

function safeGet(storage: Pick<Storage, "getItem"> | null, key: string): string | null {
	try {
		return storage?.getItem(key) ?? null;
	} catch {
		return null;
	}
}

/** Writes a value, or removes the key when `value` is null. Storage errors are ignored. */
export function writeSideSize(
	storage: Pick<Storage, "setItem" | "removeItem"> | null,
	key: string,
	value: number | null,
): void {
	try {
		if (value === null) storage?.removeItem(key);
		else storage?.setItem(key, String(value));
	} catch {
		// storage unavailable
	}
}
