/**
 * Regression (DevLog-008-17): scrolling the LVS tree down and back up and clicking the terminator
 * rows froze the page. The tree's keyed virtual window left Svelte's effect list in a ring
 * (Svelte 5.43.10, sveltejs/svelte#17184); the next effect flush never returned.
 *
 * A page-side 10 ms heartbeat records the longest main-thread block. Every step must finish with
 * the page answering, the block under 500 ms, and terminator clicks must highlight the component
 * and fly the layout to it. A second test does the same for the Hierarchy tab's terminator rows.
 * No network: the example files are served from the git-ignored cache (skipped when absent).
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page, TestInfo } from "@playwright/test";
import type { GDSJamTestApi } from "../../src/lib/testing/e2eTestApi";
import { expect, test } from "../fixtures";

const cacheDir =
	process.env.GDSJAM_E2E_CACHE ??
	fileURLToPath(new URL("../../artifacts/devlog-008/cache/", import.meta.url));
const gdsPath = path.resolve(cacheDir, "infinera_pic_layout.gds");
const manifestPath = path.resolve(cacheDir, "infinera_pic.lvs.json");
const HF = "https://huggingface.co/datasets/jwt625/gdsii/resolve/main";
const GDS_URL = `${HF}/infinera_pic_layout_20261205.gds`;
const LVS_URL = `${HF}/infinera_pic_layout_20261205.lvs.json`;
const LYP_URL = `${HF}/infinera_pic_layout_20261205.lyp`;
const lypPath = fileURLToPath(
	new URL("../../tests/fixtures/devlog-008/infinera_pic.lyp", import.meta.url),
);

/**
 * Longest allowed main-thread block per step: 500 ms on a hardware GPU. Software WebGL
 * (SwiftShader, the default for headless runs) rasterizes the highlight and spotlight frames on the
 * CPU and the main thread waits for it, up to a few seconds per frame with parallel workers, so
 * there the limit is 5 s; the freeze itself never ends and fails the step timeout either way.
 */
const MAX_BLOCK_MS = { gpu: 500, software: 5_000 };
/** A step that does not answer within this time is a freeze. */
const STEP_TIMEOUT_MS = 8_000;

test.skip(
	!existsSync(gdsPath) || !existsSync(manifestPath),
	`Infinera GDS or manifest not cached in ${cacheDir}`,
);

interface ManifestLite {
	components: { id: string; category: string; layout: { paths: string[]; match: string } }[];
}

interface LvsE2EHandle {
	probe: {
		bbox(path: string): { minX: number; minY: number; maxX: number; maxY: number } | null;
		activeHighlight: readonly { paths: string[] }[];
	};
}

declare global {
	interface Window {
		__w19hb?: { last: number; max: number };
	}
}

const isTouch = (testInfo: TestInfo) => testInfo.project.name.includes("ipad");

