/**
 * Nested schematic views (DevLog-008-24) on a small fixture: a root view with two blocks and two
 * nested views. Double-click opens a block's view, a tree selection moves the pane to the
 * selection's home view, Up returns to the root, Enter on a focused block opens it.
 *
 * The layout is the committed `non_default_dbu.gds`; the fixture manifest names its top cell and
 * claims no layout paths (schematic-only components). Mouse flow on the desktop project, double
 * tap on the iPad project. Screenshots go to LVS_SCREENSHOT_DIR when set.
 */
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page, TestInfo } from "@playwright/test";
import type { GDSJamTestApi } from "../../src/lib/testing/e2eTestApi";
import { expect as baseExpect, test } from "../fixtures";

const expect = baseExpect.configure({ timeout: 15_000 });

const repo = (p: string) => fileURLToPath(new URL(`../../${p}`, import.meta.url));
const gdsPath = repo("tests/fixtures/devlog-007/non_default_dbu.gds");
const lvsPath = repo("tests/fixtures/devlog-008/lvs-views.lvs.json");
const TEST_HOST = "https://views.example.test";
const GDS_URL = `${TEST_HOST}/top.gds`;
const LVS_URL = `${TEST_HOST}/views.lvs.json`;
const screenshotDir = process.env.LVS_SCREENSHOT_DIR;

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	if (!screenshotDir) return;
	await mkdir(screenshotDir, { recursive: true });
	await page.screenshot({ path: path.join(screenshotDir, `${testInfo.project.name}-${name}.png`) });
}

const isTouch = (testInfo: TestInfo) => testInfo.project.name.includes("ipad");

async function openLvs(page: Page, testInfo: TestInfo): Promise<void> {
	await page.goto(`/?url=${encodeURIComponent(GDS_URL)}&lvs=${encodeURIComponent(LVS_URL)}`);
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await page.evaluate(async () => {
		await (window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: 15_000 });
	});
	if (isTouch(testInfo)) await page.getByTestId("side-panel-tab-lvs").tap();
	else await page.getByTestId("side-panel-tab-lvs").click();
	await expect(page.getByTestId("lvs-schematic")).toHaveAttribute("data-view", "");
}

test.beforeEach(async ({ page }) => {
	const served: Record<string, { body: Buffer; type: string }> = {
		[GDS_URL]: { body: await readFile(gdsPath), type: "application/octet-stream" },
		[LVS_URL]: { body: await readFile(lvsPath), type: "application/json" },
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
	});
});

test("schematic views: double-click opens a block, a tree selection moves to its view, Up returns", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.skip(isTouch(testInfo), "mouse flow");
	await openLvs(page, testInfo);
	const view = page.getByTestId("lvs-view");
	const pane = page.getByTestId("lvs-schematic");
	const crumbs = pane.getByTestId("lvs-view-path");
	await expect(pane).toHaveAttribute("data-view", "");
	await expect(crumbs).toHaveText(/Views test die/);
	await expect(pane.getByTestId("lvs-view-up")).toBeDisabled();
	// the drawing area starts below the view path bar, so a fit never puts content under it
	const overlap = await pane.evaluate((el) => {
		const bar = el.querySelector("[data-testid='lvs-view-path']")?.getBoundingClientRect();
		const stage = el.querySelector("svg.stage")?.getBoundingClientRect();
		return bar && stage ? bar.bottom - stage.top : null;
	});
	expect(overlap).not.toBeNull();
	expect(overlap as number).toBeLessThanOrEqual(0.5);
	await shot(page, testInfo, "views-01-root");

	// Single click on a block selects its hierarchy node; double-click opens its view.
	const block = pane.locator(".hit [data-hier='row_a']");
	const box = await block.boundingBox();
	if (!box) throw new Error("block not laid out");
	await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
	await expect(view).toHaveAttribute("data-pin", "hier:row_a");
	await expect(pane).toHaveAttribute("data-view", "");
	await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
	await expect(pane).toHaveAttribute("data-view", "row_a");
	await expect(view).toHaveAttribute("data-pin", "hier:row_a");
	await expect(crumbs).toHaveText(/Views test die\s*>\s*Row A/);
	await expect.poll(() => page.evaluate(() => location.search)).toContain("lvsview=row_a");
	await shot(page, testInfo, "views-02-row-a");

	// A component selected in the tree moves the pane to the view holding its device.
	const tree = page.getByTestId("lvs-tree");
	await tree.getByRole("searchbox").fill("B1");
	await tree.getByRole("treeitem", { name: "Element B1", exact: false }).first().click();
	await expect(view).toHaveAttribute("data-pin", "comp:b1");
	await expect(pane).toHaveAttribute("data-view", "row_b");
	await expect(crumbs).toHaveText(/Views test die\s*>\s*Row B/);
	await expect.poll(() => page.evaluate(() => location.search)).toContain("lvsview=row_b");
	await shot(page, testInfo, "views-03-row-b-from-tree");

	// Up returns to the root; the selection stays and the view is kept.
	await pane.getByTestId("lvs-view-up").click();
	await expect(pane).toHaveAttribute("data-view", "");
	await expect(view).toHaveAttribute("data-pin", "comp:b1");
	await expect.poll(() => page.evaluate(() => location.search)).not.toContain("lvsview");
	// the block holding the selected component is lit in the root view
	await expect(pane.locator(".body > g.lit")).toHaveCount(1);

	// Enter on a focused block opens it too.
	await pane.locator(".hit [data-hier='row_b']").focus();
	await page.keyboard.press("Enter");
	await expect(pane).toHaveAttribute("data-view", "row_b");
	expect(
		consoleMessages.filter((l) => l.startsWith("[error]") && !l.includes("VITE_FILE_SERVER_URL")),
	).toEqual([]);
});

test("schematic views: a double tap opens a block on touch", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.skip(!isTouch(testInfo), "touch flow");
	await openLvs(page, testInfo);
	// Chromium's touch emulation also fires dblclick; mobile browsers with touch-action: none and
	// pointer capture may not. Swallow it so only the pointer-event double tap can open the view.
	await page.evaluate(() =>
		window.addEventListener("dblclick", (e) => e.stopImmediatePropagation(), true),
	);
	const view = page.getByTestId("lvs-view");
	const pane = page.getByTestId("lvs-schematic");
	const box = await pane.locator(".hit [data-hier='row_b']").boundingBox();
	if (!box) throw new Error("block not laid out");
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	// one tap selects the node and stays in the root view
	await page.touchscreen.tap(x, y);
	await expect(view).toHaveAttribute("data-pin", "hier:row_b");
	await page.waitForTimeout(500);
	await expect(pane).toHaveAttribute("data-view", "");
	// two quick taps open it
	await page.touchscreen.tap(x, y);
	await page.touchscreen.tap(x, y);
	await expect(pane).toHaveAttribute("data-view", "row_b");
	await expect(view).toHaveAttribute("data-pin", "hier:row_b");
	await shot(page, testInfo, "views-04-double-tap");
	expect(
		consoleMessages.filter((l) => l.startsWith("[error]") && !l.includes("VITE_FILE_SERVER_URL")),
	).toEqual([]);
});
