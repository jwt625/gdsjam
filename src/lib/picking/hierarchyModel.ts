/**
 * Lazy hierarchy model over the geometry store (DevLog-008-06).
 *
 * Children are produced on demand from each cell's reference table; nothing
 * enumerates all occurrences. AREFs are one node (`cols x rows`) that expands
 * into element ranges of at most RANGE_FANOUT children. Parents with many
 * references are paged (REF_PAGE_SIZE per page).
 */

import {
	formatSegment,
	occurrenceBBox,
	referenceName,
	resolveInstancePath,
} from "../geometry/instancePath";
import {
	type CellGeometry,
	isEmptyBBox,
	type LayoutGeometry,
	REF_AREF,
	REF_FLAG_MIRROR,
	UNRESOLVED_CELL,
} from "../geometry/types";
import type { SelectionEntry, WorldBox } from "./types";

export const RANGE_FANOUT = 100;
export const REF_PAGE_SIZE = 200;

export type TreeNodeKind = "root" | "ref" | "array" | "range" | "element" | "more";

export interface TreeNode {
	/** Unique row key. */
	key: string;
	kind: TreeNodeKind;
	rootCellName: string;
	/** Occurrence path (ranges and "more" rows: the path of their parent occurrence or array). */
	path: string;
	/** Path level (number of segments). */
	level: number;
	/** Indentation depth in the tree. */
	depth: number;
	/** Segment text: `tx1`, `@3`, `[12,3]`, `[0..99]`. */
	label: string;
	/** Decoded instance name, when the reference has one. */
	name?: string;
	cellId: number;
	cellName: string;
	/** References of the placed cell; for arrays and ranges, the element count. */
	childCount: number;
	expandable: boolean;
	cols?: number;
	rows?: number;
	/** Element index range [start, end) for ranges. */
	range?: [number, number];
	/** Key of the parent node whose paging a "more" row extends. */
	moreFor?: string;
	/** References still hidden behind a "more" row. */
	remaining?: number;
}

export interface Placement {
	/** The reference's own transform in its parent (GDS STRANS). */
	rotation: number;
	mirror: boolean;
	magnification: number;
	/** Composed world transform of the occurrence. */
	worldRotation: number;
	worldMirror: boolean;
	worldMagnification: number;
	/** World position of the cell origin, DBU. */
	originX: number;
	originY: number;
}

export interface OccurrenceInfo {
	path: string;
	level: number;
	rootCellName: string;
	cellId: number;
	cellName: string;
	childCount: number;
	bbox: WorldBox | null;
	/** Absent for the root. */
	placement?: Placement;
	array?: { col?: number; row?: number; cols: number; rows: number };
	instanceName?: string;
	localPolygons: number;
}

function toBox(b: ArrayLike<number>): WorldBox | null {
	if (isEmptyBBox(b)) return null;
	return { minX: b[0] as number, minY: b[1] as number, maxX: b[2] as number, maxY: b[3] as number };
}

function normalizeDegrees(d: number): number {
	let r = d % 360;
	if (r < 0) r += 360;
	if (Math.abs(r - 360) < 1e-9) r = 0;
	return Math.round(r * 1e6) / 1e6;
}

function rangeChunk(size: number): number {
	let chunk = 1;
	while (chunk * RANGE_FANOUT < size) chunk *= RANGE_FANOUT;
	return chunk;
}

export class HierarchyModel {
	readonly geometry: LayoutGeometry;
	readonly rootCellNames: string[];
	private readonly cache = new Map<string, TreeNode[]>();
	private readonly pages = new Map<string, number>();
	private depthMemo: Int32Array | null = null;

	constructor(geometry: LayoutGeometry, rootCellNames: readonly string[]) {
		this.geometry = geometry;
		this.rootCellNames = rootCellNames.filter((n) => geometry.idByName.has(n));
	}

	private cell(id: number): CellGeometry | undefined {
		return this.geometry.cells[id];
	}

