/**
 * Instance paths (DevLog-008 contract C1).
 *
 * `/tx1/mod_te/mmi`: segments from the selected top cell. A segment is the
 * instance name when the reference has one that is unique among its
 * siblings, `name@ordinal` for a duplicated name, `@ordinal` for an unnamed
 * reference. `[col,row]` addresses one AREF element; an AREF segment without
 * it addresses the whole array. Level = number of segments; the top cell
 * itself is `/` (level 0).
 *
 * Instance names are percent-encoded in segments: `%` `/` `[` `]` `@` become
 * `%25` `%2F` `%5B` `%5D` `%40`; no other character is escaped. Parsing
 * decodes exactly these five. An empty name counts as unnamed.
 */
import { composeReferenceAffine, identityAffine } from "./affine";
import { subtreeBBoxInContext, unionLatticeBBox } from "./hierarchy";
import {
	type CellGeometry,
	emptyBBox,
	type LayoutGeometry,
	REF_AREF,
	type ReferenceTable,
	UNRESOLVED_CELL,
} from "./types";

export interface PathStep {
	parentCellId: number;
	refIndex: number;
	/** Set for an AREF element; absent for SREF and for a whole AREF. */
	col?: number;
	row?: number;
}

export interface ResolvedInstancePath {
	/** Canonical path string. */
	path: string;
	level: number;
	topCellId: number;
	/** Cell placed by the last step (the top cell at level 0). */
	cellId: number;
	/** World transform of the occurrence; element [0,0] when `wholeArray`. */
	worldAffine: Float64Array;
	/** World transform of the parent occurrence. */
	parentWorldAffine: Float64Array;
	steps: PathStep[];
	/** The last step is an AREF without an element suffix. */
	wholeArray: boolean;
}

export type ResolveResult =
	| { ok: true; value: ResolvedInstancePath }
	| { ok: false; error: string; segmentIndex: number };

export interface ParsedSegment {
	name?: string;
	ordinal?: number;
	col?: number;
	row?: number;
}

const SEGMENT_PATTERN = /^([^/@[\]]*)(?:@(\d+))?(?:\[(\d+),(\d+)\])?$/;
const ENCODE_PATTERN = /[%/[\]@]/g;
const DECODE_PATTERN = /%(25|2F|5B|5D|40)/gi;
const ENCODE_TABLE: Record<string, string> = {
	"%": "%25",
	"/": "%2F",
	"[": "%5B",
	"]": "%5D",
	"@": "%40",
};
const DECODE_TABLE: Record<string, string> = {
	"25": "%",
	"2F": "/",
	"5B": "[",
	"5D": "]",
	"40": "@",
};

/** Percent-encode the five C1 reserved characters of an instance name. */
export function encodeInstanceName(name: string): string {
	return name.replace(ENCODE_PATTERN, (character) => ENCODE_TABLE[character] as string);
}

/** Inverse of encodeInstanceName; other `%` sequences are left as written. */
export function decodeInstanceName(text: string): string {
	return text.replace(
		DECODE_PATTERN,
		(_match, hex: string) => DECODE_TABLE[hex.toUpperCase()] as string,
	);
}

const nameCounts = new WeakMap<ReferenceTable, Map<number, number>>();

function siblingNameCounts(refs: ReferenceTable): Map<number, number> {
	let counts = nameCounts.get(refs);
	if (!counts) {
		counts = new Map();
		for (let i = 0; i < refs.count; i++) {
			const index = refs.nameIndex[i] as number;
			if (index >= 0) counts.set(index, (counts.get(index) ?? 0) + 1);
		}
		nameCounts.set(refs, counts);
	}
	return counts;
}

/** Usable instance name of a reference, or undefined. */
export function referenceName(
	geometry: LayoutGeometry,
	cell: CellGeometry,
	refIndex: number,
): string | undefined {
	const index = cell.references.nameIndex[refIndex] as number;
	if (index < 0) return undefined;
	const name = geometry.strings[index] as string;
	return name === "" ? undefined : name;
}

/** Segment for reference `refIndex` of `cell`, without an array suffix. */
export function formatSegment(
	geometry: LayoutGeometry,
	cell: CellGeometry,
	refIndex: number,
): string {
	const refs = cell.references;
	const ordinal = refs.ordinal[refIndex] as number;
	const name = referenceName(geometry, cell, refIndex);
	if (name === undefined) return `@${ordinal}`;
	const count = siblingNameCounts(refs).get(refs.nameIndex[refIndex] as number) ?? 0;
	const encoded = encodeInstanceName(name);
	return count === 1 ? encoded : `${encoded}@${ordinal}`;
}

