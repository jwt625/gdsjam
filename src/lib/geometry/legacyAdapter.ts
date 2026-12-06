/**
 * Compatibility adapter: LayoutGeometry -> legacy GDSDocument.
 *
 * For consumers that still need per-point objects (render diagnostics, file
 * statistics, DXF path, Python editor) until they move to the typed store.
 * Call it only where needed; it allocates one object per vertex.
 *
 * AREF EXPANSION: `cell.instances` expands every AREF into cols x rows
 * instances (the removed legacy renderer could not draw a lattice; render
 * diagnostics, file statistics and the E2E semantic digest still count them).
 * `cell.references` keeps each AREF as one compact record. Pass
 * `{ expandArrays: false }` once no consumer reads `cell.instances` for arrays.
 */
import type {
	BoundingBox,
	Cell,
	CellInstance,
	CellReference,
	GDSDocument,
	Layer,
	Point,
	Polygon,
	TextLabel,
} from "../../types/gds";
import {
	type CellGeometry,
	isEmptyBBox,
	type LayoutGeometry,
	POLY_FLAG_POLYLINE,
	POLY_FLAG_UNCLOSED,
	REF_AREF,
	REF_FLAG_ABSOLUTE_ANGLE,
	REF_FLAG_ABSOLUTE_MAGNIFICATION,
	REF_FLAG_MIRROR,
	SHAPE_BOX,
	SHAPE_PATH,
	UNRESOLVED_CELL,
} from "./types";

export interface LegacyAdapterOptions {
	/** Expand AREFs into `cell.instances` for the legacy renderer (default true). */
	expandArrays?: boolean;
}

/** Same hue formula as the legacy parser's layer colors. */
export function legacyLayerColor(layer: number, datatype: number): string {
	const h = ((layer * 137 + datatype * 53) % 360) / 360;
	const s = 0.7;
	const l = 0.6;
	const hue2rgb = (p: number, q: number, t: number) => {
		if (t < 0) t += 1;
		if (t > 1) t -= 1;
		if (t < 1 / 6) return p + (q - p) * 6 * t;
		if (t < 1 / 2) return q;
		if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
		return p;
	};
	const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
	const p = 2 * l - q;
	const hex = (value: number) =>
		Math.round(value * 255)
			.toString(16)
			.padStart(2, "0");
	return `#${hex(hue2rgb(p, q, h + 1 / 3))}${hex(hue2rgb(p, q, h))}${hex(hue2rgb(p, q, h - 1 / 3))}`;
}

function toBoundingBox(bbox: ArrayLike<number>, offset = 0): BoundingBox {
	if (
		isEmptyBBox([
			bbox[offset] as number,
			bbox[offset + 1] as number,
			bbox[offset + 2] as number,
			bbox[offset + 3] as number,
		])
	) {
		return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
	}
	return {
		minX: bbox[offset] as number,
		minY: bbox[offset + 1] as number,
		maxX: bbox[offset + 2] as number,
		maxY: bbox[offset + 3] as number,
	};
}

/** Legacy polygons of one cell, in source order. */
export function legacyPolygons(geometry: LayoutGeometry, cell: CellGeometry): Polygon[] {
	const polygons = new Array<Polygon>(cell.polygonCount);
	const ox = cell.origin[0] as number;
	const oy = cell.origin[1] as number;
	for (const batch of cell.batches) {
		const layer = geometry.layers[batch.layerId] as { layer: number; datatype: number };
		for (let p = 0; p < batch.polygonCount; p++) {
			const v0 = batch.polygonVertexStart[p] as number;
			const v1 = batch.polygonVertexStart[p + 1] as number;
			const flags = batch.polygonFlags[p] as number;
			const kind = batch.polygonKind[p] as number;
			const points: Point[] = [];
			for (let v = v0; v < v1; v++) {
				points.push({
					x: ox + (batch.positions[2 * v] as number),
					y: oy + (batch.positions[2 * v + 1] as number),
				});
			}
			// The store drops the GDS closing vertex; the legacy shape kept it.
			if (!(flags & (POLY_FLAG_POLYLINE | POLY_FLAG_UNCLOSED)) && points.length > 0) {
				points.push({ x: (points[0] as Point).x, y: (points[0] as Point).y });
			}
			const ordinal = batch.polygonOrdinal[p] as number;
			const polygon: Polygon = {
				id: `c${cell.id}:p${ordinal}`,
				layer: layer.layer,
				datatype: layer.datatype,
				points,
				boundingBox: toBoundingBox(batch.polygonBBox, 4 * p),
				sourceType: kind === SHAPE_PATH ? "path" : kind === SHAPE_BOX ? "box" : "boundary",
			};
			if (kind === SHAPE_BOX) polygon.boxType = layer.datatype;
			polygons[ordinal] = polygon;
		}
	}
	return polygons;
}

