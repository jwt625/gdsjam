/**
 * Direct GDSII binary reader: ArrayBuffer -> LayoutGeometry (DevLog-008 C2).
 *
 * One pass over the records with a DataView. Coordinates go straight from the
 * XY record into per-cell Float64 scratch buffers; each cell is triangulated
 * once at ENDSTR into document-wide typed arrays. AREFs stay compact.
 *
 * Element semantics and diagnostics mirror `gds/GDSParser.ts` (record-index
 * counting, wording, LAYER/DATATYPE carry-over, degenerate-shape rules) so
 * that `toLegacyDocument` reproduces the legacy document. Deliberate
 * differences are listed in DevLog-008-01.
 */
import type { GDSParserDiagnostics, Point } from "../../types/gds";
import { pathToPolygon } from "../gds/pathToPolygon";
import { decodeGDSUnits } from "../layout/coordinates";
import { writeReferenceAffine } from "./affine";
import {
	growableF32,
	growableF64,
	growableI32,
	growableU8,
	growableU16,
	growableU32,
} from "./growable";
import {
	addReferenceCycleDiagnostics,
	addUnresolvedReferenceDiagnostics,
	computeHierarchicalBBoxes,
	findTopCells,
	isContextCellName,
	markAbsoluteSubtrees,
} from "./hierarchy";
import { triangulateRing } from "./triangulate";
import {
	type CellGeometry,
	emptyBBox,
	GEOMETRY_SCHEMA_VERSION,
	type GeometryIssueDetail,
	type GeometryIssues,
	type GeometryLayer,
	type GeometryText,
	INSTANCE_NAME_PROPATTR,
	type LayerBatch,
	type LayoutGeometry,
	POLY_FLAG_AREA_MISMATCH,
	POLY_FLAG_DUPLICATE_VERTEX,
	POLY_FLAG_POLYLINE,
	POLY_FLAG_UNCLOSED,
	POLY_FLAG_ZERO_AREA,
	REF_AREF,
	REF_FLAG_ABSOLUTE_ANGLE,
	REF_FLAG_ABSOLUTE_MAGNIFICATION,
	REF_FLAG_MIRROR,
	REF_SREF,
	type ReferenceTable,
	SHAPE_BOUNDARY,
	SHAPE_BOX,
	SHAPE_PATH,
	UNRESOLVED_CELL,
} from "./types";

// GDSII record types (high byte of the record tag).
const HEADER = 0x00;
const UNITS = 0x03;
const LIBNAME = 0x02;
const ENDLIB = 0x04;
const BGNSTR = 0x05;
const STRNAME = 0x06;
const ENDSTR = 0x07;
const BOUNDARY = 0x08;
const PATH = 0x09;
const SREF = 0x0a;
const AREF = 0x0b;
const TEXT = 0x0c;
const LAYER = 0x0d;
const DATATYPE = 0x0e;
const WIDTH = 0x0f;
const XY = 0x10;
const ENDEL = 0x11;
const SNAME = 0x12;
const COLROW = 0x13;
const TEXTNODE = 0x14;
const NODE = 0x15;
const TEXTTYPE = 0x16;
const PRESENTATION = 0x17;
const STRING = 0x19;
const STRANS = 0x1a;
const MAG = 0x1b;
const ANGLE = 0x1c;
const PATHTYPE = 0x21;
const PROPATTR = 0x2b;
const PROPVALUE = 0x2c;
const BOX = 0x2d;
const BOXTYPE = 0x2e;
const BGNEXTN = 0x30;
const ENDEXTN = 0x31;

/** Record types the legacy `gdsii` library accepts (plus BGNEXTN/ENDEXTN), all others are reported. */
const KNOWN_RECORD_TYPES = new Set([
	0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f,
	0x10, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0x1f,
	0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x2b, 0x2c, 0x2d, 0x2e, 0x2f,
	0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x3b,
]);

const EL_NONE = 0;
const EL_BOUNDARY = 1;
const EL_PATH = 2;
const EL_BOX = 3;
const EL_TEXT = 4;
const EL_REF = 5;
const EL_UNSUPPORTED = 6;

const MAX_FILE_BYTES = 1024 * 1024 * 1024;
const MAX_ISSUE_DETAILS = 200;
const FLOAT32_EXACT_EXTENT = 2 ** 24;

export type GeometryProgressCallback = (progress: number, message: string) => void;

export interface ReadGeometryOptions {
	onProgress?: GeometryProgressCallback;
	/** Polled during the read; returning true aborts with an `AbortError`. */
	shouldAbort?: () => boolean;
}

/** GDSII Real8 (excess-64 base-16). Same bit loop as the legacy parser for identical results. */
function parseReal8(view: DataView, offset: number): number {
	if (view.getUint32(offset) === 0) return 0;
	const sign = view.getUint8(offset) & 0x80 ? -1 : 1;
	const exponent = (view.getUint8(offset) & 0x7f) - 64;
	let base = 0;
	for (let i = 1; i < 7; i++) {
		const byte = view.getUint8(offset + i);
		for (let bit = 0; bit < 8; bit++) {
			if (byte & (1 << (7 - bit))) base += 2 ** (7 - bit - i * 8);
		}
	}
	return base * sign * 16 ** exponent;
}

function abortError(): Error {
	const error = new Error("GDS parse cancelled");
	error.name = "AbortError";
	return error;
}

function emptyDiagnostics(): GDSParserDiagnostics {
	return {
		unsupportedElements: {},
		unsupported: { count: 0, details: [] },
		malformed: { count: 0, details: [] },
		unresolvedReferences: { count: 0, details: [] },
		referenceCycles: { count: 0, details: [] },
	};
}

interface BatchDescriptor {
	layerId: number;
	polygonStart: number; // global polygon offset
	polygonCount: number;
	prefixStart: number; // global offset into the vertex/triangle prefix arrays
	vertexStart: number; // global vertex offset (positions / 2)
	vertexCount: number;
	triangleStart: number; // global offset into triangles (index entries)
	triangleCount: number; // index entries
	edgeStart: number; // global offset into edges (index entries)
	edgeCount: number;
}