export function formatInstancePath(geometry: LayoutGeometry, steps: readonly PathStep[]): string {
	if (steps.length === 0) return "/";
	let path = "";
	for (const step of steps) {
		const cell = geometry.cells[step.parentCellId] as CellGeometry;
		path += `/${formatSegment(geometry, cell, step.refIndex)}`;
		if (step.col !== undefined && step.row !== undefined) path += `[${step.col},${step.row}]`;
	}
	return path;
}

export function parseInstancePath(path: string): ParsedSegment[] | null {
	// No trimming: spaces are legal, unescaped name characters.
	const trimmed = path;
	if (trimmed === "" || trimmed === "/") return [];
	if (!trimmed.startsWith("/")) return null;
	const segments: ParsedSegment[] = [];
	for (const text of trimmed.slice(1).split("/")) {
		const match = SEGMENT_PATTERN.exec(text);
		if (!match || text === "") return null;
		const [, name, ordinal, col, row] = match;
		const segment: ParsedSegment = {};
		if (name) segment.name = decodeInstanceName(name);
		if (ordinal !== undefined) segment.ordinal = Number(ordinal);
		if (col !== undefined && row !== undefined) {
			segment.col = Number(col);
			segment.row = Number(row);
		}
		if (segment.name === undefined && segment.ordinal === undefined) return null;
		segments.push(segment);
	}
	return segments;
}

function findReference(
	geometry: LayoutGeometry,
	cell: CellGeometry,
	segment: ParsedSegment,
): number | string {
	const refs = cell.references;
	if (segment.ordinal !== undefined) {
		// Ordinals equal table indices (references are stored in record order).
		const index = segment.ordinal;
		if (index >= refs.count) return `no reference @${index} in ${cell.name}`;
		if (segment.name !== undefined && referenceName(geometry, cell, index) !== segment.name) {
			return `reference @${index} in ${cell.name} is not named "${segment.name}"`;
		}
		return index;
	}
	let found = -1;
	for (let i = 0; i < refs.count; i++) {
		if (referenceName(geometry, cell, i) === segment.name) {
			if (found >= 0)
				return `instance name "${segment.name}" is not unique in ${cell.name}; use ${segment.name}@<ordinal>`;
			found = i;
		}
	}
	return found >= 0 ? found : `no instance named "${segment.name}" in ${cell.name}`;
}

/** World affine of AREF element (col, row) under `parentWorld`; `out` receives the result. */
export function arrayElementAffine(
	parentWorld: ArrayLike<number>,
	refs: ReferenceTable,
	refIndex: number,
	col: number,
	row: number,
	out: Float64Array = new Float64Array(6),
): Float64Array {
	composeReferenceAffine(parentWorld, refs, refIndex, out);
	const dx =
		col * (refs.colVector[2 * refIndex] as number) + row * (refs.rowVector[2 * refIndex] as number);
	const dy =
		col * (refs.colVector[2 * refIndex + 1] as number) +
		row * (refs.rowVector[2 * refIndex + 1] as number);
	out[4] = (out[4] as number) + (parentWorld[0] as number) * dx + (parentWorld[2] as number) * dy;
	out[5] = (out[5] as number) + (parentWorld[1] as number) * dx + (parentWorld[3] as number) * dy;
	return out;
}

