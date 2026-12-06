/**
 * Typed-array layout geometry store (DevLog-008 contract C2).
 *
 * Coordinates are integer GDS database units (DBU) in a Y-up world. Physical
 * size comes from `units.metersPerDBU`. Every typed array below is a view into
 * a small number of document-wide buffers so that a worker can transfer the
 * whole store with a handful of `ArrayBuffer`s.
 */
import type { GDSParserDiagnostics } from "../../types/gds";

export const GEOMETRY_SCHEMA_VERSION = 1;

/** `ReferenceTable.child` value for a reference whose SNAME has no cell. */
export const UNRESOLVED_CELL = 0xffffffff;

/** Instance-name property written by kfactory/gdsfactory (`PROPID.NAME`). */
export const INSTANCE_NAME_PROPATTR = 0;

/** `LayerBatch.polygonKind` values. */
export const SHAPE_BOUNDARY = 0;
export const SHAPE_PATH = 1;
export const SHAPE_BOX = 2;

/** `ReferenceTable.kind` values. */
export const REF_SREF = 0;
export const REF_AREF = 1;

/** `ReferenceTable.flags` bits (GDS STRANS semantics). */
export const REF_FLAG_MIRROR = 1;
export const REF_FLAG_ABSOLUTE_MAGNIFICATION = 2;
export const REF_FLAG_ABSOLUTE_ANGLE = 4;

/** `LayerBatch.polygonFlags` bits. Each flagged polygon is kept and reported. */
export const POLY_FLAG_POLYLINE = 1; // zero-width PATH: outline only, no triangles
export const POLY_FLAG_ZERO_AREA = 2; // collinear or otherwise zero shoelace area
export const POLY_FLAG_AREA_MISMATCH = 4; // triangle area != shoelace area (self-intersecting)
export const POLY_FLAG_DUPLICATE_VERTEX = 8; // consecutive duplicate vertices inside the ring
export const POLY_FLAG_UNCLOSED = 16; // BOUNDARY without the GDS closing vertex

export interface GeometryUnits {
	/** Physical size of one DBU in meters (physical source of truth). */
	metersPerDBU: number;
	/** Size of one DBU expressed in GDS user units. */
	dbuInUserUnits: number;
	/** Physical size of one user unit in meters. */
	userUnitMeters: number;
	/** False when UNITS was missing or invalid and the 1 nm provisional DBU is used. */
	declared: boolean;
}

export interface GeometryLayer {
	layer: number;
	datatype: number;
}

/** One (cell, layer) batch of triangulated shapes. */
export interface LayerBatch {
	layerId: number;
	polygonCount: number;
	vertexCount: number;
	/** 2 floats per vertex: cell-local DBU minus the cell origin. */
	positions: Float32Array;
	/** 3 batch-local vertex indices per triangle. */
	triangles: Uint32Array;
	/** 2 batch-local vertex indices per outline segment; polygon i owns edges [vertexStart[i], vertexStart[i+1]). */
	edges: Uint32Array;
	/** Length polygonCount + 1. Vertex offset of polygon i. */
	polygonVertexStart: Uint32Array;
	/** Length polygonCount + 1. Offset of polygon i in `triangles` (index entries, multiple of 3). */
	polygonTriangleStart: Uint32Array;
	/** 4 per polygon: minX, minY, maxX, maxY in absolute cell-local DBU. */
	polygonBBox: Float64Array;
	/** Index of the shape among the cell's emitted BOUNDARY/PATH/BOX elements (= legacy `cell.polygons` index). */
	polygonOrdinal: Uint32Array;
	/** SHAPE_* per polygon. */
	polygonKind: Uint8Array;
	/** POLY_FLAG_* bits per polygon. */
	polygonFlags: Uint8Array;
}

/** Structure-of-arrays reference table of one cell, in GDS record order. */
export interface ReferenceTable {
	count: number;
	/** Child cell id or UNRESOLVED_CELL. */
	child: Uint32Array;
	/** 6 per reference: a, b, c, d, tx, ty with x' = a x + c y + tx, y' = b x + d y + ty. */
	affine: Float64Array;
	/** REF_SREF or REF_AREF per reference. */
	kind: Uint8Array;
	/** 1 for SREF. */
	cols: Uint16Array;
	/** 1 for SREF. */
	rows: Uint16Array;
	/** 2 per reference: per-element column step in the parent frame (GDS displacement / cols). 0 for SREF. */
	colVector: Float64Array;
	/** 2 per reference: per-element row step in the parent frame (GDS displacement / rows). 0 for SREF. */
	rowVector: Float64Array;
	/** Index into LayoutGeometry.strings, -1 when unnamed. */
	nameIndex: Int32Array;
	/** 0-based index of the SREF/AREF record within its parent cell. */
	ordinal: Uint32Array;
	/** REF_FLAG_* bits. */
	flags: Uint8Array;
	/** ANGLE in degrees, counterclockwise. */
	rotation: Float64Array;
	/** MAG. */
	magnification: Float64Array;
}