interface PendingCell {
	name: string;
	origin: Float64Array;
	localBBox: Float64Array;
	batches: BatchDescriptor[];
	refStart: number;
	refCount: number;
	texts: GeometryText[];
	polygonCount: number;
}

export function readGDSGeometry(
	input: ArrayBuffer | Uint8Array,
	options: ReadGeometryOptions = {},
): LayoutGeometry {
	const startTime = performance.now();
	const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const length = bytes.byteLength;
	const { onProgress, shouldAbort } = options;

	if (length > MAX_FILE_BYTES) {
		throw new Error(`File too large (${(length / 1024 / 1024).toFixed(0)} MB). Maximum: 1GB.`);
	}
	if (length < 4)
		throw new Error("File too small to be a valid GDSII file (minimum 4 bytes required).");
	const firstLength = view.getUint16(0);
	const firstTag = view.getUint16(2);
	if (firstLength < 4 || firstLength % 2 !== 0 || firstTag >> 8 !== HEADER) {
		const gzip = bytes[0] === 0x1f && bytes[1] === 0x8b;
		throw new Error(
			`Invalid GDSII format: expected a HEADER record, got tag 0x${firstTag.toString(16)} with length ${firstLength}. ` +
				(gzip
					? "Detected format: GZIP compressed file (.gz). Please decompress the file first before loading."
					: "Please ensure you're loading a binary GDSII file (.gds or .gdsii)."),
		);
	}

	const textDecoder = new TextDecoder();
	const diagnostics = emptyDiagnostics();
	const issues: GeometryIssues = { counts: {}, details: [], truncated: false };
	const addIssue = (detail: GeometryIssueDetail): void => {
		issues.counts[detail.code] = (issues.counts[detail.code] ?? 0) + 1;
		if (issues.details.length < MAX_ISSUE_DETAILS) issues.details.push(detail);
		else issues.truncated = true;
	};

	// Document state.
	let libraryName = "Untitled";
	let metersPerDBU = 1e-9;
	let dbuInUserUnits = 1e-3;
	let userUnitMeters = 1e-6;
	let validUnitsSeen = false;
	const layers: GeometryLayer[] = [];
	const layerIdByKey = new Map<number, number>();
	const layerIdOf = (layer: number, datatype: number): number => {
		const key = layer * 65536 + datatype;
		let id = layerIdByKey.get(key);
		if (id === undefined) {
			id = layers.length;
			layers.push({ layer, datatype });
			layerIdByKey.set(key, id);
		}
		return id;
	};
	const strings: string[] = [];
	const stringIndex = new Map<string, number>();
	const intern = (value: string): number => {
		let index = stringIndex.get(value);
		if (index === undefined) {
			index = strings.length;
			strings.push(value);
			stringIndex.set(value, index);
		}
		return index;
	};
	// Child cell names are interned separately and resolved after the pass.
	const childNames: string[] = [];
	const childNameIndex = new Map<string, number>();

	// Document-wide shape buffers.
	const gPositions = growableF32(1 << 16);
	const gTriangles = growableU32(1 << 16);
	const gEdges = growableU32(1 << 16);
	const gVertexPrefix = growableU32(1 << 12);
	const gTrianglePrefix = growableU32(1 << 12);
	const gPolyBBox = growableF64(1 << 12);
	const gPolyOrdinal = growableU32(1 << 10);
	const gPolyKind = growableU8(1 << 10);
	const gPolyFlags = growableU8(1 << 10);

	// Document-wide reference buffers.
	const rChildName = growableU32(1 << 10);
	const rAffine = growableF64(1 << 12);
	const rKind = growableU8(1 << 10);
	const rCols = growableU16(1 << 10);
	const rRows = growableU16(1 << 10);
	const rColVector = growableF64(1 << 11);
	const rRowVector = growableF64(1 << 11);
	const rNameIndex = growableI32(1 << 10);
	const rOrdinal = growableU32(1 << 10);
	const rFlags = growableU8(1 << 10);
	const rRotation = growableF64(1 << 10);
	const rMagnification = growableF64(1 << 10);

	// Per-cell scratch (reused).
	const sCoords = growableF64(1 << 12); // raw xy pairs
	const sShapeLayer = growableU32(256);
	const sShapeKind = growableU8(256);
	const sShapeStart = growableU32(256); // vertex index into sCoords
	const sShapeCount = growableU32(256);
	const sShapeFlags = growableU8(256);
	let ring = new Float64Array(1024);

	const pendingCells: PendingCell[] = [];
	const cellIdByName = new Map<string, number>();

	let totalTriangles = 0;
	let totalVertices = 0;
	let closingVerticesRemoved = 0;
	let namedReferences = 0;
	let arrayElements = 0;
	let arrayReferences = 0;

	// Element state (legacy semantics).
	let inCell = false;
	let cellName = "";
	let cellIsContext = false;
	let cellTexts: GeometryText[] = [];
	let cellRefStart = 0;
	let currentLayer = 0;
	let currentDatatype = 0;
	let element = EL_NONE;
	let elementStart = 0;
	let elementName = "";
	let elLayer: number | undefined;
	let elDatatype: number | undefined;
	let elBoxType: number | undefined;
	let elXYStart = -1; // vertex offset in sCoords for BOUNDARY/BOX/PATH spine
	let elXYCount = 0;
	let elWidth = 0;
	let elPathType = 0;
	let elBgnExtn = 0;
	let elEndExtn = 0;
	let elTextType: number | undefined;
	let elString: string | undefined;
	let elPresentation: number | undefined;
	let elOriginX = 0;
	let elOriginY = 0;
	let elHasOrigin = false;
	let elMirror = false;
	let elAbsMag = false;
	let elAbsAngle = false;
	let elHasStrans = false;
	let elMag = 1;
	let elAngle = 0;
	let elSName = "";
	let elCols = 0;
	let elRows = 0;
	let elAref = false;
	let elXY3: number[] | null = null;
	let elPropAttr = -1;
	let elNameIndex = -1;
	let shapeOrdinal = 0;
	let textOrdinal = 0;

	const cellNameForDiag = (): string | undefined => (inCell && cellName ? cellName : undefined);
	const addMalformed = (
		elementType: string,
		recordIndex: number,
		message: string,
		code: "malformed-element" | "missing-units" | "invalid-units" = "malformed-element",
	): void => {
		diagnostics.malformed.count++;
		diagnostics.malformed.details.push({
			code,
			cellName: cellNameForDiag(),
			elementType,
			recordIndex,
			message,
		});
	};
	const addUnsupported = (elementType: string, recordIndex: number): void => {
		diagnostics.unsupportedElements[elementType] =
			(diagnostics.unsupportedElements[elementType] ?? 0) + 1;
		diagnostics.unsupported.count++;
		diagnostics.unsupported.details.push({
			code: "unsupported-element",
			cellName: cellNameForDiag(),
			elementType,
			recordIndex,
			message: `Unsupported ${elementType} element was not represented`,
		});
	};

	const beginElement = (kind: number, recordIndex: number): void => {
		element = kind;
		elementStart = recordIndex;
		elLayer = undefined;
		elDatatype = undefined;
		elBoxType = undefined;
		elXYStart = -1;
		elXYCount = 0;
		elWidth = 0;
		elPathType = 0;
		elBgnExtn = 0;
		elEndExtn = 0;
		elTextType = undefined;
		elString = undefined;
		elPresentation = undefined;
		elHasOrigin = false;
		elMirror = false;
		elAbsMag = false;
		elAbsAngle = false;
		elHasStrans = false;
		elMag = 1;
		elAngle = 0;
		elSName = "";
		elCols = 0;
		elRows = 0;
		elXY3 = null;
		elPropAttr = -1;
		elNameIndex = -1;
	};

	/** Append a shape whose vertices are already in sCoords at [start, start+count). */
	const pushShape = (
		layerId: number,
		kind: number,
		start: number,
		count: number,
		flags: number,
	): void => {
		sShapeLayer.push(layerId);
		sShapeKind.push(kind);
		sShapeStart.push(start);
		sShapeCount.push(count);
		sShapeFlags.push(flags);
		shapeOrdinal++;
	};

	const countUniquePoints = (start: number, count: number): number => {
		if (count <= 3) {
			// Small rings: pairwise comparison.
			let unique = 0;
			for (let i = 0; i < count; i++) {
				let seen = false;
				for (let j = 0; j < i; j++) {
					if (
						sCoords.data[2 * (start + i)] === sCoords.data[2 * (start + j)] &&
						sCoords.data[2 * (start + i) + 1] === sCoords.data[2 * (start + j) + 1]
					) {
						seen = true;
						break;
					}
				}
				if (!seen) unique++;
			}
			return unique;
		}
		// Only ">= 3 unique" matters: find 3 distinct points.
		const x0 = sCoords.data[2 * start] as number;
		const y0 = sCoords.data[2 * start + 1] as number;
		let second = -1;
		for (let i = 1; i < count; i++) {
			const x = sCoords.data[2 * (start + i)] as number;
			const y = sCoords.data[2 * (start + i) + 1] as number;
			if (second < 0) {
				if (x !== x0 || y !== y0) second = i;
			} else {
				const x1 = sCoords.data[2 * (start + second)] as number;
				const y1 = sCoords.data[2 * (start + second) + 1] as number;
				if ((x !== x0 || y !== y0) && (x !== x1 || y !== y1)) return 3;
			}
		}
		return second < 0 ? 1 : 2;
	};

	/** Removes the closing vertex of a closed ring in sCoords; returns the new count and flags. */
	const normalizeRing = (
		start: number,
		count: number,
		reportUnclosed: boolean,
	): [number, number] => {
		let flags = 0;
		const d = sCoords.data;
		if (
			count >= 2 &&
			d[2 * start] === d[2 * (start + count - 1)] &&
			d[2 * start + 1] === d[2 * (start + count - 1) + 1]
		) {
			count--;
			closingVerticesRemoved++;
		} else if (reportUnclosed) {
			flags |= POLY_FLAG_UNCLOSED;
		}
		return [count, flags];
	};

	const hasConsecutiveDuplicates = (start: number, count: number): boolean => {
		const d = sCoords.data;
		for (let i = 0; i < count; i++) {
			const j = (i + 1) % count;
			if (
				d[2 * (start + i)] === d[2 * (start + j)] &&
				d[2 * (start + i) + 1] === d[2 * (start + j) + 1]
			)
				return true;
		}
		return false;
	};

	const finishShapeElement = (): void => {
		const isBox = element === EL_BOX;
		const typeName = isBox ? "BOX" : "BOUNDARY";
		const count = elXYStart < 0 ? 0 : elXYCount;
		const start = elXYStart < 0 ? sCoords.length / 2 : elXYStart;
		if (countUniquePoints(start, count) < 3) {
			addMalformed(typeName, elementStart, `${typeName} has fewer than three unique points`);
			sCoords.length = 2 * start;
			return;
		}
		let layerId: number;
		if (isBox) {
			const layer = elLayer ?? currentLayer;
			const datatype = elDatatype ?? elBoxType ?? 0;
			layerId = layerIdOf(layer, datatype);
		} else {
			layerId = layerIdOf(elLayer ?? currentLayer, elDatatype ?? currentDatatype);
		}
		const [n, flags0] = normalizeRing(start, count, true);
		let flags = flags0;
		if (flags & POLY_FLAG_UNCLOSED) {
			addIssue({
				code: "unclosed-boundary",
				cellName,
				ordinal: shapeOrdinal,
				recordIndex: elementStart,
				message: `${typeName} does not repeat its first vertex`,
			});
		}
		if (hasConsecutiveDuplicates(start, n)) {
			flags |= POLY_FLAG_DUPLICATE_VERTEX;
			addIssue({
				code: "duplicate-vertices",
				cellName,
				ordinal: shapeOrdinal,
				recordIndex: elementStart,
				message: `${typeName} has consecutive duplicate vertices (kept)`,
			});
		}
		sCoords.length = 2 * (start + n);
		pushShape(layerId, isBox ? SHAPE_BOX : SHAPE_BOUNDARY, start, n, flags);
	};

	const finishPathElement = (): void => {
		const count = elXYStart < 0 ? 0 : elXYCount;
		const start = elXYStart < 0 ? sCoords.length / 2 : elXYStart;
		const spine: Point[] = [];
		for (let i = 0; i < count; i++) {
			spine.push({
				x: sCoords.data[2 * (start + i)] as number,
				y: sCoords.data[2 * (start + i) + 1] as number,
			});
		}
		sCoords.length = 2 * start;
		const width = Math.abs(elWidth);
		let pathType = elPathType;
		if (pathType === 4 && spine.length >= 2 && (elBgnExtn !== 0 || elEndExtn !== 0)) {
			extendSpine(spine, elBgnExtn, elEndExtn);
			pathType = 0;
		}
		const outline = pathToPolygon(spine, width, pathType);
		if (outline.length < 2) {
			addMalformed("PATH", elementStart, "PATH has insufficient geometry");
			return;
		}
		const layerId = layerIdOf(elLayer ?? currentLayer, elDatatype ?? currentDatatype);
		const outStart = sCoords.length / 2;
		const offset = sCoords.reserve(2 * outline.length);
		for (let i = 0; i < outline.length; i++) {
			const p = outline[i] as Point;
			sCoords.data[offset + 2 * i] = p.x;
			sCoords.data[offset + 2 * i + 1] = p.y;
		}
		sCoords.length += 2 * outline.length;
		if (width <= 0) {
			pushShape(layerId, SHAPE_PATH, outStart, outline.length, POLY_FLAG_POLYLINE);
			return;
		}
		const [n] = normalizeRing(outStart, outline.length, false);
		sCoords.length = 2 * (outStart + n);
		pushShape(layerId, SHAPE_PATH, outStart, n, 0);
	};

	const finishTextElement = (): void => {
		if (!elHasOrigin) {
			addMalformed("TEXT", elementStart, "TEXT is missing its XY origin");
			return;
		}
		const layer = elLayer ?? currentLayer;
		const textType = elTextType ?? 0;
		if (elString === undefined)
			addMalformed("TEXT", elementStart, "TEXT is missing STRING content");
		const text: GeometryText = {
			content: elString ?? "",
			layerId: layerIdOf(layer, textType),
			layer,
			textType,
			x: elOriginX,
			y: elOriginY,
			rotation: elAngle,
			mirror: elMirror,
			magnification: elMag,
			ordinal: textOrdinal++,
		};
		if (elHasStrans) {
			text.absoluteRotation = elAbsAngle;
			text.absoluteMagnification = elAbsMag;
		}
		if (elPresentation !== undefined) text.presentation = elPresentation;
		cellTexts.push(text);
	};

	const finishReferenceElement = (): void => {
		if (!elSName) {
			addMalformed("REFERENCE", elementStart, "Cell reference is missing SNAME");
			return;
		}
		let childIndex = childNameIndex.get(elSName);
		if (childIndex === undefined) {
			childIndex = childNames.length;
			childNames.push(elSName);
			childNameIndex.set(elSName, childIndex);
		}
		const index = rKind.length;
		rChildName.push(childIndex);
		const affineOffset = rAffine.reserve(6);
		writeReferenceAffine(
			rAffine.data,
			affineOffset,
			elOriginX,
			elOriginY,
			elAngle,
			elMirror,
			elMag,
		);
		rAffine.length += 6;
		let isArray = elAref && elCols > 0 && elRows > 0;
		if (elAref && !isArray) {
			addIssue({
				code: "malformed-aref",
				cellName,
				ordinal: index - cellRefStart,
				recordIndex: elementStart,
				message: `AREF has COLROW ${elCols} x ${elRows}; treated as a single instance`,
			});
		}
		let colX = 0;
		let colY = 0;
		let rowX = 0;
		let rowY = 0;
		if (isArray) {
			if (elXY3) {
				colX = ((elXY3[0] as number) - elOriginX) / elCols;
				colY = ((elXY3[1] as number) - elOriginY) / elCols;
				rowX = ((elXY3[2] as number) - elOriginX) / elRows;
				rowY = ((elXY3[3] as number) - elOriginY) / elRows;
			} else {
				addIssue({
					code: "malformed-aref",
					cellName,
					ordinal: index - cellRefStart,
					recordIndex: elementStart,
					message: "AREF XY has fewer than three points; lattice vectors set to zero",
				});
			}
			arrayReferences++;
			arrayElements += elCols * elRows;
		} else {
			isArray = false;
		}
		rKind.push(isArray ? REF_AREF : REF_SREF);
		rCols.push(isArray ? elCols : 1);
		rRows.push(isArray ? elRows : 1);
		rColVector.push(colX);
		rColVector.push(colY);
		rRowVector.push(rowX);
		rRowVector.push(rowY);
		rNameIndex.push(elNameIndex);
		if (elNameIndex >= 0) namedReferences++;
		rOrdinal.push(index - cellRefStart);
		rFlags.push(
			(elMirror ? REF_FLAG_MIRROR : 0) |
				(elAbsMag ? REF_FLAG_ABSOLUTE_MAGNIFICATION : 0) |
				(elAbsAngle ? REF_FLAG_ABSOLUTE_ANGLE : 0),
		);
		rRotation.push(elAngle);
		rMagnification.push(elMag);
	};

	const finalizeCell = (): void => {
		const shapeCount = sShapeKind.length;
		const localBBox = emptyBBox();
		// Shape bboxes into the document buffer happen per batch below; compute the local bbox first.
		const d = sCoords.data;
		const coordLength = sCoords.length;
		for (let i = 0; i < coordLength; i += 2) {
			const x = d[i] as number;
			const y = d[i + 1] as number;
			if (x < (localBBox[0] as number)) localBBox[0] = x;
			if (y < (localBBox[1] as number)) localBBox[1] = y;
			if (x > (localBBox[2] as number)) localBBox[2] = x;
			if (y > (localBBox[3] as number)) localBBox[3] = y;
		}
		for (const text of cellTexts) {
			if (text.x < (localBBox[0] as number)) localBBox[0] = text.x;
			if (text.y < (localBBox[1] as number)) localBBox[1] = text.y;
			if (text.x > (localBBox[2] as number)) localBBox[2] = text.x;
			if (text.y > (localBBox[3] as number)) localBBox[3] = text.y;
		}
		const hasLocal = (localBBox[0] as number) <= (localBBox[2] as number);
		const originX = hasLocal ? (localBBox[0] as number) : 0;
		const originY = hasLocal ? (localBBox[1] as number) : 0;
		if (
			hasLocal &&
			((localBBox[2] as number) - originX > FLOAT32_EXACT_EXTENT ||
				(localBBox[3] as number) - originY > FLOAT32_EXACT_EXTENT)
		) {
			addIssue({
				code: "float32-precision",
				cellName,
				message: `Cell local extent exceeds 2^24 DBU; Float32 positions round to below 1 DBU of precision loss`,
			});
		}

		// Stable counting sort of shapes by layer id.
		const order = new Uint32Array(shapeCount);
		const layerCount = layers.length;
		const counts = new Uint32Array(layerCount + 1);
		for (let s = 0; s < shapeCount; s++) {
			const slot = (sShapeLayer.data[s] as number) + 1;
			counts[slot] = (counts[slot] as number) + 1;
		}
		for (let l = 0; l < layerCount; l++)
			counts[l + 1] = (counts[l + 1] as number) + (counts[l] as number);
		const cursor = counts.slice(0, layerCount);
		for (let s = 0; s < shapeCount; s++) {
			const l = sShapeLayer.data[s] as number;
			order[cursor[l] as number] = s;
			cursor[l] = (cursor[l] as number) + 1;
		}

		const batches: BatchDescriptor[] = [];
		let batch: BatchDescriptor | null = null;
		let batchVertex = 0;
		let batchTriangle = 0;
		for (let k = 0; k < shapeCount; k++) {
			const s = order[k] as number;
			const layerId = sShapeLayer.data[s] as number;
			if (!batch || batch.layerId !== layerId) {
				if (batch) {
					gVertexPrefix.push(batchVertex);
					gTrianglePrefix.push(batchTriangle);
				}
				batch = {
					layerId,
					polygonStart: gPolyKind.length,
					polygonCount: 0,
					prefixStart: gVertexPrefix.length,
					vertexStart: gPositions.length / 2,
					vertexCount: 0,
					triangleStart: gTriangles.length,
					triangleCount: 0,
					edgeStart: gEdges.length,
					edgeCount: 0,
				};
				batches.push(batch);
				batchVertex = 0;
				batchTriangle = 0;
			}
			const start = sShapeStart.data[s] as number;
			const count = sShapeCount.data[s] as number;
			let flags = sShapeFlags.data[s] as number;
			gVertexPrefix.push(batchVertex);
			gTrianglePrefix.push(batchTriangle);

			// Origin-relative Float64 ring, Float32 positions, polygon bbox.
			if (ring.length < 2 * count) ring = new Float64Array(2 * count * 2);
			const posOffset = gPositions.reserve(2 * count);
			let minX = Number.POSITIVE_INFINITY;
			let minY = Number.POSITIVE_INFINITY;
			let maxX = Number.NEGATIVE_INFINITY;
			let maxY = Number.NEGATIVE_INFINITY;
			for (let i = 0; i < count; i++) {
				const x = d[2 * (start + i)] as number;
				const y = d[2 * (start + i) + 1] as number;
				if (x < minX) minX = x;
				if (y < minY) minY = y;
				if (x > maxX) maxX = x;
				if (y > maxY) maxY = y;
				const rx = x - originX;
				const ry = y - originY;
				ring[2 * i] = rx;
				ring[2 * i + 1] = ry;
				gPositions.data[posOffset + 2 * i] = rx;
				gPositions.data[posOffset + 2 * i + 1] = ry;
			}
			gPositions.length += 2 * count;
			const bboxOffset = gPolyBBox.reserve(4);
			gPolyBBox.data[bboxOffset] = minX;
			gPolyBBox.data[bboxOffset + 1] = minY;
			gPolyBBox.data[bboxOffset + 2] = maxX;
			gPolyBBox.data[bboxOffset + 3] = maxY;
			gPolyBBox.length += 4;

			const ordinal = s; // shapes are pushed in source order
			if (flags & POLY_FLAG_POLYLINE) {
				const edgeOffset = gEdges.reserve(2 * count);
				for (let i = 0; i < count; i++) {
					gEdges.data[edgeOffset + 2 * i] = batchVertex + i;
					gEdges.data[edgeOffset + 2 * i + 1] = batchVertex + Math.min(i + 1, count - 1);
				}
				gEdges.length += 2 * count;
			} else {
				const tri = triangulateRing(ring, count);
				const indices = tri.indices;
				const triOffset = gTriangles.reserve(indices.length);
				for (let t = 0; t < indices.length; t++) {
					gTriangles.data[triOffset + t] = batchVertex + (indices[t] as number);
				}
				gTriangles.length += indices.length;
				batchTriangle += indices.length;
				totalTriangles += indices.length / 3;
				if (tri.doubleArea === 0) {
					flags |= POLY_FLAG_ZERO_AREA;
					addIssue({
						code: "zero-area-polygon",
						cellName,
						ordinal,
						message: "Polygon has zero area (kept, outline only)",
					});
				} else if (Math.abs(tri.triangleDoubleArea - tri.doubleArea) > 1e-7 * tri.doubleArea) {
					flags |= POLY_FLAG_AREA_MISMATCH;
					addIssue({
						code: "self-intersecting-polygon",
						cellName,
						ordinal,
						message: `Triangulated area differs from the shoelace area by ${(Math.abs(tri.triangleDoubleArea - tri.doubleArea) / tri.doubleArea).toExponential(2)} (self-intersecting ring, kept)`,
					});
				}
				const edgeOffset = gEdges.reserve(2 * count);
				for (let i = 0; i < count; i++) {
					gEdges.data[edgeOffset + 2 * i] = batchVertex + i;
					gEdges.data[edgeOffset + 2 * i + 1] = batchVertex + ((i + 1) % count);
				}
				gEdges.length += 2 * count;
			}
			gPolyOrdinal.push(ordinal);
			gPolyKind.push(sShapeKind.data[s] as number);
			gPolyFlags.push(flags);
			batchVertex += count;
			totalVertices += count;
			batch.polygonCount++;
			batch.vertexCount += count;
			batch.triangleCount = batchTriangle;
			batch.edgeCount += 2 * count;
		}
		if (batch) {
			gVertexPrefix.push(batchVertex);
			gTrianglePrefix.push(batchTriangle);
		}

		const pending: PendingCell = {
			name: cellName,
			origin: Float64Array.of(originX, originY),
			localBBox,
			batches,
			refStart: cellRefStart,
			refCount: rKind.length - cellRefStart,
			texts: cellTexts,
			polygonCount: shapeCount,
		};
		const existing = cellIdByName.get(cellName);
		if (existing !== undefined) {
			addIssue({
				code: "duplicate-cell-name",
				cellName,
				message: `Cell "${cellName}" is defined more than once; the last definition is used`,
			});
			pendingCells[existing] = pending;
		} else {
			cellIdByName.set(cellName, pendingCells.length);
			pendingCells.push(pending);
		}
	};

	const resetCellScratch = (): void => {
		sCoords.clear();
		sShapeLayer.clear();
		sShapeKind.clear();
		sShapeStart.clear();
		sShapeCount.clear();
		sShapeFlags.clear();
		cellTexts = [];
		cellRefStart = rKind.length;
		shapeOrdinal = 0;
		textOrdinal = 0;
	};

	// Record loop.
	let offset = 0;
	let recordIndex = 0;
	let nextProgressRecord = 1 << 16;
	let endLibSeen = false;
	onProgress?.(0, "Reading GDSII records...");
	while (offset + 4 <= length) {
		const recordLength = view.getUint16(offset);
		const recordType = view.getUint8(offset + 2);
		if (recordLength < 4 || recordLength % 2 !== 0) {
			throw new Error(
				`GDSII parsing failed at record ${recordIndex + 1}: Invalid record length: ${recordLength}. ` +
					"This usually indicates corrupted data or unexpected padding bytes.",
			);
		}
		if (offset + recordLength > length) {
			addMalformed(
				"RECORD",
				recordIndex,
				`Record ${recordIndex} is truncated at byte ${offset}; the rest of the file was ignored`,
			);
			break;
		}
		const dataOffset = offset + 4;
		const dataLength = recordLength - 4;

		if (recordIndex >= nextProgressRecord) {
			nextProgressRecord += 1 << 16;
			if (shouldAbort?.()) throw abortError();
			onProgress?.(
				Math.floor((offset / length) * 90),
				`Reading records... ${Math.floor((offset / length) * 100)}%`,
			);
		}

		switch (recordType) {
			case LIBNAME:
				libraryName = readString(bytes, textDecoder, dataOffset, dataLength);
				break;
			case UNITS:
				if (dataLength === 16) {
					try {
						const units = decodeGDSUnits({
							userUnit: parseReal8(view, dataOffset),
							metersPerUnit: parseReal8(view, dataOffset + 8),
						});
						metersPerDBU = units.databaseMeters;
						dbuInUserUnits = units.databaseInUserUnits;
						userUnitMeters = units.userUnitMeters;
						validUnitsSeen = true;
					} catch (error) {
						addMalformed(
							"UNITS",
							recordIndex,
							`${error instanceof Error ? error.message : String(error)}; coordinates use the provisional 1 nm DBU until confirmed`,
							"invalid-units",
						);
					}
				}
				break;
			case BGNSTR:
				inCell = true;
				cellName = "";
				cellIsContext = false;
				resetCellScratch();
				break;
			case STRNAME:
				if (inCell) {
					cellName = readString(bytes, textDecoder, dataOffset, dataLength);
					cellIsContext = isContextCellName(cellName);
				}
				break;
			case ENDSTR:
				if (inCell && cellName) finalizeCell();
				else if (inCell) resetCellScratch();
				inCell = false;
				cellName = "";
				break;
			case BOUNDARY:
				beginElement(EL_BOUNDARY, recordIndex);
				break;
			case PATH:
				beginElement(EL_PATH, recordIndex);
				break;
			case BOX:
				beginElement(EL_BOX, recordIndex);
				break;
			case TEXT:
				beginElement(EL_TEXT, recordIndex);
				break;
			case SREF:
			case AREF:
				beginElement(EL_REF, recordIndex);
				elAref = recordType === AREF;
				break;
			case NODE:
			case TEXTNODE:
				beginElement(EL_UNSUPPORTED, recordIndex);
				elementName = recordType === NODE ? "NODE" : "TEXTNODE";
				break;
			case LAYER:
				if (dataLength === 2) {
					currentLayer = view.getInt16(dataOffset);
					if (element !== EL_NONE && element !== EL_REF) elLayer = currentLayer;
				}
				break;
			case DATATYPE:
				if (dataLength === 2) {
					currentDatatype = view.getInt16(dataOffset);
					if (element === EL_BOUNDARY || element === EL_PATH || element === EL_BOX)
						elDatatype = currentDatatype;
				}
				break;
			case BOXTYPE:
				if (dataLength === 2 && element === EL_BOX) {
					elBoxType = view.getInt16(dataOffset);
					elDatatype = elBoxType;
				}
				break;
			case TEXTTYPE:
				if (dataLength === 2 && element === EL_TEXT) elTextType = view.getInt16(dataOffset);
				break;
			case STRING:
				if (element === EL_TEXT) elString = readString(bytes, textDecoder, dataOffset, dataLength);
				break;
			case PRESENTATION:
				if (dataLength === 2 && element === EL_TEXT) elPresentation = view.getInt16(dataOffset);
				break;
			case WIDTH:
				if (dataLength === 4 && element === EL_PATH) elWidth = view.getInt32(dataOffset);
				break;
			case PATHTYPE:
				if (dataLength === 2 && element === EL_PATH) elPathType = view.getInt16(dataOffset);
				break;
			case BGNEXTN:
				if (dataLength === 4 && element === EL_PATH) elBgnExtn = view.getInt32(dataOffset);
				break;
			case ENDEXTN:
				if (dataLength === 4 && element === EL_PATH) elEndExtn = view.getInt32(dataOffset);
				break;
			case XY: {
				const points = dataLength >> 3;
				if (element === EL_BOUNDARY || element === EL_BOX || element === EL_PATH) {
					if (!inCell) break;
					const start = sCoords.length / 2;
					const write = sCoords.reserve(2 * points);
					const out = sCoords.data;
					for (let i = 0; i < 2 * points; i++) out[write + i] = view.getInt32(dataOffset + 4 * i);
					sCoords.length += 2 * points;
					elXYStart = start;
					elXYCount = points;
				} else if (element === EL_TEXT || element === EL_REF) {
					if (points >= 1) {
						elOriginX = view.getInt32(dataOffset);
						elOriginY = view.getInt32(dataOffset + 4);
						elHasOrigin = true;
					}
					if (element === EL_REF && points >= 3) {
						elXY3 = [
							view.getInt32(dataOffset + 8),
							view.getInt32(dataOffset + 12),
							view.getInt32(dataOffset + 16),
							view.getInt32(dataOffset + 20),
						];
					}
				}
				break;
			}
			case SNAME:
				if (element === EL_REF) elSName = readString(bytes, textDecoder, dataOffset, dataLength);
				break;
			case COLROW:
				if (dataLength === 4 && element === EL_REF) {
					elCols = view.getUint16(dataOffset);
					elRows = view.getUint16(dataOffset + 2);
				}
				break;
			case STRANS:
				if (dataLength === 2 && (element === EL_REF || element === EL_TEXT)) {
					const flags = view.getUint16(dataOffset);
					elMirror = (flags & 0x8000) !== 0;
					elAbsMag = (flags & 0x0004) !== 0;
					elAbsAngle = (flags & 0x0002) !== 0;
					elHasStrans = true;
				}
				break;
			case MAG:
				if (dataLength === 8 && (element === EL_REF || element === EL_TEXT))
					elMag = parseReal8(view, dataOffset);
				break;
			case ANGLE:
				if (dataLength === 8 && (element === EL_REF || element === EL_TEXT))
					elAngle = parseReal8(view, dataOffset);
				break;
			case PROPATTR:
				if (dataLength === 2) elPropAttr = view.getInt16(dataOffset);
				break;
			case PROPVALUE:
				if (element === EL_REF && elPropAttr === INSTANCE_NAME_PROPATTR && !cellIsContext) {
					elNameIndex = intern(readString(bytes, textDecoder, dataOffset, dataLength));
				}
				break;
			case ENDEL:
				if (inCell) {
					switch (element) {
						case EL_BOUNDARY:
						case EL_BOX:
							finishShapeElement();
							break;
						case EL_PATH:
							finishPathElement();
							break;
						case EL_TEXT:
							finishTextElement();
							break;
						case EL_REF:
							finishReferenceElement();
							break;
						case EL_UNSUPPORTED:
							addUnsupported(elementName, elementStart);
							break;
					}
				}
				element = EL_NONE;
				break;
			case ENDLIB:
				endLibSeen = true;
				break;
			default:
				if (!KNOWN_RECORD_TYPES.has(recordType)) {
					addIssue({
						code: "unknown-record",
						recordIndex,
						message: `Unknown record type 0x${recordType.toString(16)} skipped`,
					});
				}
		}
		offset += recordLength;
		recordIndex++;
		if (endLibSeen) break;
	}

	// Elements cut off before ENDEL keep the document usable but are reported.
	switch (element) {
		case EL_BOUNDARY:
			addMalformed("BOUNDARY", elementStart, "BOUNDARY is missing ENDEL");
			break;
		case EL_BOX:
			addMalformed("BOX", elementStart, "BOX is missing ENDEL");
			break;
		case EL_TEXT:
			addMalformed("TEXT", elementStart, "TEXT is missing ENDEL");
			break;
		case EL_PATH:
			addMalformed("PATH", elementStart, "PATH is missing ENDEL");
			break;
		case EL_REF:
			addMalformed("REFERENCE", elementStart, "Cell reference is missing ENDEL");
			break;
		case EL_UNSUPPORTED:
			addUnsupported(elementName, elementStart);
			break;
	}
	if (inCell) {
		addIssue({
			code: "unterminated-cell",
			cellName,
			message: `Cell "${cellName}" has no ENDSTR and was not loaded`,
		});
	}
	if (recordIndex === 0) throw new Error("No valid GDSII records found. File may be corrupted.");
	if (
		!validUnitsSeen &&
		!diagnostics.malformed.details.some((detail) => detail.elementType === "UNITS")
	) {
		inCell = false;
		addMalformed(
			"UNITS",
			0,
			"GDS library is missing a valid UNITS record; coordinates use the provisional 1 nm DBU until confirmed",
			"missing-units",
		);
	}

	if (shouldAbort?.()) throw abortError();
	onProgress?.(90, "Building hierarchy...");

	// Materialize exact-size document buffers and per-cell views.
	const positions = gPositions.finish();
	const triangles = gTriangles.finish();
	const edges = gEdges.finish();
	const vertexPrefix = gVertexPrefix.finish();
	const trianglePrefix = gTrianglePrefix.finish();
	const polyBBox = gPolyBBox.finish();
	const polyOrdinal = gPolyOrdinal.finish();
	const polyKind = gPolyKind.finish();
	const polyFlags = gPolyFlags.finish();
	const refChildName = rChildName.finish();
	const refAffine = rAffine.finish();
	const refKind = rKind.finish();
	const refCols = rCols.finish();
	const refRows = rRows.finish();
	const refColVector = rColVector.finish();
	const refRowVector = rRowVector.finish();
	const refNameIndex = rNameIndex.finish();
	const refOrdinal = rOrdinal.finish();
	const refFlags = rFlags.finish();
	const refRotation = rRotation.finish();
	const refMagnification = rMagnification.finish();
	const refChild = new Uint32Array(refChildName.length);
	const childIds = childNames.map((name) => cellIdByName.get(name) ?? UNRESOLVED_CELL);
	for (let i = 0; i < refChild.length; i++)
		refChild[i] = childIds[refChildName[i] as number] as number;
	const cellBBoxes = new Float64Array(pendingCells.length * 10);

	const cells: CellGeometry[] = pendingCells.map((pending, id) => {
		const bboxBase = 10 * id;
		const origin = cellBBoxes.subarray(bboxBase, bboxBase + 2);
		origin.set(pending.origin);
		const localBBox = cellBBoxes.subarray(bboxBase + 2, bboxBase + 6);
		localBBox.set(pending.localBBox);
		const hierarchicalBBox = cellBBoxes.subarray(bboxBase + 6, bboxBase + 10);
		const batches: LayerBatch[] = pending.batches.map((b) => ({
			layerId: b.layerId,
			polygonCount: b.polygonCount,
			vertexCount: b.vertexCount,
			positions: positions.subarray(2 * b.vertexStart, 2 * (b.vertexStart + b.vertexCount)),
			triangles: triangles.subarray(b.triangleStart, b.triangleStart + b.triangleCount),
			edges: edges.subarray(b.edgeStart, b.edgeStart + b.edgeCount),
			polygonVertexStart: vertexPrefix.subarray(b.prefixStart, b.prefixStart + b.polygonCount + 1),
			polygonTriangleStart: trianglePrefix.subarray(
				b.prefixStart,
				b.prefixStart + b.polygonCount + 1,
			),
			polygonBBox: polyBBox.subarray(4 * b.polygonStart, 4 * (b.polygonStart + b.polygonCount)),
			polygonOrdinal: polyOrdinal.subarray(b.polygonStart, b.polygonStart + b.polygonCount),
			polygonKind: polyKind.subarray(b.polygonStart, b.polygonStart + b.polygonCount),
			polygonFlags: polyFlags.subarray(b.polygonStart, b.polygonStart + b.polygonCount),
		}));
		const r0 = pending.refStart;
		const r1 = pending.refStart + pending.refCount;
		const references: ReferenceTable = {
			count: pending.refCount,
			child: refChild.subarray(r0, r1),
			affine: refAffine.subarray(6 * r0, 6 * r1),
			kind: refKind.subarray(r0, r1),
			cols: refCols.subarray(r0, r1),
			rows: refRows.subarray(r0, r1),
			colVector: refColVector.subarray(2 * r0, 2 * r1),
			rowVector: refRowVector.subarray(2 * r0, 2 * r1),
			nameIndex: refNameIndex.subarray(r0, r1),
			ordinal: refOrdinal.subarray(r0, r1),
			flags: refFlags.subarray(r0, r1),
			rotation: refRotation.subarray(r0, r1),
			magnification: refMagnification.subarray(r0, r1),
		};
		const unresolvedNames = new Map<number, string>();
		for (let i = 0; i < pending.refCount; i++) {
			if (references.child[i] === UNRESOLVED_CELL) {
				unresolvedNames.set(i, childNames[refChildName[r0 + i] as number] as string);
			}
		}
		return {
			id,
			name: pending.name,
			origin,
			localBBox,
			hierarchicalBBox,
			batches,
			references,
			unresolvedNames,
			texts: pending.texts,
			polygonCount: pending.polygonCount,
			subtreeHasAbsoluteTransform: false,
		};
	});

	addUnresolvedReferenceDiagnostics(cells, diagnostics);
	addReferenceCycleDiagnostics(cells, diagnostics);
	markAbsoluteSubtrees(cells);
	computeHierarchicalBBoxes(cells);
	const topCellIds = findTopCells(cells);
	const boundingBox = emptyBBox();
	for (const id of topCellIds) {
		const h = (cells[id] as CellGeometry).hierarchicalBBox;
		if ((h[0] as number) <= (h[2] as number)) {
			boundingBox[0] = Math.min(boundingBox[0] as number, h[0] as number);
			boundingBox[1] = Math.min(boundingBox[1] as number, h[1] as number);
			boundingBox[2] = Math.max(boundingBox[2] as number, h[2] as number);
			boundingBox[3] = Math.max(boundingBox[3] as number, h[3] as number);
		}
	}

	const buffers = [
		positions,
		triangles,
		edges,
		vertexPrefix,
		trianglePrefix,
		polyBBox,
		polyOrdinal,
		polyKind,
		polyFlags,
		refChild,
		refAffine,
		refKind,
		refCols,
		refRows,
		refColVector,
		refRowVector,
		refNameIndex,
		refOrdinal,
		refFlags,
		refRotation,
		refMagnification,
		cellBBoxes,
	];
	const typedArrayBytes = buffers.reduce((sum, array) => sum + array.byteLength, 0);
	const textCount = cells.reduce((sum, cell) => sum + cell.texts.length, 0);

	onProgress?.(100, "Geometry ready");
	return {
		schemaVersion: GEOMETRY_SCHEMA_VERSION,
		libraryName,
		units: { metersPerDBU, dbuInUserUnits, userUnitMeters, declared: validUnitsSeen },
		layers,
		cellNames: cells.map((cell) => cell.name),
		idByName: new Map(cells.map((cell) => [cell.name, cell.id])),
		cells,
		strings,
		topCellIds,
		boundingBox,
		diagnostics,
		issues,
		statistics: {
			records: recordIndex,
			cells: cells.length,
			polygons: polyKind.length,
			vertices: totalVertices,
			triangles: totalTriangles,
			edges: edges.length / 2,
			references: refKind.length,
			arrayReferences,
			arrayElements,
			texts: textCount,
			namedReferences,
			closingVerticesRemoved,
			parseMs: performance.now() - startTime,
			typedArrayBytes,
		},
	};
}

function readString(
	bytes: Uint8Array,
	decoder: TextDecoder,
	offset: number,
	length: number,
): string {
	let end = offset + length;
	if (length > 0 && bytes[end - 1] === 0) end--;
	return decoder.decode(bytes.subarray(offset, end));
}

/** PATHTYPE 4: move the first/last spine points outward along their segments by BGNEXTN/ENDEXTN. */
function extendSpine(spine: Point[], begin: number, end: number): void {
	const first = spine[0] as Point;
	const second = spine[1] as Point;
	const beginLength = Math.hypot(second.x - first.x, second.y - first.y);
	if (beginLength > 0 && begin !== 0) {
		spine[0] = {
			x: first.x - ((second.x - first.x) / beginLength) * begin,
			y: first.y - ((second.y - first.y) / beginLength) * begin,
		};
	}
	const last = spine[spine.length - 1] as Point;
	const previous = spine[spine.length - 2] as Point;
	const endLength = Math.hypot(last.x - previous.x, last.y - previous.y);
	if (endLength > 0 && end !== 0) {
		spine[spine.length - 1] = {
			x: last.x + ((last.x - previous.x) / endLength) * end,
			y: last.y + ((last.y - previous.y) / endLength) * end,
		};
	}
}
