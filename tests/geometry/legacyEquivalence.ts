/** Shared comparison of the geometry store (via the legacy adapter) with the legacy parser. */
import { expect } from "vitest";
import { parseGDSII } from "../../src/lib/gds/GDSParser";
import { readGDSGeometry } from "../../src/lib/geometry/binaryReader";
import { toLegacyDocument } from "../../src/lib/geometry/legacyAdapter";
import type { BoundingBox, GDSDocument } from "../../src/types/gds";

function close(actual: number, expected: number, tolerance: number, label: string): void {
	if (Math.abs(actual - expected) > tolerance) {
		throw new Error(`${label}: ${actual} != ${expected} (tolerance ${tolerance})`);
	}
}

function closeBounds(
	actual: BoundingBox,
	expected: BoundingBox,
	tolerance: number,
	label: string,
): void {
	for (const key of ["minX", "minY", "maxX", "maxY"] as const)
		close(actual[key], expected[key], tolerance, `${label}.${key}`);
}

export interface EquivalenceSummary {
	cells: number;
	polygons: number;
	vertices: number;
	pathPolygons: number;
	maxPathVertexError: number;
	instances: number;
}

/** Throws with a precise location on the first mismatch. */
export function expectLegacyEquivalent(
	adapted: GDSDocument,
	legacy: GDSDocument,
): EquivalenceSummary {
	const summary: EquivalenceSummary = {
		cells: 0,
		polygons: 0,
		vertices: 0,
		pathPolygons: 0,
		maxPathVertexError: 0,
		instances: 0,
	};
	expect(adapted.name).toBe(legacy.name);
	expect(adapted.units).toEqual(legacy.units);
	expect(adapted.topCells).toEqual(legacy.topCells);
	expect([...adapted.cells.keys()]).toEqual([...legacy.cells.keys()]);
	expect([...adapted.layers.entries()]).toEqual([...legacy.layers.entries()]);
	expect(adapted.diagnostics).toEqual(legacy.diagnostics);

	const extent = Math.max(
		1,
		legacy.boundingBox.maxX - legacy.boundingBox.minX,
		legacy.boundingBox.maxY - legacy.boundingBox.minY,
	);
	// Rotation matrices: the store snaps quarter turns exactly, the legacy parser uses cos(90 deg) = 6e-17.
	const boundsTolerance =
		1e-9 * Math.max(extent, Math.abs(legacy.boundingBox.minX), Math.abs(legacy.boundingBox.maxX)) +
		1e-6;
	closeBounds(adapted.boundingBox, legacy.boundingBox, boundsTolerance, "document.boundingBox");

	for (const [name, legacyCell] of legacy.cells) {
		const cell = adapted.cells.get(name);
		if (!cell) throw new Error(`missing cell ${name}`);
		summary.cells++;
		const cellExtent = Math.max(
			1,
			legacyCell.boundingBox.maxX - legacyCell.boundingBox.minX,
			legacyCell.boundingBox.maxY - legacyCell.boundingBox.minY,
		);
		// Float32 origin-relative positions: one float32 ulp of the cell extent for non-integer PATH vertices.
		const pathTolerance = 1.2e-7 * cellExtent + 1e-6;
		expect(cell.polygons.length, `${name} polygons`).toBe(legacyCell.polygons.length);
		legacyCell.polygons.forEach((expected, index) => {
			const actual = cell.polygons[index];
			const label = `${name}.polygons[${index}]`;
			if (!actual) throw new Error(`${label} missing`);
			expect(actual.layer, label).toBe(expected.layer);
			expect(actual.datatype, label).toBe(expected.datatype);
			expect(actual.sourceType, label).toBe(expected.sourceType);
			expect(actual.points.length, `${label} vertex count`).toBe(expected.points.length);
			summary.polygons++;
			summary.vertices += expected.points.length;
			if (expected.sourceType === "path") {
				summary.pathPolygons++;
				expected.points.forEach((point, v) => {
					const p = actual.points[v];
					if (!p) throw new Error(`${label}.points[${v}] missing`);
					const error = Math.max(Math.abs(p.x - point.x), Math.abs(p.y - point.y));
					summary.maxPathVertexError = Math.max(summary.maxPathVertexError, error);
					close(p.x, point.x, pathTolerance, `${label}.points[${v}].x`);
					close(p.y, point.y, pathTolerance, `${label}.points[${v}].y`);
				});
				closeBounds(
					actual.boundingBox,
					expected.boundingBox,
					pathTolerance,
					`${label}.boundingBox`,
				);
			} else {
				expect(actual.points, `${label} points`).toEqual(expected.points);
				expect(actual.boundingBox, `${label} bbox`).toEqual(expected.boundingBox);
			}
		});
		expect(
			cell.texts.map(({ id: _id, ...rest }) => rest),
			`${name} texts`,
		).toEqual(legacyCell.texts.map(({ id: _id, ...rest }) => rest));

		const legacyRefs = legacyCell.references ?? [];
		const refs = cell.references ?? [];
		expect(refs.length, `${name} references`).toBe(legacyRefs.length);
		legacyRefs.forEach((expected, index) => {
			const actual = refs[index];
			const label = `${name}.references[${index}]`;
			if (!actual) throw new Error(`${label} missing`);
			expect(actual.cellRef, label).toBe(expected.cellRef);
			expect([actual.x, actual.y], label).toEqual([expected.x, expected.y]);
			expect(actual.rotation, label).toBe(expected.rotation);
			expect(actual.mirror, label).toBe(expected.mirror);
			expect(actual.magnification, label).toBe(expected.magnification);
			expect(actual.arrayCols, label).toBe(expected.arrayCols);
			expect(actual.arrayRows, label).toBe(expected.arrayRows);
			if (expected.arrayColumnVector && expected.arrayRowVector) {
				close(
					actual.arrayColumnVector?.x ?? Number.NaN,
					expected.arrayColumnVector.x,
					1e-6,
					`${label}.col.x`,
				);
				close(
					actual.arrayColumnVector?.y ?? Number.NaN,
					expected.arrayColumnVector.y,
					1e-6,
					`${label}.col.y`,
				);
				close(
					actual.arrayRowVector?.x ?? Number.NaN,
					expected.arrayRowVector.x,
					1e-6,
					`${label}.row.x`,
				);
				close(
					actual.arrayRowVector?.y ?? Number.NaN,
					expected.arrayRowVector.y,
					1e-6,
					`${label}.row.y`,
				);
			}
		});
		expect(cell.instances.length, `${name} instances`).toBe(legacyCell.instances.length);
		summary.instances += legacyCell.instances.length;
		legacyCell.instances.forEach((expected, index) => {
			const actual = cell.instances[index];
			if (!actual) throw new Error(`${name}.instances[${index}] missing`);
			close(actual.x, expected.x, 1e-6, `${name}.instances[${index}].x`);
			close(actual.y, expected.y, 1e-6, `${name}.instances[${index}].y`);
		});
		const cellBoundsTolerance =
			1e-9 *
				Math.max(
					cellExtent,
					Math.abs(legacyCell.boundingBox.minX),
					Math.abs(legacyCell.boundingBox.maxX),
				) +
			1e-6 +
			(summary.pathPolygons > 0 ? pathTolerance : 0);
		closeBounds(
			cell.boundingBox,
			legacyCell.boundingBox,
			cellBoundsTolerance,
			`${name}.boundingBox`,
		);
		expect(cell.skipInMinimap, `${name}.skipInMinimap`).toBe(legacyCell.skipInMinimap);
	}
	return summary;
}

export async function compareWithLegacy(
	bytes: Uint8Array,
	name = "test.gds",
): Promise<EquivalenceSummary> {
	const geometry = readGDSGeometry(bytes);
	const { document: legacy } = await parseGDSII(bytes.slice().buffer, name);
	return expectLegacyEquivalent(toLegacyDocument(geometry), legacy);
}
