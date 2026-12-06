/**
 * Interactive LVS in the real app (DevLog-008-05, Wave 2; DevLog-008-19): Infinera example from the
 * Examples tab, the LVS rail tab showing the view directly, hover details, tree -> layout highlight
 * and fly-to, layout click -> tree selection, deep links in fresh pages, `?url=&lvs=`, applying a
 * manifest file.
 *
 * No network: the Hugging Face GDS and manifest URLs are served from the git-ignored cache
 * (`artifacts/devlog-008/cache/`, override with GDSJAM_E2E_CACHE). Skipped when the files are absent.
 * WebGL2 renderer (exact highlight). Screenshots go to LVS_SCREENSHOT_DIR when set.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, BrowserContext, Page, TestInfo } from "@playwright/test";
import type { GDSJamTestApi } from "../../src/lib/testing/e2eTestApi";
import { expect as baseExpect, test } from "../fixtures";

// DevLog-008-14 policy: layout and panel updates on the Infinera layout settle within a few
// seconds; 20 s covers a loaded machine (5 s polls failed under load, DevLog-008-19).
const expect = baseExpect.configure({ timeout: 20_000 });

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
		path: path.join(screenshotDir, `${testInfo.project.name}-${name}.png`),
	});
}

function consoleErrors(messages: string[]): string[] {
	return messages.filter(
		(line) =>
			line.startsWith("[error]") && !line.includes("VITE_FILE_SERVER_URL is not configured"),
	);
}

const isTouch = (testInfo: TestInfo) => testInfo.project.name.includes("ipad");

/** A manifest URL that is not an example's (for `?lvs=`), and one that fails. */
const OTHER_LVS_URL = "https://files.example.test/designs/infinera_pic.lvs.json";
const MISSING_LVS_URL = "https://files.example.test/designs/missing.lvs.json";

/** Serves the cached Infinera files in place of the network; everything else external fails. */
async function serveInfinera(target: Page | BrowserContext): Promise<void> {
	const gds = await readFile(gdsPath);
	const lvs = await readFile(manifestPath);
	const served: Record<string, { body: Buffer; type: string }> = {
		[GDS_URL]: { body: gds, type: "application/octet-stream" },
		[LVS_URL]: { body: lvs, type: "application/json" },
		[OTHER_LVS_URL]: { body: lvs, type: "application/json" },
		[LYP_URL]: { body: await readFile(lypPath), type: "application/xml" },
	};
	await target.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, async (route) => {
		const url = route.request().url();
		const hit = served[url];
		if (url === MISSING_LVS_URL)
			return route.fulfill({
				status: 404,
				headers: { "access-control-allow-origin": "*" },
				body: "not found",
			});
		if (!hit) return route.abort();
		return route.fulfill({
			status: 200,
			contentType: hit.type,
			headers: { "access-control-allow-origin": "*", "content-length": String(hit.body.length) },
			body: hit.body,
		});
	});
	await target.addInitScript(() => {
		localStorage.setItem("gdsjam_help_modal_seen", "true");
		localStorage.setItem(
			"gdsjam_side_panel",
			JSON.stringify({ collapsed: false, activeTabId: "examples", width: 280 }),
		);
		localStorage.removeItem("gdsjam_lvs_dock_width");
	});
}

test.beforeEach(async ({ page }) => {
	await serveInfinera(page);
});

/** Matched count and "486/489"-style text from the cached manifest. */
async function matchedText(): Promise<{ manifest: ManifestLite; chip: string; table: string }> {
	const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as ManifestLite;
	const matched = manifest.components.filter(
		(c) => c.layout.match !== "none" && c.layout.paths.length > 0,
	).length;
	return {
		manifest,
		chip: `${matched}/${manifest.components.length}`,
		table: `${matched} / ${manifest.components.length}`,
	};
}

async function waitRenderIdle(page: Page, timeoutMs = 45_000): Promise<void> {
	await page.evaluate(async (t) => {
		await (window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: t });
	}, timeoutMs);
}

async function waitLvsHandle(page: Page): Promise<void> {
	await page.waitForFunction(
		() => !!(window as unknown as { __GDSJAM_LVS__?: unknown }).__GDSJAM_LVS__,
	);
}

