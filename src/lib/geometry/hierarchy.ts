/**
 * Hierarchy passes over a LayoutGeometry: unresolved/cycle diagnostics (legacy
 * order and wording), legacy-compatible top cells, absolute-STRANS-aware
 * hierarchical bounding boxes.
 */
import type { GDSParserDiagnostics } from "../../types/gds";
import { isContextCellName } from "../gds/contextCells";
import {
	composeReferenceAffine,
	identityAffine,
	unionBBoxInto,
	unionTransformedBBox,
} from "./affine";
import {
	type CellGeometry,
	emptyBBox,
	REF_AREF,
	REF_FLAG_ABSOLUTE_ANGLE,
	REF_FLAG_ABSOLUTE_MAGNIFICATION,
	type ReferenceTable,
	UNRESOLVED_CELL,
} from "./types";

export { isContextCellName };

export function addUnresolvedReferenceDiagnostics(
	cells: readonly CellGeometry[],
	diagnostics: GDSParserDiagnostics,
): void {
	for (const cell of cells) {
		for (const [, childName] of [...cell.unresolvedNames].sort((x, y) => x[0] - y[0])) {
			const path = [cell.name, childName];
			diagnostics.unresolvedReferences.count++;
			diagnostics.unresolvedReferences.details.push({
				code: "unresolved-reference",
				cellName: cell.name,
				elementType: "REFERENCE",
				path,
				message: `Unresolved cell reference: ${path.join(" → ")}`,
			});
		}
	}
}

/** Mirrors the legacy depth-first cycle report (one diagnostic per distinct cycle path). */
export function addReferenceCycleDiagnostics(
	cells: readonly CellGeometry[],
	diagnostics: GDSParserDiagnostics,
): void {
	const activePath: number[] = [];
	const active = new Uint8Array(cells.length);
	const done = new Uint8Array(cells.length);
	const reported = new Set<string>();
	const visit = (cellId: number): void => {
		if (active[cellId]) {
			const start = activePath.indexOf(cellId);
			const path = [...activePath.slice(start), cellId].map((id) => cells[id]?.name ?? "");
			const key = path.join("\u0000");
			if (!reported.has(key)) {
				reported.add(key);
				diagnostics.referenceCycles.count++;
				diagnostics.referenceCycles.details.push({
					code: "reference-cycle",
					cellName: cells[cellId]?.name,
					elementType: "REFERENCE",
					path,
					message: `Cell reference cycle: ${path.join(" → ")}`,
				});
			}
			return;
		}
		if (done[cellId]) return;
		active[cellId] = 1;
		activePath.push(cellId);
		const refs = (cells[cellId] as CellGeometry).references;
		for (let i = 0; i < refs.count; i++) {
			const child = refs.child[i] as number;
			if (child !== UNRESOLVED_CELL) visit(child);
		}
		activePath.pop();
		active[cellId] = 0;
		done[cellId] = 1;
	};
	for (let id = 0; id < cells.length; id++) visit(id);
}

/**
 * Cells not referenced by any non-context cell, in cell-id (file) order. Context cells
 * (`$$$CONTEXT_INFO$$$`, library metadata) are never top cells, unless the library has no
 * other unreferenced cell (DevLog-008-01 decision, shared with the legacy parser).
 */
export function findTopCells(cells: readonly CellGeometry[]): number[] {
	const referenced = new Uint8Array(cells.length);
	for (const cell of cells) {
		if (isContextCellName(cell.name)) continue;
		const refs = cell.references;
		for (let i = 0; i < refs.count; i++) {
			const child = refs.child[i] as number;
			if (child !== UNRESOLVED_CELL) referenced[child] = 1;
		}
	}
	const tops: number[] = [];
	for (let id = 0; id < cells.length; id++) if (!referenced[id]) tops.push(id);
	const designTops = tops.filter((id) => !isContextCellName((cells[id] as CellGeometry).name));
	return designTops.length > 0 ? designTops : tops;
}

function hasAbsoluteFlag(refs: ReferenceTable, index: number): boolean {
	return (
		((refs.flags[index] as number) &
			(REF_FLAG_ABSOLUTE_ANGLE | REF_FLAG_ABSOLUTE_MAGNIFICATION)) !==
		0
	);
}

/** Sets `subtreeHasAbsoluteTransform` on every cell (cycle-safe). */
export function markAbsoluteSubtrees(cells: readonly CellGeometry[]): void {
	const state = new Uint8Array(cells.length); // 0 new, 1 active, 2 done
	const visit = (cellId: number): boolean => {
		const cell = cells[cellId] as CellGeometry;
		if (state[cellId] === 2) return cell.subtreeHasAbsoluteTransform;
		if (state[cellId] === 1) return false;
		state[cellId] = 1;
		let result = false;
		const refs = cell.references;
		for (let i = 0; i < refs.count; i++) {
			if (hasAbsoluteFlag(refs, i)) result = true;
			const child = refs.child[i] as number;
			if (child !== UNRESOLVED_CELL && visit(child)) result = true;
		}
		cell.subtreeHasAbsoluteTransform = result;
		state[cellId] = 2;
		return result;
	};
	for (let id = 0; id < cells.length; id++) visit(id);
}

/**
 * Union into `out` the lattice-expanded bbox of an AREF whose element [0,0]
 * bbox (already in the frame of `frameLinear`'s parent) is `elementBBox`.
 * Lattice vectors are in the reference's parent frame and are mapped by the
 * linear part of `frameLinear`.
 */
