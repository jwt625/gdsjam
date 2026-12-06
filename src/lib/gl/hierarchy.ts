/**
 * Hierarchy analysis shared by the source builder and scene preparation
 * (DevLog-008-02): post-order, cycle/unresolved guards, hierarchical bboxes,
 * and absolute-STRANS taint.
 */

import { transformBBoxInto } from "./math";
import {
	isEmptyBBox,
	NO_CELL,
	REF_FLAG_ABS_MAGNIFICATION,
	REF_FLAG_ABS_ROTATION,
	REF_KIND_AREF,
	type RenderCell,
	type RenderReferences,
} from "./renderSource";

export interface HierarchyInfo {
	/** Every cell exactly once, children before parents. */
	postOrder: Int32Array;
	/** Per cell, per reference: 1 = skip (unresolved child or edge closing a cycle). */
	skipRef: Uint8Array[];
	unresolvedRefs: number;
	cycleRefs: number;
	/** 4 per cell, computed with the cell as root (identity parent). */
	hbbox: Float64Array;
	/** 1 when the subtree contains an absolute-rotation/magnification reference. */
	tainted: Uint8Array;
}

/** Parent-frame AABB of reference r (whole lattice) given the child bbox. */
export function referenceBBoxInto(
	refs: RenderReferences,
	r: number,
	childBBox: ArrayLike<number>,
	cbo: number,
	out: Float64Array,
	oo: number,
): void {
	transformBBoxInto(
		refs.affine,
		6 * r,
		childBBox[cbo] as number,
		childBBox[cbo + 1] as number,
		childBBox[cbo + 2] as number,
		childBBox[cbo + 3] as number,
		out,
		oo,
	);
	if (refs.kind[r] !== REF_KIND_AREF) return;
	const colSteps = (refs.cols[r] as number) - 1;
	const rowSteps = (refs.rows[r] as number) - 1;
	const cx = (refs.colPitch[2 * r] as number) * colSteps;
	const cy = (refs.colPitch[2 * r + 1] as number) * colSteps;
	const rx = (refs.rowPitch[2 * r] as number) * rowSteps;
	const ry = (refs.rowPitch[2 * r + 1] as number) * rowSteps;
	out[oo] = (out[oo] as number) + Math.min(0, cx) + Math.min(0, rx);
	out[oo + 1] = (out[oo + 1] as number) + Math.min(0, cy) + Math.min(0, ry);
	out[oo + 2] = (out[oo + 2] as number) + Math.max(0, cx) + Math.max(0, rx);
	out[oo + 3] = (out[oo + 3] as number) + Math.max(0, cy) + Math.max(0, ry);
}

export function analyzeHierarchy(cells: readonly RenderCell[]): HierarchyInfo {
	const n = cells.length;
	const state = new Uint8Array(n); // 0 new, 1 active, 2 done
	const postOrder = new Int32Array(n);
	let postCount = 0;
	const skipRef: Uint8Array[] = cells.map((cell) => new Uint8Array(cell.refs.count));
	let unresolvedRefs = 0;
	let cycleRefs = 0;
	const stackCell = new Int32Array(n + 1);
	const stackRef = new Int32Array(n + 1);

	for (let root = 0; root < n; root++) {
		if (state[root] !== 0) continue;
		let sp = 0;
		stackCell[0] = root;
		stackRef[0] = 0;
		state[root] = 1;
		while (sp >= 0) {
			const cellId = stackCell[sp] as number;
			const refs = (cells[cellId] as RenderCell).refs;
			const r = stackRef[sp] as number;
			if (r >= refs.count) {
				state[cellId] = 2;
				postOrder[postCount++] = cellId;
				sp--;
				continue;
			}
			stackRef[sp] = r + 1;
			const child = refs.child[r] as number;
			const skips = skipRef[cellId] as Uint8Array;
			if (child === NO_CELL || child >= n) {
				skips[r] = 1;
				unresolvedRefs++;
				continue;
			}
			const childState = state[child] as number;
			if (childState === 1) {
				skips[r] = 1;
				cycleRefs++;
				continue;
			}
			if (childState === 2) continue;
			state[child] = 1;
			sp++;
			stackCell[sp] = child;
			stackRef[sp] = 0;
		}
	}

	const hbbox = new Float64Array(4 * n);
	const tainted = new Uint8Array(n);
	const tmp = new Float64Array(4);
	for (let k = 0; k < n; k++) {
		const cellId = postOrder[k] as number;
		const cell = cells[cellId] as RenderCell;
		let minX = Number.POSITIVE_INFINITY;
		let minY = Number.POSITIVE_INFINITY;
		let maxX = Number.NEGATIVE_INFINITY;
		let maxY = Number.NEGATIVE_INFINITY;
		if (!isEmptyBBox(cell.localBBox)) {
			minX = cell.localBBox[0] as number;
			minY = cell.localBBox[1] as number;
			maxX = cell.localBBox[2] as number;
			maxY = cell.localBBox[3] as number;
		}
		const refs = cell.refs;
		const skips = skipRef[cellId] as Uint8Array;
		let isTainted = 0;
		for (let r = 0; r < refs.count; r++) {
			if (skips[r]) continue;
			const child = refs.child[r] as number;
			if (
				tainted[child] ||
				((refs.flags[r] as number) & (REF_FLAG_ABS_ROTATION | REF_FLAG_ABS_MAGNIFICATION)) !== 0
			) {
				isTainted = 1;
			}
			const cb = 4 * child;
			if (!((hbbox[cb] as number) <= (hbbox[cb + 2] as number))) continue;
			referenceBBoxInto(refs, r, hbbox, cb, tmp, 0);
			minX = Math.min(minX, tmp[0] as number);
			minY = Math.min(minY, tmp[1] as number);
			maxX = Math.max(maxX, tmp[2] as number);
			maxY = Math.max(maxY, tmp[3] as number);
		}
		tainted[cellId] = isTainted;
		hbbox[4 * cellId] = minX;
		hbbox[4 * cellId + 1] = minY;
		hbbox[4 * cellId + 2] = maxX;
		hbbox[4 * cellId + 3] = maxY;
	}
	return { postOrder, skipRef, unresolvedRefs, cycleRefs, hbbox, tainted };
}
