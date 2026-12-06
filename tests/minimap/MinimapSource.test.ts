import { describe, expect, it } from "vitest";
import {
	composeGDSHierarchyTransform,
	IDENTITY_GDS_HIERARCHY_TRANSFORM,
	transformPoint,
} from "../../src/lib/layout/AffineTransform";
import {
	GDSDocumentMinimapSource,
	type MinimapDrawContext,
} from "../../src/lib/overlays2d/MinimapSource";
import type { BoundingBox, Cell, CellInstance, GDSDocument, Point } from "../../src/types/gds";
import { callsOf, createRecordingContext } from "../overlays/recordingContext";

const zeroBox: BoundingBox = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

function boxOf(points: Point[]): BoundingBox {
	return {
		minX: Math.min(...points.map((p) => p.x)),
		minY: Math.min(...points.map((p) => p.y)),
		maxX: Math.max(...points.map((p) => p.x)),
		maxY: Math.max(...points.map((p) => p.y)),
	};
}

function cell(
	name: string,
	polygons: { layer: number; points: Point[] }[],
	instances: Partial<CellInstance>[] = [],
	boundingBox?: BoundingBox,
): Cell {
	const polys = polygons.map((polygon, i) => ({
		id: `${name}-${i}`,
		layer: polygon.layer,
		datatype: 0,
		points: polygon.points,
		boundingBox: boxOf(polygon.points),
	}));
	return {
		name,
		polygons: polys,
		texts: [],
		instances: instances.map((instance, i) => ({
			id: `${name}-i${i}`,
			cellRef: "",
			x: 0,
			y: 0,
			rotation: 0,
			mirror: false,
			magnification: 1,
			boundingBox: zeroBox,
			...instance,
		})),
		boundingBox: boundingBox ?? (polys.length ? boxOf(polys.flatMap((p) => p.points)) : zeroBox),
		skipInMinimap: false,
	};
}

function documentOf(cells: Cell[], topCells: string[], boundingBox: BoundingBox): GDSDocument {
	return {
		name: "test",
		cells: new Map(cells.map((c) => [c.name, c])),
		layers: new Map([
			["1:0", { layer: 1, datatype: 0, color: "#ff0000", visible: true }],
			["2:0", { layer: 2, datatype: 0, color: "#00ff00", visible: true }],
		]),
		topCells,
		boundingBox,
		units: { database: 1e-9, user: 1e-6 },
		diagnostics: {
			unsupportedElements: {},
			unsupported: { count: 0, details: [] },
			malformed: { count: 0, details: [] },
			unresolvedReferences: { count: 0, details: [] },
			referenceCycles: { count: 0, details: [] },
		},
	};
}

const square = (size: number, x = 0, y = 0): Point[] => [
	{ x, y },
	{ x: x + size, y },
	{ x: x + size, y: y + size },
	{ x, y: y + size },
];

const draw = (
	doc: GDSDocument,
	world: BoundingBox,
	px = 100,
	visibility = new Map<string, boolean>(),
) => {
	const ctx = createRecordingContext();
	const stats = new GDSDocumentMinimapSource(doc).drawInto(
		ctx as unknown as MinimapDrawContext,
		world,
		px,
		px,
		visibility,
	);
	return { ctx, stats };
};

