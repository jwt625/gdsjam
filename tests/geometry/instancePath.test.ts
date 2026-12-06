import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { readGDSGeometry } from "../../src/lib/geometry/binaryReader";
import {
	arrayElementPaths,
	childrenOf,
	decodeInstanceName,
	encodeInstanceName,
	occurrenceBBox,
	parseInstancePath,
	resolveInstancePath,
} from "../../src/lib/geometry/instancePath";
import { GDSWriter } from "./gdsWriter";

function synthetic() {
	const gds = new GDSWriter().beginLibrary();
	gds.beginCell("LEAF").rect(1, 0, 0, 0, 10, 10).endCell();
	gds
		.beginCell("MID")
		.sref("LEAF", 0, 0, { name: "mmi" })
		.sref("LEAF", 100, 0, { name: "arm" })
		.sref("LEAF", 200, 0, { name: "arm" })
		.sref("LEAF", 300, 0)
		.sref("LEAF", 400, 0, { name: "bad/name" })
		.aref("LEAF", 4, 2, [0, 100], [80, 100], [0, 140], { name: "dots" })
		.sref("MISSING", 0, 0, { name: "ghost" })
		.endCell();
	gds
		.beginCell("TOP")
		.sref("MID", 1000, 0, { name: "tx1" })
		.sref("MID", 0, 0, { name: "lo1", mirror: true })
		.endCell();
	gds.beginCell("$$$CONTEXT_INFO$$$").sref("TOP", 0, 0, { name: "META('x')" }).endCell();
	const geometry = readGDSGeometry(gds.endLibrary().bytes());
	return { geometry, top: geometry.idByName.get("TOP") as number };
}

describe("C1 instance paths", () => {
	it("parses segments, ordinals, and array suffixes", () => {
		expect(parseInstancePath("/")).toEqual([]);
		expect(parseInstancePath("")).toEqual([]);
		expect(parseInstancePath("/tx1/arm@1/@3/dots[2,1]")).toEqual([
			{ name: "tx1" },
			{ name: "arm", ordinal: 1 },
			{ ordinal: 3 },
			{ name: "dots", col: 2, row: 1 },
		]);
		expect(parseInstancePath("tx1")).toBeNull();
		expect(parseInstancePath("/a//b")).toBeNull();
		expect(parseInstancePath("/[1,2]")).toBeNull();
	});

	it("formats unique names, duplicated names, unnamed and unrepresentable names", () => {
		const { geometry, top } = synthetic();
		const tx1 = [...childrenOf(geometry, top)][0];
		expect(tx1?.path).toBe("/tx1");
		const segments = [...childrenOf(geometry, tx1?.childCellId as number, "/tx1")].map(
			(c) => c.path,
		);
		expect(segments).toEqual([
			"/tx1/mmi",
			"/tx1/arm@1",
			"/tx1/arm@2",
			"/tx1/@3",
			"/tx1/bad%2Fname",
			"/tx1/dots",
			"/tx1/ghost",
		]);
		expect(
			[...arrayElementPaths(geometry, tx1?.childCellId as number, 5, "/tx1")].map((e) => e.path),
		).toEqual([
			"/tx1/dots[0,0]",
			"/tx1/dots[1,0]",
			"/tx1/dots[2,0]",
			"/tx1/dots[3,0]",
			"/tx1/dots[0,1]",
			"/tx1/dots[1,1]",
			"/tx1/dots[2,1]",
			"/tx1/dots[3,1]",
		]);
		// Context-cell META properties are not instance names.
		const context = geometry.idByName.get("$$$CONTEXT_INFO$$$") as number;
		expect([...childrenOf(geometry, context)][0]?.segment).toBe("@0");
	});

	it("percent-encodes hostile instance names and round-trips them (C1 amendment)", () => {
		const names = [
			"a@b",
			"x[1,2]",
			"100%",
			"p/q",
			"%2F",
			"%40@%",
			"with space",
			"名前",
			"]]@@//%%[[",
		];
		const gds = new GDSWriter().beginLibrary();
		gds.beginCell("LEAF").rect(1, 0, 0, 0, 10, 10).endCell();
		gds.beginCell("TOP");
		names.forEach((name, i) => {
			gds.sref("LEAF", 100 * i, 0, { name });
		});
		gds
			.sref("LEAF", 0, 500, { name: "dup/x" })
			.sref("LEAF", 0, 600, { name: "dup/x" })
			.sref("LEAF", 0, 700, { name: "" });
		gds.endCell();
		const geometry = readGDSGeometry(gds.endLibrary().bytes());
		const top = geometry.idByName.get("TOP") as number;
		const paths = [...childrenOf(geometry, top)].map((child) => child.path);
		expect(paths).toEqual([
			"/a%40b",
			"/x%5B1,2%5D",
			"/100%25",
			"/p%2Fq",
			"/%252F",
			"/%2540%40%25",
			"/with space",
			"/名前",
			"/%5D%5D%40%40%2F%2F%25%25%5B%5B",
			"/dup%2Fx@9",
			"/dup%2Fx@10",
			"/@11",
		]);
		paths.forEach((path, i) => {
			const parsed = parseInstancePath(path);
			if (i < names.length) expect(parsed?.[0]?.name).toBe(names[i]);
			const resolved = resolveInstancePath(geometry, top, path);
			expect(resolved.ok && resolved.value.path).toBe(path);
			expect(resolved.ok && resolved.value.steps[0]?.refIndex).toBe(i);
		});
		expect(encodeInstanceName("a%b/c[d]e@f")).toBe("a%25b%2Fc%5Bd%5De%40f");
		expect(decodeInstanceName("a%25b%2fc%5Bd%5De%40f%20")).toBe("a%b/c[d]e@f%20");
	});

	it("enumerates children lazily", () => {
		const { geometry, top } = synthetic();
		const iterator = childrenOf(geometry, top);
		expect(iterator.next().value?.segment).toBe("tx1");
	});

	it("resolves to cell id and world affine, including mirrored parents and array elements", () => {
		const { geometry, top } = synthetic();
		const leaf = geometry.idByName.get("LEAF");
		const arm = resolveInstancePath(geometry, top, "/tx1/arm@2");
		expect(arm.ok && arm.value.cellId).toBe(leaf);
		expect(arm.ok && [...arm.value.worldAffine]).toEqual([1, 0, 0, 1, 1200, 0]);
		expect(arm.ok && arm.value.level).toBe(2);

		const mirrored = resolveInstancePath(geometry, top, "/lo1/dots[3,1]");
		expect(mirrored.ok && [...mirrored.value.worldAffine]).toEqual([1, 0, 0, -1, 60, -120]);
		expect(mirrored.ok && [...occurrenceBBox(geometry, mirrored.value)]).toEqual([
			60, -130, 70, -120,
		]);

		const whole = resolveInstancePath(geometry, top, "/tx1/dots");
		expect(whole.ok && whole.value.wholeArray).toBe(true);
		expect(whole.ok && [...occurrenceBBox(geometry, whole.value)]).toEqual([1000, 100, 1070, 130]);

		// Lenient input, canonical output.
		const lenient = resolveInstancePath(geometry, top, "/@0/@0");
		expect(lenient.ok && lenient.value.path).toBe("/tx1/mmi");
		const root = resolveInstancePath(geometry, top, "/");
		expect(root.ok && root.value.level).toBe(0);
		expect(root.ok && root.value.path).toBe("/");
	});

	it("reports precise failures", () => {
		const { geometry, top } = synthetic();
		const failure = (path: string) => {
			const result = resolveInstancePath(geometry, top, path);
			return result.ok ? null : [result.segmentIndex, result.error];
		};
		expect(failure("/tx1/arm")?.[1]).toMatch(/not unique/);
		expect(failure("/tx1/nope")?.[1]).toMatch(/no instance named/);
		expect(failure("/tx1/@99")?.[1]).toMatch(/no reference/);
		expect(failure("/tx1/mmi@1")?.[1]).toMatch(/is not named/);
		expect(failure("/tx1/dots[4,0]")?.[1]).toMatch(/outside 4 x 2/);
		expect(failure("/tx1/mmi[0,0]")?.[1]).toMatch(/non-array/);
		expect(failure("/tx1/dots/@0")?.[1]).toMatch(/whole-array/);
		expect(failure("/tx1/ghost")?.[1]).toMatch(/unresolved/);
		expect(failure("tx1")?.[0]).toBe(-1);
	});
});

