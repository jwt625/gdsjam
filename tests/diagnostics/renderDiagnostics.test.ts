import { describe, expect, it } from "vitest";
import {
	buildRenderDiagnostics,
	failedRenderDiagnostics,
	renderStatusMessage,
} from "../../src/lib/diagnostics/renderDiagnostics";
import type { Cell, GDSDocument } from "../../src/types/gds";

const box = { minX: 0, minY: 0, maxX: 1, maxY: 1 };
const cell = (name: string, refs: string[] = []): Cell => ({
	name,
	polygons: [],
	texts: [],
	instances: refs.map((cellRef, index) => ({
		id: String(index),
		cellRef,
		x: 0,
		y: 0,
		rotation: 0,
		mirror: false,
		magnification: 1,
		boundingBox: box,
	})),
	boundingBox: box,
	skipInMinimap: false,
});

const documentWith = (cells: Cell[]): GDSDocument => ({
	name: "fixture",
	cells: new Map(cells.map((value) => [value.name, value])),
	layers: new Map(),
	topCells: [cells[0]?.name ?? ""],
	boundingBox: box,
	units: { database: 1e-9, user: 1e-6 },
	diagnostics: {
		unsupportedElements: {},
		unsupported: { count: 0, details: [] },
		malformed: { count: 0, details: [] },
		unresolvedReferences: { count: 0, details: [] },
		referenceCycles: { count: 0, details: [] },
		degenerate: { skipped: 0, zeroArea: 0, details: [] },
	},
});

describe("render diagnostics", () => {
	it("reports complete for a fully represented document", () => {
		const result = buildRenderDiagnostics(documentWith([cell("TOP")]), { renderedPolygons: 4 });
		expect(result.status).toBe("complete");
		expect(renderStatusMessage(result)).toBe("Render complete");
	});

	it("reports unresolved references and bounded cycles", () => {
		const unresolved = buildRenderDiagnostics(documentWith([cell("TOP", ["MISSING"])]), {
			renderedPolygons: 0,
		});
		expect(unresolved.status).toBe("partial-unresolved");

		const cyclic = buildRenderDiagnostics(documentWith([cell("A", ["B"]), cell("B", ["A"])]), {
			renderedPolygons: 0,
		});
		expect(cyclic.status).toBe("partial-cycle");
		expect(cyclic.issues).toHaveLength(1);
	});

	it("represents failures explicitly", () => {
		const result = failedRenderDiagnostics(new Error("GPU allocation failed"));
		expect(result.status).toBe("failed");
		expect(result.issues[0]?.message).toBe("GPU allocation failed");
	});

	it("uses typed parser diagnostics and exposes malformed state", () => {
		const document = documentWith([cell("TOP")]);
		document.diagnostics.malformed = {
			count: 1,
			details: [
				{
					code: "malformed-element",
					cellName: "TOP",
					elementType: "BOUNDARY",
					recordIndex: 42,
					message: "BOUNDARY is missing ENDEL",
				},
			],
		};
		const result = buildRenderDiagnostics(document, { renderedPolygons: 0 });
		expect(result.status).toBe("partial-malformed");
		expect(result.issues[0]).toMatchObject({ code: "malformed" });
		expect(renderStatusMessage(result)).toContain("incomplete");
	});

	it("keeps zero-area polygons informational: complete status, notes only", () => {
		const document = documentWith([cell("TOP")]);
		document.diagnostics.degenerate = {
			skipped: 1,
			zeroArea: 2,
			details: [
				{
					code: "degenerate-polygon",
					cellName: "$$$CONTEXT_INFO$$$",
					elementType: "BOUNDARY",
					recordIndex: 6,
					message: "BOUNDARY has fewer than three unique points (zero area, skipped)",
				},
			],
		};
		const result = buildRenderDiagnostics(document, { renderedPolygons: 4 });
		expect(result.status).toBe("complete");
		expect(result.issues).toEqual([]);
		expect(result.notes).toEqual([
			{
				code: "degenerate-polygon",
				message: "1 degenerate polygon skipped (fewer than three unique points)",
				count: 1,
			},
			{
				code: "zero-area-polygon",
				message: "2 zero-area polygons kept (collinear points)",
				count: 2,
			},
		]);
		expect(renderStatusMessage(result)).toBe("Render complete");

		// Notes ride along with real warnings without changing their status.
		const partial = buildRenderDiagnostics(documentWith([cell("TOP", ["MISSING"])]), {
			renderedPolygons: 0,
		});
		expect(partial.status).toBe("partial-unresolved");
		expect(partial.notes).toEqual([]);
	});

	it("reports parser-owned unsupported elements", () => {
		const document = documentWith([cell("TOP")]);
		document.diagnostics.unsupportedElements = { NODE: 2, TEXTNODE: 1, "PATH type 4": 1 };
		const result = buildRenderDiagnostics(document, { renderedPolygons: 0 });

		expect(result.status).toBe("partial-unsupported");
		expect(result.issues).toEqual([
			{
				code: "unsupported",
				message: "Unsupported NODE elements were not rendered",
				count: 2,
			},
			{
				code: "unsupported",
				message: "Unsupported TEXTNODE element was not rendered",
				count: 1,
			},
			{
				code: "unsupported",
				message: "Unsupported PATH type 4 element was drawn approximately",
				count: 1,
			},
		]);
	});
});
