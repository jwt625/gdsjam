/**
 * Instance paths per DevLog-008-00 contract C1 (DevLog-008-02).
 *
 * - Path = segments from the selected top cell: `/tx1/mod_te/mmi`. The top
 *   cell itself (level 0) is `/` (`""` is accepted as input).
 * - Segment = instance name when present (non-empty) and unique among
 *   siblings, `<name>@<ordinal>` for a duplicated name, `@<ordinal>` when
 *   unnamed.
 * - Array element suffix `[col,row]`; an AREF segment without suffix
 *   addresses the whole array.
 * - Names are percent-encoded in segments: `%` `/` `[` `]` `@` become `%25`
 *   `%2F` `%5B` `%5D` `%40` (C1 amendment 2026-12-05); nothing else is
 *   escaped. Segments are kept encoded internally, so lookup needs no decode.
 *   Must match W1's `src/lib/geometry/instancePath.ts` (replace this module
 *   with it at the Wave 1 merge).
 */

import type { PreparedScene } from "./prepareScene";
import { REF_KIND_AREF, type RenderCell, type RenderReferences } from "./renderSource";
import { composeChildFrame, FRAME_STRIDE, transformBBox } from "./traversal";

/** C1 percent-encoding of an instance name for use in a segment. */
export function encodeInstanceName(name: string): string {
	return name.replace(
		/[%/[\]@]/g,
		(c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`,
	);
}

/** Inverse of `encodeInstanceName`: decodes exactly the five C1 escapes. */
export function decodeInstanceName(text: string): string {
	return text.replace(/%(25|2F|5B|5D|40)/gi, (_, hex: string) =>
		String.fromCharCode(Number.parseInt(hex, 16)),
	);
}

const segmentCache = new WeakMap<PreparedScene, Map<number, string[]>>();
const lookupCache = new WeakMap<PreparedScene, Map<number, Map<string, number>>>();

/** Segment strings (without array suffix) of every reference of a cell. */
export function cellSegments(scene: PreparedScene, cellId: number): string[] {
	let byCell = segmentCache.get(scene);
	if (!byCell) {
		byCell = new Map();
		segmentCache.set(scene, byCell);
	}
	const cached = byCell.get(cellId);
	if (cached) return cached;
	const refs = (scene.source.cells[cellId] as RenderCell).refs;
	const strings = scene.source.strings;
	const nameCount = new Map<string, number>();
	for (let r = 0; r < refs.count; r++) {
		const nameIndex = refs.nameIndex[r] as number;
		const name = nameIndex < 0 ? "" : (strings[nameIndex] as string);
		if (name === "") continue;
		nameCount.set(name, (nameCount.get(name) ?? 0) + 1);
	}
	const segments: string[] = [];
	for (let r = 0; r < refs.count; r++) {
		const nameIndex = refs.nameIndex[r] as number;
		const ordinal = refs.ordinal[r] as number;
		const name = nameIndex < 0 ? "" : (strings[nameIndex] as string);
		if (name === "") {
			segments.push(`@${ordinal}`);
			continue;
		}
		const encoded = encodeInstanceName(name);
		segments.push((nameCount.get(name) ?? 0) > 1 ? `${encoded}@${ordinal}` : encoded);
	}
	byCell.set(cellId, segments);
	return segments;
}

export function referenceIndexForSegment(
	scene: PreparedScene,
	cellId: number,
	segment: string,
): number {
	let byCell = lookupCache.get(scene);
	if (!byCell) {
		byCell = new Map();
		lookupCache.set(scene, byCell);
	}
	let lookup = byCell.get(cellId);
	if (!lookup) {
		lookup = new Map();
		const segments = cellSegments(scene, cellId);
		for (let r = 0; r < segments.length; r++) lookup.set(segments[r] as string, r);
		// Also accept the explicit ordinal forms for named references.
		const refs = (scene.source.cells[cellId] as RenderCell).refs;
		for (let r = 0; r < refs.count; r++) {
			const ordinalKey = `@${refs.ordinal[r] as number}`;
			if (!lookup.has(ordinalKey)) lookup.set(ordinalKey, r);
		}
		byCell.set(cellId, lookup);
	}
	return lookup.get(segment) ?? -1;
}

export interface ParsedSegment {
	/** Segment without the array suffix, still percent-encoded. */
	base: string;
	element?: [number, number];
}

const SUFFIX = /^(.*)\[(\d+),(\d+)\]$/;

export function parsePath(path: string): ParsedSegment[] {
	// No trimming: spaces are legal in instance names (same as W1's parser).
	const trimmed = path;
	if (trimmed === "" || trimmed === "/") return [];
	const body = trimmed.startsWith("/") ? trimmed.slice(1) : trimmed;
	return body.split("/").map((segment) => {
		const match = SUFFIX.exec(segment);
		if (!match) return { base: segment };
		return {
			base: match[1] as string,
			element: [Number(match[2]), Number(match[3])] as [number, number],
		};
	});
}

export function formatSegment(
	scene: PreparedScene,
	cellId: number,
	r: number,
	element?: [number, number] | null,
): string {
	const base = cellSegments(scene, cellId)[r] as string;
	return element ? `${base}[${element[0]},${element[1]}]` : base;
}

export interface ResolvedOccurrence {
	/** Cell at the end of the path. */
	cellId: number;
	/** World frame of that cell (FRAME_STRIDE numbers). */
	frame: Float64Array;
	level: number;
	/** Set when the path ends at an AREF without an element suffix. */
	wholeArray?: { parentCellId: number; parentFrame: Float64Array; refIndex: number };
}

export function identityFrame(): Float64Array {
	return new Float64Array([1, 0, 0, 1, 0, 0, 0, 1, 0]);
}

/** Resolve a C1 path from a root cell; null when any segment does not resolve. */
export function resolvePath(
	scene: PreparedScene,
	rootCellId: number,
	path: string,
): ResolvedOccurrence | null {
	const segments = parsePath(path);
	let cellId = rootCellId;
	let frame = identityFrame();
	for (let s = 0; s < segments.length; s++) {
		const segment = segments[s] as ParsedSegment;
		const r = referenceIndexForSegment(scene, cellId, segment.base);
		if (r < 0) return null;
		if ((scene.skipRef[cellId] as Uint8Array)[r]) return null;
		const refs: RenderReferences = (scene.source.cells[cellId] as RenderCell).refs;
		const child = refs.child[r] as number;
		const isArray = refs.kind[r] === REF_KIND_AREF;
		const next = new Float64Array(FRAME_STRIDE);
		if (isArray && !segment.element) {
			if (s !== segments.length - 1) return null;
			composeChildFrame(frame, 0, refs, r, 0, 0, next, 0);
			return {
				cellId: child,
				frame: next,
				level: s + 1,
				wholeArray: { parentCellId: cellId, parentFrame: frame, refIndex: r },
			};
		}
		let ox = 0;
		let oy = 0;
		if (segment.element) {
			const [col, row] = segment.element;
			const cols = isArray ? (refs.cols[r] as number) : 1;
			const rows = isArray ? (refs.rows[r] as number) : 1;
			if (col < 0 || row < 0 || col >= cols || row >= rows) return null;
			ox = col * (refs.colPitch[2 * r] as number) + row * (refs.rowPitch[2 * r] as number);
			oy = col * (refs.colPitch[2 * r + 1] as number) + row * (refs.rowPitch[2 * r + 1] as number);
		}
		composeChildFrame(frame, 0, refs, r, ox, oy, next, 0);
		cellId = child;
		frame = next;
	}
	return { cellId, frame, level: segments.length };
}

export interface WorldBBox {
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
}

/**
 * Exact-enough world bbox of a cell occurrence. Subtrees with absolute
 * STRANS references are evaluated by descending (their bbox depends on the
 * placement); others use the hierarchical bbox.
 */
export function occurrenceWorldBBox(
	scene: PreparedScene,
	cellId: number,
	frame: Float64Array,
): WorldBBox | null {
	const out = new Float64Array(4);
	if (!scene.tainted[cellId]) {
		const hb = scene.hbbox;
		if (!((hb[4 * cellId] as number) <= (hb[4 * cellId + 2] as number))) return null;
		transformBBox(frame, hb, 4 * cellId, out);
		return {
			minX: out[0] as number,
			minY: out[1] as number,
			maxX: out[2] as number,
			maxY: out[3] as number,
		};
	}
	let result: WorldBBox | null = null;
	const merge = (b: WorldBBox | null) => {
		if (!b) return;
		result = result
			? {
					minX: Math.min(result.minX, b.minX),
					minY: Math.min(result.minY, b.minY),
					maxX: Math.max(result.maxX, b.maxX),
					maxY: Math.max(result.maxY, b.maxY),
				}
			: b;
	};
	const cell = scene.source.cells[cellId] as RenderCell;
	const lb = cell.localBBox;
	if ((lb[0] as number) <= (lb[2] as number)) {
		transformBBox(frame, lb, 0, out);
		merge({
			minX: out[0] as number,
			minY: out[1] as number,
			maxX: out[2] as number,
			maxY: out[3] as number,
		});
	}
	const refs = cell.refs;
	const skips = scene.skipRef[cellId] as Uint8Array;
	for (let r = 0; r < refs.count; r++) {
		if (skips[r]) continue;
		merge(arrayOrReferenceWorldBBox(scene, cellId, frame, r));
	}
	return result;
}

/** World bbox of reference r of `cellId` placed at `frame` (the whole array for an AREF). */
export function arrayOrReferenceWorldBBox(
	scene: PreparedScene,
	cellId: number,
	frame: Float64Array,
	r: number,
): WorldBBox | null {
	const refs = (scene.source.cells[cellId] as RenderCell).refs;
	const child = refs.child[r] as number;
	const next = new Float64Array(FRAME_STRIDE);
	composeChildFrame(frame, 0, refs, r, 0, 0, next, 0);
	const base = occurrenceWorldBBox(scene, child, next);
	if (!base) return null;
	if (refs.kind[r] !== REF_KIND_AREF) return base;
	const a = frame[0] as number;
	const b = frame[1] as number;
	const c = frame[2] as number;
	const d = frame[3] as number;
	const colSteps = (refs.cols[r] as number) - 1;
	const rowSteps = (refs.rows[r] as number) - 1;
	const pcx = (refs.colPitch[2 * r] as number) * colSteps;
	const pcy = (refs.colPitch[2 * r + 1] as number) * colSteps;
	const prx = (refs.rowPitch[2 * r] as number) * rowSteps;
	const pry = (refs.rowPitch[2 * r + 1] as number) * rowSteps;
	const cx = a * pcx + c * pcy;
	const cy = b * pcx + d * pcy;
	const rx = a * prx + c * pry;
	const ry = b * prx + d * pry;
	return {
		minX: base.minX + Math.min(0, cx) + Math.min(0, rx),
		minY: base.minY + Math.min(0, cy) + Math.min(0, ry),
		maxX: base.maxX + Math.max(0, cx) + Math.max(0, rx),
		maxY: base.maxY + Math.max(0, cy) + Math.max(0, ry),
	};
}

export function resolvedOccurrenceBBox(
	scene: PreparedScene,
	occurrence: ResolvedOccurrence,
): WorldBBox | null {
	if (occurrence.wholeArray) {
		const { parentCellId, parentFrame, refIndex } = occurrence.wholeArray;
		return arrayOrReferenceWorldBBox(scene, parentCellId, parentFrame, refIndex);
	}
	return occurrenceWorldBBox(scene, occurrence.cellId, occurrence.frame);
}