interface GoldenFile {
	topCell: string;
	source: { bytes: number; sha256: string };
	paths: Array<{ path: string; level: number; cellName: string; worldBBoxDBU: number[] }>;
}

const golden = JSON.parse(
	await readFile(
		resolve(process.cwd(), "tests/fixtures/devlog-008/infinera_golden_paths.ts.json"),
		"utf8",
	),
) as GoldenFile;

describe("Infinera golden paths", () => {
	it("file is well formed: 60 paths, unique, levels match segment counts", () => {
		expect(golden.paths.length).toBe(60);
		expect(new Set(golden.paths.map((p) => p.path)).size).toBe(60);
		for (const entry of golden.paths) {
			expect(parseInstancePath(entry.path)?.length, entry.path).toBe(entry.level);
			expect(entry.worldBBoxDBU).toHaveLength(4);
		}
	});

	// Opt-in: GDSJAM_INFINERA_GDS=<path to outputs/layout.gds> (the GDS is not committed).
	const gdsPath = process.env.GDSJAM_INFINERA_GDS;
	it.skipIf(!gdsPath || !existsSync(gdsPath))(
		"resolver reproduces every golden entry",
		async () => {
			const bytes = new Uint8Array(await readFile(gdsPath as string));
			expect(createHash("sha256").update(bytes).digest("hex")).toBe(golden.source.sha256);
			const geometry = readGDSGeometry(bytes);
			const top = geometry.idByName.get(golden.topCell) as number;
			for (const entry of golden.paths) {
				const result = resolveInstancePath(geometry, top, entry.path);
				if (!result.ok) throw new Error(`${entry.path}: ${result.error}`);
				expect(result.value.path).toBe(entry.path);
				expect(result.value.level).toBe(entry.level);
				expect(geometry.cellNames[result.value.cellId]).toBe(entry.cellName);
				expect([...occurrenceBBox(geometry, result.value)]).toEqual(entry.worldBBoxDBU);
			}
		},
	);
});
