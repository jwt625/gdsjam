/**
 * MinimapSource - renderer-independent thumbnail provider for the minimap.
 *
 * The interface is identical to the WebGL2 renderer's `createMinimapSource` (DevLog-008-02), so the
 * minimap can draw from either source. `drawInto` draws the layout so that `worldBBox` (DBU, Y-up)
 * is fitted with one uniform scale, `min(width / worldWidth, height / worldHeight)`, and centered in
 * the target `[0, width] x [0, height]` (Y-down). Width and height are pixels of the context's
 * backing store and the context must have the identity transform (sources may set their own
 * transforms). `drawInto` must not clear the target: the caller paints the background first.
 *
 * GDSDocumentMinimapSource implements it from the legacy GDSDocument:
 * - hierarchy transforms through composeGDSHierarchyTransform (GDS absolute STRANS honored);
 * - an occurrence whose projected bounding box is smaller than `proxyPx` target pixels is drawn as
 *   a filled box in its dominant visible layer color and is not descended (no depth cutoff, so no
 *   holes);
 * - references that still carry `arrayCols`/`arrayRows` (an unexpanded AREF) are treated as a
 *   lattice; when the projected lattice pitch is below `proxyPx`, the whole lattice is one proxy box;
 * - polygons are filled one by one at alpha 0.8 in the layer color, 2-point polylines are
 *   stroked 1 px, like the former Pixi minimap.
 */

import type { BoundingBox, Cell, CellInstance, GDSDocument } from "../../types/gds";
import {
	type AffineTransform,
	composeAffine,
	composeGDSHierarchyTransform,
	type GDSHierarchyTransform,
	IDENTITY_GDS_HIERARCHY_TRANSFORM,
	transformBoundingBox,
} from "../layout/AffineTransform";
import { cssColor } from "./overlayMath";

/** Layer visibility keyed by "layer:datatype"; missing keys are visible. */
export type MinimapLayerVisibility =
	| ReadonlyMap<string, boolean>
	| Readonly<Record<string, boolean>>;

export interface MinimapDrawStats {
	/** Cell occurrences drawn with their own geometry. */
	instances: number;
	/** Occurrences (or AREF lattices) drawn as one bounding box. */
	proxies: number;
	/** Wall time of the call. */
	ms: number;
}

export interface MinimapSource {
	/** Draw the render scope into `ctx`, fitting `worldBBox` into width x height target pixels. */
	drawInto(
		ctx: CanvasRenderingContext2D,
		worldBBox: BoundingBox,
		width: number,
		height: number,
		layerVisibility?: MinimapLayerVisibility,
	): MinimapDrawStats;
}

export interface GDSDocumentMinimapDrawStats extends MinimapDrawStats {
	/** Polygons and polylines drawn. */
	polygons: number;
	/** Occurrences outside `worldBBox`. */
	culled: number;
}

export function isLayerVisible(
	visibility: MinimapLayerVisibility | undefined,
	key: string,
): boolean {
	if (!visibility) return true;
	if (visibility instanceof Map) return visibility.get(key) ?? true;
	return (visibility as Readonly<Record<string, boolean>>)[key] ?? true;
}

export interface GDSDocumentMinimapSourceOptions {
	/** Layer colors as 0xRRGGBB keyed by "layer:datatype"; missing keys use the document colors. */
	layerColors?: ReadonlyMap<string, number>;
	/** Proxy threshold in target pixels (default 3). */
	proxyPx?: number;
}

const DEFAULT_LAYER_COLOR = 0x888888;
const FILL_ALPHA = 0.8;

function isContextCell(cell: Cell): boolean {
	return cell.name.includes("$$$CONTEXT_INFO$$$");
}

function isEmptyBounds(bounds: BoundingBox): boolean {
	return !(bounds.maxX > bounds.minX || bounds.maxY > bounds.minY);
}