export interface GeometryText {
	content: string;
	layerId: number;
	layer: number;
	textType: number;
	x: number;
	y: number;
	rotation: number;
	mirror: boolean;
	magnification: number;
	/** Present only when the TEXT had a STRANS record (legacy shape). */
	absoluteRotation?: boolean;
	absoluteMagnification?: boolean;
	presentation?: number;
	/** Index among the cell's emitted TEXT elements. */
	ordinal: number;
}

export interface CellGeometry {
	id: number;
	name: string;
	/** Float64 origin of `positions`: (localBBox minX, minY), or (0, 0) for cells without local geometry. */
	origin: Float64Array;
	/** Shapes and TEXT origins only. Empty = [+Inf, +Inf, -Inf, -Inf]. */
	localBBox: Float64Array;
	/** Local geometry plus all resolvable descendants, this cell as root. Empty = [+Inf, +Inf, -Inf, -Inf]. */
	hierarchicalBBox: Float64Array;
	/** Batches sorted by ascending layerId. */
	batches: LayerBatch[];
	/** Read-only; cells without references share one empty table. */
	references: ReferenceTable;
	/** Child names of unresolved references, keyed by reference index. Read-only; may be shared between cells. */
	unresolvedNames: Map<number, string>;
	texts: GeometryText[];
	polygonCount: number;
	/** True when this cell or a descendant has an absolute-magnification/angle reference. */
	subtreeHasAbsoluteTransform: boolean;
}

export interface GeometryIssueDetail {
	code:
		| "zero-area-polygon"
		| "self-intersecting-polygon"
		| "duplicate-vertices"
		| "unclosed-boundary"
		| "malformed-aref"
		| "duplicate-cell-name"
		| "unknown-record"
		| "unterminated-cell"
		| "float32-precision";
	cellName?: string;
	ordinal?: number;
	recordIndex?: number;
	message: string;
}

/** Geometry-level issues the legacy parser did not report. Details are capped; counts are exact. */
export interface GeometryIssues {
	counts: Partial<Record<GeometryIssueDetail["code"], number>>;
	details: GeometryIssueDetail[];
	truncated: boolean;
}

export interface GeometryStatistics {
	records: number;
	cells: number;
	polygons: number;
	vertices: number;
	triangles: number;
	edges: number;
	references: number;
	arrayReferences: number;
	/** Sum of cols * rows over AREFs (elements represented, never stored). */
	arrayElements: number;
	texts: number;
	namedReferences: number;
	closingVerticesRemoved: number;
	parseMs: number;
	/** Bytes held by the store's typed-array buffers. */
	typedArrayBytes: number;
}

export interface LayoutGeometry {
	schemaVersion: typeof GEOMETRY_SCHEMA_VERSION;
	libraryName: string;
	units: GeometryUnits;
	layers: GeometryLayer[];
	cellNames: string[];
	idByName: Map<string, number>;
	cells: CellGeometry[];
	/** String table for instance names. */
	strings: string[];
	/** Legacy-compatible top cells: not referenced from any non-context cell, file order. */
	topCellIds: number[];
	/** Union of top-cell hierarchical bboxes. Empty = [+Inf, +Inf, -Inf, -Inf]. */
	boundingBox: Float64Array;
	diagnostics: GDSParserDiagnostics;
	issues: GeometryIssues;
	statistics: GeometryStatistics;
}

export function isEmptyBBox(bbox: ArrayLike<number>): boolean {
	return !(
		(bbox[0] as number) <= (bbox[2] as number) && (bbox[1] as number) <= (bbox[3] as number)
	);
}

export function emptyBBox(): Float64Array {
	return Float64Array.of(
		Number.POSITIVE_INFINITY,
		Number.POSITIVE_INFINITY,
		Number.NEGATIVE_INFINITY,
		Number.NEGATIVE_INFINITY,
	);
}
