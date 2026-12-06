import { describe, expect, it } from "vitest";
import { pathToPolygon } from "../../src/lib/gds/pathToPolygon";
import {
	composeReferenceAffine,
	identityAffine,
	writeReferenceAffine,
} from "../../src/lib/geometry/affine";
import { readGDSGeometry } from "../../src/lib/geometry/binaryReader";
import { occurrenceBBox, resolveInstancePath } from "../../src/lib/geometry/instancePath";
import { legacyPolygons, toLegacyDocument } from "../../src/lib/geometry/legacyAdapter";
import {
	type LayoutGeometry,
	POLY_FLAG_POLYLINE,
	REF_FLAG_ABSOLUTE_ANGLE,
	REF_FLAG_ABSOLUTE_MAGNIFICATION,
	REF_FLAG_MIRROR,
	type ReferenceTable,
} from "../../src/lib/geometry/types";
import {
	composeGDSHierarchyTransform,
	type GDSHierarchyTransform,
	IDENTITY_GDS_HIERARCHY_TRANSFORM,
} from "../../src/lib/layout/AffineTransform";
import { GDSWriter, type XY } from "./gdsWriter";

function cellByName(geometry: LayoutGeometry, name: string) {
	const id = geometry.idByName.get(name);
	if (id === undefined) throw new Error(`no cell ${name}`);
	return geometry.cells[id] as LayoutGeometry["cells"][number];
}

function bbox(array: ArrayLike<number>): number[] {
	return Array.from(array).map((value) => Math.round(value * 1e9) / 1e9 + 0);
}

describe("PATH round trip", () => {
	const spines: XY[][] = [
		[
			[0, 0],
			[1000, 0],
			[1000, 700],
		],
		[
			[0, 100],
			[500, 400],
			[900, 100],
		],
		[
			[-300, 200],
			[300, 200],
			[300, 900],
			[-50, 900],
		],
	];

	for (const pathType of [0, 1, 2]) {
		it(`pathtype ${pathType}: stored outline equals pathToPolygon output`, () => {
			const gds = new GDSWriter().beginLibrary();
			gds.beginCell("P");
			for (const spine of spines) gds.path(1, 0, spine, 40, pathType);
			gds.endCell();
			const geometry = readGDSGeometry(gds.endLibrary().bytes());
			const polygons = legacyPolygons(geometry, cellByName(geometry, "P"));
			spines.forEach((spine, index) => {
				const expected = pathToPolygon(
					spine.map(([x, y]) => ({ x, y })),
					40,
					pathType,
				);
				const actual = polygons[index]?.points ?? [];
				expect(actual.length).toBe(expected.length);
				expected.forEach((point, v) => {
					expect(actual[v]?.x).toBeCloseTo(point.x, 3);
					expect(actual[v]?.y).toBeCloseTo(point.y, 3);
				});
			});
		});
	}

	it("pathtype 4 and absolute width are reported unsupported (main-branch parser rules)", () => {
		const gds = new GDSWriter().beginLibrary();
		gds
			.beginCell("P")
			.path(
				1,
				0,
				[
					[0, 0],
					[1000, 0],
				],
				100,
				4,
				{ begin: 30, end: 70 },
			)
			.path(
				1,
				0,
				[
					[0, 0],
					[100, 0],
				],
				-20,
				0,
			)
			.endCell();
		const geometry = readGDSGeometry(gds.endLibrary().bytes());
		const batch = cellByName(geometry, "P").batches[0];
		// Flush outline (extensions not applied), like the legacy parser.
		expect(bbox(batch?.polygonBBox.subarray(0, 4) ?? [])).toEqual([0, -50, 1000, 50]);
		// Absolute width renders with |WIDTH|; the magnification exemption stays unsupported.
		expect(bbox(batch?.polygonBBox.subarray(4, 8) ?? [])).toEqual([0, -10, 100, 10]);
		expect(geometry.diagnostics.unsupportedElements).toEqual({
			"PATH type 4": 1,
			"absolute-width PATH": 1,
		});
	});

	it("zero-width PATH is a polyline: outline edges with one zero-length pad, no triangles", () => {
		const gds = new GDSWriter().beginLibrary();
		gds
			.beginCell("P")
			.path(
				3,
				0,
				[
					[0, 0],
					[10, 10],
					[20, 0],
				],
				0,
			)
			.endCell();
		const geometry = readGDSGeometry(gds.endLibrary().bytes());
		const batch = cellByName(geometry, "P").batches[0];
		expect(batch?.polygonFlags[0]).toBe(POLY_FLAG_POLYLINE);
		expect(batch?.triangles.length).toBe(0);
		expect([...(batch?.edges ?? [])]).toEqual([0, 1, 1, 2, 2, 2]);
	});
});

