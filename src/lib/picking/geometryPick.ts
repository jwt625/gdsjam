/**
 * Occurrence picking by bounding box on the geometry store (DevLog-008-06). An
 * occurrence is hit when its world bounding box contains the point (within a
 * tolerance); every hit has `kind: "occurrence"`. The pick engine uses it to
 * rank the renderer's exact hits (auto level: smallest named occurrence first).
 *
 * AREF elements are found by solving the lattice for the point, so arrays are
 * never enumerated; a solution range larger than MAX_ARRAY_CANDIDATES is
 * reported as one whole-array hit.
 */

import { composeReferenceAffine, identityAffine } from "../geometry/affine";
import { subtreeBBoxInContext, unionLatticeBBox } from "../geometry/hierarchy";
import { arrayElementAffine, formatSegment } from "../geometry/instancePath";
import {
	type CellGeometry,
	emptyBBox,
	isEmptyBBox,
	type LayoutGeometry,
	REF_AREF,
	UNRESOLVED_CELL,
} from "../geometry/types";
import type { PickHit, WorldBox } from "./types";

/** Occurrence visits per pick (keeps hover cheap on very large layouts). */
export const BOX_PICK_VISIT_LIMIT = 50_000;
/** Array element candidates tested per AREF before falling back to a whole-array hit. */
export const MAX_ARRAY_CANDIDATES = 4096;

export interface BoxPickOptions {
	/** Tolerance in DBU. */
	tolerance?: number;
	visitLimit?: number;
}

interface Node {
	hit: PickHit;
	parent: Node | null;
	world: Float64Array;
}

function toBox(b: ArrayLike<number>): WorldBox {
	return {
		minX: b[0] as number,
		minY: b[1] as number,
		maxX: b[2] as number,
		maxY: b[3] as number,
	};
}

function boxArea(b: WorldBox): number {
	return (b.maxX - b.minX) * (b.maxY - b.minY);
}

/**
 * Integer index range [lo, hi] of `k` with `k * v` inside [b0, b1] on one axis,
 * or null when `v` is ~0 and the axis does not constrain (`any`) / excludes everything.
 */
function axisRange(v: number, b0: number, b1: number): [number, number] | "any" | null {
	if (Math.abs(v) < 1e-12) return b0 <= 0 && 0 <= b1 ? "any" : null;
	const t0 = b0 / v;
	const t1 = b1 / v;
	return [Math.ceil(Math.min(t0, t1) - 1e-9), Math.floor(Math.max(t0, t1) + 1e-9)];
}

function intersect(
	a: [number, number] | "any" | null,
	b: [number, number] | "any" | null,
): [number, number] | "any" | null {
	if (a === null || b === null) return null;
	if (a === "any") return b;
	if (b === "any") return a;
	const lo = Math.max(a[0], b[0]);
	const hi = Math.min(a[1], b[1]);
	return lo <= hi ? [lo, hi] : null;
}

/**
 * Candidate (col, row) ranges of lattice elements whose box can contain the point.
 * `bx0..by1` bound the offset `i*cw + j*rw` (world). Returns null when nothing can match.
 */
export function latticeCandidateRange(
	cw: [number, number],
	rw: [number, number],
	cols: number,
	rows: number,
	bx0: number,
	by0: number,
	bx1: number,
	by1: number,
): { i0: number; i1: number; j0: number; j1: number } | null {
	const clamp = (r: [number, number], n: number): [number, number] | null => {
		const lo = Math.max(0, r[0]);
		const hi = Math.min(n - 1, r[1]);
		return lo <= hi ? [lo, hi] : null;
	};
	const full = (n: number): [number, number] => [0, n - 1];
	if (rows === 1 || cols === 1) {
		// One-dimensional lattice: solve along the single vector.
		const v = rows === 1 ? cw : rw;
		const n = rows === 1 ? cols : rows;
		const r = intersect(axisRange(v[0], bx0, bx1), axisRange(v[1], by0, by1));
		if (r === null) return null;
		const k = clamp(r === "any" ? full(n) : r, n);
		if (!k) return null;
		return rows === 1 ? { i0: k[0], i1: k[1], j0: 0, j1: 0 } : { i0: 0, i1: 0, j0: k[0], j1: k[1] };
	}
	const det = cw[0] * rw[1] - rw[0] * cw[1];
	const scale = Math.hypot(cw[0], cw[1]) * Math.hypot(rw[0], rw[1]);
	if (!(Math.abs(det) > 1e-9 * scale) || scale === 0) {
		// Degenerate 2-D lattice (collinear vectors): no reduction; caller caps the enumeration.
		return { i0: 0, i1: cols - 1, j0: 0, j1: rows - 1 };
	}
	let iMin = Number.POSITIVE_INFINITY;
	let iMax = Number.NEGATIVE_INFINITY;
	let jMin = Number.POSITIVE_INFINITY;
	let jMax = Number.NEGATIVE_INFINITY;
	for (const [x, y] of [
		[bx0, by0],
		[bx1, by0],
		[bx0, by1],
		[bx1, by1],
	] as const) {
		const i = (x * rw[1] - rw[0] * y) / det;
		const j = (cw[0] * y - x * cw[1]) / det;
		iMin = Math.min(iMin, i);
		iMax = Math.max(iMax, i);
		jMin = Math.min(jMin, j);
		jMax = Math.max(jMax, j);
	}
	const ci = clamp([Math.ceil(iMin - 1e-9), Math.floor(iMax + 1e-9)], cols);
	const cj = clamp([Math.ceil(jMin - 1e-9), Math.floor(jMax + 1e-9)], rows);
	return ci && cj ? { i0: ci[0], i1: ci[1], j0: cj[0], j1: cj[1] } : null;
}

