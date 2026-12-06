/**
 * RenderSource: the narrow, typed-array view of the C2 geometry store that the
 * WebGL2 renderer consumes (DevLog-008-00 contract C2, DevLog-008-02).
 *
 * World units are integer database units (DBU), Y-up. All ids are dense.
 * The W1 `LayoutGeometry` store maps onto this interface through a trivial
 * adapter; nothing here expands AREFs.
 */

/** Sentinel for an unresolved child cell or a missing name index. */
export const NO_CELL = 0xffffffff;

export const REF_KIND_SREF = 0;
export const REF_KIND_AREF = 1;

/** Reference flag bits (`RenderReferences.flags`), same values as W1's REF_FLAG_*. */
export const REF_FLAG_MIRROR_X = 1;
export const REF_FLAG_ABS_MAGNIFICATION = 2;
export const REF_FLAG_ABS_ROTATION = 4;

export interface RenderUnits {
	/** Physical size of one DBU in meters (GDS UNITS second field). */
	database: number;
	/** Physical size of one user unit in meters. */
	user: number;
}

export interface RenderLayer {
	layer: number;
	datatype: number;
	/** CSS hex color, `#rrggbb`. */
	color: string;
}

/** Geometry of one cell on one layer, in the cell's local frame. */
export interface RenderBatch {
	layerId: number;
	/**
	 * Optional float64 origin of this batch's positions (cell-local DBU),
	 * overriding `RenderCell.origin`. A source may split one layer of a large
	 * cell into several spatial batches, each with its own origin, so float32
	 * positions stay exact (below 2^24 DBU from their origin). Batches sharing
	 * an origin value form one draw chunk.
	 */
	origin?: Float64Array;
	/** xy pairs in DBU relative to `origin` when present, else `RenderCell.origin`. */
	positions: Float32Array;
	/** Vertex-index triples. */
	triangles: Uint32Array;
	/** Outline segments as vertex-index pairs. */
	edges: Uint32Array;
	/**
	 * Polygon i owns vertices [polygonVertexStart[i], polygonVertexStart[i+1]),
	 * stored as one ring in order (closing edge implied). Length = polygonCount + 1.
	 */
	polygonVertexStart: Uint32Array;
	/**
	 * Polygon i owns triangle index entries [polygonTriangleStart[i],
	 * polygonTriangleStart[i+1]) of `triangles` (multiples of 3, same unit as
	 * W1's LayerBatch). Length = polygonCount + 1.
	 */
	polygonTriangleStart: Uint32Array;
	/** Per-polygon bbox, cell-local absolute DBU: minX, minY, maxX, maxY. */
	polygonBBox: Float64Array;
}

/** Structure references of one cell, structure-of-arrays. */
export interface RenderReferences {
	count: number;
	/** Child cell id, or NO_CELL when unresolved. */
	child: Uint32Array;
	/**
	 * 6 per reference: a, b, c, d, tx, ty with x' = a*x + c*y + tx, y' = b*x + d*y + ty.
	 * For an AREF this places element [0, 0].
	 */
	affine: Float64Array;
	/** REF_KIND_SREF or REF_KIND_AREF. */
	kind: Uint8Array;
	/** 1 for SREF. Uint16 accepted so W1's ReferenceTable maps without a copy. */
	cols: Uint16Array | Uint32Array;
	/** 1 for SREF. */
	rows: Uint16Array | Uint32Array;
	/** 2 per reference: per-element column step in parent coordinates (vector / cols). */
	colPitch: Float64Array;
	/** 2 per reference: per-element row step in parent coordinates (vector / rows). */
	rowPitch: Float64Array;
	/** Index into `RenderSource.strings`, or -1 when the record carries no instance name. */
	nameIndex: Int32Array;
	/** 0-based SREF/AREF record index within the parent cell, GDS file order (C1). */
	ordinal: Uint32Array;
	/** REF_FLAG_* bits. */
	flags: Uint8Array;
	/** Rotation in degrees (needed only for absolute-STRANS composition). */
	rotation: Float64Array;
	/** Magnification (needed only for absolute-STRANS composition). */
	magnification: Float64Array;
}

export interface RenderCell {
	/** Local-bbox minimum, float64; batch positions are relative to it. */
	origin: Float64Array;
	/** Local geometry bbox (minX, minY, maxX, maxY); +Inf/-Inf when empty. */
	localBBox: Float64Array;
	/** Local geometry plus all descendants with the cell as root; +Inf/-Inf when empty. */
	hierarchicalBBox: Float64Array;
	/** One batch per layer that has local geometry. */
	batches: RenderBatch[];
	refs: RenderReferences;
}

export interface RenderSource {
	name: string;
	units: RenderUnits;
	layers: RenderLayer[];
	cellNames: string[];
	cells: RenderCell[];
	/** Instance-name string table. */
	strings: string[];
	/** Render-scope candidates: the parser's top cells when given, else cells referenced by no other cell. */
	topCellIds: number[];
}

