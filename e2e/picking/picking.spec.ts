import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page, TestInfo } from "@playwright/test";
import type { PickingTestApi } from "../../src/lib/picking/e2eHook";
import type { GDSJamTestApi } from "../../src/lib/testing/e2eTestApi";
import { expect, test } from "../fixtures";

// Git-ignored DevLog-008 cache (or GDSJAM_E2E_CACHE). Skipped when the Infinera GDS is absent.
const cacheDir =
	process.env.GDSJAM_E2E_CACHE ??
	fileURLToPath(new URL("../../artifacts/devlog-008/cache/", import.meta.url));
const infineraPath = path.resolve(cacheDir, "infinera_pic_layout.gds");
/** Optional: directory for review screenshots (not written unless set). */
const screenshotDir = process.env.PICKING_SCREENSHOT_DIR;

test.skip(!existsSync(infineraPath), `Infinera layout not cached at ${infineraPath}`);

const PAD = "/tx1/mod_te/pad_q2p";

declare global {
	interface Window {
		__GDSJAM_PICKING__?: PickingTestApi;
	}
}

type Box = { minX: number; minY: number; maxX: number; maxY: number };

function isTouchProject(testInfo: TestInfo): boolean {
	return testInfo.project.name.includes("ipad");
}

async function screenshot(page: Page, testInfo: TestInfo, name: string) {
	if (!screenshotDir) return;
	await mkdir(screenshotDir, { recursive: true });
	await page.screenshot({ path: path.join(screenshotDir, `${testInfo.project.name}-${name}.png`) });
}

async function loadInfinera(page: Page) {
	const bytes = await readFile(infineraPath);
	await page.addInitScript(() => localStorage.setItem("gdsjam_help_modal_seen", "true"));
	await page.route("**/__e2e_fixture__/infinera_pic_layout.gds", (route) =>
		route.fulfill({ body: bytes, contentType: "application/octet-stream" }),
	);
	await page.goto("/");
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await page.evaluate(async () => {
		const api = window.__GDSJAM_TEST__ as GDSJamTestApi;
		const buffer = await (await fetch("/__e2e_fixture__/infinera_pic_layout.gds")).arrayBuffer();
		await api.loadFixture(buffer, "infinera_pic_layout.gds");
		await api.waitForRenderIdle({ timeoutMs: 150_000 });
	});
	await page.waitForFunction(() => window.__GDSJAM_PICKING__ !== undefined);
}

const state = (page: Page) =>
	page.evaluate(() => (window.__GDSJAM_PICKING__ as PickingTestApi).getState());
const selectedPaths = async (page: Page) => (await state(page)).selected.map((e) => e.path);
const rendererKind = (page: Page) =>
	page.evaluate(() => (window.__GDSJAM_TEST__ as GDSJamTestApi).getRendererKind());

async function bboxOf(page: Page, occurrence: string): Promise<Box> {
	const box = await page.evaluate(
		(p) => (window.__GDSJAM_PICKING__ as PickingTestApi).occurrenceBBox(p),
		occurrence,
	);
	if (!box) throw new Error(`no bbox for ${occurrence}`);
	return box;
}

/** Zoom so that `occurrence` fills about half the view. */
async function zoomTo(page: Page, occurrence: string) {
	const b = await bboxOf(page, occurrence);
	const pad = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.6;
	await page.evaluate(
		async (v) => {
			await (window.__GDSJAM_TEST__ as GDSJamTestApi).setWorldViewport(v);
		},
		{ minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad },
	);
}

async function clientOf(page: Page, x: number, y: number) {
	const p = await page.evaluate(
		(w) => (window.__GDSJAM_PICKING__ as PickingTestApi).worldToClient(w.x, w.y),
		{ x, y },
	);
	if (!p) throw new Error("no viewport");
	return p;
}