test("Infinera example: the LVS tab is the view, hover details, tree to layout and layout to tree", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.setTimeout(60_000);
	const { manifest, chip, table } = await matchedText();
	const credit = (
		JSON.parse(await readFile(manifestPath, "utf8")) as { provenance: { credit: string } }
	).provenance.credit;

	await page.goto("/");
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	// no layout, no manifest: no LVS tab
	await expect(page.getByTestId("side-panel-tab-lvs")).toHaveCount(0);

	// 1. Open the example from the Examples tab; the URL names it.
	await page.getByTestId("side-panel-example-infinera-pic").click();
	await waitRenderIdle(page);
	await expect.poll(() => page.evaluate(() => location.search)).toContain("example=infinera-pic");

	// 2. One click on the LVS rail tab shows the view: LVS area on the left, the viewer right of it.
	await page.getByTestId("side-panel-tab-lvs").click();
	const dock = page.getByTestId("lvs-dock");
	await expect(dock).toBeVisible();
	await expect(page.getByTestId("lvs-open-view")).toHaveCount(0);
	await expect(page.getByTestId("lvs-matched")).toHaveText(chip);
	// exact highlight is the normal case: no toolbar badge, listed in the counts popover
	await expect(page.getByTestId("lvs-capability-warning")).toHaveCount(0);
	// one splitter between the LVS area and the layout; the panel's own handle is gone
	await expect(page.getByTestId("side-panel-resize")).toHaveCount(0);
	await expect(page.getByTestId("lvs-splitter")).toHaveCount(1);
	// the viewer starts at the LVS area's right edge (its splitter plus the panel's 1 px border)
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
	await waitLvsHandle(page);
	await shot(page, testInfo, "02-lvs-tab");

	// Hover details: the matched chip holds the counts, the "i" icon the source and credits.
	const counts = page.getByTestId("lvs-counts-popover");
	const about = page.getByTestId("lvs-about-popover");
	if (isTouch(testInfo)) await page.getByTestId("lvs-counts").tap();
	else await page.getByTestId("lvs-counts").hover();
	await expect(counts).toBeVisible();
	await expect(counts).toContainText("Schematic only");
	await expect(counts).toContainText(table);
	await expect(counts).toContainText(manifest.design.topCell);
	await expect(page.getByTestId("lvs-capability")).toHaveText("exact highlight");
	await shot(page, testInfo, "02a-counts");
	if (isTouch(testInfo)) await page.getByTestId("lvs-about").tap();
	else await page.getByTestId("lvs-about").hover();
	await expect(about).toBeVisible();
	await expect(counts).toBeHidden();
	await expect(about).toContainText(credit);
	await expect(about).toContainText("Correspondence check");
	await expect(about).toContainText("Example");
	await shot(page, testInfo, "02b-about");
	if (isTouch(testInfo)) await page.getByTestId("lvs-about").tap();
	else await page.mouse.move(5, 5);
	await expect(about).toBeHidden();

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
		.poll(async () =>
			page.evaluate((p) => {
				const h = (window as unknown as { __GDSJAM_LVS__: LvsE2EHandle }).__GDSJAM_LVS__;
				return h.probe.activeHighlight.flatMap((s) => s.paths).includes(p);
			}, blockPath),
		)
		.toBe(true);
	// fly-to: the view centers on the block and the block fills most of the view in one axis
	await expect
		.poll(async () =>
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
	if (isTouch(testInfo)) {
		// A tap does not move the emulated mouse: it would stay on the tree row clicked in step 4 and
		// hover whatever row scrolls under it when the tree reveals the selection.
		await page.mouse.move(t.x, t.y);
		await page.touchscreen.tap(t.x, t.y);
	} else await page.mouse.click(t.x, t.y);
	await expect(page.getByTestId("lvs-view")).toHaveAttribute("data-pin", /^comp:/);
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

	// 7. Leaving the tab closes the view and clears the LVS URL state; the viewer keeps its view
	// (same scale, same world point at the top-left corner; only its width changes).
	await expect.poll(() => page.evaluate(() => location.search)).toContain("lvssel=");
	await page.waitForTimeout(400);
	const open = await page.evaluate(() => {
		const v = (window.__GDSJAM_TEST__ as GDSJamTestApi).getWorldViewport();
		const c = document.querySelector("canvas[data-testid='viewer-canvas']") as HTMLCanvasElement;
		return { v, w: c.getBoundingClientRect().width };
	});
	await page.getByTestId("side-panel-tab-examples").click();
	await expect(dock).toBeHidden();
	await expect(page.getByTestId("side-panel-examples")).toBeVisible();
	// the viewer redraws at its new width (busy for a few seconds under a parallel run)
	await waitRenderIdle(page, 20_000);
	const left = await page.evaluate(() => location.search);
	expect(left).not.toContain("lvssel");
	expect(left).toContain("example=infinera-pic");
	const closed = await page.evaluate(() => {
		const v = (window.__GDSJAM_TEST__ as GDSJamTestApi).getWorldViewport();
		const c = document.querySelector("canvas[data-testid='viewer-canvas']") as HTMLCanvasElement;
		return { v, w: c.getBoundingClientRect().width };
	});
	expect(closed.w).toBeGreaterThan(open.w);
	const scaleOpen = (open.v.maxX - open.v.minX) / open.w;
	const scaleClosed = (closed.v.maxX - closed.v.minX) / closed.w;
	expect(Math.abs(scaleClosed / scaleOpen - 1)).toBeLessThan(0.01);
	expect(Math.abs(closed.v.minX - open.v.minX)).toBeLessThan(scaleOpen * 2);
	expect(Math.abs(closed.v.maxY - open.v.maxY)).toBeLessThan(scaleOpen * 2);
	await shot(page, testInfo, "05-left-tab");
	// not refit to the whole layout either: the kept scale differs from the whole-layout fit of
	// this viewer. (Comparing visible world widths with the fit shown before the LVS tab opened
	// assumed an unchanged viewer width; on desktop the layer column is docked by default and L
	// above hid it, so the viewer is 300 px wider now and shows more world width at the kept scale.)
	await page.evaluate(() => (window.__GDSJAM_TEST__ as GDSJamTestApi).fitToView());
	await waitRenderIdle(page, 20_000);
	const fitted = await page.evaluate(() => {
		const v = (window.__GDSJAM_TEST__ as GDSJamTestApi).getWorldViewport();
		const c = document.querySelector("canvas[data-testid='viewer-canvas']") as HTMLCanvasElement;
		return (v.maxX - v.minX) / c.getBoundingClientRect().width;
	});
	expect(Math.abs(scaleClosed / fitted - 1)).toBeGreaterThan(0.05);

	expect(consoleErrors(consoleMessages)).toEqual([]);
});