export function emptyBBox(): Float64Array {
	return new Float64Array([
		Number.POSITIVE_INFINITY,
		Number.POSITIVE_INFINITY,
		Number.NEGATIVE_INFINITY,
		Number.NEGATIVE_INFINITY,
	]);
}

export function isEmptyBBox(b: ArrayLike<number>): boolean {
	return !((b[0] as number) <= (b[2] as number) && (b[1] as number) <= (b[3] as number));
}

export function emptyReferences(): RenderReferences {
	return {
		count: 0,
		child: new Uint32Array(0),
		affine: new Float64Array(0),
		kind: new Uint8Array(0),
		cols: new Uint32Array(0),
		rows: new Uint32Array(0),
		colPitch: new Float64Array(0),
		rowPitch: new Float64Array(0),
		nameIndex: new Int32Array(0),
		ordinal: new Uint32Array(0),
		flags: new Uint8Array(0),
		rotation: new Float64Array(0),
		magnification: new Float64Array(0),
	};
}

export function batchPolygonCount(batch: RenderBatch): number {
	return Math.max(0, batch.polygonVertexStart.length - 1);
}

export function layerKeyOf(layer: RenderLayer): string {
	return `${layer.layer}:${layer.datatype}`;
}

/** Structural validation; returns a list of problems (empty when valid). */
export function validateRenderSource(source: RenderSource): string[] {
	const problems: string[] = [];
	const cellCount = source.cells.length;
	if (source.cellNames.length !== cellCount) problems.push("cellNames length != cells length");
	for (let cellId = 0; cellId < cellCount; cellId++) {
		const cell = source.cells[cellId];
		if (!cell) continue;
		const where = `cell ${source.cellNames[cellId] ?? cellId}`;
		for (const batch of cell.batches) {
			if (batch.layerId < 0 || batch.layerId >= source.layers.length) {
				problems.push(`${where}: layerId ${batch.layerId} out of range`);
			}
			const vertexCount = batch.positions.length / 2;
			if (!Number.isInteger(vertexCount)) problems.push(`${where}: odd positions length`);
			if (batch.triangles.length % 3 !== 0) problems.push(`${where}: triangles not triples`);
			if (batch.edges.length % 2 !== 0) problems.push(`${where}: edges not pairs`);
			for (const index of batch.triangles) {
				if (index >= vertexCount) {
					problems.push(`${where}: triangle index ${index} >= ${vertexCount}`);
					break;
				}
			}
			for (const index of batch.edges) {
				if (index >= vertexCount) {
					problems.push(`${where}: edge index ${index} >= ${vertexCount}`);
					break;
				}
			}
			const polygons = batchPolygonCount(batch);
			if (batch.polygonTriangleStart.length !== polygons + 1) {
				problems.push(`${where}: polygonTriangleStart length mismatch`);
			} else if (polygons > 0 && batch.polygonTriangleStart[polygons] !== batch.triangles.length) {
				problems.push(`${where}: polygonTriangleStart does not end at triangles.length`);
			}
			if (batch.polygonBBox.length !== polygons * 4) {
				problems.push(`${where}: polygonBBox length mismatch`);
			}
			if (batch.polygonVertexStart[polygons] !== vertexCount && polygons > 0) {
				problems.push(`${where}: polygonVertexStart does not end at vertex count`);
			}
			if (batch.origin !== undefined && batch.origin.length !== 2) {
				problems.push(`${where}: batch origin must have 2 entries`);
			}
		}
		const refs = cell.refs;
		const n = refs.count;
		if (
			refs.child.length !== n ||
			refs.affine.length !== 6 * n ||
			refs.kind.length !== n ||
			refs.cols.length !== n ||
			refs.rows.length !== n ||
			refs.colPitch.length !== 2 * n ||
			refs.rowPitch.length !== 2 * n ||
			refs.nameIndex.length !== n ||
			refs.ordinal.length !== n ||
			refs.flags.length !== n ||
			refs.rotation.length !== n ||
			refs.magnification.length !== n
		) {
			problems.push(`${where}: reference SoA length mismatch`);
			continue;
		}
		for (let r = 0; r < n; r++) {
			const child = refs.child[r] as number;
			if (child !== NO_CELL && child >= cellCount) problems.push(`${where}: ref ${r} child oob`);
			if ((refs.cols[r] as number) < 1 || (refs.rows[r] as number) < 1) {
				problems.push(`${where}: ref ${r} has empty lattice`);
			}
			const nameIndex = refs.nameIndex[r] as number;
			if (nameIndex >= source.strings.length) problems.push(`${where}: ref ${r} name oob`);
		}
	}
	return problems;
}
