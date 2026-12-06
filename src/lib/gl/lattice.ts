/**
 * AREF visible-range computation for arbitrary (skewed) lattice vectors
 * (DevLog-008-02, contract C3).
 *
 * Everything is in world coordinates. Element (i, j) occupies
 *   elementBox + i * CP + j * RP
 * where CP/RP are the world column/row step vectors and elementBox is the
 * world AABB of element [0, 0]. Element (i, j) touches the axis-aligned view
 * iff i*CP + j*RP lies in the rectangle
 *   R = [view.minX - box.maxX, view.maxX - box.minX] x [view.minY - box.maxY, view.maxY - box.minY].
 * In lattice coordinates (u, v) = M^-1 * P, M = [CP RP], R maps to a
 * parallelogram; each integer row j intersects it in one u-interval.
 */

export interface LatticeQuery {
	cols: number;
	rows: number;
	/** World column step. */
	cpx: number;
	cpy: number;
	/** World row step. */
	rpx: number;
	rpy: number;
	/** World AABB of element [0, 0]. */
	boxMinX: number;
	boxMinY: number;
	boxMaxX: number;
	boxMaxY: number;
	/** World view rectangle. */
	viewMinX: number;
	viewMinY: number;
	viewMaxX: number;
	viewMaxY: number;
}

/** Parallelogram in lattice coordinates, 4 corners as (u, v) pairs. */
export interface LatticeRegion {
	/** False when the lattice vectors are degenerate and no region exists. */
	ok: boolean;
	quad: Float64Array;
	uMin: number;
	uMax: number;
	vMin: number;
	vMax: number;
}

const EPS = 1e-9;

/**
 * Substitute a perpendicular vector for a dimension of count 1 so M is
 * invertible; such a dimension only ever takes index 0.
 */
function effectiveVectors(q: LatticeQuery): [number, number, number, number] {
	let { cpx, cpy, rpx, rpy } = q;
	const det = cpx * rpy - cpy * rpx;
	const cLen = Math.hypot(cpx, cpy);
	const rLen = Math.hypot(rpx, rpy);
	const scaleRef = Math.max(cLen, rLen, 1);
	if (Math.abs(det) > EPS * scaleRef * scaleRef) return [cpx, cpy, rpx, rpy];
	if (q.rows === 1) {
		if (cLen > 0) {
			rpx = -cpy;
			rpy = cpx;
		} else {
			cpx = 1;
			cpy = 0;
			rpx = 0;
			rpy = 1;
		}
		return [cpx, cpy, rpx, rpy];
	}
	if (q.cols === 1) {
		if (rLen > 0) {
			cpx = rpy;
			cpy = -rpx;
		} else {
			cpx = 1;
			cpy = 0;
			rpx = 0;
			rpy = 1;
		}
		return [cpx, cpy, rpx, rpy];
	}
	return [cpx, cpy, rpx, rpy];
}

export function latticeRegion(q: LatticeQuery): LatticeRegion {
	const [cpx, cpy, rpx, rpy] = effectiveVectors(q);
	const det = cpx * rpy - cpy * rpx;
	const quad = new Float64Array(8);
	const scaleRef = Math.max(Math.hypot(cpx, cpy), Math.hypot(rpx, rpy), 1);
	if (!(Math.abs(det) > EPS * scaleRef * scaleRef) || !Number.isFinite(det)) {
		return { ok: false, quad, uMin: 0, uMax: -1, vMin: 0, vMax: -1 };
	}
	const rMinX = q.viewMinX - q.boxMaxX;
	const rMaxX = q.viewMaxX - q.boxMinX;
	const rMinY = q.viewMinY - q.boxMaxY;
	const rMaxY = q.viewMaxY - q.boxMinY;
	// M^-1 = [rpy -rpx; -cpy cpx] / det
	const corners = [rMinX, rMinY, rMaxX, rMinY, rMaxX, rMaxY, rMinX, rMaxY];
	let uMin = Number.POSITIVE_INFINITY;
	let uMax = Number.NEGATIVE_INFINITY;
	let vMin = Number.POSITIVE_INFINITY;
	let vMax = Number.NEGATIVE_INFINITY;
	for (let k = 0; k < 4; k++) {
		const x = corners[2 * k] as number;
		const y = corners[2 * k + 1] as number;
		const u = (rpy * x - rpx * y) / det;
		const v = (-cpy * x + cpx * y) / det;
		quad[2 * k] = u;
		quad[2 * k + 1] = v;
		uMin = Math.min(uMin, u);
		uMax = Math.max(uMax, u);
		vMin = Math.min(vMin, v);
		vMax = Math.max(vMax, v);
	}
	return { ok: true, quad, uMin, uMax, vMin, vMax };
}

