/**
 * Interactive LVS in the real app (DevLog-008-05, Wave 2): Infinera example from the Examples tab,
 * LVS tab counts, split view, tree -> layout highlight and fly-to, layout click -> tree selection.
 *
 * No network: the Hugging Face GDS and manifest URLs are served from the git-ignored cache
 * (`artifacts/devlog-008/cache/`, override with GDSJAM_E2E_CACHE). Skipped when the files are absent.
 * Runs with either renderer: WebGL2 (exact highlight) or the Pixi fallback (box highlight); the
 * mode is read from the app. Screenshots go to LVS_SCREENSHOT_DIR when set.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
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
// The example also loads its layer properties file (DevLog-008-09); serve the committed copy.
const LYP_URL = `${HF}/infinera_pic_layout_20261205.lyp`;
const lypPath = fileURLToPath(
	new URL("../../tests/fixtures/devlog-008/infinera_pic.lyp", import.meta.url),
);
/** Renderer of the running app (read once the page is up). */
let rendererKind: "webgl" | "pixi" = "pixi";
const screenshotDir = process.env.LVS_SCREENSHOT_DIR;

test.skip(
	!existsSync(gdsPath) || !existsSync(manifestPath),
	`Infinera GDS or manifest not cached in ${cacheDir}`,
);

interface ManifestLite {
	design: { topCell: string };
	components: {
		id: string;
		name: string;
		short?: string;
		subsystem: string | null;
		layout: { paths: string[]; match: string };
	}[];
	hierarchy: { id: string; name: string; layout?: { paths: string[] } }[];
}

interface LvsE2EHandle {
	probe: {
		bbox(path: string): { minX: number; minY: number; maxX: number; maxY: number } | null;
		getClientRect(path: string): { x: number; y: number; width: number; height: number } | null;
		activeHighlight: readonly { paths: string[]; color: string }[];
		capabilities: { highlight: string; pick: string };
		pickClient(x: number, y: number): { path: string; level: number } | null;
	};
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	if (!screenshotDir) return;
	await mkdir(screenshotDir, { recursive: true });
	await page.screenshot({
		path: path.join(screenshotDir, `${rendererKind}-${testInfo.project.name}-${name}.png`),
	});
}

function consoleErrors(messages: string[]): string[] {
	return messages.filter(
		(line) =>
			line.startsWith("[error]") && !line.includes("VITE_FILE_SERVER_URL is not configured"),
	);
}

const isTouch = (testInfo: TestInfo) => testInfo.project.name.includes("ipad");

test.beforeEach(async ({ page }) => {
	const gds = await readFile(gdsPath);
	const lvs = await readFile(manifestPath);
	const served: Record<string, { body: Buffer; type: string }> = {
		[GDS_URL]: { body: gds, type: "application/octet-stream" },
		[LVS_URL]: { body: lvs, type: "application/json" },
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
	});
});

