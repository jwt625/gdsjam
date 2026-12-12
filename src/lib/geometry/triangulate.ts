import earcut from "earcut";
import { trianglesDoubleArea, triangulateKeyholeRing } from "./keyhole";

/**
 * Twice the signed shoelace area of ring `coords[2*start .. 2*(start+count))`.
 * Positive for counterclockwise rings.
 */
export function ringDoubleArea(coords: ArrayLike<number>, start: number, count: number): number {
	let sum = 0;
	const base = 2 * start;
	let px = coords[base + 2 * (count - 1)] as number;
	let py = coords[base + 2 * (count - 1) + 1] as number;
	for (let i = 0; i < count; i++) {
		const x = coords[base + 2 * i] as number;
		const y = coords[base + 2 * i + 1] as number;
		sum += px * y - x * py;
		px = x;
		py = y;
	}
	return sum;
}

/** True when every turn has the same nonzero orientation (strictly convex, no collinear or repeated vertices). */
function isStrictlyConvex(coords: Float64Array, count: number): boolean {
	let sign = 0;
	for (let i = 0; i < count; i++) {
		const i1 = (i + 1) % count;
		const i2 = (i + 2) % count;
		const ax = (coords[2 * i1] as number) - (coords[2 * i] as number);
		const ay = (coords[2 * i1 + 1] as number) - (coords[2 * i + 1] as number);
		const bx = (coords[2 * i2] as number) - (coords[2 * i1] as number);
		const by = (coords[2 * i2 + 1] as number) - (coords[2 * i1 + 1] as number);
		const cross = ax * by - ay * bx;
		if (cross === 0) return false;
		const s = cross > 0 ? 1 : -1;
		if (sign === 0) sign = s;
		else if (s !== sign) return false;
	}
	// Turning-number check: a star polygon has consistent turns but winds more than once.
	let angle = 0;
	for (let i = 0; i < count; i++) {
		const i1 = (i + 1) % count;
		const i2 = (i + 2) % count;
		const ax = (coords[2 * i1] as number) - (coords[2 * i] as number);
		const ay = (coords[2 * i1 + 1] as number) - (coords[2 * i + 1] as number);
		const bx = (coords[2 * i2] as number) - (coords[2 * i1] as number);
		const by = (coords[2 * i2 + 1] as number) - (coords[2 * i1 + 1] as number);
		angle += Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
	}
	return Math.abs(Math.abs(angle) - 2 * Math.PI) < 1e-6;
}

export interface TriangulationResult {
	/** Ring-local vertex indices, 3 per triangle. */
	indices: ArrayLike<number>;
	/** Twice the absolute shoelace area. */
	doubleArea: number;
	/** Sum of twice the absolute triangle areas. */
	triangleDoubleArea: number;
}

const FAN_CACHE: number[][] = [];

function fanIndices(count: number): number[] {
	let cached = FAN_CACHE[count];
	if (!cached) {
		cached = [];
		for (let i = 1; i < count - 1; i++) cached.push(0, i, i + 1);
		if (count < 64) FAN_CACHE[count] = cached;
	}
	return cached;
}

/**
 * Triangulate one simple ring given as `count` xy pairs in `coords` (Float64,
 * origin-relative). Strictly convex rings use a fan; everything else uses earcut. A ring
 * whose triangles do not add up to its area is retried as a keyhole (`keyhole.ts`).
 */
export function triangulateRing(coords: Float64Array, count: number): TriangulationResult {
	const doubleArea = Math.abs(ringDoubleArea(coords, 0, count));
	if (count < 3) return { indices: [], doubleArea: 0, triangleDoubleArea: 0 };
	let indices: ArrayLike<number> =
		count === 3 || isStrictlyConvex(coords, count)
			? fanIndices(count)
			: earcut(coords.subarray(0, 2 * count));
	let triangleDoubleArea = trianglesDoubleArea(coords, indices);
	// Area mismatch: try the ring as a keyhole (outer loop plus holes joined by cut edges).
	if (Math.abs(triangleDoubleArea - doubleArea) > 1e-7 * doubleArea) {
		const keyhole = triangulateKeyholeRing(coords, count);
		if (keyhole) {
			const area = trianglesDoubleArea(coords, keyhole);
			if (Math.abs(area - doubleArea) < Math.abs(triangleDoubleArea - doubleArea)) {
				indices = keyhole;
				triangleDoubleArea = area;
			}
		}
	}
	return { indices, doubleArea, triangleDoubleArea };
}
