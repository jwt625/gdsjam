import { describe, expect, it } from "vitest";
import { readGDSGeometry } from "../../src/lib/geometry/binaryReader";
import { collectTransferables } from "../../src/lib/geometry/transfer";
import { parseGeometry, workerAvailable } from "../../src/workers/gdsParseClient";
import { GDSWriter } from "./gdsWriter";

function manyRects(count: number): ArrayBuffer {
	const gds = new GDSWriter().beginLibrary();
	gds.beginCell("TOP");
	for (let i = 0; i < count; i++) gds.rect(i % 7, 0, i * 10, 0, i * 10 + 5, 5);
	gds.endCell();
	return gds.endLibrary().buffer();
}

describe("parse client", () => {
	it("falls back to the main thread under Vitest and reports progress", async () => {
		expect(workerAvailable()).toBe(false);
		const progress: number[] = [];
		const geometry = await parseGeometry(manyRects(20_000), {
			onProgress: (value) => progress.push(value),
		});
		expect(geometry.statistics.polygons).toBe(20_000);
		expect(progress[0]).toBe(0);
		expect(progress.at(-1)).toBe(100);
		expect(progress.length).toBeGreaterThan(2);
	});

	it("cancels before start and mid-read", async () => {
		const before = new AbortController();
		before.abort();
		await expect(parseGeometry(manyRects(10), { signal: before.signal })).rejects.toMatchObject({
			name: "AbortError",
		});

		const during = new AbortController();
		const promise = parseGeometry(manyRects(40_000), {
			signal: during.signal,
			onProgress: (value) => {
				if (value > 0) during.abort();
			},
		});
		await expect(promise).rejects.toMatchObject({ name: "AbortError" });
	});

	it("transfers a handful of buffers and survives a structured clone with transfer", () => {
		const geometry = readGDSGeometry(new Uint8Array(manyRects(500)));
		const buffers = collectTransferables(geometry);
		expect(buffers.length).toBeLessThanOrEqual(24);
		const clone = structuredClone(geometry, { transfer: buffers });
		expect(geometry.cells[0]?.batches[0]?.positions.length).toBe(0); // detached
		expect(clone.statistics.polygons).toBe(500);
		expect(clone.cells[0]?.batches[0]?.positions.constructor.name).toBe("Float32Array");
		expect(clone.cells[0]?.batches[0]?.positions.buffer).toBe(
			clone.cells[0]?.batches[1]?.positions.buffer,
		);
		expect(clone.idByName.get("TOP")).toBe(0);
	});
});