test("Infinera example: LVS tab, split view, tree to layout and layout to tree", async ({
	page,
	consoleMessages,
}, testInfo) => {
	// The Pixi fallback needs 20-70 s to reach render idle on this layout under the dev server, and
	// re-renders it after each split resize (iPad runs took up to 4 min); WebGL2 runs take about 10 s.
	test.setTimeout(420_000);
	const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as ManifestLite;
	const matched = manifest.components.filter(
		(c) => c.layout.match !== "none" && c.layout.paths.length > 0,
	).length;

	await page.goto("/");
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	rendererKind = await page.evaluate(() =>
		(window.__GDSJAM_TEST__ as GDSJamTestApi).getRendererKind(),
	);

	// 1. Open the example from the Examples tab.
	await page.getByTestId("side-panel-example-infinera-pic").click();
	await page.evaluate(async () => {
		await (window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: 200_000 });
	});

	// 2. LVS tab: matched counts from the example manifest.
	await page.getByTestId("side-panel-tab-lvs").click();
	await expect(page.getByTestId("lvs-matched")).toHaveText(
		`${matched} / ${manifest.components.length}`,
		{ timeout: 20_000 },
	);
	await shot(page, testInfo, "01-lvs-tab");

	// 3. Open the split view: LVS pane on the left, the viewer on the right.
	await page.getByTestId("lvs-open-view").click();
	const dock = page.getByTestId("lvs-dock");
	await expect(dock).toBeVisible();
	await expect(page.getByTestId("lvs-capability")).toHaveText(
		rendererKind === "webgl" ? "exact highlight" : "box highlight",
	);
	// the viewer starts at the dock's right edge (the dock includes its splitter); Pixi re-renders
	// the whole layout after the resize, which can block the page for several seconds
	await expect
		.poll(
			() =>
				page.evaluate(() => {
					const d = document.querySelector("[data-testid='lvs-dock']")?.getBoundingClientRect();
					const c = document
						.querySelector("canvas[data-testid='viewer-canvas']")
						?.getBoundingClientRect();
					return d && c && c.width > 100 ? Math.abs(c.x - (d.x + d.width)) : 999;
				}),
			{ timeout: 30_000 },
		)
		.toBeLessThanOrEqual(1);
	await page.waitForFunction(
		() => !!(window as unknown as { __GDSJAM_LVS__?: unknown }).__GDSJAM_LVS__,
	);
	await shot(page, testInfo, "02-split");

	// The layer panel covers most of the narrow viewer; L (a viewer key the LVS pane does not
	// own) still reaches the viewer while focus is in the pane.
	await page.getByTestId("lvs-tree").getByRole("searchbox").focus();
	await page.getByTestId("lvs-tree").getByRole("tree").focus();
	if (!isTouch(testInfo)) {
		await page.keyboard.press("l");
		await expect(page.getByText("Layers (")).toBeHidden();
	}

	// 4. Select TX TE1 in the tree: the layout highlights it and flies to it.
	const te1 = manifest.hierarchy.find((h) => h.id === "tx1_te");
	expect(te1?.layout?.paths?.[0]).toBeTruthy();
	await page.getByTestId("lvs-tree").getByRole("searchbox").fill("TE1");
	const row = page
		.getByTestId("lvs-tree")
		.getByRole("treeitem", { name: te1?.name ?? "", exact: false })
		.first();
	await row.click();
	await expect(page.getByTestId("lvs-view")).toHaveAttribute("data-pin", "hier:tx1_te");
	const blockPath = te1?.layout?.paths[0] as string;
	await expect
		.poll(
			async () =>
				page.evaluate((p) => {
					const h = (window as unknown as { __GDSJAM_LVS__: LvsE2EHandle }).__GDSJAM_LVS__;
					return h.probe.activeHighlight.flatMap((s) => s.paths).includes(p);
				}, blockPath),
			{ timeout: 10_000 },
		)
		.toBe(true);
	// fly-to: the view centers on the block and the block fills most of the view in one axis
	await expect
		.poll(
			async () =>
				page.evaluate((p) => {
					const h = (window as unknown as { __GDSJAM_LVS__: LvsE2EHandle }).__GDSJAM_LVS__;
					const b = h.probe.bbox(p);
					const v = (window.__GDSJAM_TEST__ as GDSJamTestApi).getWorldViewport();
					if (!b) return "no bbox";
					const cx = (b.minX + b.maxX) / 2;
					const cy = (b.minY + b.maxY) / 2;
					const inside = cx > v.minX && cx < v.maxX && cy > v.minY && cy < v.maxY;
					const fill = Math.max(
						(b.maxX - b.minX) / (v.maxX - v.minX),
						(b.maxY - b.minY) / (v.maxY - v.minY),
					);
					return inside && fill > 0.5 && fill <= 1 ? "ok" : `center inside ${inside}, fill ${fill}`;
				}, blockPath),
			{ timeout: 10_000 },
		)
		.toBe("ok");
	await page.waitForTimeout(600);
	await shot(page, testInfo, "03-te1-selected");

	// 5. Click a layout location: the tree selects the component found there.
	const target = await page.evaluate(() => {
		const h = (window as unknown as { __GDSJAM_LVS__: LvsE2EHandle & { index: unknown } })
			.__GDSJAM_LVS__;
		const canvas = document.querySelector("[data-testid='viewer-canvas']") as HTMLCanvasElement;
		const view = canvas.getBoundingClientRect();
		const idx = h.index as {
			manifest: {
				components: {
					id: string;
					subsystem: string | null;
					layout: { paths: string[]; match: string };
				}[];
			};
		};
		// the largest TE1 component with a visible point on the layout canvas (not under a panel)
		// that the active probe picks inside that component (exact pick needs a point on geometry)
		const within = (hit: string, p: string) => hit === p || hit.startsWith(`${p}/`);
		let best: { id: string; path: string; x: number; y: number; area: number } | null = null;
		for (const c of idx.manifest.components) {
			if (c.subsystem !== "tx1_te" || c.layout.match === "none" || !c.layout.paths[0]) continue;
			const r = h.probe.getClientRect(c.layout.paths[0]);
			if (!r || r.width < 10 || r.height < 10) continue;
			const area = r.width * r.height;
			if (best && area <= best.area) continue;
			const path = c.layout.paths[0];
			search: for (let j = 1; j < 8; j++) {
				for (let i = 1; i < 8; i++) {
					const x = r.x + (r.width * i) / 8;
					const y = r.y + (r.height * j) / 8;
					if (x < view.left + 4 || x > view.right - 4 || y < view.top + 4 || y > view.bottom - 4)
						continue;
					if (document.elementFromPoint(x, y) !== canvas) continue;
					const hit = h.probe.pickClient(x, y);
					if (!hit || !within(hit.path, path)) continue;
					best = { id: c.id, path, x, y, area };
					break search;
				}
			}
		}
		return best;
	});
	expect(target, "no TE1 component large enough on screen").not.toBeNull();
	const t = target as { id: string; path: string; x: number; y: number };
	if (isTouch(testInfo)) await page.touchscreen.tap(t.x, t.y);
	else await page.mouse.click(t.x, t.y);
	await expect(page.getByTestId("lvs-view")).toHaveAttribute("data-pin", /^comp:/, {
		timeout: 5_000,
	});
	const pin = (await page.getByTestId("lvs-view").getAttribute("data-pin"))?.slice(5) ?? "";
	// the selected component's layout occurrence lies under the clicked point
	const under = await page.evaluate(
		({ id, x, y }) => {
			const h = (window as unknown as { __GDSJAM_LVS__: LvsE2EHandle & { index: unknown } })
				.__GDSJAM_LVS__;
			const idx = h.index as { compById: Map<string, { layout: { paths: string[] } }> };
			const c = idx.compById.get(id);
			return (
				c?.layout.paths.some((p) => {
					const r = h.probe.getClientRect(p);
					return (
						!!r && x >= r.x - 3 && x <= r.x + r.width + 3 && y >= r.y - 3 && y <= r.y + r.height + 3
					);
				}) ?? false
			);
		},
		{ id: pin, x: t.x, y: t.y },
	);
	expect(under, `selected ${pin} does not lie under the click at ${t.path}`).toBe(true);
	const comp = manifest.components.find((c) => c.id === pin);
	const selectedRow = page
		.getByTestId("lvs-tree")
		.locator("[role='treeitem'][aria-selected='true']");
	await expect(selectedRow).toHaveCount(1);
	await expect(selectedRow).toContainText(comp?.short || comp?.name || pin);
	await expect(page.getByTestId("lvs-info")).toContainText(comp?.name ?? pin);
	await page.waitForTimeout(400);
	await shot(page, testInfo, "04-layout-click");

	// 6. Keys inside the pane: 3 switches to subsystem mode without toggling the viewer.
	await page.getByTestId("lvs-tree").getByRole("tree").focus();
	await page.keyboard.press("3");
	await expect(page.getByTestId("lvs-view")).toHaveAttribute("data-mode", "subsystem");

	// 7. Exit restores the normal view and clears the LVS URL state.
	await page.getByTestId("lvs-exit").click();
	await expect(dock).toBeHidden();
	await expect.poll(() => page.evaluate(() => location.search)).not.toContain("lvssel");
	// the viewer redraws at its restored width
	await page.evaluate(() =>
		(window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: 60_000 }),
	);
	await page.waitForTimeout(500);
	await shot(page, testInfo, "05-exit");

	expect(consoleErrors(consoleMessages)).toEqual([]);
});