	roots(): TreeNode[] {
		return this.rootCellNames.map((name) => {
			const cellId = this.geometry.idByName.get(name) as number;
			const refs = this.cell(cellId)?.references.count ?? 0;
			return {
				key: `${name}|/`,
				kind: "root",
				rootCellName: name,
				path: "/",
				level: 0,
				depth: 0,
				label: name,
				cellId,
				cellName: name,
				childCount: refs,
				expandable: refs > 0,
			};
		});
	}

	/** Children of an expandable node (cached; paged for large reference tables). */
	children(node: TreeNode): TreeNode[] {
		const pages = this.pages.get(node.key) ?? 1;
		const cacheKey = `${node.key}#${pages}`;
		const cached = this.cache.get(cacheKey);
		if (cached) return cached;
		let out: TreeNode[] = [];
		if (node.kind === "array" || node.kind === "range") out = this.rangeChildren(node);
		else if (node.kind === "root" || node.kind === "ref" || node.kind === "element")
			out = this.referenceChildren(node, pages * REF_PAGE_SIZE);
		this.cache.set(cacheKey, out);
		return out;
	}

	/** Show one more page of a paged parent. */
	showMore(parentKey: string): void {
		this.pages.set(parentKey, (this.pages.get(parentKey) ?? 1) + 1);
	}

	/** Make sure reference `refIndex` of `parentKey` is within the shown pages. */
	ensureShown(parentKey: string, refIndex: number): void {
		const needed = Math.floor(refIndex / REF_PAGE_SIZE) + 1;
		if ((this.pages.get(parentKey) ?? 1) < needed) this.pages.set(parentKey, needed);
	}

	private referenceChildren(node: TreeNode, limit: number): TreeNode[] {
		const g = this.geometry;
		const cell = this.cell(node.cellId);
		if (!cell) return [];
		const refs = cell.references;
		const prefix = node.path === "/" ? "" : node.path;
		const out: TreeNode[] = [];
		const shown = Math.min(refs.count, limit);
		for (let i = 0; i < shown; i++) {
			const child = refs.child[i] as number;
			const segment = formatSegment(g, cell, i);
			const path = `${prefix}/${segment}`;
			const resolved = child !== UNRESOLVED_CELL && g.cells[child] !== undefined;
			const isArray = refs.kind[i] === REF_AREF;
			const cols = refs.cols[i] as number;
			const rows = refs.rows[i] as number;
			const childRefs = resolved ? (g.cells[child] as CellGeometry).references.count : 0;
			const entry: TreeNode = {
				key: `${node.rootCellName}|${path}`,
				kind: isArray ? "array" : "ref",
				rootCellName: node.rootCellName,
				path,
				level: node.level + 1,
				depth: node.depth + 1,
				label: segment,
				cellId: resolved ? child : -1,
				cellName: resolved
					? (g.cellNames[child] ?? "")
					: (cell.unresolvedNames.get(i) ?? "(unresolved)"),
				childCount: isArray ? cols * rows : childRefs,
				expandable: resolved && (isArray ? cols * rows > 0 : childRefs > 0),
			};
			const name = referenceName(g, cell, i);
			if (name !== undefined) entry.name = name;
			if (isArray) {
				entry.cols = cols;
				entry.rows = rows;
			}
			out.push(entry);
		}
		if (refs.count > shown) {
			out.push({
				key: `${node.key}#more`,
				kind: "more",
				rootCellName: node.rootCellName,
				path: node.path,
				level: node.level + 1,
				depth: node.depth + 1,
				label: "",
				cellId: node.cellId,
				cellName: node.cellName,
				childCount: 0,
				expandable: false,
				moreFor: node.key,
				remaining: refs.count - shown,
			});
		}
		return out;
	}

