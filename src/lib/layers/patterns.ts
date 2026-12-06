/**
 * Fill pattern registry (DevLog-008-00 contract C5, DevLog-008-08).
 *
 * - Built-ins are KLayout's dither patterns `I0..I46` (klayoutDitherPatterns.ts),
 *   so a layer properties file renders as it does in KLayout.
 * - Custom patterns (`C<n>` from a `.lyp` file, or any other id) are rows of
 *   "*"/"." or "1"/"0", up to 32 x 32.
 * - A pattern bit maps to one CSS pixel and is anchored to the bottom-left of
 *   the view, not to the layout (as in KLayout).
 */

import { KLAYOUT_DITHER_PATTERNS } from "./klayoutDitherPatterns";

export const MAX_PATTERN_SIZE = 32;

export interface FillPattern {
	/** "I4", "C0", ... */
	id: string;
	/** Plain-words name, e.g. "left-hatched". */
	name: string;
	/** 1..32 */
	width: number;
	/** 1..32 */
	height: number;
	/** width * height, row-major, row 0 = top, 1 = set. */
	bits: Uint8Array;
	builtin: boolean;
}

export const SOLID_PATTERN_ID = "I0";
export const HOLLOW_PATTERN_ID = "I1";

/**
 * Auto-assignment cycle: neighbours differ in direction or kind (hatch left,
 * hatch right, dots, cross-hatch, grid, 22.5 and 67.5 degree lines), and the
 * hatch densities alternate between rounds.
 */
export const AUTO_PATTERN_CYCLE: readonly string[] = [
	"I5", // lightly left-hatched
	"I9", // lightly right-hatched
	"I3", // coarsely dotted
	"I4", // left-hatched
	"I8", // right-hatched
	"I13", // lightly cross-hatched
	"I24", // 22.5 degree up
	"I25", // 67.5 degree down
	"I7", // strongly left-hatched sparse
	"I11", // strongly right-hatched sparse
	"I45", // grid sparse
	"I23", // 22.5 degree down
	"I26", // 67.5 degree up
	"I33", // vertical
	"I38", // horizontal
	"I12", // cross-hatched
	"I17", // hollow bubbles
	"I2", // dotted
];

function bitsFromRows(rows: readonly string[]): Uint8Array {
	const width = (rows[0] as string).length;
	const bits = new Uint8Array(width * rows.length);
	rows.forEach((row, y) => {
		for (let x = 0; x < width; x++) {
			const c = row[x];
			bits[y * width + x] = c === "*" || c === "1" ? 1 : 0;
		}
	});
	return bits;
}

const builtins: FillPattern[] = KLAYOUT_DITHER_PATTERNS.map((p) => ({
	id: `I${p.index}`,
	name: p.name,
	width: (p.rows[0] as string).length,
	height: p.rows.length,
	bits: bitsFromRows(p.rows),
	builtin: true,
}));
const builtinById = new Map(builtins.map((p) => [p.id, p]));
const builtinByName = new Map(builtins.map((p) => [p.name, p]));
const customs = new Map<string, FillPattern>();
let version = 0;
const listeners = new Set<() => void>();

/**
 * Parse custom pattern rows. Accepts a newline-separated string or an array of
 * rows; each row uses "*"/"." or "1"/"0" (blanks around a row are ignored, as
 * in KLayout). Rows must have equal length; at most 32 x 32.
 */
export function parsePatternRows(rows: string | readonly string[]): string[] {
	const list = (typeof rows === "string" ? rows.split(/\r?\n/) : [...rows])
		.map((row) => row.trim())
		.filter((row) => row.length > 0);
	if (list.length === 0) throw new Error("Pattern has no rows");
	if (list.length > MAX_PATTERN_SIZE)
		throw new Error(`Pattern has ${list.length} rows (max ${MAX_PATTERN_SIZE})`);
	const width = (list[0] as string).length;
	if (width > MAX_PATTERN_SIZE)
		throw new Error(`Pattern rows have ${width} columns (max ${MAX_PATTERN_SIZE})`);
	for (const row of list) {
		if (row.length !== width) throw new Error("Pattern rows differ in length");
		if (!/^[*.01]+$/.test(row)) throw new Error(`Invalid pattern row "${row}"`);
	}
	return list;
}

/** Register (or replace) a custom pattern. Built-in ids cannot be replaced. */
export function registerCustomPattern(
	id: string,
	rows: string | readonly string[],
	name?: string,
): FillPattern {
	if (builtinById.has(id)) throw new Error(`"${id}" is a built-in pattern`);
	const list = parsePatternRows(rows);
	const pattern: FillPattern = {
		id,
		name: name ?? `custom ${id}`,
		width: (list[0] as string).length,
		height: list.length,
		bits: bitsFromRows(list),
		builtin: false,
	};
	customs.set(id, pattern);
	version++;
	for (const listener of listeners) listener();
	return pattern;
}

