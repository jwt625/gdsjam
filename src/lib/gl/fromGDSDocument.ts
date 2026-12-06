/**
 * Interim adapter: legacy `GDSDocument` -> RenderSource (DevLog-008-02).
 *
 * Dev and Wave-0 path only. W1's typed-array store replaces it at Wave 1
 * through a trivial store adapter. AREFs stay compact (uses
 * `cell.references` when the parser provides it).
 */

import type { CellReference, GDSDocument, Point } from "../../types/gds";
import type { RenderSource } from "./renderSource";
import { RenderSourceBuilder } from "./sourceBuilder";

function ringCoordinates(points: readonly Point[]): number[] {
	const xy: number[] = [];
	let lastX = Number.NaN;
	let lastY = Number.NaN;
	for (const point of points) {
		if (point.x === lastX && point.y === lastY) continue;
		xy.push(point.x, point.y);
		lastX = point.x;
		lastY = point.y;
	}
	// Drop the GDS closing vertex when it repeats the first one.
	if (xy.length >= 6 && xy[0] === xy[xy.length - 2] && xy[1] === xy[xy.length - 1]) {
		xy.length -= 2;
	}
	return xy;
}

export interface AdapterStatistics {
	polygons: number;
	triangulationFallbacks: number;
	buildMs: number;
}

export function renderSourceFromGDSDocument(
	document: GDSDocument,
	statistics?: AdapterStatistics,
): RenderSource {
	const start = performance.now();
	const builder = new RenderSourceBuilder(document.name, { ...document.units });
	// Layers in document order, colors from the parser.
	for (const layer of document.layers.values())
		builder.layer(layer.layer, layer.datatype, layer.color);
	const cellNames = [...document.cells.keys()];
	for (const name of cellNames) builder.cell(name);
	let polygons = 0;
	for (const name of cellNames) {
		const cell = document.cells.get(name);
		if (!cell) continue;
		const cellId = builder.cellId(name) as number;
		for (const polygon of cell.polygons) {
			const layerId = builder.layer(polygon.layer, polygon.datatype);
			const xy = ringCoordinates(polygon.points);
			if (xy.length < 4) continue;
			builder.polygon(cellId, layerId, xy);
			polygons++;
		}
		const references: readonly CellReference[] = cell.references ?? cell.instances;
		for (const reference of references) {
			const childId = builder.cellId(reference.cellRef);
			const options = {
				x: reference.x,
				y: reference.y,
				rotation: reference.rotation,
				mirror: reference.mirror,
				magnification: reference.magnification,
				absoluteRotation: reference.absoluteRotation ?? false,
				absoluteMagnification: reference.absoluteMagnification ?? false,
			};
			if (childId === undefined) {
				builder.unresolved(cellId, options);
				continue;
			}
			const cols = reference.arrayCols;
			const rows = reference.arrayRows;
			if (
				cols !== undefined &&
				rows !== undefined &&
				reference.arrayColumnVector &&
				reference.arrayRowVector
			) {
				builder.aref(cellId, childId, {
					...options,
					cols,
					rows,
					colPitch: [reference.arrayColumnVector.x / cols, reference.arrayColumnVector.y / cols],
					rowPitch: [reference.arrayRowVector.x / rows, reference.arrayRowVector.y / rows],
				});
			} else {
				builder.sref(cellId, childId, options);
			}
		}
	}
	// Parser semantics for top cells (a KLayout context cell may reference the real top).
	const source = builder.build(document.topCells);
	if (statistics) {
		statistics.polygons = polygons;
		statistics.triangulationFallbacks = builder.triangulationFallbacks;
		statistics.buildMs = performance.now() - start;
	}
	return source;
}
