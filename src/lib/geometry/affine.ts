/**
 * Float64 affine helpers over flat `(a, b, c, d, tx, ty)` arrays with
 * x' = a x + c y + tx and y' = b x + d y + ty (same convention as
 * `layout/AffineTransform.ts`, which uses e/f for tx/ty).
 */
import {
	composeGDSHierarchyTransform,
	type GDSHierarchyTransform,
} from "../layout/AffineTransform";
import {
	REF_FLAG_ABSOLUTE_ANGLE,
	REF_FLAG_ABSOLUTE_MAGNIFICATION,
	REF_FLAG_MIRROR,
	type ReferenceTable,
} from "./types";

export type Affine = Float64Array;

export function identityAffine(): Affine {
	return Float64Array.of(1, 0, 0, 1, 0, 0);
}

/** cos/sin of an angle in degrees, exact for multiples of 90 degrees (integer DBU preservation). */
export function cosSinDegrees(degrees: number): [number, number] {
	const quarter = degrees / 90;
	if (Number.isInteger(quarter)) {
		switch (((quarter % 4) + 4) % 4) {
			case 0:
				return [1, 0];
			case 1:
				return [0, 1];
			case 2:
				return [-1, 0];
			default:
				return [0, -1];
		}
	}
	const radians = (degrees * Math.PI) / 180;
	return [Math.cos(radians), Math.sin(radians)];
}

/**
 * GDS reference transform: reflect across X (if mirrored), rotate, magnify, translate.
 * Matches `fromGDSReferenceTransform`, with exact quarter-turn rotations.
 */
export function writeReferenceAffine(
	out: Float64Array,
	offset: number,
	x: number,
	y: number,
	rotationDegrees: number,
	mirror: boolean,
	magnification: number,
): void {
	const [cos, sin] = cosSinDegrees(rotationDegrees);
	const m = mirror ? -1 : 1;
	out[offset] = magnification * cos;
	out[offset + 1] = magnification * sin;
	out[offset + 2] = -magnification * sin * m;
	out[offset + 3] = magnification * cos * m;
	out[offset + 4] = x;
	out[offset + 5] = y;
}

/** out = outer * inner (apply inner first). `out` may alias neither input. */
export function composeAffineInto(
	out: Affine,
	outer: ArrayLike<number>,
	inner: ArrayLike<number>,
	innerOffset = 0,
): Affine {
	const oa = outer[0] as number;
	const ob = outer[1] as number;
	const oc = outer[2] as number;
	const od = outer[3] as number;
	const oe = outer[4] as number;
	const of = outer[5] as number;
	const ia = inner[innerOffset] as number;
	const ib = inner[innerOffset + 1] as number;
	const ic = inner[innerOffset + 2] as number;
	const id = inner[innerOffset + 3] as number;
	const ie = inner[innerOffset + 4] as number;
	const iff = inner[innerOffset + 5] as number;
	out[0] = oa * ia + oc * ib;
	out[1] = ob * ia + od * ib;
	out[2] = oa * ic + oc * id;
	out[3] = ob * ic + od * id;
	out[4] = oa * ie + oc * iff + oe;
	out[5] = ob * ie + od * iff + of;
	return out;
}

/**
 * World affine of reference `index` under the parent world affine, honoring
 * STRANS absolute magnification/angle: an absolute value replaces the
 * inherited one instead of composing with it. Translation (and AREF lattice)
 * always transform with the parent. Reflection always composes.
 */