describe("GDSDocumentMinimapSource", () => {
	it("maps world to target pixels with Y up", () => {
		const doc = documentOf([cell("TOP", [{ layer: 1, points: square(10) }])], ["TOP"], {
			minX: 0,
			minY: 0,
			maxX: 10,
			maxY: 10,
		});
		const { ctx } = draw(doc, { minX: 0, minY: 0, maxX: 100, maxY: 100 });
		const points = ctx.calls
			.filter((call) => call.op === "moveTo" || call.op === "lineTo")
			.map((call) => call.args);
		expect(points).toEqual([
			[0, 100],
			[10, 100],
			[10, 90],
			[0, 90],
		]);
		expect(callsOf(ctx, "fill")[0]?.fillStyle).toBe("rgba(255, 0, 0, 0.8)");
	});

	it("honors absolute STRANS rotation through composeGDSHierarchyTransform", () => {
		// TOP -> MID rotated 90 degrees -> LEAF with absolute rotation 0 (stays unrotated).
		const leaf = cell("LEAF", [{ layer: 1, points: [...square(40, 0, 0)].slice(0, 3) }]);
		const mid = cell("MID", [], [{ cellRef: "LEAF", x: 10, y: 0, absoluteRotation: true }]);
		mid.boundingBox = { minX: 10, minY: 0, maxX: 50, maxY: 40 };
		const top = cell("TOP", [], [{ cellRef: "MID", x: 0, y: 0, rotation: 90 }]);
		top.boundingBox = { minX: -40, minY: 10, maxX: 0, maxY: 50 };
		const doc = documentOf([leaf, mid, top], ["TOP"], {
			minX: -100,
			minY: -100,
			maxX: 100,
			maxY: 100,
		});
		const { ctx } = draw(doc, { minX: -100, minY: -100, maxX: 100, maxY: 100 }, 200);

		const midTransform = composeGDSHierarchyTransform(IDENTITY_GDS_HIERARCHY_TRANSFORM, {
			x: 0,
			y: 0,
			rotationDegrees: 90,
		});
		const leafTransform = composeGDSHierarchyTransform(midTransform, {
			x: 10,
			y: 0,
			absoluteRotation: true,
		});
		const expected = (leaf.polygons[0]?.points ?? []).map((point) => {
			const world = transformPoint(leafTransform.affine, point);
			return [world.x + 100, 100 - world.y];
		});
		const drawn = ctx.calls
			.filter((call) => call.op === "moveTo" || call.op === "lineTo")
			.map((call) => call.args as number[]);
		expect(drawn).toHaveLength(expected.length);
		drawn.forEach((point, i) => {
			expect(point[0]).toBeCloseTo(expected[i]?.[0] ?? Number.NaN, 9);
			expect(point[1]).toBeCloseTo(expected[i]?.[1] ?? Number.NaN, 9);
		});
		// Origin moves to (0, 10) by the 90 degree parent, but the triangle is not rotated.
		expect(drawn[1]?.[0]).toBeCloseTo(140, 9);
		expect(drawn[1]?.[1]).toBeCloseTo(90, 9);
	});

	it("draws leaves of deep hierarchies (no depth cutoff, no skipped cells)", () => {
		const depth = 14;
		const cells: Cell[] = [cell("C0", [{ layer: 1, points: square(1000) }])];
		for (let i = 1; i <= depth; i++) {
			const c = cell(`C${i}`, [], [{ cellRef: `C${i - 1}`, x: 0, y: 0 }]);
			c.boundingBox = { minX: 0, minY: 0, maxX: 1000, maxY: 1000 };
			c.skipInMinimap = true; // the legacy flag must not create holes
			cells.push(c);
		}
		const doc = documentOf(cells, [`C${depth}`], { minX: 0, minY: 0, maxX: 1000, maxY: 1000 });
		const { stats } = draw(doc, { minX: 0, minY: 0, maxX: 1000, maxY: 1000 });
		expect(stats.polygons).toBe(1);
		expect(stats.proxies).toBe(0);
	});

	it("replaces sub-threshold occurrences by a box in the dominant visible layer color", () => {
		const tiny = cell("TINY", [
			{ layer: 1, points: square(1) },
			{ layer: 2, points: square(2, 1, 0) },
		]);
		const top = cell("TOP", [], [{ cellRef: "TINY", x: 500, y: 500 }]);
		top.boundingBox = { minX: 500, minY: 500, maxX: 503, maxY: 502 };
		const doc = documentOf([tiny, top], ["TOP"], { minX: 0, minY: 0, maxX: 1000, maxY: 1000 });

		const all = draw(doc, { minX: 0, minY: 0, maxX: 1000, maxY: 1000 });
		expect(all.stats.proxies).toBe(1);
		expect(all.stats.polygons).toBe(0);
		const proxy = callsOf(all.ctx, "fillRect")[0];
		expect(proxy?.fillStyle).toBe("rgba(0, 255, 0, 0.8)"); // layer 2 covers more area
		const [px, py, pw, ph] = proxy?.args as number[];
		expect(px).toBeCloseTo(50, 9);
		expect(py).toBeCloseTo(49.8, 9);
		expect([pw, ph]).toEqual([1, 1]); // at least one target pixel

		const hidden = draw(
			doc,
			{ minX: 0, minY: 0, maxX: 1000, maxY: 1000 },
			100,
			new Map([["2:0", false]]),
		);
		expect(callsOf(hidden.ctx, "fillRect")[0]?.fillStyle).toBe("rgba(255, 0, 0, 0.8)");

		const none = draw(
			doc,
			{ minX: 0, minY: 0, maxX: 1000, maxY: 1000 },
			100,
			new Map([
				["1:0", false],
				["2:0", false],
			]),
		);
		expect(callsOf(none.ctx, "fillRect")).toHaveLength(0);
	});

	it("draws an unexpanded dense AREF as one proxy and a coarse one per element", () => {
		const unit = cell("UNIT", [{ layer: 1, points: square(1) }]);
		const aref = (pitch: number): Partial<CellInstance> => ({
			cellRef: "UNIT",
			x: 0,
			y: 0,
			arrayCols: 100,
			arrayRows: 50,
			arrayColumnVector: { x: 100 * pitch, y: 0 },
			arrayRowVector: { x: 0, y: 50 * pitch },
		});
		const dense = documentOf(
			[unit, cell("TOP", [], [aref(2)], { minX: 0, minY: 0, maxX: 199, maxY: 99 })],
			["TOP"],
			{ minX: 0, minY: 0, maxX: 199, maxY: 99 },
		);
		const denseResult = draw(dense, { minX: 0, minY: 0, maxX: 200, maxY: 200 });
		expect(denseResult.stats.proxies).toBe(1);
		expect(callsOf(denseResult.ctx, "fillRect")[0]?.args).toEqual([0, 50.5, 99.5, 49.5]);

		const coarse = documentOf(
			[unit, cell("TOP", [], [aref(2)], { minX: 0, minY: 0, maxX: 199, maxY: 99 })],
			["TOP"],
			{ minX: 0, minY: 0, maxX: 199, maxY: 99 },
		);
		// 1 DBU = 5 target px: pitch 10 px, unit cell 5 px -> exact polygons.
		const coarseResult = draw(coarse, { minX: 0, minY: 0, maxX: 200, maxY: 200 }, 1000);
		expect(coarseResult.stats.polygons).toBe(100 * 50);
		expect(coarseResult.stats.proxies).toBe(0);
	});

	it("terminates on reference cycles and skips context-info children", () => {
		const a = cell("A", [{ layer: 1, points: square(100) }], [{ cellRef: "B" }]);
		const b = cell("B", [{ layer: 1, points: square(100) }], [{ cellRef: "A" }]);
		const context = cell("$$$CONTEXT_INFO$$$", [], [{ cellRef: "A" }]);
		context.boundingBox = { minX: 0, minY: 0, maxX: 100, maxY: 100 };
		const doc = documentOf([a, b, context], ["A", "$$$CONTEXT_INFO$$$"], {
			minX: 0,
			minY: 0,
			maxX: 100,
			maxY: 100,
		});
		const { stats } = draw(doc, { minX: 0, minY: 0, maxX: 100, maxY: 100 });
		expect(stats.polygons).toBe(2); // A and B once each; the context cell adds nothing
	});
});