/** Loads the Infinera example and opens the docked LVS view. */
async function openInfineraLvs(page: Page, matchedText: string): Promise<void> {
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	rendererKind = await page.evaluate(() =>
		(window.__GDSJAM_TEST__ as GDSJamTestApi).getRendererKind(),
	);
	await page.getByTestId("side-panel-example-infinera-pic").click();
	await page.evaluate(async () => {
		await (window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: 200_000 });
	});
	await page.getByTestId("side-panel-tab-lvs").click();
	await expect(page.getByTestId("lvs-matched")).toHaveText(matchedText, { timeout: 20_000 });
	await page.getByTestId("lvs-open-view").click();
	await expect(page.getByTestId("lvs-dock")).toBeVisible();
	await page.waitForFunction(
		() => !!(window as unknown as { __GDSJAM_LVS__?: unknown }).__GDSJAM_LVS__,
	);
}

test("Infinera LVS view: resizable hierarchy and report column", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.setTimeout(420_000);
	const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as ManifestLite;
	const matched = manifest.components.filter(
		(c) => c.layout.match !== "none" && c.layout.paths.length > 0,
	).length;
	const matchedText = `${matched} / ${manifest.components.length}`;
	// Desktop: a wide dock puts the column beside the schematic (drag the width). iPad portrait:
	// the 320 px dock stacks the column above the schematic (drag the height).
	const stacked = isTouch(testInfo);
	if (!stacked)
		await page.addInitScript(() => localStorage.setItem("gdsjam_lvs_dock_width", "760"));

	await page.goto("/");
	await openInfineraLvs(page, matchedText);
	const view = page.getByTestId("lvs-view");
	const side = page.getByTestId("lvs-side");
	const splitter = page.getByTestId("lvs-side-splitter");
	const schematic = page.getByTestId("lvs-schematic");
	if (stacked) await expect(view).toHaveClass(/\bnarrow\b/);
	else await expect(view).not.toHaveClass(/\bnarrow\b/);
	await expect(splitter).toHaveAttribute("aria-orientation", stacked ? "horizontal" : "vertical");

	const KEY = stacked ? "gdsjam_lvs_side_height_frac" : "gdsjam_lvs_side_width";
	const size = async (loc: typeof side) => {
		const b = await loc.boundingBox();
		if (!b) throw new Error("element not laid out");
		return stacked ? b.height : b.width;
	};
	const leftSize = async () =>
		side.evaluate((el, s) => {
			const r = (el.parentElement as HTMLElement).getBoundingClientRect();
			return s ? r.height : r.width;
		}, stacked);
	const stored = () => page.evaluate((k) => localStorage.getItem(k), KEY);
	/** Drags the splitter so its leading edge lands `offset` px from the start of the column. */
	const dragTo = async (offset: number) => {
		const s = await splitter.boundingBox();
		const l = await side.boundingBox();
		if (!s || !l) throw new Error("splitter not laid out");
		const x0 = s.x + s.width / 2;
		const y0 = s.y + s.height / 2;
		await page.mouse.move(x0, y0);
		await page.mouse.down();
		if (stacked) await page.mouse.move(x0, l.y + offset, { steps: 6 });
		else await page.mouse.move(l.x + offset, y0, { steps: 6 });
		await page.mouse.up();
	};

	// 1. Default size: 250 px beside the schematic, 40 % of the height when stacked.
	const avail = await leftSize();
	const minSide = stacked ? 120 : 160;
	const maxSide = Math.round(avail - 5 - (stacked ? 220 : 240));
	const defaultSide = stacked ? Math.round(0.4 * avail) : 250;
	expect(Math.abs((await size(side)) - defaultSide)).toBeLessThanOrEqual(1);
	expect(await stored()).toBeNull();
	const viewBox = () => schematic.locator("svg.stage").getAttribute("viewBox");
	const vb0 = await viewBox();
	await shot(page, testInfo, "11-side-default");

	// 2. Drag: the column grows by the drag distance and the schematic shrinks by the same amount.
	const sch0 = await size(schematic);
	await dragTo(defaultSide + 100);
	await expect.poll(() => size(side)).toBeCloseTo(defaultSide + 100, -1);
	const grown = await size(side);
	const sch1 = await size(schematic);
	expect(sch1).toBeLessThan(sch0 - 50);
	expect(Number(await stored())).toBeGreaterThan(0);

	// 3. Bounds: dragging past either end stops at the minimum column and the minimum schematic.
	await dragTo(5000);
	await expect.poll(() => size(side)).toBeCloseTo(maxSide, -0.5);
	if (!stacked) expect(await size(schematic)).toBeGreaterThanOrEqual(239);
	await shot(page, testInfo, "12-side-max");
	await dragTo(-5000);
	await expect.poll(() => size(side)).toBeCloseTo(minSide, -0.5);
	await shot(page, testInfo, "13-side-min");
	// back at the default size the schematic shows the same view: resizing does not drift
	await dragTo(defaultSide);
	await expect.poll(() => size(side)).toBeCloseTo(defaultSide, -0.5);
	await expect.poll(viewBox).toBe(vb0);
	await dragTo(minSide);
	await expect.poll(() => size(side)).toBeCloseTo(minSide, -0.5);

	// 4. Keyboard: arrow keys step 16 px, Shift 64 px, within bounds.
	const [less, more] = stacked ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
	await splitter.focus();
	await page.keyboard.press(more);
	await expect.poll(() => size(side)).toBeCloseTo(minSide + 16, -0.5);
	await page.keyboard.press(`Shift+${more}`);
	await expect.poll(() => size(side)).toBeCloseTo(minSide + 80, -0.5);
	await page.keyboard.press(less);
	await expect.poll(() => size(side)).toBeCloseTo(minSide + 64, -0.5);
	await page.keyboard.press(less);
	await page.keyboard.press(`Shift+${less}`);
	await expect.poll(() => size(side)).toBeCloseTo(minSide, -0.5);

	// 5. Persistence: set a size, close and reopen the view, then reload the page.
	await dragTo(grown);
	await expect.poll(() => size(side)).toBeCloseTo(grown, -0.5);
	const kept = await size(side);
	const keptValue = await stored();
	expect(keptValue).not.toBeNull();
	await page.getByTestId("lvs-exit").click();
	await expect(page.getByTestId("lvs-dock")).toBeHidden();
	await page.getByTestId("lvs-open-view").click();
	await expect(side).toBeVisible();
	await expect.poll(() => size(side)).toBeCloseTo(kept, -0.5);
	await page.reload();
	await openInfineraLvs(page, matchedText);
	await expect.poll(() => size(side)).toBeCloseTo(kept, -0.5);
	expect(await stored()).toBe(keptValue);

	// 6. Tree selection still drives the layout highlight after resizing.
	const te1 = manifest.hierarchy.find((h) => h.id === "tx1_te");
	const blockPath = te1?.layout?.paths[0] as string;
	expect(blockPath).toBeTruthy();
	await page.getByTestId("lvs-tree").getByRole("searchbox").fill("TE1");
	await page
		.getByTestId("lvs-tree")
		.getByRole("treeitem", { name: te1?.name ?? "", exact: false })
		.first()
		.click();
	await expect(view).toHaveAttribute("data-pin", "hier:tx1_te");
	await expect
		.poll(() =>
			page.evaluate((p) => {
				const h = (window as unknown as { __GDSJAM_LVS__: LvsE2EHandle }).__GDSJAM_LVS__;
				return h.probe.activeHighlight.flatMap((s) => s.paths).includes(p);
			}, blockPath),
		)
		.toBe(true);
	await page.waitForTimeout(600);
	await shot(page, testInfo, "14-side-resized-selected");

	// 7. Double-click resets to the default size and forgets the stored one.
	await splitter.dblclick();
	await expect.poll(() => size(side)).toBeCloseTo(defaultSide, -0.5);
	expect(await stored()).toBeNull();

	expect(consoleErrors(consoleMessages)).toEqual([]);
});