describe("absolute STRANS in hierarchical and occurrence bboxes", () => {
	const leaf = (gds: GDSWriter) => gds.beginCell("LEAF").rect(1, 0, 0, 0, 100, 10).endCell();

	it("relative angle composes; absolute angle does not", () => {
		const relative = new GDSWriter().beginLibrary();
		leaf(relative);
		relative.beginCell("MID").sref("LEAF", 0, 0).endCell();
		relative.beginCell("TOP").sref("MID", 1000, 0, { angle: 90 }).endCell();
		const r = readGDSGeometry(relative.endLibrary().bytes());
		expect(bbox(cellByName(r, "TOP").hierarchicalBBox)).toEqual([990, 0, 1000, 100]);

		const absolute = new GDSWriter().beginLibrary();
		leaf(absolute);
		absolute.beginCell("MID").sref("LEAF", 0, 0, { absAngle: true, angle: 0 }).endCell();
		absolute.beginCell("TOP").sref("MID", 1000, 0, { angle: 90 }).endCell();
		const a = readGDSGeometry(absolute.endLibrary().bytes());
		expect(cellByName(a, "TOP").subtreeHasAbsoluteTransform).toBe(true);
		expect(cellByName(a, "MID").subtreeHasAbsoluteTransform).toBe(true);
		expect(cellByName(a, "LEAF").subtreeHasAbsoluteTransform).toBe(false);
		expect(bbox(cellByName(a, "MID").hierarchicalBBox)).toEqual([0, 0, 100, 10]);
		expect(bbox(cellByName(a, "TOP").hierarchicalBBox)).toEqual([1000, 0, 1100, 10]);
		const resolved = resolveInstancePath(a, a.idByName.get("TOP") as number, "/@0/@0");
		expect(resolved.ok && bbox(occurrenceBBox(a, resolved.value))).toEqual([1000, 0, 1100, 10]);
		// The legacy document ignores the flag (documented deviation).
		expect(toLegacyDocument(a).cells.get("TOP")?.boundingBox).toEqual({
			minX: 1000,
			minY: 0,
			maxX: 1100,
			maxY: 10,
		});
	});

	it("absolute magnification replaces the inherited scale; translation still scales", () => {
		const gds = new GDSWriter().beginLibrary();
		leaf(gds);
		gds.beginCell("MID").sref("LEAF", 50, 0, { absMag: true, mag: 1 }).endCell();
		gds.beginCell("TOP").sref("MID", 1000, 0, { mag: 2 }).endCell();
		const geometry = readGDSGeometry(gds.endLibrary().bytes());
		expect(bbox(cellByName(geometry, "TOP").hierarchicalBBox)).toEqual([1100, 0, 1200, 10]);
	});

	it("reflection still composes under an absolute angle", () => {
		const gds = new GDSWriter().beginLibrary();
		leaf(gds);
		gds.beginCell("MID").sref("LEAF", 0, 0, { absAngle: true, angle: 90 }).endCell();
		gds.beginCell("TOP").sref("MID", 0, 0, { mirror: true }).endCell();
		const geometry = readGDSGeometry(gds.endLibrary().bytes());
		// World linear = Rot(90) * F: (x, y) -> (y, x).
		expect(bbox(cellByName(geometry, "TOP").hierarchicalBBox)).toEqual([0, 0, 10, 100]);
	});

	it("AREF lattice follows the parent rotation while elements keep an absolute angle", () => {
		const gds = new GDSWriter().beginLibrary();
		leaf(gds);
		gds
			.beginCell("MID")
			.aref("LEAF", 3, 1, [0, 0], [300, 0], [0, 50], { absAngle: true, angle: 0 })
			.endCell();
		gds.beginCell("TOP").sref("MID", 0, 0, { angle: 90 }).endCell();
		const geometry = readGDSGeometry(gds.endLibrary().bytes());
		expect(bbox(cellByName(geometry, "TOP").hierarchicalBBox)).toEqual([0, 0, 100, 210]);
		const top = geometry.idByName.get("TOP") as number;
		const element = resolveInstancePath(geometry, top, "/@0/@0[2,0]");
		expect(element.ok && bbox(occurrenceBBox(geometry, element.value))).toEqual([0, 200, 100, 210]);
		const whole = resolveInstancePath(geometry, top, "/@0/@0");
		expect(whole.ok && whole.value.wholeArray).toBe(true);
		expect(whole.ok && bbox(occurrenceBBox(geometry, whole.value))).toEqual([0, 0, 100, 210]);
	});
});

