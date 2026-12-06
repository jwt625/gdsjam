/**
 * Independent brute-force oracle for the WebGL traversal tests. Uses the
 * legacy `layout/AffineTransform.ts` composition (not the gl/ code path) and
 * enumerates every AREF element.
 */

import {
	NO_CELL,
	REF_FLAG_ABS_MAGNIFICATION,
	REF_FLAG_ABS_ROTATION,
	REF_FLAG_MIRROR_X,
	REF_KIND_AREF,
	type RenderSource,
} from "../../src/lib/gl/renderSource";
import {
	type AffineTransform,
	composeAffine,
	fromGDSReferenceTransform,
	IDENTITY_TRANSFORM,
	transformBoundingBox,
} from "../../src/lib/layout/AffineTransform";
import type { BoundingBox } from "../../src/types/gds";

export interface Occurrence {
	cellId: number;
	transform: AffineTransform;
	/** World bbox of the cell's local geometry. */
	localWorldBBox: BoundingBox;
}

export function flattenOccurrences(
	source: RenderSource,
	rootCellId: number,
	limit = 2_000_000,
): Occurrence[] {
	const out: Occurrence[] = [];
	const visit = (cellId: number, transform: AffineTransform, depth: number) => {
		if (depth > 64) throw new Error("depth guard");
		if (out.length > limit) throw new Error("flatten limit");
		const cell = source.cells[cellId];
		if (!cell) return;
		const lb = cell.localBBox;
		if ((lb[0] as number) <= (lb[2] as number)) {
			out.push({
				cellId,
				transform,
				localWorldBBox: transformBoundingBox(transform, {
					minX: lb[0] as number,
					minY: lb[1] as number,
					maxX: lb[2] as number,
					maxY: lb[3] as number,
				}),
			});
		}
		const refs = cell.refs;
		for (let r = 0; r < refs.count; r++) {
			const child = refs.child[r] as number;
			if (child === NO_CELL) continue;
			const flags = refs.flags[r] as number;
			if (flags & (REF_FLAG_ABS_ROTATION | REF_FLAG_ABS_MAGNIFICATION)) {
				throw new Error("oracle does not model absolute STRANS");
			}
			const cols = refs.kind[r] === REF_KIND_AREF ? (refs.cols[r] as number) : 1;
			const rows = refs.kind[r] === REF_KIND_AREF ? (refs.rows[r] as number) : 1;
			for (let j = 0; j < rows; j++) {
				for (let i = 0; i < cols; i++) {
					const x =
						(refs.affine[6 * r + 4] as number) +
						i * (refs.colPitch[2 * r] as number) +
						j * (refs.rowPitch[2 * r] as number);
					const y =
						(refs.affine[6 * r + 5] as number) +
						i * (refs.colPitch[2 * r + 1] as number) +
						j * (refs.rowPitch[2 * r + 1] as number);
					const local = fromGDSReferenceTransform({
						x,
						y,
						rotationDegrees: refs.rotation[r] as number,
						reflectAcrossX: (flags & REF_FLAG_MIRROR_X) !== 0,
						magnification: refs.magnification[r] as number,
					});
					visit(child, composeAffine(transform, local), depth + 1);
				}
			}
		}
	};
	visit(rootCellId, { ...IDENTITY_TRANSFORM }, 0);
	return out;
}

export function bboxContains(outer: BoundingBox, inner: BoundingBox, tolerance = 1e-6): boolean {
	return (
		inner.minX >= outer.minX - tolerance &&
		inner.minY >= outer.minY - tolerance &&
		inner.maxX <= outer.maxX + tolerance &&
		inner.maxY <= outer.maxY + tolerance
	);
}

export function bboxIntersect(a: BoundingBox, b: BoundingBox): BoundingBox | null {
	const minX = Math.max(a.minX, b.minX);
	const minY = Math.max(a.minY, b.minY);
	const maxX = Math.min(a.maxX, b.maxX);
	const maxY = Math.min(a.maxY, b.maxY);
	return minX <= maxX && minY <= maxY ? { minX, minY, maxX, maxY } : null;
}

/** True when `target` is covered by the union of `boxes` (exact grid sweep). */
export function coveredByUnion(
	target: BoundingBox,
	boxes: readonly BoundingBox[],
	tolerance = 1e-6,
): boolean {
	const relevant = boxes.filter(
		(box) =>
			box.minX <= target.maxX + tolerance &&
			box.maxX >= target.minX - tolerance &&
			box.minY <= target.maxY + tolerance &&
			box.maxY >= target.minY - tolerance,
	);
	if (relevant.length === 0) return false;
	const xs = new Set<number>([target.minX, target.maxX]);
	const ys = new Set<number>([target.minY, target.maxY]);
	for (const box of relevant) {
		if (box.minX > target.minX && box.minX < target.maxX) xs.add(box.minX);
		if (box.maxX > target.minX && box.maxX < target.maxX) xs.add(box.maxX);
		if (box.minY > target.minY && box.minY < target.maxY) ys.add(box.minY);
		if (box.maxY > target.minY && box.maxY < target.maxY) ys.add(box.maxY);
	}
	const sx = [...xs].sort((a, b) => a - b);
	const sy = [...ys].sort((a, b) => a - b);
	const midpoints = (values: number[]) =>
		values.length === 1
			? [values[0] as number]
			: values.slice(1).map((v, i) => ((values[i] as number) + v) / 2);
	for (const x of midpoints(sx)) {
		for (const y of midpoints(sy)) {
			const inside = relevant.some(
				(box) =>
					x >= box.minX - tolerance &&
					x <= box.maxX + tolerance &&
					y >= box.minY - tolerance &&
					y <= box.maxY + tolerance,
			);
			if (!inside) return false;
		}
	}
	return true;
}