export function composeReferenceAffine(
	parentWorld: ArrayLike<number>,
	refs: ReferenceTable,
	index: number,
	out: Affine = new Float64Array(6),
): Affine {
	const flags = refs.flags[index] as number;
	if ((flags & (REF_FLAG_ABSOLUTE_ANGLE | REF_FLAG_ABSOLUTE_MAGNIFICATION)) === 0) {
		return composeAffineInto(out, parentWorld, refs.affine, 6 * index);
	}
	// Canonical semantics: composeGDSHierarchyTransform (layout/AffineTransform.ts). The parent's
	// decomposed state (angle, reflection, magnification) is recovered from its affine; GDS
	// transforms have no shear, so the decomposition is exact up to rounding.
	const a = parentWorld[0] as number;
	const b = parentWorld[1] as number;
	const det = a * (parentWorld[3] as number) - b * (parentWorld[2] as number);
	const parent: GDSHierarchyTransform = {
		affine: {
			a,
			b,
			c: parentWorld[2] as number,
			d: parentWorld[3] as number,
			e: parentWorld[4] as number,
			f: parentWorld[5] as number,
		},
		rotationDegrees: (Math.atan2(b, a) * 180) / Math.PI,
		reflectAcrossX: det < 0,
		magnification: Math.sqrt(Math.abs(det)),
	};
	const world = composeGDSHierarchyTransform(parent, {
		x: refs.affine[6 * index + 4] as number,
		y: refs.affine[6 * index + 5] as number,
		rotationDegrees: refs.rotation[index] as number,
		reflectAcrossX: (flags & REF_FLAG_MIRROR) !== 0,
		magnification: refs.magnification[index] as number,
		absoluteRotation: (flags & REF_FLAG_ABSOLUTE_ANGLE) !== 0,
		absoluteMagnification: (flags & REF_FLAG_ABSOLUTE_MAGNIFICATION) !== 0,
	});
	// Re-emit with exact quarter turns (integer DBU preservation).
	writeReferenceAffine(
		out,
		0,
		world.affine.e,
		world.affine.f,
		world.rotationDegrees,
		world.reflectAcrossX,
		world.magnification,
	);
	return out;
}

/** Bounding box of `bbox` (minX, minY, maxX, maxY) under `affine`, unioned into `out`. Empty input is a no-op. */
export function unionTransformedBBox(
	out: Float64Array,
	affine: ArrayLike<number>,
	bbox: ArrayLike<number>,
	dx = 0,
	dy = 0,
	affineOffset = 0,
): void {
	const minX = bbox[0] as number;
	const minY = bbox[1] as number;
	const maxX = bbox[2] as number;
	const maxY = bbox[3] as number;
	if (!(minX <= maxX && minY <= maxY)) return;
	const a = affine[affineOffset] as number;
	const b = affine[affineOffset + 1] as number;
	const c = affine[affineOffset + 2] as number;
	const d = affine[affineOffset + 3] as number;
	const e = (affine[affineOffset + 4] as number) + dx;
	const f = (affine[affineOffset + 5] as number) + dy;
	// Per-axis interval arithmetic gives the same result as transforming the 4 corners.
	const x1 = a * minX;
	const x2 = a * maxX;
	const x3 = c * minY;
	const x4 = c * maxY;
	const y1 = b * minX;
	const y2 = b * maxX;
	const y3 = d * minY;
	const y4 = d * maxY;
	const tMinX = Math.min(x1, x2) + Math.min(x3, x4) + e;
	const tMaxX = Math.max(x1, x2) + Math.max(x3, x4) + e;
	const tMinY = Math.min(y1, y2) + Math.min(y3, y4) + f;
	const tMaxY = Math.max(y1, y2) + Math.max(y3, y4) + f;
	if (tMinX < (out[0] as number)) out[0] = tMinX;
	if (tMinY < (out[1] as number)) out[1] = tMinY;
	if (tMaxX > (out[2] as number)) out[2] = tMaxX;
	if (tMaxY > (out[3] as number)) out[3] = tMaxY;
}

export function unionBBoxInto(out: Float64Array, bbox: ArrayLike<number>, offset = 0): void {
	const minX = bbox[offset] as number;
	const minY = bbox[offset + 1] as number;
	const maxX = bbox[offset + 2] as number;
	const maxY = bbox[offset + 3] as number;
	if (!(minX <= maxX && minY <= maxY)) return;
	if (minX < (out[0] as number)) out[0] = minX;
	if (minY < (out[1] as number)) out[1] = minY;
	if (maxX > (out[2] as number)) out[2] = maxX;
	if (maxY > (out[3] as number)) out[3] = maxY;
}
