/**
 * Independent flattening oracle for the GL harness no-gap check
 * (DevLog-008-02). Uses the canonical `composeGDSHierarchyTransform`
 * (parser/GDSRenderer semantics) and enumerates every AREF element; shares
 * no traversal code with `src/lib/gl/traversal.ts`.
 */

import {
	NO_CELL,
	REF_FLAG_ABS_MAGNIFICATION,
	REF_FLAG_ABS_ROTATION,
	REF_FLAG_MIRROR_X,
	REF_KIND_AREF,
	type RenderSource,
} from "../lib/gl/renderSource";
import {
	composeGDSHierarchyTransform,
	type GDSHierarchyTransform,
	IDENTITY_TRANSFORM,
	transformBoundingBox,
} from "../lib/layout/AffineTransform";
import type { ReferenceRasterPolygon } from "../lib/testing/referenceRasterizer";
import type { BoundingBox } from "../types/gds";

export interface FlattenResult {
	polygons: ReferenceRasterPolygon[];
	/** Polygons skipped because a transformed vertex was not an integer DBU. */
	nonIntegerSkipped: number;
}

function intersects(a: BoundingBox, b: BoundingBox): boolean {
	return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

export function flattenPolygonsInCrop(
	source: RenderSource,
	rootCellIds: readonly number[],
	crop: BoundingBox,
	visibleLayer: (layerId: number) => boolean = () => true,
	limit = 200_000,
): FlattenResult {
	const polygons: ReferenceRasterPolygon[] = [];
	let nonIntegerSkipped = 0;
	let serial = 0;
	const visit = (cellId: number, h: GDSHierarchyTransform, depth: number) => {
		if (depth > 256) return;
		const cell = source.cells[cellId];
		if (!cell) return;
		const hb = cell.hierarchicalBBox;
		if (!((hb[0] as number) <= (hb[2] as number))) return;
		// Absolute STRANS makes the stored bbox placement-dependent: only prune when absent below.
		const world = transformBoundingBox(h.affine, {
			minX: hb[0] as number,
			minY: hb[1] as number,
			maxX: hb[2] as number,
			maxY: hb[3] as number,
		});
		const hasAbsolute = cell.refs.flags.some(
			(flag) => (flag & (REF_FLAG_ABS_ROTATION | REF_FLAG_ABS_MAGNIFICATION)) !== 0,
		);
		if (!hasAbsolute && !intersects(world, crop)) return;
		const t = h.affine;
		for (const batch of cell.batches) {
			if (!visibleLayer(batch.layerId)) continue;
			const origin = batch.origin ?? cell.origin;
			const ox = origin[0] as number;
			const oy = origin[1] as number;
			const layer = source.layers[batch.layerId] as { layer: number; datatype: number };
			const starts = batch.polygonVertexStart;
			for (let p = 0; p + 1 < starts.length; p++) {
				const vs = starts[p] as number;
				const ve = starts[p + 1] as number;
				if (ve - vs < 3) continue;
				const bb = batch.polygonBBox;
				const pb = transformBoundingBox(t, {
					minX: bb[4 * p] as number,
					minY: bb[4 * p + 1] as number,
					maxX: bb[4 * p + 2] as number,
					maxY: bb[4 * p + 3] as number,
				});
				if (!intersects(pb, crop)) continue;
				const points: { x: number; y: number }[] = [];
				let integral = true;
				for (let v = vs; v < ve; v++) {
					const lx = (batch.positions[2 * v] as number) + ox;
					const ly = (batch.positions[2 * v + 1] as number) + oy;
					const x = t.a * lx + t.c * ly + t.e;
					const y = t.b * lx + t.d * ly + t.f;
					const rx = Math.round(x);
					const ry = Math.round(y);
					if (Math.abs(rx - x) > 1e-6 || Math.abs(ry - y) > 1e-6) integral = false;
					points.push({ x: rx, y: ry });
				}
				if (!integral) {
					nonIntegerSkipped++;
					continue;
				}
				polygons.push({ id: `p${serial++}`, layer: layer.layer, datatype: layer.datatype, points });
				if (polygons.length > limit) throw new Error("oracle polygon limit exceeded");
			}
		}
		const refs = cell.refs;
		for (let r = 0; r < refs.count; r++) {
			const child = refs.child[r] as number;
			if (child === NO_CELL) continue;
			const flags = refs.flags[r] as number;
			const cols = refs.kind[r] === REF_KIND_AREF ? (refs.cols[r] as number) : 1;
			const rows = refs.kind[r] === REF_KIND_AREF ? (refs.rows[r] as number) : 1;
			for (let j = 0; j < rows; j++) {
				for (let i = 0; i < cols; i++) {
					visit(
						child,
						composeGDSHierarchyTransform(h, {
							x:
								(refs.affine[6 * r + 4] as number) +
								i * (refs.colPitch[2 * r] as number) +
								j * (refs.rowPitch[2 * r] as number),
							y:
								(refs.affine[6 * r + 5] as number) +
								i * (refs.colPitch[2 * r + 1] as number) +
								j * (refs.rowPitch[2 * r + 1] as number),
							rotationDegrees: refs.rotation[r] as number,
							reflectAcrossX: (flags & REF_FLAG_MIRROR_X) !== 0,
							magnification: refs.magnification[r] as number,
							absoluteRotation: (flags & REF_FLAG_ABS_ROTATION) !== 0,
							absoluteMagnification: (flags & REF_FLAG_ABS_MAGNIFICATION) !== 0,
						}),
						depth + 1,
					);
				}
			}
		}
	};
	for (const root of rootCellIds) {
		visit(
			root,
			{
				affine: { ...IDENTITY_TRANSFORM },
				rotationDegrees: 0,
				reflectAcrossX: false,
				magnification: 1,
			},
			0,
		);
	}
	return { polygons, nonIntegerSkipped };
}
