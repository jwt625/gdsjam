/**
 * Float64 affine helpers on flat arrays (DevLog-008-02).
 *
 * Affine layout (6 numbers): a, b, c, d, tx, ty with
 *   x' = a*x + c*y + tx
 *   y' = b*x + d*y + ty
 * which matches `layout/AffineTransform.ts` (e, f = tx, ty).
 */

export type Affine = Float64Array;

export function identityAffine(): Affine {
	return new Float64Array([1, 0, 0, 1, 0, 0]);
}

/** cos/sin with exact values for multiples of 90 degrees. */
export function exactCosSin(degrees: number): [number, number] {
	const normalized = ((degrees % 360) + 360) % 360;
	if (normalized === 0) return [1, 0];
	if (normalized === 90) return [0, 1];
	if (normalized === 180) return [-1, 0];
	if (normalized === 270) return [0, -1];
	const radians = (degrees * Math.PI) / 180;
	return [Math.cos(radians), Math.sin(radians)];
}

/**
 * GDS reference transform: reflect across X (if mirror), rotate, magnify, translate.
 * Same order as `fromGDSReferenceTransform`, with exact quadrant rotations.
 */
export function affineFromGds(
	x: number,
	y: number,
	rotationDegrees: number,
	mirror: boolean,
	magnification: number,
): Affine {
	const [cos, sin] = exactCosSin(rotationDegrees);
	const f = mirror ? -1 : 1;
	const m = magnification;
	return new Float64Array([m * cos, m * sin, -m * sin * f, m * cos * f, x, y]);
}

/** out = outer * inner (apply inner first). `out` may alias neither input. */
export function composeInto(
	outer: ArrayLike<number>,
	oo: number,
	inner: ArrayLike<number>,
	io: number,
	out: Float64Array,
	ro: number,
): void {
	const a = outer[oo] as number;
	const b = outer[oo + 1] as number;
	const c = outer[oo + 2] as number;
	const d = outer[oo + 3] as number;
	const tx = outer[oo + 4] as number;
	const ty = outer[oo + 5] as number;
	const ia = inner[io] as number;
	const ib = inner[io + 1] as number;
	const ic = inner[io + 2] as number;
	const id = inner[io + 3] as number;
	const itx = inner[io + 4] as number;
	const ity = inner[io + 5] as number;
	out[ro] = a * ia + c * ib;
	out[ro + 1] = b * ia + d * ib;
	out[ro + 2] = a * ic + c * id;
	out[ro + 3] = b * ic + d * id;
	out[ro + 4] = a * itx + c * ity + tx;
	out[ro + 5] = b * itx + d * ity + ty;
}

export function compose(outer: Affine, inner: Affine): Affine {
	const out = new Float64Array(6);
	composeInto(outer, 0, inner, 0, out, 0);
	return out;
}

export function invertAffine(m: ArrayLike<number>, mo = 0): Affine | null {
	const a = m[mo] as number;
	const b = m[mo + 1] as number;
	const c = m[mo + 2] as number;
	const d = m[mo + 3] as number;
	const tx = m[mo + 4] as number;
	const ty = m[mo + 5] as number;
	const det = a * d - b * c;
	if (!Number.isFinite(det) || det === 0) return null;
	const ia = d / det;
	const ib = -b / det;
	const ic = -c / det;
	const id = a / det;
	return new Float64Array([ia, ib, ic, id, -(ia * tx + ic * ty), -(ib * tx + id * ty)]);
}

export function applyAffine(
	m: ArrayLike<number>,
	mo: number,
	x: number,
	y: number,
): [number, number] {
	return [
		(m[mo] as number) * x + (m[mo + 2] as number) * y + (m[mo + 4] as number),
		(m[mo + 1] as number) * x + (m[mo + 3] as number) * y + (m[mo + 5] as number),
	];
}

/**
 * World AABB of a bbox under an affine; writes minX, minY, maxX, maxY to out[oo..oo+3].
 * Uses the |L| trick (exact AABB of the transformed rectangle).
 */
export function transformBBoxInto(
	m: ArrayLike<number>,
	mo: number,
	minX: number,
	minY: number,
	maxX: number,
	maxY: number,
	out: Float64Array,
	oo: number,
): void {
	const a = m[mo] as number;
	const b = m[mo + 1] as number;
	const c = m[mo + 2] as number;
	const d = m[mo + 3] as number;
	const cx = (minX + maxX) * 0.5;
	const cy = (minY + maxY) * 0.5;
	const hx = (maxX - minX) * 0.5;
	const hy = (maxY - minY) * 0.5;
	const wx = a * cx + c * cy + (m[mo + 4] as number);
	const wy = b * cx + d * cy + (m[mo + 5] as number);
	const ex = Math.abs(a) * hx + Math.abs(c) * hy;
	const ey = Math.abs(b) * hx + Math.abs(d) * hy;
	out[oo] = wx - ex;
	out[oo + 1] = wy - ey;
	out[oo + 2] = wx + ex;
	out[oo + 3] = wy + ey;
}

export function bboxIntersects(
	a: ArrayLike<number>,
	ao: number,
	b: ArrayLike<number>,
	bo: number,
): boolean {
	return (
		(a[ao] as number) <= (b[bo + 2] as number) &&
		(a[ao + 2] as number) >= (b[bo] as number) &&
		(a[ao + 1] as number) <= (b[bo + 3] as number) &&
		(a[ao + 3] as number) >= (b[bo + 1] as number)
	);
}

/** Uniform scale factor of the linear part (sqrt |det|). */
export function linearScale(m: ArrayLike<number>, mo = 0): number {
	return Math.sqrt(
		Math.abs(
			(m[mo] as number) * (m[mo + 3] as number) - (m[mo + 1] as number) * (m[mo + 2] as number),
		),
	);
}
