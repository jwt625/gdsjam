/** Wave 1 wiring: loader uses the geometry store path, keeps legacy parity, aborts stale loads. */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { get } from "svelte/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseGDSII } from "../../src/lib/gds/GDSParser";
import { parseGDSIIGeometry } from "../../src/lib/gds/geometryParse";
import { loadGDSIIFromBuffer, selectedGDSParser } from "../../src/lib/utils/gdsLoader";
import { gdsStore } from "../../src/stores/gdsStore";
import { GDSWriter } from "./gdsWriter";

const fixtureDir = resolve(process.cwd(), "tests/fixtures/devlog-007");
const fixtures = [
	...readdirSync(fixtureDir)
		.filter((name) => name.endsWith(".gds"))
		.map((name) => resolve(fixtureDir, name)),
	...readdirSync(resolve(fixtureDir, "parser-diagnostics"))
		.filter((name) => name.endsWith(".gds"))
		.map((name) => resolve(fixtureDir, "parser-diagnostics", name)),
];

function bufferOf(path: string): ArrayBuffer {
	const bytes = readFileSync(path);
	return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function withoutTime<T extends { parseTimeMs: number }>(statistics: T): Omit<T, "parseTimeMs"> {
	const { parseTimeMs: _parseTimeMs, ...rest } = statistics;
	return rest;
}

afterEach(() => gdsStore.reset());

describe("geometry parse path (Wave 1 wiring)", () => {
	it("defaults to the geometry parser", () => {
		expect(selectedGDSParser()).toBe("geometry");
	});

	it.each(
		fixtures.map((path) => [path.split("/").pop() as string, path]),
	)("statistics and diagnostics match the legacy parser: %s", async (name, path) => {
		const legacy = await parseGDSII(bufferOf(path), name);
		const current = await parseGDSIIGeometry(bufferOf(path), name);
		expect(withoutTime(current.statistics)).toEqual(withoutTime(legacy.statistics));
		expect(current.statistics.parseTimeMs).toBeGreaterThan(0);
		expect(current.document.diagnostics).toEqual(legacy.document.diagnostics);
		expect(current.document.topCells).toEqual(legacy.document.topCells);
	});

	it("rejects non-GDSII input with the legacy validation message", async () => {
		const text = new TextEncoder().encode("0\nSECTION\n2\nENTITIES\n").buffer as ArrayBuffer;
		await expect(parseGDSIIGeometry(text, "x.gds")).rejects.toThrow(/Invalid GDSII format/);
	});

	it("loads into the store with the geometry alongside the document", async () => {
		const path = resolve(fixtureDir, "skewed_aref.gds");
		const input = bufferOf(path);
		await loadGDSIIFromBuffer(input, "skewed_aref.gds");
		const state = get(gdsStore);
		expect(state.error).toBeNull();
		expect(state.document).not.toBeNull();
		expect(state.geometry).not.toBeNull();
		expect(state.geometry?.cells.length).toBe(state.document?.cells.size);
		expect(input.byteLength).toBeGreaterThan(0); // input is copied, never detached
	});

	it("a newer load aborts the previous one; only the newest document lands", async () => {
		const big = new GDSWriter().beginLibrary("OLD");
		big.beginCell("OLD_TOP");
		for (let i = 0; i < 2000; i++) big.rect(1, 0, i * 10, 0, i * 10 + 5, 5);
		big.endCell();
		const small = new GDSWriter().beginLibrary("NEW");
		small.beginCell("NEW_TOP").rect(2, 0, 0, 0, 10, 10).endCell();

		const setDocument = vi.spyOn(gdsStore, "setDocument");
		const first = loadGDSIIFromBuffer(big.endLibrary().buffer(), "old.gds");
		const second = loadGDSIIFromBuffer(small.endLibrary().buffer(), "new.gds");
		await Promise.all([first, second]);

		expect(setDocument).toHaveBeenCalledTimes(1);
		const state = get(gdsStore);
		expect(state.error).toBeNull();
		expect(state.fileName).toBe("new.gds");
		expect(state.document?.topCells).toEqual(["NEW_TOP"]);
		setDocument.mockRestore();
	});

	it("a stale load failure does not overwrite the newer document", async () => {
		const good = new GDSWriter().beginLibrary("GOOD");
		good.beginCell("TOP").rect(1, 0, 0, 0, 10, 10).endCell();
		const bad = new TextEncoder().encode("not a gds file").buffer as ArrayBuffer;
		const first = loadGDSIIFromBuffer(bad, "bad.gds");
		const second = loadGDSIIFromBuffer(good.endLibrary().buffer(), "good.gds");
		await Promise.all([first, second]);
		const state = get(gdsStore);
		expect(state.error).toBeNull();
		expect(state.fileName).toBe("good.gds");
	});
});
