/**
 * Small polygon triangulator for the synthetic-scene builder and the legacy
 * GDSDocument adapter (DevLog-008-02). The production path is W1's
 * load-time triangulation; this one only has to be correct for simple
 * (possibly concave, possibly keyholed) GDS boundaries.
 *
 * Convex rings use a fan. Concave rings use ear clipping on a linked list;
 * rings above GRID_MIN_VERTICES bucket their vertices in a uniform grid so
 * the ear test only visits vertices near the candidate triangle (curved
 * photonic waveguides have thousands of vertices; O(n^2) took ~1.2 s on the
 * Infinera PIC). If no ear is found (self-intersecting input), the
 * remaining ring is fanned and `fallback` is reported.
 *
 * A ring whose result is a fallback or does not add up to its area is retried
 * as a keyhole: outer loop plus holes joined by cut edges (`keyhole.ts`).
 */

import { trianglesDoubleArea, triangulateKeyholeRing } from "../geometry/keyhole";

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

const GRID_MIN_VERTICES = 64;

export function triangulateRing(xy: ArrayLike<number>): TriangulationResult {
	const result = earClipRing(xy);
	const n = xy.length / 2;
	if (n < 6) return result;
	const area2 = Math.abs(ringArea2(xy));
	const got = trianglesDoubleArea(xy, result.indices);
	if (!result.fallback && Math.abs(got - area2) <= 1e-7 * area2) return result;
	const keyhole = triangulateKeyholeRing(xy, n);
	if (!keyhole) return result;
	const error = Math.abs(trianglesDoubleArea(xy, keyhole) - area2);
	const exact = error <= 1e-7 * area2;
	if (!exact && error >= Math.abs(got - area2)) return result;
	return { indices: keyhole, fallback: !exact && result.fallback };
}

function earClipRing(xy: ArrayLike<number>): TriangulationResult {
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
	const removed = new Uint8Array(n);
	// Uniform grid over the ring bbox (about one vertex per cell), CSR layout.
	let grid: {
		minX: number;
		minY: number;
		inv: number;
		gw: number;
		gh: number;
		start: Int32Array;
		items: Int32Array;
	} | null = null;
	if (n > GRID_MIN_VERTICES) {
		let minX = Number.POSITIVE_INFINITY;
		let minY = Number.POSITIVE_INFINITY;
		let maxX = Number.NEGATIVE_INFINITY;
		let maxY = Number.NEGATIVE_INFINITY;
		for (let i = 0; i < n; i++) {
			minX = Math.min(minX, X(i));
			minY = Math.min(minY, Y(i));
			maxX = Math.max(maxX, X(i));
			maxY = Math.max(maxY, Y(i));
		}
		const side = Math.max(maxX - minX, maxY - minY) / Math.max(1, Math.ceil(Math.sqrt(n)));
		if (side > 0) {
			const inv = 1 / side;
			const gw = Math.min(4096, Math.floor((maxX - minX) * inv) + 1);
			const gh = Math.min(4096, Math.floor((maxY - minY) * inv) + 1);
			const cellOf = (i: number) =>
				Math.min(gh - 1, Math.floor((Y(i) - minY) * inv)) * gw +
				Math.min(gw - 1, Math.floor((X(i) - minX) * inv));
			const start = new Int32Array(gw * gh + 1);
			for (let i = 0; i < n; i++) {
				const c = cellOf(i);
				start[c + 1] = (start[c + 1] as number) + 1;
			}
			for (let c = 0; c < gw * gh; c++)
				start[c + 1] = (start[c + 1] as number) + (start[c] as number);
			const fill = start.slice(0, gw * gh);
			const items = new Int32Array(n);
			for (let i = 0; i < n; i++) {
				const c = cellOf(i);
				items[fill[c] as number] = i;
				fill[c] = (fill[c] as number) + 1;
			}
			grid = { minX, minY, inv, gw, gh, start, items };
		}
	}
	const blocks = (
		k: number,
		ax: number,
		ay: number,
		bx: number,
		by: number,
		cx: number,
		cy: number,
	): boolean => {
		const kx = X(k);
		const ky = Y(k);
		const coincident =
			(kx === ax && ky === ay) || (kx === bx && ky === by) || (kx === cx && ky === cy);
		return !coincident && !isConvex(k) && inTriangle(kx, ky, ax, ay, bx, by, cx, cy);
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
		if (grid) {
			const g = grid;
			const x0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - g.minX) * g.inv));
			const x1 = Math.min(g.gw - 1, Math.floor((Math.max(ax, bx, cx) - g.minX) * g.inv));
			const y0 = Math.max(0, Math.floor((Math.min(ay, by, cy) - g.minY) * g.inv));
			const y1 = Math.min(g.gh - 1, Math.floor((Math.max(ay, by, cy) - g.minY) * g.inv));
			for (let gy = y0; gy <= y1; gy++) {
				for (let gx = x0; gx <= x1; gx++) {
					const c = gy * g.gw + gx;
					for (let s = g.start[c] as number; s < (g.start[c + 1] as number); s++) {
						const k = g.items[s] as number;
						if (removed[k] || k === p || k === i || k === q) continue;
						if (blocks(k, ax, ay, bx, by, cx, cy)) return false;
					}
				}
			}
			return true;
		}
		let k = next[q] as number;
		while (k !== p) {
			if (blocks(k, ax, ay, bx, by, cx, cy)) return false;
			k = next[k] as number;
		}
		return true;
	};
	const remove = (i: number) => {
		const p = prev[i] as number;
		const q = next[i] as number;
		next[p] = q;
		prev[q] = p;
		removed[i] = 1;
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