function tol(value: number): number {
	return EPS * (1 + Math.abs(value));
}

/** Integer index range [lo, hi] of `axis` coordinate covered by the region, clamped to [0, count). */
export function axisRange(region: LatticeRegion, axis: "u" | "v", count: number): [number, number] {
	if (!region.ok) return [0, -1];
	const min = axis === "u" ? region.uMin : region.vMin;
	const max = axis === "u" ? region.uMax : region.vMax;
	const lo = Math.max(0, Math.ceil(min - tol(min)));
	const hi = Math.min(count - 1, Math.floor(max + tol(max)));
	return [lo, hi];
}

/**
 * Interval of the other coordinate where the line `axis = value` crosses the
 * region, as integer indices clamped to [0, count). Returns [lo, hi] with
 * lo > hi when empty.
 */
export function intervalAt(
	region: LatticeRegion,
	axis: "u" | "v",
	value: number,
	count: number,
): [number, number] {
	if (!region.ok) return [0, -1];
	const quad = region.quad;
	const a = axis === "v" ? 1 : 0; // coordinate fixed by the line
	const b = 1 - a; // coordinate whose interval we return
	let min = Number.POSITIVE_INFINITY;
	let max = Number.NEGATIVE_INFINITY;
	for (let k = 0; k < 4; k++) {
		const k2 = (k + 1) & 3;
		const pa = quad[2 * k + a] as number;
		const pb = quad[2 * k + b] as number;
		const qa = quad[2 * k2 + a] as number;
		const qb = quad[2 * k2 + b] as number;
		const da = qa - pa;
		const lo = Math.min(pa, qa) - tol(pa);
		const hi = Math.max(pa, qa) + tol(qa);
		if (value < lo || value > hi) continue;
		if (Math.abs(da) <= tol(pa)) {
			min = Math.min(min, pb, qb);
			max = Math.max(max, pb, qb);
			continue;
		}
		const t = Math.min(1, Math.max(0, (value - pa) / da));
		const x = pb + t * (qb - pb);
		min = Math.min(min, x);
		max = Math.max(max, x);
	}
	if (min > max) return [0, -1];
	return [Math.max(0, Math.ceil(min - tol(min))), Math.min(count - 1, Math.floor(max + tol(max)))];
}

/** Brute-force reference: every (i, j) whose element AABB touches the view. */
export function bruteForceVisible(q: LatticeQuery): Set<string> {
	const out = new Set<string>();
	for (let j = 0; j < q.rows; j++) {
		for (let i = 0; i < q.cols; i++) {
			const ox = i * q.cpx + j * q.rpx;
			const oy = i * q.cpy + j * q.rpy;
			if (
				q.boxMinX + ox <= q.viewMaxX &&
				q.boxMaxX + ox >= q.viewMinX &&
				q.boxMinY + oy <= q.viewMaxY &&
				q.boxMaxY + oy >= q.viewMinY
			) {
				out.add(`${i},${j}`);
			}
		}
	}
	return out;
}

/** Visible elements via per-row intervals (used by tests; traversal inlines the loop). */
export function visibleElements(q: LatticeQuery): Set<string> | null {
	const region = latticeRegion(q);
	if (!region.ok) return null;
	const out = new Set<string>();
	const [j0, j1] = axisRange(region, "v", q.rows);
	for (let j = j0; j <= j1; j++) {
		const [i0, i1] = intervalAt(region, "v", j, q.cols);
		for (let i = i0; i <= i1; i++) out.add(`${i},${j}`);
	}
	return out;
}