describe("AREF stays compact", () => {
	const build = (cols: number, rows: number) => {
		const gds = new GDSWriter().beginLibrary();
		gds.beginCell("DOT").rect(1, 0, 0, 0, 4, 4).endCell();
		gds
			.beginCell("TOP")
			.aref("DOT", cols, rows, [0, 0], [10 * cols, 0], [0, 10 * rows])
			.endCell();
		return readGDSGeometry(gds.endLibrary().bytes());
	};

	it("1000 x 100 AREF uses O(1) reference storage", () => {
		const big = build(1000, 100);
		const small = build(2, 2);
		const top = cellByName(big, "TOP");
		expect(top.references.count).toBe(1);
		expect(big.statistics.references).toBe(1);
		expect(big.statistics.arrayElements).toBe(100_000);
		expect(big.statistics.typedArrayBytes).toBe(small.statistics.typedArrayBytes);
		expect([top.references.cols[0], top.references.rows[0]]).toEqual([1000, 100]);
		expect([...top.references.colVector]).toEqual([10, 0]);
		expect([...top.references.rowVector]).toEqual([0, 10]);
		expect(bbox(top.hierarchicalBBox)).toEqual([0, 0, 9994, 994]);
		const last = resolveInstancePath(big, top.id, "/@0[999,99]");
		expect(last.ok && [...last.value.worldAffine]).toEqual([1, 0, 0, 1, 9990, 990]);
		// The adapter expands only for the legacy renderer, and only on request.
		const compact = toLegacyDocument(big, { expandArrays: false }).cells.get("TOP");
		expect(compact?.instances.length).toBe(0);
		expect(compact?.references?.[0]?.arrayCols).toBe(1000);
		expect(toLegacyDocument(big).cells.get("TOP")?.instances.length).toBe(100_000);
	});
});

describe("composeReferenceAffine matches composeGDSHierarchyTransform", () => {
	it("agrees on random nested chains with mirror and absolute flags", () => {
		let seed = 12345;
		const random = () => {
			seed = (seed * 1103515245 + 12345) % 2 ** 31;
			return seed / 2 ** 31;
		};
		const angles = [0, 90, 180, 270, 30, 137.1155, 263.02];
		for (let trial = 0; trial < 200; trial++) {
			let canonical = IDENTITY_GDS_HIERARCHY_TRANSFORM as GDSHierarchyTransform;
			let world: Float64Array = identityAffine();
			for (let depth = 0; depth < 4; depth++) {
				const reference = {
					x: Math.round(random() * 2000 - 1000),
					y: Math.round(random() * 2000 - 1000),
					rotationDegrees: angles[Math.floor(random() * angles.length)] as number,
					reflectAcrossX: random() < 0.5,
					magnification: [1, 2, 0.5][Math.floor(random() * 3)] as number,
					absoluteRotation: random() < 0.3,
					absoluteMagnification: random() < 0.3,
				};
				canonical = composeGDSHierarchyTransform(canonical, reference);
				const refs = {
					affine: new Float64Array(6),
					flags: Uint8Array.of(
						(reference.reflectAcrossX ? REF_FLAG_MIRROR : 0) |
							(reference.absoluteMagnification ? REF_FLAG_ABSOLUTE_MAGNIFICATION : 0) |
							(reference.absoluteRotation ? REF_FLAG_ABSOLUTE_ANGLE : 0),
					),
					rotation: Float64Array.of(reference.rotationDegrees),
					magnification: Float64Array.of(reference.magnification),
				} as unknown as ReferenceTable;
				writeReferenceAffine(
					refs.affine,
					0,
					reference.x,
					reference.y,
					reference.rotationDegrees,
					reference.reflectAcrossX,
					reference.magnification,
				);
				world = composeReferenceAffine(world, refs, 0);
				const { a, b, c, d, e, f } = canonical.affine;
				[a, b, c, d, e, f].forEach((value, k) => {
					expect(Math.abs((world[k] as number) - value)).toBeLessThan(
						1e-6 * Math.max(1, Math.abs(value)),
					);
				});
			}
		}
	});
});
