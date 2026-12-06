/**
 * W1 geometry store (C2 `LayoutGeometry`) -> RenderSource (DevLog-008-02).
 *
 * Zero-copy: batches, bboxes, origins and every reference array are shared
 * with the store; only small wrapper objects and the layer color strings are
 * allocated. Bit values and units already agree (REF_FLAG_*, REF_SREF/AREF,
 * UNRESOLVED_CELL = NO_CELL, polygonTriangleStart in index entries,
 * colVector/rowVector = per-element steps).
 */

import { legacyLayerColor } from "../geometry/legacyAdapter";
import type { LayoutGeometry } from "../geometry/types";
import type { RenderCell, RenderSource } from "./renderSource";

const cache = new WeakMap<LayoutGeometry, RenderSource>();

export function renderSourceFromLayoutGeometry(geometry: LayoutGeometry): RenderSource {
	const cached = cache.get(geometry);
	if (cached) return cached;
	const cells: RenderCell[] = geometry.cells.map((cell) => {
		const refs = cell.references;
		return {
			origin: cell.origin,
			localBBox: cell.localBBox,
			hierarchicalBBox: cell.hierarchicalBBox,
			// LayerBatch is a structural superset of RenderBatch.
			batches: cell.batches,
			refs: {
				count: refs.count,
				child: refs.child,
				affine: refs.affine,
				kind: refs.kind,
				cols: refs.cols,
				rows: refs.rows,
				colPitch: refs.colVector,
				rowPitch: refs.rowVector,
				nameIndex: refs.nameIndex,
				ordinal: refs.ordinal,
				flags: refs.flags,
				rotation: refs.rotation,
				magnification: refs.magnification,
			},
		};
	});
	const source: RenderSource = {
		name: geometry.libraryName,
		units: { database: geometry.units.metersPerDBU, user: geometry.units.userUnitMeters },
		layers: geometry.layers.map((layer) => ({
			layer: layer.layer,
			datatype: layer.datatype,
			color: legacyLayerColor(layer.layer, layer.datatype),
		})),
		cellNames: geometry.cellNames,
		cells,
		strings: geometry.strings,
		topCellIds: geometry.topCellIds,
	};
	cache.set(geometry, source);
	return source;
}