export function toLegacyDocument(
	geometry: LayoutGeometry,
	options: LegacyAdapterOptions = {},
): GDSDocument {
	const expandArrays = options.expandArrays ?? true;
	const cells = new Map<string, Cell>();
	for (const cell of geometry.cells) {
		const texts: TextLabel[] = cell.texts.map((text) => {
			const label: TextLabel = {
				id: `c${cell.id}:t${text.ordinal}`,
				content: text.content,
				layer: text.layer,
				textType: text.textType,
				origin: { x: text.x, y: text.y },
				rotation: text.rotation,
				mirror: text.mirror,
				magnification: text.magnification,
				boundingBox: { minX: text.x, minY: text.y, maxX: text.x, maxY: text.y },
				boundsKind: "origin-marker",
			};
			if (text.absoluteRotation !== undefined) label.absoluteRotation = text.absoluteRotation;
			if (text.absoluteMagnification !== undefined) {
				label.absoluteMagnification = text.absoluteMagnification;
			}
			if (text.presentation !== undefined) label.presentation = text.presentation;
			return label;
		});

		const refs = cell.references;
		const references: CellReference[] = [];
		const instances: CellInstance[] = [];
		for (let i = 0; i < refs.count; i++) {
			const child = refs.child[i] as number;
			const cellRef =
				child === UNRESOLVED_CELL
					? (cell.unresolvedNames.get(i) ?? "")
					: (geometry.cellNames[child] as string);
			const flags = refs.flags[i] as number;
			const x = refs.affine[6 * i + 4] as number;
			const y = refs.affine[6 * i + 5] as number;
			const base: CellReference = {
				id: `c${cell.id}:r${i}`,
				cellRef,
				x,
				y,
				rotation: refs.rotation[i] as number,
				mirror: (flags & REF_FLAG_MIRROR) !== 0,
				magnification: refs.magnification[i] as number,
				absoluteRotation: (flags & REF_FLAG_ABSOLUTE_ANGLE) !== 0,
				absoluteMagnification: (flags & REF_FLAG_ABSOLUTE_MAGNIFICATION) !== 0,
				boundingBox: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
			};
			if (refs.kind[i] !== REF_AREF) {
				references.push(base);
				instances.push(base);
				continue;
			}
			const cols = refs.cols[i] as number;
			const rows = refs.rows[i] as number;
			const colX = refs.colVector[2 * i] as number;
			const colY = refs.colVector[2 * i + 1] as number;
			const rowX = refs.rowVector[2 * i] as number;
			const rowY = refs.rowVector[2 * i + 1] as number;
			references.push({
				...base,
				arrayCols: cols,
				arrayRows: rows,
				arrayColumnVector: { x: colX * cols, y: colY * cols },
				arrayRowVector: { x: rowX * rows, y: rowY * rows },
			});
			if (!expandArrays) continue;
			// LEGACY-RENDERER-ONLY expansion (see module comment).
			for (let row = 0; row < rows; row++) {
				for (let col = 0; col < cols; col++) {
					instances.push({
						...base,
						id: `c${cell.id}:r${i}[${col},${row}]`,
						x: x + col * colX + row * rowX,
						y: y + col * colY + row * rowY,
					});
				}
			}
		}

		cells.set(cell.name, {
			name: cell.name,
			polygons: legacyPolygons(geometry, cell),
			texts,
			instances,
			references,
			boundingBox: toBoundingBox(cell.hierarchicalBBox),
			skipInMinimap: false,
		});
	}

	const layers = new Map<string, Layer>();
	for (const { layer, datatype } of geometry.layers) {
		layers.set(`${layer}:${datatype}`, {
			layer,
			datatype,
			name: `Layer ${layer}/${datatype}`,
			color: legacyLayerColor(layer, datatype),
			visible: true,
		});
	}

	const boundingBox = toBoundingBox(geometry.boundingBox);
	const extentX = boundingBox.maxX - boundingBox.minX;
	const extentY = boundingBox.maxY - boundingBox.minY;
	if (extentX > 0 && extentY > 0) {
		for (const cell of cells.values()) {
			cell.skipInMinimap =
				cell.boundingBox.maxX - cell.boundingBox.minX < 0.01 * extentX &&
				cell.boundingBox.maxY - cell.boundingBox.minY < 0.01 * extentY;
		}
	}

	return {
		name: geometry.libraryName,
		cells,
		layers,
		topCells: geometry.topCellIds.map((id) => geometry.cellNames[id] as string),
		boundingBox,
		units: { database: geometry.units.metersPerDBU, user: geometry.units.userUnitMeters },
		diagnostics: geometry.diagnostics,
	};
}