export function unionLatticeBBox(
	out: Float64Array,
	elementBBox: Float64Array,
	refs: ReferenceTable,
	index: number,
	frameLinear: ArrayLike<number>,
): void {
	if (!((elementBBox[0] as number) <= (elementBBox[2] as number))) return;
	const cols = refs.cols[index] as number;
	const rows = refs.rows[index] as number;
	const cvx = (refs.colVector[2 * index] as number) * (cols - 1);
	const cvy = (refs.colVector[2 * index + 1] as number) * (cols - 1);
	const rvx = (refs.rowVector[2 * index] as number) * (rows - 1);
	const rvy = (refs.rowVector[2 * index + 1] as number) * (rows - 1);
	const a = frameLinear[0] as number;
	const b = frameLinear[1] as number;
	const c = frameLinear[2] as number;
	const d = frameLinear[3] as number;
	const colX = a * cvx + c * cvy;
	const colY = b * cvx + d * cvy;
	const rowX = a * rvx + c * rvy;
	const rowY = b * rvx + d * rvy;
	const minDx = Math.min(0, colX, rowX, colX + rowX);
	const maxDx = Math.max(0, colX, rowX, colX + rowX);
	const minDy = Math.min(0, colY, rowY, colY + rowY);
	const maxDy = Math.max(0, colY, rowY, colY + rowY);
	unionBBoxInto(
		out,
		Float64Array.of(
			(elementBBox[0] as number) + minDx,
			(elementBBox[1] as number) + minDy,
			(elementBBox[2] as number) + maxDx,
			(elementBBox[3] as number) + maxDy,
		),
	);
}

const IDENTITY = identityAffine();

/**
 * World bbox of `cellId`'s subtree under `world`. Exact composition for
 * subtrees with absolute transforms; context-free cached bboxes elsewhere.
 * `active` guards against cycles (a back edge contributes nothing).
 */
export function subtreeBBoxInContext(
	cells: readonly CellGeometry[],
	cellId: number,
	world: ArrayLike<number>,
	out: Float64Array = emptyBBox(),
	active: Set<number> = new Set([cellId]),
	noCache = false,
): Float64Array {
	const cell = cells[cellId] as CellGeometry;
	if (!noCache && !cell.subtreeHasAbsoluteTransform) {
		unionTransformedBBox(out, world, cell.hierarchicalBBox);
		return out;
	}
	unionTransformedBBox(out, world, cell.localBBox);
	const refs = cell.references;
	const childWorld = new Float64Array(6);
	for (let i = 0; i < refs.count; i++) {
		const child = refs.child[i] as number;
		if (child === UNRESOLVED_CELL || active.has(child)) continue;
		composeReferenceAffine(world, refs, i, childWorld);
		active.add(child);
		const element = subtreeBBoxInContext(cells, child, childWorld, emptyBBox(), active, noCache);
		active.delete(child);
		if (refs.kind[i] === REF_AREF) unionLatticeBBox(out, element, refs, i, world);
		else unionBBoxInto(out, element);
	}
	return out;
}

/**
 * Computes `hierarchicalBBox` for every cell with that cell as root. Requires markAbsoluteSubtrees.
 * Memoized child bboxes are only sound for acyclic hierarchies (main-branch parser rule); with
 * cycles every cell is evaluated by a full traversal that stops each branch at a repeated cell.
 */
export function computeHierarchicalBBoxes(cells: readonly CellGeometry[], acyclic = true): void {
	if (!acyclic) {
		for (let id = 0; id < cells.length; id++) {
			const box = subtreeBBoxInContext(cells, id, IDENTITY, emptyBBox(), new Set([id]), true);
			(cells[id] as CellGeometry).hierarchicalBBox.set(box);
		}
		return;
	}
	const state = new Uint8Array(cells.length);
	const scratch = emptyBBox();
	const visit = (cellId: number): void => {
		if (state[cellId] !== 0) return;
		state[cellId] = 1;
		const cell = cells[cellId] as CellGeometry;
		const refs = cell.references;
		for (let i = 0; i < refs.count; i++) {
			const child = refs.child[i] as number;
			if (child !== UNRESOLVED_CELL) visit(child);
		}
		const out = cell.hierarchicalBBox;
		out.set(cell.localBBox);
		if (cell.subtreeHasAbsoluteTransform) {
			out.set(subtreeBBoxInContext(cells, cellId, IDENTITY));
		} else {
			for (let i = 0; i < refs.count; i++) {
				const child = refs.child[i] as number;
				// Children still active (state 1) are cycle back edges and contribute nothing.
				if (child === UNRESOLVED_CELL || state[child] !== 2) continue;
				scratch.fill(Number.POSITIVE_INFINITY, 0, 2);
				scratch.fill(Number.NEGATIVE_INFINITY, 2, 4);
				unionTransformedBBox(
					scratch,
					refs.affine,
					(cells[child] as CellGeometry).hierarchicalBBox,
					0,
					0,
					6 * i,
				);
				if (refs.kind[i] === REF_AREF) unionLatticeBBox(out, scratch, refs, i, IDENTITY);
				else unionBBoxInto(out, scratch);
			}
		}
		state[cellId] = 2;
	};
	for (let id = 0; id < cells.length; id++) visit(id);
}
