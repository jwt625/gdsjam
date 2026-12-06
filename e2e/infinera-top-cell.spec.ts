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
const manifestPath = resolve(cacheDir, "infinera_pic.lvs.json");
const lypPath = fileURLToPath(
	new URL("../tests/fixtures/devlog-008/infinera_pic.lyp", import.meta.url),
);
const HF = "https://huggingface.co/datasets/jwt625/gdsii/resolve/main";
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
	test.setTimeout(60_000);

	const result = await page.evaluate(async () => {
		const api = window.__GDSJAM_TEST__ as GDSJamTestApi;
		const t0 = performance.now();
		const buffer = await (await fetch("/__e2e_fixture__/infinera_pic_layout.gds")).arrayBuffer();
		await api.loadFixture(buffer, "infinera_pic_layout.gds");
		const loadedMs = performance.now() - t0;
		const diagnostics = await api.waitForRenderIdle({ timeoutMs: 45_000 });
		const idleMs = performance.now() - t0;
		const digest = await api.getSemanticDigest();
		return {
			status: diagnostics.status,
			issues: diagnostics.issues,
			notes: diagnostics.notes,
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
	// The only zero-area record is the BOUNDARY with five (0, 0) points that carries the
	// gdsfactory/KLayout metadata in $$$CONTEXT_INFO$$$: informational, not a partial render.
	expect(result.status).toBe("complete");
	expect(result.issues).toEqual([]);
	expect(result.notes).toEqual([
		{
			code: "degenerate-polygon",
			message: "1 degenerate polygon skipped (fewer than three unique points)",
			count: 1,
		},
	]);
	await expect(page.getByTestId("render-diagnostics-warning")).toHaveCount(0);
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

test("Infinera example from the side panel: no partial-render banner, degenerate polygon listed in the performance panel", async ({
	page,
	consoleMessages,
}) => {
	test.skip(!existsSync(manifestPath), `LVS manifest not cached at ${manifestPath}`);
	test.setTimeout(60_000);
	const served: Record<string, { body: Buffer; type: string }> = {
		[`${HF}/infinera_pic_layout_20261205.gds`]: {
			body: await readFile(infineraPath),
			type: "application/octet-stream",
		},
		[`${HF}/infinera_pic_layout_20261205.lvs.json`]: {
			body: await readFile(manifestPath),
			type: "application/json",
		},
		[`${HF}/infinera_pic_layout_20261205.lyp`]: {
			body: await readFile(lypPath),
			type: "application/xml",
		},
	};
	await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, async (route) => {
		const hit = served[route.request().url()];
		if (!hit) return route.abort();
		return route.fulfill({
			status: 200,
			contentType: hit.type,
			headers: { "access-control-allow-origin": "*", "content-length": String(hit.body.length) },
			body: hit.body,
		});
	});
	await page.evaluate(() => {
		localStorage.setItem("gdsjam_help_modal_seen", "true");
		localStorage.setItem(
			"gdsjam_side_panel",
			JSON.stringify({ collapsed: false, activeTabId: "examples", width: 280 }),
		);
	});
	await page.reload();
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);

	await page.getByTestId("side-panel-example-infinera-pic").click();
	const diagnostics = await page.evaluate(() =>
		(window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: 45_000 }),
	);
	expect(diagnostics.status).toBe("complete");
	await expect(page.getByTestId("viewer-canvas")).toBeVisible();
	await expect(page.getByTestId("render-diagnostics-warning")).toHaveCount(0);

	// P opens the performance and file info panel; the Diagnostics section lists the skipped record.
	await page.getByTestId("viewer-canvas").click({ position: { x: 20, y: 20 } });
	await page.keyboard.press("p");
	const section = page.getByTestId("performance-diagnostics");
	await expect(section).toBeVisible();
	await expect(page.getByTestId("performance-render-status")).toHaveText("Complete");
	const note = section.locator('[data-code="degenerate-polygon"]');
	await expect(note).toContainText("Degenerate Polygons Skipped:");
	await expect(note).toContainText("1");
	await expect(note).toHaveAttribute("title", /\$\$\$CONTEXT_INFO\$\$\$, record 6/);
	await expect(page.getByTestId("render-diagnostics-warning")).toHaveCount(0);

	expect(
		consoleMessages.filter(
			(line) =>
				line.startsWith("[error]") && !line.includes("VITE_FILE_SERVER_URL is not configured"),
		),
	).toEqual([]);
});