async function centerOf(page: Page, occurrence: string) {
	const b = await bboxOf(page, occurrence);
	return clientOf(page, (b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
}

/** Mouse click, or a touch tap on the iPad project when `tap` is set. */
async function clickAt(
	page: Page,
	p: { x: number; y: number },
	options: { modifiers?: ("Alt" | "Shift" | "Control")[]; tap?: boolean } = {},
) {
	if (options.tap) {
		await page.touchscreen.tap(p.x, p.y);
		return;
	}
	// page.mouse.click has no modifiers option: hold the keys around the click.
	for (const key of options.modifiers ?? []) await page.keyboard.down(key);
	await page.mouse.click(p.x, p.y);
	for (const key of options.modifiers ?? []) await page.keyboard.up(key);
}

async function openHierarchyTab(page: Page) {
	const body = page.getByTestId("side-panel-body-hierarchy");
	if (!(await body.isVisible())) await page.getByTestId("side-panel-tab-hierarchy").click();
	await expect(body).toBeVisible();
}

test.describe("hierarchy picking on the Infinera PIC", () => {
	// Pixi needs 20-70 s to reach render idle on this layout under the dev server.
	test.describe.configure({ timeout: 240_000 });

	test("canvas picks: auto level, cycling, Alt up, level 1, Shift add, Escape, reveal", async ({
		page,
		consoleMessages,
	}, testInfo) => {
		await loadInfinera(page);
		const kind = await rendererKind(page);
		const expectedCapability = kind === "webgl" ? "exact" : "box";
		expect((await state(page)).capability).toBe(expectedCapability);
		expect((await state(page)).maxDepth).toBe(6);

		await zoomTo(page, PAD);
		const center = await centerOf(page, PAD);

		// Auto: the deepest named instance (the pad's own placement `@0` is unnamed).
		await clickAt(page, center, { tap: isTouchProject(testInfo) });
		await expect.poll(() => selectedPaths(page)).toEqual([PAD]);
		const sets = await page.evaluate(() =>
			(window.__GDSJAM_PICKING__ as PickingTestApi).highlightSets(),
		);
		expect(sets.some((s) => s.paths.includes(PAD))).toBe(true);
		if (expectedCapability === "box") {
			// Pixi fallback: bounding-box highlight on the overlay, labelled.
			await expect
				.poll(async () =>
					page.evaluate(() => (window.__GDSJAM_PICKING__ as PickingTestApi).overlayStats().boxes),
				)
				.toBeGreaterThan(0);
			await expect(page.getByTestId("picking-capability-label")).toBeVisible();
		} else {
			await expect(page.getByTestId("picking-capability-label")).toHaveCount(0);
		}

		// The hierarchy tab reveals the row; the breadcrumb matches the path.
		await openHierarchyTab(page);
		const row = page.locator(`[data-testid="hierarchy-row"][data-path="${PAD}"]`);
		await expect(row).toBeVisible();
		await expect(row).toHaveClass(/primary/);
		await expect(page.getByTestId("hierarchy-breadcrumb")).toHaveText(/\/\s*>\s*tx1\s*>\s*mod_te\s*>\s*pad_q2p/);
		await expect(page.getByTestId("hierarchy-info-path")).toHaveText(PAD);
		await screenshot(page, testInfo, "picking-selection");

		// Alt+click goes up one level each time.
		await clickAt(page, center, { modifiers: ["Alt"] });
		await expect.poll(() => selectedPaths(page)).toEqual(["/tx1/mod_te"]);
		await clickAt(page, center, { modifiers: ["Control"] });
		await expect.poll(() => selectedPaths(page)).toEqual(["/tx1"]);

		// Breadcrumb segment selects that level.
		await page.getByTestId("hierarchy-crumb-0").click();
		await expect.poll(() => selectedPaths(page)).toEqual(["/"]);

		// Escape clears.
		await page.locator("body").press("Escape");
		await expect.poll(() => selectedPaths(page)).toEqual([]);

		// Repeated clicks on one spot cycle through the overlapping candidates.
		await clickAt(page, center);
		await expect.poll(() => selectedPaths(page)).toEqual([PAD]);
		const candidates = (await page.evaluate(
			(c) => (window.__GDSJAM_PICKING__ as PickingTestApi).pickClient(c.x, c.y),
			center,
		)) as { candidates: { path: string }[][] };
		expect(candidates.candidates.length).toBeGreaterThan(1);
		await clickAt(page, center);
		await expect.poll(async () => (await selectedPaths(page))[0]).not.toBe(PAD);

		// Level 1 selects the top-level instance.
		await page.getByTestId("hierarchy-pick-level").selectOption("1");
		await clickAt(page, { x: center.x + 1, y: center.y + 30 });
		await expect.poll(() => selectedPaths(page)).toEqual(["/tx1"]);

		// Shift+click adds a second occurrence.
		await page.getByTestId("hierarchy-pick-level").selectOption("auto");
		await clickAt(page, center);
		const other = await bboxOf(page, "/tx1/mod_te/text_Q2P");
		await clickAt(page, await clientOf(page, (other.minX + other.maxX) / 2, (other.minY + other.maxY) / 2), {
			modifiers: ["Shift"],
		});
		await expect.poll(async () => (await selectedPaths(page)).length).toBe(2);

		expect(
			consoleMessages.filter(
				(line) => line.startsWith("[error]") && !line.includes("VITE_FILE_SERVER_URL"),
			),
		).toEqual([]);
	});

	test("tree row selection highlights and flies; search; polygon level", async ({ page }, testInfo) => {
		await loadInfinera(page);
		const kind = await rendererKind(page);
		await openHierarchyTab(page);

		// The top cell is expanded by default; expand tx1 and select laser.
		const tx1 = page.locator('[data-testid="hierarchy-row"][data-path="/tx1"]');
		await tx1.locator("button.chevron").click();
		const laserRow = page.locator('[data-testid="hierarchy-row"][data-path="/tx1/laser"]');
		await laserRow.click();
		await expect.poll(() => selectedPaths(page)).toEqual(["/tx1/laser"]);
		const sets = await page.evaluate(() =>
			(window.__GDSJAM_PICKING__ as PickingTestApi).highlightSets(),
		);
		expect(sets.some((s) => s.paths.includes("/tx1/laser"))).toBe(true);

		const before = await page.evaluate(() =>
			(window.__GDSJAM_TEST__ as GDSJamTestApi).getWorldViewport(),
		);
		await laserRow.dblclick();
		const laser = await bboxOf(page, "/tx1/laser");
		await expect
			.poll(
				async () => {
					const v = await page.evaluate(() => (window.__GDSJAM_TEST__ as GDSJamTestApi).getWorldViewport());
					const inside =
						v.minX <= laser.minX && v.maxX >= laser.maxX && v.minY <= laser.minY && v.maxY >= laser.maxY;
					// Centered on the target (the fit view is centered on the die, far from it).
					const dx = Math.abs((v.minX + v.maxX) / 2 - (laser.minX + laser.maxX) / 2);
					const dy = Math.abs((v.minY + v.maxY) / 2 - (laser.minY + laser.maxY) / 2);
					const tol = 0.05 * (v.maxX - v.minX);
					const moved = Math.abs((before.minX + before.maxX) / 2 - (v.minX + v.maxX) / 2) > tol;
					return inside && moved && dx < tol && dy < tol;
				},
				{ timeout: 10_000 },
			)
			.toBe(true);
		await screenshot(page, testInfo, "hierarchy-fly");

		// Search by instance name, then select the result (reveals it in the tree).
		await page.getByTestId("hierarchy-search").fill("pad_q2p");
		await page.getByTestId("hierarchy-search").press("Enter");
		await expect(page.getByTestId("hierarchy-search-status")).toHaveText(/match/);
		await page.getByTestId("hierarchy-results").getByRole("button", { name: /\/tx1\/mod_te\/pad_q2p/ }).first().click();
		await expect.poll(() => selectedPaths(page)).toContain(PAD);
		await expect(page.locator(`[data-testid="hierarchy-row"][data-path="${PAD}"]`)).toBeVisible();

		// Polygon level: exact renderer only; the box fallback disables it.
		const polygonOption = page.locator('[data-testid="hierarchy-pick-level"] option[value="polygon"]');
		if (kind !== "webgl") {
			await expect(polygonOption).toBeDisabled();
			return;
		}
		await page.getByTestId("hierarchy-pick-level").selectOption("polygon");
		await zoomTo(page, PAD);
		await clickAt(page, await centerOf(page, PAD), { tap: isTouchProject(testInfo) });
		await expect.poll(async () => (await state(page)).selected[0]?.kind).toBe("polygon");
		await expect(page.getByTestId("hierarchy-info-layer")).toHaveText(/^\d+:\d+$/);
		await expect
			.poll(async () =>
				page.evaluate(() => (window.__GDSJAM_PICKING__ as PickingTestApi).overlayStats().polygons),
			)
			.toBeGreaterThan(0);
		await screenshot(page, testInfo, "polygon-level");
	});

	test("measurement mode suppresses picking", async ({ page }) => {
		await loadInfinera(page);
		await zoomTo(page, PAD);
		const center = await centerOf(page, PAD);
		// Hold M (500 ms) toggles measurement mode.
		await page.keyboard.down("KeyM");
		await page.waitForTimeout(700);
		await page.keyboard.up("KeyM");
		await expect.poll(async () => (await state(page)).suppressed).toBe(true);
		await page.mouse.click(center.x, center.y);
		await page.waitForTimeout(200);
		expect(await selectedPaths(page)).toEqual([]);
		// Escape leaves measurement mode; picking works again.
		await page.keyboard.press("Escape");
		await expect.poll(async () => (await state(page)).suppressed).toBe(false);
		await page.mouse.click(center.x, center.y);
		await expect.poll(() => selectedPaths(page)).toEqual([PAD]);
	});
});