/** Remove all custom patterns (new layer properties file). */
export function clearCustomPatterns(): void {
	if (customs.size === 0) return;
	customs.clear();
	version++;
	for (const listener of listeners) listener();
}

/** Look up by id ("I4", "C0") or by built-in name ("left-hatched"). */
export function getPattern(id: string): FillPattern | undefined {
	return builtinById.get(id) ?? customs.get(id) ?? builtinByName.get(id);
}

export function listBuiltins(): readonly FillPattern[] {
	return builtins;
}

/** Built-ins, then customs in registration order. */
export function listPatterns(): FillPattern[] {
	return [...builtins, ...customs.values()];
}

/** Bumps on every custom pattern change. */
export function patternRegistryVersion(): number {
	return version;
}

export function subscribePatterns(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** Deterministic auto pattern for the n-th layer (0-based). */
export function autoPatternFor(layerIndex: number): string {
	const n = AUTO_PATTERN_CYCLE.length;
	const i = ((Math.floor(layerIndex) % n) + n) % n;
	return AUTO_PATTERN_CYCLE[i] as string;
}

function parseKey(key: string): [number, number] {
	const [l, d] = key.split(":");
	return [Number(l), Number(d)];
}

/**
 * Auto patterns for a set of "layer:datatype" keys: keys are ranked by
 * numeric (layer, datatype), then `autoPatternFor(rank)`.
 */
export function autoPatternsForKeys(keys: Iterable<string>): Map<string, string> {
	const sorted = [...new Set(keys)].sort((a, b) => {
		const [la, da] = parseKey(a);
		const [lb, db] = parseKey(b);
		return la - lb || da - db || a.localeCompare(b);
	});
	return new Map(sorted.map((key, rank) => [key, autoPatternFor(rank)]));
}

/** Fraction of set bits (0..1). */
export function patternDensity(pattern: FillPattern): number {
	let set = 0;
	for (const bit of pattern.bits) set += bit;
	return set / pattern.bits.length;
}

/**
 * Draw a swatch for a pattern picker: `size` x `size` context units, one
 * pattern bit per unit, anchored at the swatch's top-left. Unknown ids draw
 * the background only.
 */
export function renderPatternPreview(
	ctx: CanvasRenderingContext2D,
	id: string,
	size: number,
	options: { color?: string; background?: string; frameColor?: string } = {},
): void {
	const color = options.color ?? "#e0e0e0";
	ctx.save();
	ctx.fillStyle = options.background ?? "#1a1a1a";
	ctx.fillRect(0, 0, size, size);
	const pattern = getPattern(id);
	if (pattern) {
		ctx.fillStyle = color;
		for (let y = 0; y < size; y++) {
			const row = (y % pattern.height) * pattern.width;
			for (let x = 0; x < size; x++) {
				if (pattern.bits[row + (x % pattern.width)]) ctx.fillRect(x, y, 1, 1);
			}
		}
	}
	if (options.frameColor) {
		ctx.strokeStyle = options.frameColor;
		ctx.lineWidth = 1;
		ctx.strokeRect(0.5, 0.5, size - 1, size - 1);
	}
	ctx.restore();
}

/**
 * A tile canvas for Canvas2D `createPattern`: set bits in `color`, clear bits
 * transparent; rows shifted down by `rowOffset` (KLayout stipple offset).
 * Returns null without a DOM canvas.
 */
export function createPatternTile(
	pattern: FillPattern,
	color: string,
	alpha = 1,
	rowOffset = 0,
): HTMLCanvasElement | OffscreenCanvas | null {
	let canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
	if (typeof OffscreenCanvas !== "undefined") {
		canvas = new OffscreenCanvas(pattern.width, pattern.height);
	} else if (typeof document !== "undefined") {
		canvas = document.createElement("canvas");
		canvas.width = pattern.width;
		canvas.height = pattern.height;
	}
	const ctx = canvas?.getContext("2d") as
		| CanvasRenderingContext2D
		| OffscreenCanvasRenderingContext2D
		| null
		| undefined;
	if (!canvas || !ctx) return null;
	ctx.globalAlpha = alpha;
	ctx.fillStyle = color;
	const h = pattern.height;
	for (let y = 0; y < h; y++) {
		const row = (((y - rowOffset) % h) + h) % h;
		for (let x = 0; x < pattern.width; x++) {
			if (pattern.bits[row * pattern.width + x]) ctx.fillRect(x, y, 1, 1);
		}
	}
	return canvas;
}
