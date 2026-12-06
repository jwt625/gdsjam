/**
 * Bounded asynchronous hierarchy search (DevLog-008-06).
 *
 * Depth-first over occurrences below the render-scope roots, matching the
 * instance name or the cell name (case-insensitive substring). Arrays count as
 * one occurrence (elements are not enumerated). Work runs in slices so the UI
 * stays responsive; `next(limit)` resumes where the previous call stopped.
 */

import { formatSegment, referenceName } from "../geometry/instancePath";
import {
	type CellGeometry,
	type LayoutGeometry,
	REF_AREF,
	UNRESOLVED_CELL,
} from "../geometry/types";

export interface SearchResult {
	rootCellName: string;
	path: string;
	level: number;
	cellName: string;
	instanceName?: string;
	/** Which field matched. */
	matched: "instance" | "cell";
	isArray: boolean;
}

export interface SearchOptions {
	/** Occurrence visits per slice before yielding to the event loop. */
	sliceVisits?: number;
	/** Total visit cap (the search reports `truncated` when it stops there). */
	maxVisits?: number;
}

export const SEARCH_PAGE = 50;
export const SEARCH_MAX_VISITS = 1_000_000;

interface Frame {
	cellId: number;
	path: string;
	level: number;
	next: number;
}

export class HierarchySearch {
	readonly query: string;
	readonly needle: string;
	readonly geometry: LayoutGeometry;
	private readonly roots: string[];
	private rootIndex = 0;
	private stack: Frame[] = [];
	private cancelled = false;
	visits = 0;
	done = false;
	truncated = false;
	private readonly sliceVisits: number;
	private readonly maxVisits: number;

	constructor(
		geometry: LayoutGeometry,
		rootCellNames: readonly string[],
		query: string,
		options: SearchOptions = {},
	) {
		this.geometry = geometry;
		this.roots = rootCellNames.filter((n) => geometry.idByName.has(n));
		this.query = query;
		this.needle = query.trim().toLowerCase();
		this.sliceVisits = options.sliceVisits ?? 2000;
		this.maxVisits = options.maxVisits ?? SEARCH_MAX_VISITS;
		if (this.needle === "") this.done = true;
	}

	cancel(): void {
		this.cancelled = true;
	}

	get isCancelled(): boolean {
		return this.cancelled;
	}

	/** Up to `limit` further results. Resolves early with fewer when the search ends. */
	async next(limit = SEARCH_PAGE): Promise<SearchResult[]> {
		const out: SearchResult[] = [];
		let slice = 0;
		const g = this.geometry;
		while (!this.done && !this.cancelled && out.length < limit) {
			if (this.stack.length === 0) {
				const root = this.roots[this.rootIndex++];
				if (root === undefined) {
					this.done = true;
					break;
				}
				const rootId = g.idByName.get(root) as number;
				if (root.toLowerCase().includes(this.needle)) {
					out.push({
						rootCellName: root,
						path: "/",
						level: 0,
						cellName: root,
						matched: "cell",
						isArray: false,
					});
				}
				this.stack.push({ cellId: rootId, path: "/", level: 0, next: 0 });
				this.currentRoot = root;
				continue;
			}
			const frame = this.stack[this.stack.length - 1] as Frame;
			const cell = g.cells[frame.cellId] as CellGeometry;
			const refs = cell.references;
			if (frame.next >= refs.count) {
				this.stack.pop();
				continue;
			}
			const i = frame.next++;
			this.visits++;
			slice++;
			const child = refs.child[i] as number;
			const segment = formatSegment(g, cell, i);
			const path = `${frame.path === "/" ? "" : frame.path}/${segment}`;
			const name = referenceName(g, cell, i);
			const resolved = child !== UNRESOLVED_CELL && g.cells[child] !== undefined;
			const cellName = resolved ? (g.cellNames[child] ?? "") : (cell.unresolvedNames.get(i) ?? "");
			const nameHit = name?.toLowerCase().includes(this.needle) === true;
			const cellHit = cellName.toLowerCase().includes(this.needle);
			if (nameHit || cellHit) {
				const result: SearchResult = {
					rootCellName: this.currentRoot,
					path,
					level: frame.level + 1,
					cellName,
					matched: nameHit ? "instance" : "cell",
					isArray: refs.kind[i] === REF_AREF,
				};
				if (name !== undefined) result.instanceName = name;
				out.push(result);
			}
			// Arrays are one node: every element places the same cell, so the subtree is searched
			// once, through element [0,0] (a whole-array segment must end a C1 path).
			if (resolved && !this.onStack(child)) {
				const childPath = refs.kind[i] === REF_AREF ? `${path}[0,0]` : path;
				this.stack.push({ cellId: child, path: childPath, level: frame.level + 1, next: 0 });
			}
			if (this.visits >= this.maxVisits) {
				this.truncated = true;
				this.done = true;
				break;
			}
			if (slice >= this.sliceVisits) {
				slice = 0;
				await new Promise((resolve) => setTimeout(resolve, 0));
			}
		}
		return out;
	}

	private currentRoot = "";

	private onStack(cellId: number): boolean {
		for (const frame of this.stack) if (frame.cellId === cellId) return true;
		return false;
	}
}