/** Loads the Infinera example and shows the LVS tab (the view). */
async function openInfineraLvs(page: Page, chip: string): Promise<void> {
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await page.getByTestId("side-panel-example-infinera-pic").click();
	await waitRenderIdle(page);
	await page.getByTestId("side-panel-tab-lvs").click();
	await expect(page.getByTestId("lvs-dock")).toBeVisible();
	await expect(page.getByTestId("lvs-matched")).toHaveText(chip);
	await waitLvsHandle(page);
}

test("Infinera LVS view: resizable hierarchy and report column", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.setTimeout(90_000);
	const { manifest, chip } = await matchedText();
	// Desktop: a wide dock puts the column beside the schematic (drag the width). iPad portrait:
	// the 320 px dock stacks the column above the schematic (drag the height).
	const stacked = isTouch(testInfo);
	if (!stacked)
		await page.addInitScript(() => localStorage.setItem("gdsjam_lvs_dock_width", "760"));

	await page.goto("/");
	await openInfineraLvs(page, chip);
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

	// 5. Persistence: set a size, leave and reopen the LVS tab, then reload the page.
	await dragTo(grown);
	await expect.poll(() => size(side)).toBeCloseTo(grown, -0.5);
	const kept = await size(side);
	const keptValue = await stored();
	expect(keptValue).not.toBeNull();
	await page.getByTestId("side-panel-tab-examples").click();
	await expect(page.getByTestId("lvs-dock")).toBeHidden();
	await page.getByTestId("side-panel-tab-lvs").click();
	await expect(side).toBeVisible();
	await expect.poll(() => size(side)).toBeCloseTo(kept, -0.5);
	// the URL names the example and the view state: the reload restores the view by itself
	await page.reload();
	await expect(page.getByTestId("lvs-dock")).toBeVisible({ timeout: 45_000 });
	await waitLvsHandle(page);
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

// ---------- deep links (DevLog-008-19) ----------

/** The link from the user's report (2026-12-06), without and with the source parameter. */
const LINK_SEL = "subcat:tx1_te|combiner";
const LINK_SVB: [number, number, number, number] = [379.5, -85.76, 290, 381.51];
const LEGACY_LINK = "/?lvssvb=379.5%2C-85.76%2C290%2C381.51&lvssel=subcat%3Atx1_te%7Ccombiner";
const EXAMPLE_LINK = `/?example=infinera-pic&lvsmode=subsystem&lvssel=${encodeURIComponent(LINK_SEL)}&lvssvb=${encodeURIComponent(LINK_SVB.join(","))}`;

/** The schematic view box in the page URL (`lvssvb`). */
async function urlSvb(page: Page): Promise<number[]> {
	const q = new URLSearchParams(await page.evaluate(() => location.search));
	return (q.get("lvssvb") ?? "").split(",").map(Number);
}

/** A new browser context (no shared storage or history) with the project's device settings. */
async function freshPage(
	browser: Browser,
	testInfo: TestInfo,
): Promise<{ context: BrowserContext; page: Page; messages: string[] }> {
	const u = testInfo.project.use;
	const context = await browser.newContext({
		...(u.viewport ? { viewport: u.viewport } : {}),
		...(u.deviceScaleFactor ? { deviceScaleFactor: u.deviceScaleFactor } : {}),
		...(u.isMobile !== undefined ? { isMobile: u.isMobile } : {}),
		...(u.hasTouch !== undefined ? { hasTouch: u.hasTouch } : {}),
		...(u.userAgent ? { userAgent: u.userAgent } : {}),
		...(u.baseURL ? { baseURL: u.baseURL } : {}),
	});
	await serveInfinera(context);
	const page = await context.newPage();
	const messages: string[] = [];
	page.on("console", (m) => messages.push(`[${m.type()}] ${m.text()}`));
	return { context, page, messages };
}

/**
 * The view opened by itself with `sel` pinned: tree row, layout highlight of every member, the
 * layout flown to the members, and (when given) the schematic showing the linked view box.
 */
async function expectRestored(
	page: Page,
	sel: string,
	svb: [number, number, number, number] | null,
): Promise<void> {
	await expect(page.getByTestId("lvs-dock")).toBeVisible({ timeout: 60_000 });
	const view = page.getByTestId("lvs-view");
	await expect(view).toHaveAttribute("data-pin", sel);
	await waitLvsHandle(page);
	await expect(
		page.getByTestId("lvs-tree").locator("[role='treeitem'][aria-selected='true']"),
	).toHaveCount(1);
	// every member's layout path is highlighted, and the layout is flown to them
	await expect
		.poll(() =>
			page.evaluate((key) => {
				const h = (
					window as unknown as {
						__GDSJAM_LVS__: LvsE2EHandle & {
							index: {
								manifest: {
									components: {
										id: string;
										category: string;
										subsystem: string | null;
										layout: { paths: string[] };
									}[];
								};
							};
						};
					}
				).__GDSJAM_LVS__;
				const [hier, cat] = key.slice("subcat:".length).split("|");
				const paths = h.index.manifest.components
					.filter((c) => c.subsystem === hier && c.category === cat)
					.flatMap((c) => c.layout.paths);
				const lit = new Set(h.probe.activeHighlight.flatMap((s) => s.paths));
				if (!paths.length || !paths.every((p) => lit.has(p))) return "not highlighted";
				const boxes = paths.map((p) => h.probe.bbox(p)).filter((b) => !!b) as {
					minX: number;
					minY: number;
					maxX: number;
					maxY: number;
				}[];
				const u = boxes.reduce((a, b) => ({
					minX: Math.min(a.minX, b.minX),
					minY: Math.min(a.minY, b.minY),
					maxX: Math.max(a.maxX, b.maxX),
					maxY: Math.max(a.maxY, b.maxY),
				}));
				const v = (window.__GDSJAM_TEST__ as GDSJamTestApi).getWorldViewport();
				const inside = u.minX >= v.minX && u.maxX <= v.maxX && u.minY >= v.minY && u.maxY <= v.maxY;
				const fill = Math.max(
					(u.maxX - u.minX) / (v.maxX - v.minX),
					(u.maxY - u.minY) / (v.maxY - v.minY),
				);
				return inside && fill > 0.4 ? "ok" : `inside ${inside}, fill ${fill.toFixed(3)}`;
			}, sel),
		)
		.toBe("ok");
	if (!svb) return;
	// the schematic shows the linked box (grown in one axis to the pane's aspect ratio)
	const vb = (await page.getByTestId("lvs-schematic").locator("svg.stage").getAttribute("viewBox"))
		?.split(/[\s,]+/)
		.map(Number) as number[];
	expect(vb).toHaveLength(4);
	const [x, y, w, h] = vb as [number, number, number, number];
	const [lx, ly, lw, lh] = svb;
	expect(Math.abs(x + w / 2 - (lx + lw / 2))).toBeLessThan(lw * 0.01);
	expect(Math.abs(y + h / 2 - (ly + lh / 2))).toBeLessThan(lh * 0.01);
	expect(w).toBeGreaterThanOrEqual(lw * 0.99);
	expect(h).toBeGreaterThanOrEqual(lh * 0.99);
	expect(Math.min(w / lw, h / lh)).toBeLessThan(1.01);
}

test("deep link with the example opens the layout, the LVS view, the selection and the schematic view in a fresh page", async ({
	browser,
}, testInfo) => {
	test.setTimeout(90_000);
	const { context, page, messages } = await freshPage(browser, testInfo);
	try {
		await page.goto(EXAMPLE_LINK);
		await expectRestored(page, LINK_SEL, LINK_SVB);
		await expect(page.getByTestId("lvs-view")).toHaveAttribute("data-mode", "subsystem");
		await expect(page.getByTestId("side-panel-tab-lvs")).toHaveAttribute("aria-pressed", "true");
		await page.waitForTimeout(500);
		// the URL keeps the linked schematic box (the framed box, not the one grown to this pane)
		expect(await urlSvb(page)).toEqual(LINK_SVB);
		await shot(page, testInfo, "21-deep-link");
		expect(consoleErrors(messages)).toEqual([]);
	} finally {
		await context.close();
	}
});

test("old link without a source loads the example whose manifest has the selection; unknown selections load nothing", async ({
	browser,
}, testInfo) => {
	test.setTimeout(90_000);
	const { context, page, messages } = await freshPage(browser, testInfo);
	try {
		await page.goto(LEGACY_LINK);
		await expectRestored(page, LINK_SEL, LINK_SVB);
		// the URL now names the example, so copying it gives a self-contained link
		await expect.poll(() => page.evaluate(() => location.search)).toContain("example=infinera-pic");
		expect(consoleErrors(messages)).toEqual([]);

		const other = await context.newPage();
		await other.goto("/?lvssel=comp%3Ano_such_component");
		await other.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
		await other.waitForTimeout(1500);
		await expect(other.getByTestId("file-upload")).toBeVisible();
		await expect(other.getByTestId("side-panel-tab-lvs")).toHaveCount(0);
	} finally {
		await context.close();
	}
});

test("the URL after a selection reproduces the LVS state in a fresh page", async ({
	page,
	browser,
}, testInfo) => {
	test.setTimeout(90_000);
	const { manifest, chip } = await matchedText();
	const te1Name = manifest.hierarchy.find((h) => h.id === "tx1_te")?.name ?? "";
	await page.goto("/");
	await openInfineraLvs(page, chip);
	await page.getByTestId("lvs-tree").getByRole("tree").focus();
	await page.keyboard.press("2");
	await page.getByTestId("lvs-tree").getByRole("searchbox").fill("TE1");
	await page
		.getByTestId("lvs-tree")
		.getByRole("treeitem", { name: te1Name, exact: false })
		.first()
		.click();
	await expect(page.getByTestId("lvs-view")).toHaveAttribute("data-pin", "hier:tx1_te");
	await expect.poll(() => page.evaluate(() => location.search)).toContain("lvssel=hier%3Atx1_te");
	await page.waitForTimeout(800);
	const href = await page.evaluate(() => location.href);
	const q = new URL(href).searchParams;
	expect(q.get("example")).toBe("infinera-pic");
	expect(q.get("lvsmode")).toBe("category");
	const svb = (q.get("lvssvb") ?? "").split(",").map(Number) as [number, number, number, number];
	expect(svb).toHaveLength(4);

	const { context, page: copy, messages } = await freshPage(browser, testInfo);
	try {
		// another screen shape: the schematic pane has another aspect ratio
		const vp = copy.viewportSize();
		if (vp) await copy.setViewportSize({ width: vp.width - 180, height: vp.height + 120 });
		await copy.goto(href);
		await expect(copy.getByTestId("lvs-dock")).toBeVisible({ timeout: 60_000 });
		await expect(copy.getByTestId("lvs-view")).toHaveAttribute("data-pin", "hier:tx1_te");
		await expect(copy.getByTestId("lvs-view")).toHaveAttribute("data-mode", "category");
		await waitLvsHandle(copy);
		await expect
			.poll(() =>
				copy.evaluate(() => {
					const h = (window as unknown as { __GDSJAM_LVS__: LvsE2EHandle }).__GDSJAM_LVS__;
					return h.probe.activeHighlight.length > 0;
				}),
			)
			.toBe(true);
		// the schematic box in the URL is the one linked, not regrown to this pane's aspect ratio
		await copy.waitForTimeout(800);
		expect(await urlSvb(copy)).toEqual(svb);
		await shot(copy, testInfo, "22-copied-link");
		expect(consoleErrors(messages)).toEqual([]);
	} finally {
		await context.close();
	}
});

test("?url= and ?lvs= still load the layout and manifest; a manifest file applies from the toolbar", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.setTimeout(90_000);
	const { chip } = await matchedText();
	await page.goto(`/?url=${encodeURIComponent(GDS_URL)}&lvs=${encodeURIComponent(OTHER_LVS_URL)}`);
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await waitRenderIdle(page);
	await page.getByTestId("side-panel-tab-lvs").click();
	await expect(page.getByTestId("lvs-dock")).toBeVisible();
	await expect(page.getByTestId("lvs-matched")).toHaveText(chip);
	const search = await page.evaluate(() => location.search);
	expect(new URLSearchParams(search).get("url")).toBe(GDS_URL);
	expect(new URLSearchParams(search).get("lvs")).toBe(OTHER_LVS_URL);
	expect(new URLSearchParams(search).get("example")).toBeNull();
	if (isTouch(testInfo)) await page.getByTestId("lvs-about").tap();
	else await page.getByTestId("lvs-about").hover();
	await expect(page.getByTestId("lvs-about-popover")).toContainText(OTHER_LVS_URL);
	await page.getByTestId("lvs-about").click();

	// Apply a manifest file from the toolbar: the view reloads with it; a local manifest cannot
	// be linked, so the LVS view parameters leave the URL.
	const chooser = page.waitForEvent("filechooser");
	await page.getByTestId("lvs-apply-manifest").click();
	await (await chooser).setFiles(manifestPath);
	await expect(page.getByTestId("lvs-dock")).toBeVisible();
	await expect(page.getByTestId("lvs-matched")).toHaveText(chip);
	if (isTouch(testInfo)) await page.getByTestId("lvs-about").tap();
	else await page.getByTestId("lvs-about").hover();
	await expect(page.getByTestId("lvs-about-popover")).toContainText("infinera_pic.lvs.json");
	await expect.poll(() => page.evaluate(() => location.search)).not.toContain("lvssvb");
	await shot(page, testInfo, "23-url-and-file");
	expect(consoleErrors(consoleMessages)).toEqual([]);
});

test("a manifest that fails to load: the LVS tab shows one line and applies a manifest file", async ({
	page,
}, testInfo) => {
	test.setTimeout(90_000);
	const { chip } = await matchedText();
	await page.goto(
		`/?url=${encodeURIComponent(GDS_URL)}&lvs=${encodeURIComponent(MISSING_LVS_URL)}`,
	);
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	// (the test API's render-idle wait rethrows the manifest error shown in the toast)
	await page.getByTestId("side-panel-tab-lvs").click({ timeout: 45_000 });
	const status = page.getByTestId("lvs-status");
	await expect(status).toContainText("LVS manifest not loaded");
	await expect(page.getByTestId("lvs-dock")).toHaveCount(0);
	await shot(page, testInfo, "24-error-line");
	const chooser = page.waitForEvent("filechooser");
	await page.getByTestId("lvs-pick-file").click();
	await (await chooser).setFiles(manifestPath);
	await expect(page.getByTestId("lvs-dock")).toBeVisible();
	await expect(page.getByTestId("lvs-matched")).toHaveText(chip);
});