/**
 * Every leaf-to-root chain of occurrences whose bounding box contains (wx, wy),
 * one chain per deepest containing occurrence, smallest leaf box first
 * (deeper first on ties). Roots are render-scope top cells.
 */
export function pickByBoxes(
	geometry: LayoutGeometry,
	rootCellIds: readonly number[],
	wx: number,
	wy: number,
	options: BoxPickOptions = {},
): PickHit[][] {
	const tol = options.tolerance ?? 0;
	const visitLimit = options.visitLimit ?? BOX_PICK_VISIT_LIMIT;
	const cells = geometry.cells;
	const contains = (b: ArrayLike<number>) =>
		!isEmptyBBox(b) &&
		wx >= (b[0] as number) - tol &&
		wx <= (b[2] as number) + tol &&
		wy >= (b[1] as number) - tol &&
		wy <= (b[3] as number) + tol;
	const leaves: Node[] = [];
	let visits = 0;

	for (const rootId of rootCellIds) {
		const root = cells[rootId];
		if (!root || !contains(root.hierarchicalBBox)) continue;
		const rootCellName = geometry.cellNames[rootId] ?? "";
		const makeHit = (path: string, level: number, cellId: number, box: WorldBox): PickHit => ({
			path,
			level,
			kind: "occurrence",
			cellId,
			cellName: geometry.cellNames[cellId] ?? "",
			rootCellId: rootId,
			rootCellName,
			worldBBox: box,
		});
		const stack: Node[] = [
			{
				hit: makeHit("/", 0, rootId, toBox(root.hierarchicalBBox)),
				parent: null,
				world: identityAffine(),
			},
		];
		while (stack.length > 0) {
			const node = stack.pop() as Node;
			const cell = cells[node.hit.cellId] as CellGeometry;
			const refs = cell.references;
			const prefix = node.hit.path === "/" ? "" : node.hit.path;
			const level = node.hit.level + 1;
			let childHits = 0;
			for (let r = 0; r < refs.count; r++) {
				if (visits >= visitLimit) break;
				visits++;
				const child = refs.child[r] as number;
				if (child === UNRESOLVED_CELL || !cells[child]) continue;
				const segment = formatSegment(geometry, cell, r);
				if (refs.kind[r] !== REF_AREF) {
					const w = composeReferenceAffine(node.world, refs, r, new Float64Array(6));
					const b = subtreeBBoxInContext(cells, child, w);
					if (!contains(b)) continue;
					childHits++;
					stack.push({
						hit: makeHit(`${prefix}/${segment}`, level, child, toBox(b)),
						parent: node,
						world: w,
					});
					continue;
				}
				const e0 = arrayElementAffine(node.world, refs, r, 0, 0);
				const elem = subtreeBBoxInContext(cells, child, e0);
				if (isEmptyBBox(elem)) continue;
				const lattice = emptyBBox();
				unionLatticeBBox(lattice, elem, refs, r, node.world);
				if (!contains(lattice)) continue;
				const cols = refs.cols[r] as number;
				const rows = refs.rows[r] as number;
				const w = node.world;
				const cv = [refs.colVector[2 * r] as number, refs.colVector[2 * r + 1] as number];
				const rv = [refs.rowVector[2 * r] as number, refs.rowVector[2 * r + 1] as number];
				const cw: [number, number] = [
					(w[0] as number) * (cv[0] as number) + (w[2] as number) * (cv[1] as number),
					(w[1] as number) * (cv[0] as number) + (w[3] as number) * (cv[1] as number),
				];
				const rw: [number, number] = [
					(w[0] as number) * (rv[0] as number) + (w[2] as number) * (rv[1] as number),
					(w[1] as number) * (rv[0] as number) + (w[3] as number) * (rv[1] as number),
				];
				// Element (i, j) box = elem + i*cw + j*rw; it contains p iff the offset lies in B.
				const range = latticeCandidateRange(
					cw,
					rw,
					cols,
					rows,
					wx - (elem[2] as number) - tol,
					wy - (elem[3] as number) - tol,
					wx - (elem[0] as number) + tol,
					wy - (elem[1] as number) + tol,
				);
				if (!range) continue;
				const count = (range.i1 - range.i0 + 1) * (range.j1 - range.j0 + 1);
				if (count > MAX_ARRAY_CANDIDATES) {
					childHits++;
					leaves.push({
						hit: makeHit(`${prefix}/${segment}`, level, child, toBox(lattice)),
						parent: node,
						world: e0,
					});
					continue;
				}
				for (let j = range.j0; j <= range.j1; j++) {
					for (let i = range.i0; i <= range.i1; i++) {
						const dx = i * cw[0] + j * rw[0];
						const dy = i * cw[1] + j * rw[1];
						const box = [
							(elem[0] as number) + dx,
							(elem[1] as number) + dy,
							(elem[2] as number) + dx,
							(elem[3] as number) + dy,
						];
						if (!contains(box)) continue;
						childHits++;
						stack.push({
							hit: makeHit(`${prefix}/${segment}[${i},${j}]`, level, child, toBox(box)),
							parent: node,
							world: arrayElementAffine(node.world, refs, r, i, j),
						});
					}
				}
			}
			if (childHits === 0) leaves.push(node);
		}
	}

	leaves.sort(
		(a, b) => boxArea(a.hit.worldBBox) - boxArea(b.hit.worldBBox) || b.hit.level - a.hit.level,
	);
	return leaves.map((leaf) => {
		const chain: PickHit[] = [];
		for (let n: Node | null = leaf; n; n = n.parent) chain.push(n.hit);
		return chain;
	});
}
