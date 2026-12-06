import type { LayoutGeometry } from "./types";

/** Unique ArrayBuffers behind every typed array in the store (a handful; views share buffers). */
export function collectTransferables(geometry: LayoutGeometry): ArrayBuffer[] {
	const buffers = new Set<ArrayBuffer>();
	const add = (view: ArrayBufferView) => {
		if (view.buffer instanceof ArrayBuffer) buffers.add(view.buffer);
	};
	add(geometry.boundingBox);
	for (const cell of geometry.cells) {
		add(cell.origin);
		add(cell.localBBox);
		add(cell.hierarchicalBBox);
		for (const batch of cell.batches) {
			add(batch.positions);
			add(batch.triangles);
			add(batch.edges);
			add(batch.polygonVertexStart);
			add(batch.polygonTriangleStart);
			add(batch.polygonBBox);
			add(batch.polygonOrdinal);
			add(batch.polygonKind);
			add(batch.polygonFlags);
		}
		const refs = cell.references;
		for (const view of [
			refs.child,
			refs.affine,
			refs.kind,
			refs.cols,
			refs.rows,
			refs.colVector,
			refs.rowVector,
			refs.nameIndex,
			refs.ordinal,
			refs.flags,
			refs.rotation,
			refs.magnification,
		]) {
			add(view);
		}
	}
	return [...buffers];
}