	/** Array or range node: ranges of at most RANGE_FANOUT, or elements. */
	private rangeChildren(node: TreeNode): TreeNode[] {
		const cols = node.cols ?? 1;
		const rows = node.rows ?? 1;
		const [start, end] = node.range ?? [0, cols * rows];
		const size = end - start;
		const arrayPath = node.path;
		const childRefs = this.cell(node.cellId)?.references.count ?? 0;
		const out: TreeNode[] = [];
		if (size <= RANGE_FANOUT) {
			for (let k = start; k < end; k++) {
				const col = k % cols;
				const row = Math.floor(k / cols);
				const path = `${arrayPath}[${col},${row}]`;
				out.push({
					key: `${node.rootCellName}|${path}`,
					kind: "element",
					rootCellName: node.rootCellName,
					path,
					level: node.level,
					depth: node.depth + 1,
					label: `[${col},${row}]`,
					cellId: node.cellId,
					cellName: node.cellName,
					childCount: childRefs,
					expandable: childRefs > 0,
				});
			}
			return out;
		}
		const chunk = rangeChunk(size);
		for (let s = start; s < end; s += chunk) {
			const e = Math.min(end, s + chunk);
			out.push({
				key: `${node.rootCellName}|${arrayPath}#${s}-${e}`,
				kind: "range",
				rootCellName: node.rootCellName,
				path: arrayPath,
				level: node.level,
				depth: node.depth + 1,
				label: `${s}..${e - 1}`,
				cellId: node.cellId,
				cellName: node.cellName,
				childCount: e - s,
				expandable: true,
				cols,
				rows,
				range: [s, e],
			});
		}
		return out;
	}

	/**
	 * Keys to expand so that the row of `path` is visible, and that row's key.
	 * Paging is extended as needed. Null when the path does not resolve.
	 */
	revealPlan(rootCellName: string, path: string): { expand: string[]; target: string } | null {
		const g = this.geometry;
		const rootId = g.idByName.get(rootCellName);
		if (rootId === undefined) return null;
		const res = resolveInstancePath(g, rootId, path);
		if (!res.ok) return null;
		const expand: string[] = [];
		let parentKey = `${rootCellName}|/`;
		let prefix = "";
		for (const step of res.value.steps) {
			expand.push(parentKey);
			this.ensureShown(parentKey, step.refIndex);
			const cell = g.cells[step.parentCellId] as CellGeometry;
			const segmentPath = `${prefix}/${formatSegment(g, cell, step.refIndex)}`;
			const refs = cell.references;
			if (
				refs.kind[step.refIndex] === REF_AREF &&
				step.col !== undefined &&
				step.row !== undefined
			) {
				const arrayKey = `${rootCellName}|${segmentPath}`;
				expand.push(arrayKey);
				const cols = refs.cols[step.refIndex] as number;
				const rows = refs.rows[step.refIndex] as number;
				const k = step.row * cols + step.col;
				let start = 0;
				let end = cols * rows;
				while (end - start > RANGE_FANOUT) {
					const chunk = rangeChunk(end - start);
					const s = start + Math.floor((k - start) / chunk) * chunk;
					const e = Math.min(end, s + chunk);
					expand.push(`${rootCellName}|${segmentPath}#${s}-${e}`);
					start = s;
					end = e;
				}
				prefix = `${segmentPath}[${step.col},${step.row}]`;
			} else {
				prefix = segmentPath;
			}
			parentKey = `${rootCellName}|${prefix}`;
		}
		return { expand, target: `${rootCellName}|${res.value.path}` };
	}

	/** Selection entry for an occurrence path (null when it does not resolve). */
	entryFor(rootCellName: string, path: string): SelectionEntry | null {
		const g = this.geometry;
		const rootId = g.idByName.get(rootCellName);
		if (rootId === undefined) return null;
		const res = resolveInstancePath(g, rootId, path);
		if (!res.ok) return null;
		const entry: SelectionEntry = {
			path: res.value.path,
			level: res.value.level,
			rootCellName,
			cellId: res.value.cellId,
			cellName: g.cellNames[res.value.cellId] ?? "",
			kind: "occurrence",
		};
		const box = toBox(occurrenceBBox(g, res.value));
		if (box) entry.worldBBox = box;
		return entry;
	}