function intersects(a: BoundingBox, b: BoundingBox): boolean {
	return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

function union(a: BoundingBox, b: BoundingBox): BoundingBox {
	return {
		minX: Math.min(a.minX, b.minX),
		minY: Math.min(a.minY, b.minY),
		maxX: Math.max(a.maxX, b.maxX),
		maxY: Math.max(a.maxY, b.maxY),
	};
}

function referenceTransform(instance: CellInstance, x: number, y: number) {
	return {
		x,
		y,
		rotationDegrees: instance.rotation,
		reflectAcrossX: instance.mirror,
		magnification: instance.magnification,
		absoluteRotation: instance.absoluteRotation,
		absoluteMagnification: instance.absoluteMagnification,
	};
}

interface Lattice {
	cols: number;
	rows: number;
	colPitch: { x: number; y: number };
	rowPitch: { x: number; y: number };
}

/** Lattice of an unexpanded AREF record, or null for an SREF (or a parser-expanded element). */
function latticeOf(instance: CellInstance): Lattice | null {
	const cols = instance.arrayCols ?? 0;
	const rows = instance.arrayRows ?? 0;
	if (!(cols > 0 && rows > 0) || (cols === 1 && rows === 1)) return null;
	const colVector = instance.arrayColumnVector ?? { x: 0, y: 0 };
	const rowVector = instance.arrayRowVector ?? { x: 0, y: 0 };
	return {
		cols,
		rows,
		colPitch: { x: colVector.x / cols, y: colVector.y / cols },
		rowPitch: { x: rowVector.x / rows, y: rowVector.y / rows },
	};
}

export class GDSDocumentMinimapSource implements MinimapSource {
	private readonly document: GDSDocument;
	private readonly layerColors: ReadonlyMap<string, number>;
	private readonly documentColors = new Map<string, number>();
	private readonly proxyPx: number;
	/** Per cell: layer key -> approximate covered area (DBU^2), including descendants. */
	private readonly layerWeights = new Map<Cell, Map<string, number>>();

	constructor(document: GDSDocument, options: GDSDocumentMinimapSourceOptions = {}) {
		this.document = document;
		this.proxyPx = options.proxyPx ?? 3;
		this.layerColors = options.layerColors ?? new Map();
		for (const [key, layer] of document.layers) {
			const color = Number.parseInt(layer.color.replace("#", ""), 16);
			if (Number.isFinite(color)) this.documentColors.set(key, color);
		}
	}

	/** The document extent in DBU, or null when there is nothing to draw. */
	getWorldBounds(): BoundingBox | null {
		const bounds = this.document.boundingBox;
		if (!bounds || bounds.maxX <= bounds.minX || bounds.maxY <= bounds.minY) return null;
		return { ...bounds };
	}

	drawInto(
		ctx: CanvasRenderingContext2D,
		worldBBox: BoundingBox,
		width: number,
		height: number,
		layerVisibility?: MinimapLayerVisibility,
	): GDSDocumentMinimapDrawStats {
		const start = performance.now();
		const stats: GDSDocumentMinimapDrawStats = {
			instances: 0,
			proxies: 0,
			ms: 0,
			polygons: 0,
			culled: 0,
		};
		const worldWidth = worldBBox.maxX - worldBBox.minX;
		const worldHeight = worldBBox.maxY - worldBBox.minY;
		if (!(worldWidth > 0 && worldHeight > 0 && width > 0 && height > 0)) return stats;

		// Uniform fit, centered: world (Y-up) -> target pixels (Y-down).
		const s = Math.min(width / worldWidth, height / worldHeight);
		const centerX = (worldBBox.minX + worldBBox.maxX) / 2;
		const centerY = (worldBBox.minY + worldBBox.maxY) / 2;
		const view: AffineTransform = {
			a: s,
			b: 0,
			c: 0,
			d: -s,
			e: width / 2 - s * centerX,
			f: height / 2 + s * centerY,
		};
		// World box covered by the whole target (culling).
		const target: BoundingBox = {
			minX: centerX - width / 2 / s,
			maxX: centerX + width / 2 / s,
			minY: centerY - height / 2 / s,
			maxY: centerY + height / 2 / s,
		};
		const sx = s;
		const sy = s;
		const visible = (key: string) => isLayerVisible(layerVisibility, key);
		const colorOf = (key: string) =>
			this.layerColors.get(key) ?? this.documentColors.get(key) ?? DEFAULT_LAYER_COLOR;
		ctx.globalAlpha = 1;

		const drawProxy = (cell: Cell, bounds: BoundingBox) => {
			const key = this.dominantVisibleLayer(cell, visible);
			if (key === null) return;
			const x0 = view.e + bounds.minX * s;
			const x1 = view.e + bounds.maxX * s;
			const y0 = view.f - bounds.maxY * s;
			const y1 = view.f - bounds.minY * s;
			ctx.fillStyle = cssColor(colorOf(key), FILL_ALPHA);
			ctx.fillRect(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
			stats.proxies++;
		};

		const drawPolygons = (cell: Cell, transform: AffineTransform) => {
			const m = composeAffine(view, transform);
			for (const polygon of cell.polygons) {
				const key = `${polygon.layer}:${polygon.datatype}`;
				const points = polygon.points;
				if (!visible(key) || points.length === 0) continue;
				const color = colorOf(key);
				stats.polygons++;
				const first = points[0];
				if (!first) continue;
				ctx.beginPath();
				ctx.moveTo(m.a * first.x + m.c * first.y + m.e, m.b * first.x + m.d * first.y + m.f);
				for (let i = 1; i < points.length; i++) {
					const p = points[i];
					if (!p) continue;
					ctx.lineTo(m.a * p.x + m.c * p.y + m.e, m.b * p.x + m.d * p.y + m.f);
				}
				if (points.length === 2) {
					ctx.strokeStyle = cssColor(color, FILL_ALPHA);
					ctx.lineWidth = 1;
					ctx.stroke();
				} else {
					ctx.closePath();
					ctx.fillStyle = cssColor(color, FILL_ALPHA);
					ctx.fill();
				}
			}
		};

		const visit = (cell: Cell, transform: GDSHierarchyTransform, active: Set<Cell>) => {
			if (active.has(cell)) return; // reference cycle (reported by the parser diagnostics)
			const bounds = transformBoundingBox(transform.affine, cell.boundingBox);
			if (isEmptyBounds(cell.boundingBox) && cell.polygons.length === 0) return;
			if (!intersects(bounds, target)) {
				stats.culled++;
				return;
			}
			const projected = Math.max(
				(bounds.maxX - bounds.minX) * sx,
				(bounds.maxY - bounds.minY) * sy,
			);
			if (projected < this.proxyPx) {
				drawProxy(cell, bounds);
				return;
			}
			stats.instances++;
			drawPolygons(cell, transform.affine);
			if (isContextCell(cell)) return;

			active.add(cell);
			for (const instance of cell.instances) {
				const child = this.document.cells.get(instance.cellRef);
				if (!child) continue;
				const lattice = latticeOf(instance);
				if (!lattice) {
					visit(
						child,
						composeGDSHierarchyTransform(
							transform,
							referenceTransform(instance, instance.x, instance.y),
						),
						active,
					);
					continue;
				}
				this.visitLattice(instance, child, lattice, transform, sx, sy, active, visit, drawProxy);
			}
			active.delete(cell);
		};

		const roots = this.rootCells();
		for (const root of roots) visit(root, IDENTITY_GDS_HIERARCHY_TRANSFORM, new Set());
		stats.ms = performance.now() - start;
		return stats;
	}

	private visitLattice(
		instance: CellInstance,
		child: Cell,
		lattice: Lattice,
		parent: GDSHierarchyTransform,
		sx: number,
		sy: number,
		active: Set<Cell>,
		visit: (cell: Cell, transform: GDSHierarchyTransform, active: Set<Cell>) => void,
		drawProxy: (cell: Cell, bounds: BoundingBox) => void,
	): void {
		const elementTransform = (col: number, row: number) =>
			composeGDSHierarchyTransform(
				parent,
				referenceTransform(
					instance,
					instance.x + col * lattice.colPitch.x + row * lattice.rowPitch.x,
					instance.y + col * lattice.colPitch.y + row * lattice.rowPitch.y,
				),
			);
		const { a, b, c, d } = parent.affine;
		const projectedPitch = (v: { x: number; y: number }) =>
			Math.hypot((a * v.x + c * v.y) * sx, (b * v.x + d * v.y) * sy);
		const pitches: number[] = [];
		if (lattice.cols > 1) pitches.push(projectedPitch(lattice.colPitch));
		if (lattice.rows > 1) pitches.push(projectedPitch(lattice.rowPitch));
		if (Math.min(...pitches) < this.proxyPx) {
			// Lattice bounds: union of the four corner elements (the lattice is a parallelogram).
			let bounds: BoundingBox | null = null;
			for (const [col, row] of [
				[0, 0],
				[lattice.cols - 1, 0],
				[0, lattice.rows - 1],
				[lattice.cols - 1, lattice.rows - 1],
			] as const) {
				const element = transformBoundingBox(elementTransform(col, row).affine, child.boundingBox);
				bounds = bounds ? union(bounds, element) : element;
			}
			if (bounds) drawProxy(child, bounds);
			return;
		}
		for (let row = 0; row < lattice.rows; row++) {
			for (let col = 0; col < lattice.cols; col++) {
				visit(child, elementTransform(col, row), active);
			}
		}
	}

	private rootCells(): Cell[] {
		const roots: Cell[] = [];
		if (this.document.topCells.length > 0) {
			for (const name of this.document.topCells) {
				const cell = this.document.cells.get(name);
				if (cell) roots.push(cell);
			}
			return roots;
		}
		const referenced = new Set<string>();
		for (const cell of this.document.cells.values()) {
			for (const instance of cell.instances) referenced.add(instance.cellRef);
		}
		return [...this.document.cells.values()].filter((cell) => !referenced.has(cell.name));
	}

	/** Visible layer with the largest covered area in the cell and its descendants. */
	private dominantVisibleLayer(cell: Cell, visible: (key: string) => boolean): string | null {
		let best: string | null = null;
		let bestWeight = -1;
		for (const [key, weight] of this.weightsOf(cell, new Set())) {
			if (visible(key) && weight > bestWeight) {
				best = key;
				bestWeight = weight;
			}
		}
		return best;
	}

	private weightsOf(cell: Cell, active: Set<Cell>): Map<string, number> {
		const cached = this.layerWeights.get(cell);
		if (cached) return cached;
		const weights = new Map<string, number>();
		if (active.has(cell)) return weights;
		active.add(cell);
		for (const polygon of cell.polygons) {
			const key = `${polygon.layer}:${polygon.datatype}`;
			const box = polygon.boundingBox;
			// Bounding-box area, at least 1 so zero-area paths and lines still count.
			const area = Math.max(1, (box.maxX - box.minX) * (box.maxY - box.minY));
			weights.set(key, (weights.get(key) ?? 0) + area);
		}
		if (!isContextCell(cell)) {
			for (const instance of cell.instances) {
				const child = this.document.cells.get(instance.cellRef);
				if (!child) continue;
				const count = Math.max(1, (instance.arrayCols ?? 1) * (instance.arrayRows ?? 1));
				const magnification = instance.magnification || 1;
				const factor = count * magnification * magnification;
				for (const [key, weight] of this.weightsOf(child, active)) {
					weights.set(key, (weights.get(key) ?? 0) + weight * factor);
				}
			}
		}
		active.delete(cell);
		this.layerWeights.set(cell, weights);
		return weights;
	}
}
