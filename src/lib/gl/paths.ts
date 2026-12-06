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
 *   escaped.
 * - Encoding, decoding and parsing are W1's `src/lib/geometry/instancePath.ts`
 *   functions; segment formatting and reference lookup apply W1's rules to a
 *   RenderSource (which may be synthetic), and tests/gl cross-checks the
 *   strings against W1's `formatSegment` on the Infinera store.
 */

import {
	decodeInstanceName,
	encodeInstanceName,
	type ParsedSegment,
	parseInstancePath,
} from "../geometry/instancePath";
import type { PreparedScene } from "./prepareScene";
import { REF_KIND_AREF, type RenderCell, type RenderReferences } from "./renderSource";
import { composeChildFrame, FRAME_STRIDE, transformBBox } from "./traversal";

export { decodeInstanceName, encodeInstanceName };

const segmentCache = new WeakMap<PreparedScene, Map<number, string[]>>();

/** Usable instance name of reference r (W1 `referenceName` rule: empty = unnamed). */
function referenceName(
	scene: PreparedScene,
	refs: RenderReferences,
	r: number,
): string | undefined {
	const index = refs.nameIndex[r] as number;
	if (index < 0) return undefined;
	const name = scene.source.strings[index] as string;
	return name === "" ? undefined : name;
}

/**
 * Segment strings (without array suffix) of every reference of a cell. Same
 * rule as W1's `formatSegment` (duplicates counted by string-table index),
 * cross-checked against it on the Infinera store in tests/gl.
 */
export function cellSegments(scene: PreparedScene, cellId: number): string[] {
	let byCell = segmentCache.get(scene);
	if (!byCell) {
		byCell = new Map();
		segmentCache.set(scene, byCell);
	}
	const cached = byCell.get(cellId);
	if (cached) return cached;
	const refs = (scene.source.cells[cellId] as RenderCell).refs;
	const counts = new Map<number, number>();
	for (let r = 0; r < refs.count; r++) {
		const index = refs.nameIndex[r] as number;
		if (index >= 0) counts.set(index, (counts.get(index) ?? 0) + 1);
	}
	const segments: string[] = [];
	for (let r = 0; r < refs.count; r++) {
		const ordinal = refs.ordinal[r] as number;
		const name = referenceName(scene, refs, r);
		if (name === undefined) {
			segments.push(`@${ordinal}`);
			continue;
		}
		const encoded = encodeInstanceName(name);
		segments.push(
			(counts.get(refs.nameIndex[r] as number) ?? 0) === 1 ? encoded : `${encoded}@${ordinal}`,
		);
	}
	byCell.set(cellId, segments);
	return segments;
}

/** Reference index for a parsed C1 segment (W1 `findReference` semantics); -1 when absent or ambiguous. */
export function referenceIndexForParsed(
	scene: PreparedScene,
	cellId: number,
	segment: ParsedSegment,
): number {
	const refs = (scene.source.cells[cellId] as RenderCell).refs;
	if (segment.ordinal !== undefined) {
		let index = -1;
		if (segment.ordinal < refs.count && refs.ordinal[segment.ordinal] === segment.ordinal) {
			index = segment.ordinal;
		} else {
			for (let r = 0; r < refs.count; r++) if (refs.ordinal[r] === segment.ordinal) index = r;
		}
		if (index < 0) return -1;
		if (segment.name !== undefined && referenceName(scene, refs, index) !== segment.name) return -1;
		return index;
	}
	let found = -1;
	for (let r = 0; r < refs.count; r++) {
		if (referenceName(scene, refs, r) === segment.name) {
			if (found >= 0) return -1;
			found = r;
		}
	}
	return found;
}

/** Parse a C1 path with W1's parser; null when malformed. "" and "/" are the root. */
export function parsePath(path: string): ParsedSegment[] | null {
	return parseInstancePath(path);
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
	if (!segments) return null;
	let cellId = rootCellId;
	let frame = identityFrame();
	for (let s = 0; s < segments.length; s++) {
		const segment = segments[s] as ParsedSegment;
		const r = referenceIndexForParsed(scene, cellId, segment);
		if (r < 0) return null;
		if ((scene.skipRef[cellId] as Uint8Array)[r]) return null;
		const refs: RenderReferences = (scene.source.cells[cellId] as RenderCell).refs;
		const child = refs.child[r] as number;
		const isArray = refs.kind[r] === REF_KIND_AREF;
		const next = new Float64Array(FRAME_STRIDE);
		const element =
			segment.col !== undefined && segment.row !== undefined
				? ([segment.col, segment.row] as [number, number])
				: null;
		if (isArray && !element) {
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
		if (element) {
			const [col, row] = element;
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
