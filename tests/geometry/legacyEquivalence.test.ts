import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseGDSII } from "../../src/lib/gds/GDSParser";
import { readGDSGeometry } from "../../src/lib/geometry/binaryReader";
import { toLegacyDocument } from "../../src/lib/geometry/legacyAdapter";
import { GDSWriter } from "./gdsWriter";
import { compareWithLegacy } from "./legacyEquivalence";

const fixtureRoot = resolve(process.cwd(), "tests/fixtures");

async function findGDSFiles(directory: string): Promise<string[]> {
	const entries = await readdir(directory, { withFileTypes: true });
	const files: string[] = [];
	for (const entry of entries) {
		const path = resolve(directory, entry.name);
		if (entry.isDirectory()) files.push(...(await findGDSFiles(path)));
		else if (entry.name.endsWith(".gds")) files.push(path);
	}
	return files.sort();
}

const fixtureFiles = await findGDSFiles(fixtureRoot);

describe("geometry store matches the legacy parser on committed fixtures", () => {
	it("finds the committed GDS fixtures", () => {
		expect(fixtureFiles.length).toBeGreaterThanOrEqual(7);
	});

	for (const file of fixtureFiles) {
		it(basename(file), async () => {
			const bytes = new Uint8Array(await readFile(file));
			const summary = await compareWithLegacy(bytes, basename(file));
			expect(summary.cells).toBeGreaterThan(0);
		});
	}
});

describe("geometry store matches the legacy parser on synthetic element coverage", () => {
	it("BOUNDARY, BOX, TEXT, PATH (types 0/1/2, zero width), SREF, AREF, NODE, degenerate and unresolved", async () => {
		const gds = new GDSWriter().beginLibrary("SYNTH");
		gds
			.beginCell("LEAF")
			.rect(1, 0, 0, 0, 100, 50)
			.box(7, 3, 10, 10, 30, 20)
			.text(12, 4, 5, 5, "leaf-label")
			.endCell();
		gds
			.beginCell("PATHS")
			.path(
				2,
				0,
				[
					[0, 0],
					[1000, 0],
					[1000, 700],
				],
				40,
				0,
			)
			.path(
				2,
				1,
				[
					[0, 100],
					[500, 400],
				],
				30,
				1,
			)
			.path(
				2,
				2,
				[
					[0, 200],
					[300, 200],
					[300, 900],
					[-50, 900],
				],
				25,
				2,
			)
			.path(
				3,
				0,
				[
					[0, 0],
					[10, 10],
					[20, 0],
				],
				0,
				0,
			)
			.endCell();
		gds
			.beginCell("BAD")
			.boundary(
				4,
				0,
				[
					[0, 0],
					[10, 0],
					[0, 0],
				],
				false,
			)
			.boundary(4, 0, [
				[0, 0],
				[10, 0],
				[20, 0],
				[5, 0],
			])
			.node(5, [[0, 0]])
			.sref("MISSING", 0, 0)
			.endCell();
		gds
			.beginCell("TOP")
			.sref("LEAF", 1000, 2000, { angle: 90, mirror: true, mag: 2 })
			.sref("LEAF", -500, 0, { angle: 30 })
			.aref("LEAF", 4, 3, [0, 0], [800, 100], [-60, 450], { angle: 180 })
			.sref("PATHS", 5000, 5000)
			.sref("BAD", 0, -3000)
			.endCell();
		const bytes = gds.endLibrary().bytes();
		const summary = await compareWithLegacy(bytes);
		expect(summary.pathPolygons).toBe(4);
		expect(summary.instances).toBe(4 + 12 + 1);
	});

	it("multiple top cells and a context cell", async () => {
		const gds = new GDSWriter().beginLibrary("TOPS");
		gds.beginCell("A").rect(1, 0, 0, 0, 10, 10).sref("B", 100, 0).endCell();
		gds.beginCell("B").rect(1, 0, 0, 0, 5, 5).endCell();
		gds.beginCell("C").rect(2, 0, -100, -100, 0, 0).endCell();
		gds.beginCell("D").sref("C", 0, 0).endCell();
		gds.beginCell("$$$CONTEXT_INFO$$$").sref("D", 0, 0).sref("C", 0, 0).endCell();
		const bytes = gds.endLibrary().bytes();
		const summary = await compareWithLegacy(bytes);
		expect(summary.cells).toBe(5);
		// Context cells are never top cells (DevLog-008-01 decision), in both parsers.
		expect(toLegacyDocument(readGDSGeometry(bytes)).topCells).toEqual(["A", "D"]);
	});

	it("a library with only a context cell keeps it as the top cell", async () => {
		const gds = new GDSWriter().beginLibrary("ONLY_CONTEXT");
		gds.beginCell("$$$CONTEXT_INFO$$$").rect(1, 0, 0, 0, 10, 10).endCell();
		const bytes = gds.endLibrary().bytes();
		await compareWithLegacy(bytes);
		expect(toLegacyDocument(readGDSGeometry(bytes)).topCells).toEqual(["$$$CONTEXT_INFO$$$"]);
	});

	it("reference cycles: each cell is evaluated as root and stops at a repeated cell", async () => {
		const gds = new GDSWriter().beginLibrary("CYCLE");
		gds.beginCell("A").rect(1, 0, 0, 0, 10, 10).sref("B", 100, 0).endCell();
		gds.beginCell("B").rect(1, 0, 0, 0, 5, 5).sref("A", 0, 100).endCell();
		gds.beginCell("TOP").sref("A", 0, 0).endCell();
		const bytes = gds.endLibrary().bytes();
		const geometry = readGDSGeometry(bytes);
		const { document: legacy } = await parseGDSII(bytes.slice().buffer, "cycle.gds");
		const adapted = toLegacyDocument(geometry);
		expect(adapted.diagnostics).toEqual(legacy.diagnostics);
		expect(adapted.diagnostics.referenceCycles.count).toBe(1);
		expect(adapted.topCells).toEqual(legacy.topCells);
		expect(adapted.cells.get("A")?.boundingBox).toEqual({ minX: 0, minY: 0, maxX: 105, maxY: 10 });
		expect(adapted.cells.get("B")?.boundingBox).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 110 });
		for (const name of ["A", "B", "TOP"]) {
			expect(adapted.cells.get(name)?.boundingBox, name).toEqual(
				legacy.cells.get(name)?.boundingBox,
			);
		}
	});
});

// Optional large-file evidence on local, untracked layouts: GDSJAM_LOCAL_GDS=a.gds:b.gds
const localFiles = (process.env.GDSJAM_LOCAL_GDS ?? "")
	.split(":")
	.filter((file) => file && existsSync(file));
describe.skipIf(localFiles.length === 0)(
	"geometry store matches the legacy parser on local layouts",
	() => {
		for (const file of localFiles) {
			it(basename(file), { timeout: 600_000 }, async () => {
				const summary = await compareWithLegacy(
					new Uint8Array(await readFile(file)),
					basename(file),
				);
				console.log(`[equivalence] ${basename(file)} ${JSON.stringify(summary)}`);
				expect(summary.cells).toBeGreaterThan(0);
			});
		}
	},
);