test.beforeEach(async ({ page }) => {
	const served: Record<string, { body: Buffer; type: string }> = {
		[GDS_URL]: { body: await readFile(gdsPath), type: "application/octet-stream" },
		[LVS_URL]: { body: await readFile(manifestPath), type: "application/json" },
		[LYP_URL]: { body: await readFile(lypPath), type: "application/xml" },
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
	await page.addInitScript(() => {
		localStorage.setItem("gdsjam_help_modal_seen", "true");
		localStorage.setItem(
			"gdsjam_side_panel",
			JSON.stringify({ collapsed: false, activeTabId: "examples", width: 280 }),
		);
		localStorage.removeItem("gdsjam_lvs_dock_width");
		const hb = { last: performance.now(), max: 0 };
		window.__w19hb = hb;
		setInterval(() => {
			const t = performance.now();
			hb.max = Math.max(hb.max, t - hb.last);
			hb.last = t;
		}, 10);
	});
});

let software: boolean | null = null;
/** True when WebGL runs on a software rasterizer (SwiftShader). */
async function softwareGl(page: Page): Promise<boolean> {
	software ??= await page.evaluate(() => {
		const gl = document.createElement("canvas").getContext("webgl2");
		const info = gl?.getExtension("WEBGL_debug_renderer_info");
		const name = info ? String(gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
		return /swiftshader|software|llvmpipe/i.test(name);
	});
	return software;
}

/** Runs a step, then waits `settleMs` (smooth scroll, fly animation); fails on a freeze. */
async function step(page: Page, label: string, run: () => Promise<unknown>, settleMs = 400) {
	await page.evaluate(() => {
		const hb = window.__w19hb as { last: number; max: number };
		hb.max = 0;
		hb.last = performance.now();
	});
	const limit = (await softwareGl(page)) ? MAX_BLOCK_MS.software : MAX_BLOCK_MS.gpu;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const frozen = new Promise<never>((_, reject) => {
		timer = setTimeout(
			() => reject(new Error(`page froze: no answer ${STEP_TIMEOUT_MS} ms after "${label}"`)),
			STEP_TIMEOUT_MS,
		);
	});
	try {
		await Promise.race([
			(async () => {
				await run();
				await page.waitForTimeout(settleMs);
				return page.evaluate(() => (window.__w19hb as { max: number }).max);
			})(),
			frozen,
		]).then((block) => {
			expect(block, `main-thread block after "${label}"`).toBeLessThan(limit);
		});
	} finally {
		clearTimeout(timer);
	}
}

async function clickAt(page: Page, testInfo: TestInfo, x: number, y: number) {
	if (isTouch(testInfo)) await page.touchscreen.tap(x, y);
	else await page.mouse.click(x, y);
}

async function openExample(page: Page) {
	await page.goto("/");
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await page.getByTestId("side-panel-example-infinera-pic").click();
	await page.evaluate(() =>
		(window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: 200_000 }),
	);
}

test("LVS tree: scroll down and back up, click the terminator rows, page stays responsive", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.setTimeout(420_000);
	const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as ManifestLite;
	const terminators = new Set(
		manifest.components
			.filter((c) => c.category === "term" && c.layout.match !== "none" && c.layout.paths[0])
			.map((c) => c.id),
	);
	expect(terminators.size).toBeGreaterThan(20);

	await openExample(page);
	await page.getByTestId("side-panel-tab-lvs").click();
	await page.getByTestId("lvs-open-view").click();
	await expect(page.getByTestId("lvs-dock")).toBeVisible();
	await page.waitForFunction(
		() => !!(window as unknown as { __GDSJAM_LVS__?: unknown }).__GDSJAM_LVS__,
	);
	const tree = page.getByTestId("lvs-tree");
	await tree.getByRole("button", { name: "All", exact: true }).click();
	const list = tree.locator(".rows");

	// Scroll pattern that froze the tree (+300, +300, -200 px, repeated) through the whole list;
	// at each stop, click the first terminator row in view that was not clicked yet.
	const clicked: string[] = [];
	const pattern = [300, 300, -200];
	for (let s = 0; s < 120; s++) {
		const dy = pattern[s % pattern.length] as number;
		const end = await list.evaluate((el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 1);
		if (end && dy > 0) break;
		await step(page, `scroll ${s} (${dy} px)`, () =>
			list.evaluate((el, d) => {
				el.scrollTop += d;
			}, dy),
		);
		const box = await list.boundingBox();
		if (!box) throw new Error("tree not laid out");
		const rows = await tree.locator("[role='treeitem']").evaluateAll(
			(els, b) =>
				els
					.map((e) => ({
						key: e.id.replace(/^lvs-row-/, ""),
						y: e.getBoundingClientRect().y + 10,
					}))
					.filter((r) => r.y > b.y + 4 && r.y < b.y + b.height - 4),
			box,
		);
		const row = rows.find(
			(r) => r.key.startsWith("c:") && terminators.has(r.key.slice(2)) && !clicked.includes(r.key),
		);
		if (!row) continue;
		const id = row.key.slice(2);
		clicked.push(row.key);
		await step(page, `click ${id}`, () => clickAt(page, testInfo, box.x + 80, row.y), 700);
		await expect(page.getByTestId("lvs-view")).toHaveAttribute("data-pin", `comp:${id}`);
		const component = manifest.components.find((c) => c.id === id);
		const blockPath = component?.layout.paths[0] as string;
		// highlight and fly-to completed: the component is highlighted and centered in the view
		const state = await page.evaluate((p) => {
			const h = (window as unknown as { __GDSJAM_LVS__: LvsE2EHandle }).__GDSJAM_LVS__;
			const lit = h.probe.activeHighlight.some((s) => s.paths.includes(p));
			const b = h.probe.bbox(p);
			const v = (window.__GDSJAM_TEST__ as GDSJamTestApi).getWorldViewport();
			if (!b) return { lit, inside: false };
			const cx = (b.minX + b.maxX) / 2;
			const cy = (b.minY + b.maxY) / 2;
			return { lit, inside: cx > v.minX && cx < v.maxX && cy > v.minY && cy < v.maxY };
		}, blockPath);
		expect(state, `after clicking ${id}`).toEqual({ lit: true, inside: true });
	}
	// the run reached the terminators of every unit (TX, RX hybrids, LO monitor PDs)
	expect(clicked.length).toBeGreaterThanOrEqual(15);
	expect(
		consoleMessages.filter(
			(line) =>
				line.startsWith("[error]") && !line.includes("VITE_FILE_SERVER_URL is not configured"),
		),
	).toEqual([]);
});

test("Hierarchy tab: terminator rows select and fly, page stays responsive", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.setTimeout(420_000);
	await openExample(page);
	await page.getByTestId("side-panel-tab-hierarchy").click();
	const search = page.getByTestId("hierarchy-search");
	await search.fill("curl_terminator");
	await search.press("Enter");
	const results = page.getByTestId("hierarchy-results").locator("button");
	await expect(page.getByTestId("hierarchy-search-status")).toContainText("matches", {
		timeout: 30_000,
	});
	const paths = (await results.locator(".r-path").allTextContents()).map((t) => t.trim());
	expect(paths.length).toBeGreaterThan(20);
	// a spread of terminators across the die
	for (const p of paths.filter((_, i) => i % 6 === 0)) {
		const result = results.filter({ has: page.locator(".r-path", { hasText: p }) }).first();
		await step(page, `result ${p}`, () => result.click());
		const row = page.locator(`[data-testid='hierarchy-row'][data-path="${p}"]`);
		await expect(row).toHaveAttribute("aria-selected", "true");
		const b = await row.boundingBox();
		if (!b) throw new Error(`row ${p} not laid out`);
		await step(
			page,
			`double-click ${p}`,
			async () => {
				if (isTouch(testInfo)) await page.getByTestId("hierarchy-fly").tap();
				else await page.mouse.dblclick(b.x + 80, b.y + b.height / 2);
			},
			700,
		);
		const inside = await page.evaluate((path) => {
			const api = window.__GDSJAM_TEST__ as GDSJamTestApi;
			const pick = (
				window as unknown as {
					__GDSJAM_PICKING__: {
						occurrenceBBox(p: string): { minX: number; minY: number; maxX: number; maxY: number };
					};
				}
			).__GDSJAM_PICKING__;
			const bb = pick.occurrenceBBox(path);
			const v = api.getWorldViewport();
			const cx = (bb.minX + bb.maxX) / 2;
			const cy = (bb.minY + bb.maxY) / 2;
			return cx > v.minX && cx < v.maxX && cy > v.minY && cy < v.maxY;
		}, p);
		expect(inside, `fly to ${p}`).toBe(true);
	}
	expect(
		consoleMessages.filter(
			(line) =>
				line.startsWith("[error]") && !line.includes("VITE_FILE_SERVER_URL is not configured"),
		),
	).toEqual([]);
});
