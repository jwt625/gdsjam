import { describe, expect, it } from "vitest";
import {
	classifyRing,
	DEGENERATE_DETAIL_LIMIT,
} from "../../src/lib/diagnostics/degenerateGeometry";
import { buildRenderDiagnostics } from "../../src/lib/diagnostics/renderDiagnostics";
import { parseGDSII } from "../../src/lib/gds/GDSParser";
import { readGDSGeometry } from "../../src/lib/geometry/binaryReader";
import { toLegacyDocument } from "../../src/lib/geometry/legacyAdapter";
import { GDSWriter, type XY } from "../geometry/gdsWriter";
import { compareWithLegacy } from "../geometry/legacyEquivalence";

const ring = (points: XY[]) => classifyRing(points.flat(), 0, points.length);

describe("classifyRing", () => {
	it("separates too few points, collinear and proper rings", () => {
		expect(ring([])).toBe("too-few-points");
		// KLayout context-info carrier: five copies of (0, 0).
		expect(ring(Array.from({ length: 5 }, (): XY => [0, 0]))).toBe("too-few-points");
		expect(
			ring([
				[0, 0],
				[10, 0],
				[0, 0],
				[10, 0],
			]),
		).toBe("too-few-points");
		expect(
			ring([
				[0, 0],
				[10, 0],
				[20, 0],
				[0, 0],
			]),
		).toBe("collinear");
		expect(
			ring([
				[0, 0],
				[10, 10],
				[30, 30],
				[-5, -5],
			]),
		).toBe("collinear");
		expect(
			ring([
				[0, 0],
				[10, 0],
				[10, 1],
				[0, 0],
			]),
		).toBe("none");
	});

	it("is exact for int32 coordinates whose cross products exceed 2^53", () => {
		expect(
			ring([
				[0, 0],
				[2_147_483_646, 2_147_483_644],
				[1_073_741_823, 1_073_741_822],
			]),
		).toBe("collinear");
		// Cross product -2: the float64 products round to the same value, the exact ones differ.
		expect(
			ring([
				[0, 0],
				[2_147_483_647, 2_147_483_645],
				[2_147_483_646, 2_147_483_644],
			]),
		).toBe("none");
	});
});

function degenerateLibrary(): Uint8Array {
	const gds = new GDSWriter().beginLibrary("DEGENERATE");
	gds.beginCell("$$$CONTEXT_INFO$$$");
	gds.boundary(
		0,
		0,
		Array.from({ length: 4 }, (): XY => [0, 0]),
	);
	gds.endCell();
	gds.beginCell("TOP");
	gds.rect(1, 0, 0, 0, 100, 50);
	gds.boundary(1, 0, [
		[0, 0],
		[40, 0],
	]);
	gds.boundary(2, 0, [
		[0, 0],
		[50, 0],
		[100, 0],
		[25, 0],
	]);
	gds.box(3, 0, 0, 0, 0, 20);
	gds.endCell();
	return gds.endLibrary().bytes();
}

describe("zero-area BOUNDARY and BOX", () => {
	it("are informational in both parsers and never make the render partial", async () => {
		const bytes = degenerateLibrary();
		const geometry = readGDSGeometry(bytes);
		expect(geometry.diagnostics.malformed.count).toBe(0);
		expect(geometry.diagnostics.degenerate).toMatchObject({ skipped: 3, zeroArea: 1 });
		expect(geometry.diagnostics.degenerate.details).toEqual([
			expect.objectContaining({
				code: "degenerate-polygon",
				cellName: "$$$CONTEXT_INFO$$$",
				elementType: "BOUNDARY",
			}),
			expect.objectContaining({
				code: "degenerate-polygon",
				cellName: "TOP",
				elementType: "BOUNDARY",
			}),
			expect.objectContaining({
				code: "zero-area-polygon",
				cellName: "TOP",
				elementType: "BOUNDARY",
			}),
			expect.objectContaining({ code: "degenerate-polygon", cellName: "TOP", elementType: "BOX" }),
		]);
		// The rectangle and the collinear ring are kept; the three rings without three points are not.
		const top = geometry.cells[geometry.idByName.get("TOP") as number];
		expect(top?.polygonCount).toBe(2);

		// Same counts, details and kept polygons in the legacy parser.
		await compareWithLegacy(bytes, "degenerate.gds");

		for (const document of [
			toLegacyDocument(geometry),
			(await parseGDSII(bytes.slice().buffer, "degenerate.gds")).document,
		]) {
			const diagnostics = buildRenderDiagnostics(document, { renderedPolygons: 2 });
			expect(diagnostics.status).toBe("complete");
			expect(diagnostics.issues).toEqual([]);
			expect(diagnostics.notes).toEqual([
				{
					code: "degenerate-polygon",
					message: "3 degenerate polygons skipped (fewer than three unique points)",
					count: 3,
				},
				{
					code: "zero-area-polygon",
					message: "1 zero-area polygon kept (collinear points)",
					count: 1,
				},
			]);
		}
	});

	it("caps details but keeps exact counts", () => {
		const gds = new GDSWriter().beginLibrary("MANY").beginCell("TOP");
		const total = DEGENERATE_DETAIL_LIMIT + 25;
		for (let i = 0; i < total; i++) gds.boundary(1, 0, [[i, 0]]);
		const geometry = readGDSGeometry(gds.endCell().endLibrary().bytes());
		expect(geometry.diagnostics.degenerate.skipped).toBe(total);
		expect(geometry.diagnostics.degenerate.details).toHaveLength(DEGENERATE_DETAIL_LIMIT);
	});

	it("a truncated BOUNDARY still makes the render partial", async () => {
		const full = degenerateLibrary();
		// Cut the library inside TOP's rectangle: after its XY record, before its ENDEL.
		const gds = new GDSWriter().beginLibrary("TRUNCATED").beginCell("TOP");
		gds.empty(0x08).int16(0x0d, 1).int16(0x0e, 0);
		gds.xy([
			[0, 0],
			[10, 0],
			[10, 10],
			[0, 0],
		]);
		const truncated = gds.bytes();
		expect(truncated.length).toBeLessThan(full.length);

		const geometry = readGDSGeometry(truncated);
		expect(geometry.diagnostics.malformed.details).toContainEqual(
			expect.objectContaining({ elementType: "BOUNDARY", message: "BOUNDARY is missing ENDEL" }),
		);
		const diagnostics = buildRenderDiagnostics(toLegacyDocument(geometry), {
			renderedPolygons: 0,
		});
		expect(diagnostics.status).toBe("partial-malformed");
		expect(diagnostics.issues).toContainEqual(
			expect.objectContaining({ code: "malformed", message: "BOUNDARY is missing ENDEL" }),
		);
	});
});
