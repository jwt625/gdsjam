/**
 * Small polygon triangulator for the synthetic-scene builder and the legacy
 * GDSDocument adapter (DevLog-008-02). The production path is W1's
 * load-time triangulation; this one only has to be correct for simple
 * (possibly concave, possibly keyholed) GDS boundaries.
 *
 * Convex rings use a fan. Concave rings use ear clipping on a linked list
 * (O(n^2) typical). If no ear is found (self-intersecting input), the
 * remaining ring is fanned and `fallback` is reported.
 */

export interface TriangulationResult {
	/** Vertex indices (relative to the ring) as triples. */
	indices: number[];
	fallback: boolean;
}

function cross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
	return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

/** Signed area * 2 (positive = counter-clockwise). */
export function ringArea2(xy: ArrayLike<number>, start = 0, count = xy.length / 2): number {
	let sum = 0;
	for (let i = 0, j = count - 1; i < count; j = i, i++) {
		const xi = xy[2 * (start + i)] as number;
		const yi = xy[2 * (start + i) + 1] as number;
		const xj = xy[2 * (start + j)] as number;
		const yj = xy[2 * (start + j) + 1] as number;
		sum += xj * yi - xi * yj;
	}
	return sum;
}

export function triangulateRing(xy: ArrayLike<number>): TriangulationResult {
	const n = xy.length / 2;
	const indices: number[] = [];
	if (n < 3) return { indices, fallback: false };
	const area2 = ringArea2(xy);
	if (area2 === 0) return { indices, fallback: false };
	const orient = area2 > 0 ? 1 : -1;
	const X = (i: number) => xy[2 * i] as number;
	const Y = (i: number) => xy[2 * i + 1] as number;

	// Convex fast path: every turn has the ring's orientation (or is collinear).
	let convex = true;
	for (let i = 0; i < n && convex; i++) {
		const p = (i + n - 1) % n;
		const q = (i + 1) % n;
		if (cross(X(p), Y(p), X(i), Y(i), X(q), Y(q)) * orient < 0) convex = false;
	}
	if (convex) {
		for (let i = 1; i + 1 < n; i++) {
			if (cross(X(0), Y(0), X(i), Y(i), X(i + 1), Y(i + 1)) !== 0) indices.push(0, i, i + 1);
		}
		return { indices, fallback: false };
	}

	const prev = new Int32Array(n);
	const next = new Int32Array(n);
	for (let i = 0; i < n; i++) {
		prev[i] = (i + n - 1) % n;
		next[i] = (i + 1) % n;
	}
	let remaining = n;
	let current = 0;
	let sinceLastEar = 0;
	let fallback = false;

	const isConvex = (i: number) => {
		const p = prev[i] as number;
		const q = next[i] as number;
		return cross(X(p), Y(p), X(i), Y(i), X(q), Y(q)) * orient > 0;
	};
	const inTriangle = (
		px: number,
		py: number,
		ax: number,
		ay: number,
		bx: number,
		by: number,
		cx: number,
		cy: number,
	) => {
		const d1 = cross(ax, ay, bx, by, px, py) * orient;
		const d2 = cross(bx, by, cx, cy, px, py) * orient;
		const d3 = cross(cx, cy, ax, ay, px, py) * orient;
		return d1 >= 0 && d2 >= 0 && d3 >= 0;
	};
	const isEar = (i: number) => {
		if (!isConvex(i)) return false;
		const p = prev[i] as number;
		const q = next[i] as number;
		const ax = X(p);
		const ay = Y(p);
		const bx = X(i);
		const by = Y(i);
		const cx = X(q);
		const cy = Y(q);
		let k = next[q] as number;
		while (k !== p) {
			const kx = X(k);
			const ky = Y(k);
			const coincident =
				(kx === ax && ky === ay) || (kx === bx && ky === by) || (kx === cx && ky === cy);
			if (!coincident && !isConvex(k) && inTriangle(kx, ky, ax, ay, bx, by, cx, cy)) return false;
			k = next[k] as number;
		}
		return true;
	};
	const remove = (i: number) => {
		const p = prev[i] as number;
		const q = next[i] as number;
		next[p] = q;
		prev[q] = p;
		remaining--;
	};

	while (remaining > 3) {
		const p = prev[current] as number;
		const q = next[current] as number;
		const turn = cross(X(p), Y(p), X(current), Y(current), X(q), Y(q));
		if (turn === 0) {
			// Collinear or duplicate vertex: drop it without emitting a triangle.
			remove(current);
			current = q;
			sinceLastEar = 0;
			continue;
		}
		if (isEar(current)) {
			indices.push(p, current, q);
			remove(current);
			current = q;
			sinceLastEar = 0;
			continue;
		}
		current = q;
		sinceLastEar++;
		if (sinceLastEar > remaining) {
			// No ear: self-intersecting ring. Fan the rest so nothing is silently dropped.
			fallback = true;
			const start = current;
			let a = next[start] as number;
			let b = next[a] as number;
			while (b !== start) {
				indices.push(start, a, b);
				a = b;
				b = next[b] as number;
			}
			return { indices, fallback };
		}
	}
	const p = prev[current] as number;
	const q = next[current] as number;
	if (cross(X(p), Y(p), X(current), Y(current), X(q), Y(q)) !== 0) indices.push(p, current, q);
	return { indices, fallback };
}