export function resolveInstancePath(
	geometry: LayoutGeometry,
	topCellId: number,
	path: string,
): ResolveResult {
	const segments = parseInstancePath(path);
	if (!segments) return { ok: false, error: `malformed path "${path}"`, segmentIndex: -1 };
	if (!geometry.cells[topCellId])
		return { ok: false, error: `unknown top cell id ${topCellId}`, segmentIndex: -1 };
	let cellId = topCellId;
	let world = identityAffine();
	let parentWorld = identityAffine();
	let wholeArray = false;
	const steps: PathStep[] = [];
	for (let s = 0; s < segments.length; s++) {
		const segment = segments[s] as ParsedSegment;
		if (wholeArray) {
			return {
				ok: false,
				error: "a whole-array segment must be the last segment",
				segmentIndex: s - 1,
			};
		}
		const cell = geometry.cells[cellId] as CellGeometry;
		const found = findReference(geometry, cell, segment);
		if (typeof found === "string") return { ok: false, error: found, segmentIndex: s };
		const refs = cell.references;
		const child = refs.child[found] as number;
		if (child === UNRESOLVED_CELL) {
			return {
				ok: false,
				error: `reference ${formatSegment(geometry, cell, found)} in ${cell.name} is unresolved`,
				segmentIndex: s,
			};
		}
		const step: PathStep = { parentCellId: cellId, refIndex: found };
		parentWorld = world;
		if (refs.kind[found] === REF_AREF) {
			if (segment.col !== undefined && segment.row !== undefined) {
				if (
					segment.col >= (refs.cols[found] as number) ||
					segment.row >= (refs.rows[found] as number)
				) {
					return {
						ok: false,
						error: `array element [${segment.col},${segment.row}] outside ${refs.cols[found]} x ${refs.rows[found]}`,
						segmentIndex: s,
					};
				}
				step.col = segment.col;
				step.row = segment.row;
				world = arrayElementAffine(parentWorld, refs, found, segment.col, segment.row);
			} else {
				wholeArray = true;
				world = arrayElementAffine(parentWorld, refs, found, 0, 0);
			}
		} else {
			if (segment.col !== undefined) {
				return { ok: false, error: "array suffix on a non-array reference", segmentIndex: s };
			}
			world = composeReferenceAffine(parentWorld, refs, found);
		}
		steps.push(step);
		cellId = child;
	}
	return {
		ok: true,
		value: {
			path: formatInstancePath(geometry, steps),
			level: steps.length,
			topCellId,
			cellId,
			worldAffine: world,
			parentWorldAffine: parentWorld,
			steps,
			wholeArray,
		},
	};
}

/** World bbox of an occurrence (the whole lattice for a whole-array path). Empty = [+Inf, +Inf, -Inf, -Inf]. */
export function occurrenceBBox(
	geometry: LayoutGeometry,
	resolved: ResolvedInstancePath,
): Float64Array {
	if (!resolved.wholeArray)
		return subtreeBBoxInContext(geometry.cells, resolved.cellId, resolved.worldAffine);
	const last = resolved.steps[resolved.steps.length - 1] as PathStep;
	const refs = (geometry.cells[last.parentCellId] as CellGeometry).references;
	const element = subtreeBBoxInContext(geometry.cells, resolved.cellId, resolved.worldAffine);
	const out = emptyBBox();
	unionLatticeBBox(out, element, refs, last.refIndex, resolved.parentWorldAffine);
	return out;
}

export interface ChildEntry {
	refIndex: number;
	/** Segment without array suffix. */
	segment: string;
	/** Full path of the reference (whole array for an AREF). */
	path: string;
	childCellId: number;
	isArray: boolean;
	cols: number;
	rows: number;
	name?: string;
}

/** Lazily enumerate the references of `cellId` (one entry per SREF/AREF, arrays not expanded). */
export function* childrenOf(
	geometry: LayoutGeometry,
	cellId: number,
	parentPath = "/",
): Generator<ChildEntry> {
	const cell = geometry.cells[cellId] as CellGeometry;
	const refs = cell.references;
	const prefix = parentPath === "/" ? "" : parentPath;
	for (let i = 0; i < refs.count; i++) {
		const segment = formatSegment(geometry, cell, i);
		const entry: ChildEntry = {
			refIndex: i,
			segment,
			path: `${prefix}/${segment}`,
			childCellId: refs.child[i] as number,
			isArray: refs.kind[i] === REF_AREF,
			cols: refs.cols[i] as number,
			rows: refs.rows[i] as number,
		};
		const name = referenceName(geometry, cell, i);
		if (name !== undefined) entry.name = name;
		yield entry;
	}
}

/** Lazily enumerate element paths of AREF `refIndex` in `cellId`, row-major. */
export function* arrayElementPaths(
	geometry: LayoutGeometry,
	cellId: number,
	refIndex: number,
	parentPath = "/",
): Generator<{ col: number; row: number; path: string }> {
	const cell = geometry.cells[cellId] as CellGeometry;
	const refs = cell.references;
	const base = `${parentPath === "/" ? "" : parentPath}/${formatSegment(geometry, cell, refIndex)}`;
	const cols = refs.cols[refIndex] as number;
	const rows = refs.rows[refIndex] as number;
	for (let row = 0; row < rows; row++) {
		for (let col = 0; col < cols; col++) yield { col, row, path: `${base}[${col},${row}]` };
	}
}