	info(rootCellName: string, path: string): OccurrenceInfo | null {
		const g = this.geometry;
		const rootId = g.idByName.get(rootCellName);
		if (rootId === undefined) return null;
		const res = resolveInstancePath(g, rootId, path);
		if (!res.ok) return null;
		const v = res.value;
		const cell = g.cells[v.cellId] as CellGeometry;
		const out: OccurrenceInfo = {
			path: v.path,
			level: v.level,
			rootCellName,
			cellId: v.cellId,
			cellName: g.cellNames[v.cellId] ?? "",
			childCount: cell.references.count,
			bbox: toBox(occurrenceBBox(g, v)),
			localPolygons: cell.polygonCount,
		};
		const last = v.steps[v.steps.length - 1];
		if (last) {
			const parent = g.cells[last.parentCellId] as CellGeometry;
			const refs = parent.references;
			const i = last.refIndex;
			const w = v.worldAffine;
			const a = w[0] as number;
			const b = w[1] as number;
			const det = a * (w[3] as number) - b * (w[2] as number);
			out.placement = {
				rotation: normalizeDegrees(refs.rotation[i] as number),
				mirror: ((refs.flags[i] as number) & REF_FLAG_MIRROR) !== 0,
				magnification: refs.magnification[i] as number,
				worldRotation: normalizeDegrees((Math.atan2(b, a) * 180) / Math.PI),
				worldMirror: det < 0,
				worldMagnification: Math.sqrt(Math.abs(det)),
				originX: w[4] as number,
				originY: w[5] as number,
			};
			if (refs.kind[i] === REF_AREF) {
				out.array = { cols: refs.cols[i] as number, rows: refs.rows[i] as number };
				if (last.col !== undefined && last.row !== undefined) {
					out.array.col = last.col;
					out.array.row = last.row;
				}
			}
			const name = referenceName(g, parent, i);
			if (name !== undefined) out.instanceName = name;
		}
		return out;
	}

	/** Deepest path level below the render-scope roots (arrays count one level). */
	maxDepth(): number {
		const cells = this.geometry.cells;
		if (!this.depthMemo) {
			const memo = new Int32Array(cells.length).fill(-1);
			const visiting = new Uint8Array(cells.length);
			// Iterative post-order DFS (deep hierarchies must not overflow the call stack).
			const depthOf = (start: number): number => {
				const stack: [number, number][] = [[start, 0]];
				visiting[start] = 1;
				while (stack.length > 0) {
					const top = stack[stack.length - 1] as [number, number];
					const [id, next] = top;
					const refs = (cells[id] as CellGeometry).references;
					if (next < refs.count) {
						top[1] = next + 1;
						const child = refs.child[next] as number;
						if (child === UNRESOLVED_CELL || !cells[child] || memo[child] !== -1) continue;
						if (visiting[child]) continue; // cycle: back edge ignored
						visiting[child] = 1;
						stack.push([child, 0]);
						continue;
					}
					let d = 0;
					for (let r = 0; r < refs.count; r++) {
						const child = refs.child[r] as number;
						if (child === UNRESOLVED_CELL || !cells[child]) continue;
						d = Math.max(d, 1 + Math.max(0, memo[child] as number));
					}
					memo[id] = d;
					visiting[id] = 0;
					stack.pop();
				}
				return memo[start] as number;
			};
			for (let id = 0; id < cells.length; id++) if (memo[id] === -1) depthOf(id);
			this.depthMemo = memo;
		}
		let max = 0;
		for (const name of this.rootCellNames) {
			const id = this.geometry.idByName.get(name);
			if (id !== undefined) max = Math.max(max, this.depthMemo[id] as number);
		}
		return max;
	}

	/** World transform of an occurrence (for tests and info). */
	worldAffine(rootCellName: string, path: string): Float64Array | null {
		const rootId = this.geometry.idByName.get(rootCellName);
		if (rootId === undefined) return null;
		const res = resolveInstancePath(this.geometry, rootId, path);
		return res.ok ? res.value.worldAffine : null;
	}
}

/** Database units to micrometers. */
export function dbuToMicrons(geometry: LayoutGeometry, dbu: number): number {
	return dbu * geometry.units.metersPerDBU * 1e6;
}
