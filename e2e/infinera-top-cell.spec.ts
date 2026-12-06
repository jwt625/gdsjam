import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { GDSJamTestApi } from "../src/lib/testing/e2eTestApi";
import { expect, test } from "./fixtures";

// Git-ignored benchmark cache (DevLog-008); override with GDSJAM_E2E_CACHE. Skipped when absent.
const cacheDir =
	process.env.GDSJAM_E2E_CACHE ??
	fileURLToPath(new URL("../artifacts/devlog-008/cache/", import.meta.url));
const infineraPath = resolve(cacheDir, "infinera_pic_layout.gds");
const legacyParser = process.env.VITE_PARSER === "legacy";

test.skip(!existsSync(infineraPath), `Infinera layout not cached at ${infineraPath}`);

const workers: string[] = [];

// Same structure as the other specs: app start-up happens before the test's console capture.
test.beforeEach(async ({ page }) => {
	workers.length = 0;
	page.on("worker", (worker) => workers.push(worker.url()));
	const bytes = await readFile(infineraPath);
	await page.route("**/__e2e_fixture__/infinera_pic_layout.gds", (route) =>
		route.fulfill({ body: bytes, contentType: "application/octet-stream" }),
	);
	await page.goto("/");
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
});

test("Infinera PIC opens as a single top cell, auto-selected, parsed in a worker", async ({
	page,
	consoleMessages,
}) => {
	// The Pixi renderer needs 20-70 s to reach render idle on this layout under the dev server
	// (desktop and iPad projects in parallel); the parse itself is a few hundred ms.
	test.setTimeout(180_000);

	const result = await page.evaluate(async () => {
		const api = window.__GDSJAM_TEST__ as GDSJamTestApi;
		const t0 = performance.now();
		const buffer = await (await fetch("/__e2e_fixture__/infinera_pic_layout.gds")).arrayBuffer();
		await api.loadFixture(buffer, "infinera_pic_layout.gds");
		const loadedMs = performance.now() - t0;
		const diagnostics = await api.waitForRenderIdle({ timeoutMs: 150_000 });
		const idleMs = performance.now() - t0;
		const digest = await api.getSemanticDigest();
		return {
			status: diagnostics.status,
			loadedMs,
			idleMs,
			scope: api.getRenderScope(),
			statistics: api.getFileStatistics(),
			topCells: digest.snapshot.topCells,
			cellCount: digest.snapshot.cellCount,
			polygonCount: digest.snapshot.polygonCount,
		};
	});

	console.log(
		`infinera e2e: loaded ${result.loadedMs.toFixed(0)} ms, render idle ${result.idleMs.toFixed(0)} ms, status ${result.status}`,
	);
	expect(result.topCells).toEqual(["infinera_pic"]);
	expect(result.scope.selection).toEqual({ mode: "single", cellName: "infinera_pic" });
	expect(result.statistics?.topCellNames).toEqual(["infinera_pic"]);
	expect(result.cellCount).toBe(577);
	expect(result.polygonCount).toBe(1992);
	await expect(page.getByTestId("top-cell-selector")).toHaveCount(0);
	if (!legacyParser) {
		expect(workers.some((url) => url.includes("gdsParse"))).toBe(true);
	}
	expect(consoleMessages.filter((line) => line.startsWith("[error]"))).toEqual([]);
});
