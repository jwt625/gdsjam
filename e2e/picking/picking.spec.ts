import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page, TestInfo } from "@playwright/test";
import type { PickingTestApi } from "../../src/lib/picking/e2eHook";
import type { GDSJamTestApi } from "../../src/lib/testing/e2eTestApi";
import { expect as baseExpect, test } from "../fixtures";

// The Pixi fallback can block the page for several seconds while it re-renders after a viewport
// or viewer-size change; give assertions room (WebGL2 settles immediately).
const expect = baseExpect.configure({ timeout: 60_000 });

// Git-ignored DevLog-008 cache (or GDSJAM_E2E_CACHE). Skipped when the Infinera GDS is absent.
const cacheDir =
	process.env.GDSJAM_E2E_CACHE ??
	fileURLToPath(new URL("../../artifacts/devlog-008/cache/", import.meta.url));
const infineraPath = path.resolve(cacheDir, "infinera_pic_layout.gds");
const manifestPath = path.resolve(cacheDir, "infinera_pic.lvs.json");
// The Infinera example's remote files (served from the cache, no network).
const HF = "https://huggingface.co/datasets/jwt625/gdsii/resolve/main";
const EXAMPLE_GDS_URL = `${HF}/infinera_pic_layout_20261205.gds`;
const EXAMPLE_LVS_URL = `${HF}/infinera_pic_layout_20261205.lvs.json`;
const EXAMPLE_LYP_URL = `${HF}/infinera_pic_layout_20261205.lyp`;
// Committed layer properties fixture for the Infinera example (same file as the published one).
const lypPath = fileURLToPath(
	new URL("../../tests/fixtures/devlog-008/infinera_pic.lyp", import.meta.url),
);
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

/** Wait for the renderer to settle (Pixi shows a loading message over the canvas while re-rendering). */
async function renderIdle(page: Page) {
	await page.evaluate(() =>
		(window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: 200_000 }),
	);
}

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
	await renderIdle(page);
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
	// Opening the panel can resize the viewer, which re-renders the layout.
	await renderIdle(page);
}

test.describe("hierarchy picking on the Infinera PIC", () => {
	// Pixi needs 20-70 s to reach render idle on this layout under the dev server.
	test.describe.configure({ timeout: 420_000 });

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
		let center = await centerOf(page, PAD);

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
		await expect(page.getByTestId("hierarchy-breadcrumb")).toHaveText(
			/\/\s*>\s*tx1\s*>\s*mod_te\s*>\s*pad_q2p/,
		);
		await expect(page.getByTestId("hierarchy-info-path")).toHaveText(PAD);
		await screenshot(page, testInfo, "picking-selection");
		// Opening the panel resizes the viewer on narrow screens.
		center = await centerOf(page, PAD);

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
		await clickAt(
			page,
			await clientOf(page, (other.minX + other.maxX) / 2, (other.minY + other.maxY) / 2),
			{
				modifiers: ["Shift"],
			},
		);
		await expect.poll(async () => (await selectedPaths(page)).length).toBe(2);

		expect(
			consoleMessages.filter(
				(line) => line.startsWith("[error]") && !line.includes("VITE_FILE_SERVER_URL"),
			),
		).toEqual([]);
	});

	test("tree row selection highlights and flies; search; polygon level", async ({
		page,
	}, testInfo) => {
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
					const v = await page.evaluate(() =>
						(window.__GDSJAM_TEST__ as GDSJamTestApi).getWorldViewport(),
					);
					const inside =
						v.minX <= laser.minX &&
						v.maxX >= laser.maxX &&
						v.minY <= laser.minY &&
						v.maxY >= laser.maxY;
					// Centered on the target (the fit view is centered on the die, far from it).
					const dx = Math.abs((v.minX + v.maxX) / 2 - (laser.minX + laser.maxX) / 2);
					const dy = Math.abs((v.minY + v.maxY) / 2 - (laser.minY + laser.maxY) / 2);
					const tol = 0.05 * (v.maxX - v.minX);
					const moved = Math.abs((before.minX + before.maxX) / 2 - (v.minX + v.maxX) / 2) > tol;
					return inside && moved && dx < tol && dy < tol;
				},
				{ timeout: 60_000 },
			)
			.toBe(true);
		await screenshot(page, testInfo, "hierarchy-fly");

		// Search by instance name, then select the result (reveals it in the tree).
		await page.getByTestId("hierarchy-search").fill("pad_q2p");
		await page.getByTestId("hierarchy-search").press("Enter");
		await expect(page.getByTestId("hierarchy-search-status")).toHaveText(/match/);
		await page
			.getByTestId("hierarchy-results")
			.getByRole("button", { name: /\/tx1\/mod_te\/pad_q2p/ })
			.first()
			.click();
		await expect.poll(() => selectedPaths(page)).toContain(PAD);
		await expect(page.locator(`[data-testid="hierarchy-row"][data-path="${PAD}"]`)).toBeVisible();

		// Polygon level: exact renderer only; the box fallback disables it.
		const polygonOption = page.locator(
			'[data-testid="hierarchy-pick-level"] option[value="polygon"]',
		);
		if (kind !== "webgl") {
			await expect(polygonOption).toHaveJSProperty("disabled", true);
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

	test("LVS view open: one layout click selects the component in the LVS view and the hierarchy", async ({
		page,
		consoleMessages,
	}, testInfo) => {
		test.skip(!existsSync(manifestPath), `LVS manifest not cached at ${manifestPath}`);
		// The Pixi fallback re-renders the layout after the split resize (minutes on iPad).
		test.setTimeout(420_000);
		const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as {
			components: {
				id: string;
				subsystem: string | null;
				layout: { paths: string[]; match: string };
			}[];
			hierarchy: { id: string; name: string }[];
		};
		const te1 = manifest.hierarchy.find((h) => h.id === "tx1_te");
		expect(te1).toBeTruthy();
		const served: Record<string, { body: Buffer; type: string }> = {
			[EXAMPLE_GDS_URL]: { body: await readFile(infineraPath), type: "application/octet-stream" },
			[EXAMPLE_LVS_URL]: { body: await readFile(manifestPath), type: "application/json" },
			[EXAMPLE_LYP_URL]: { body: await readFile(lypPath), type: "application/xml" },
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
		});
		await page.goto("/");
		await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
		await page.getByTestId("side-panel-example-infinera-pic").click();
		await page.evaluate(() =>
			(window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: 200_000 }),
		);
		await page.getByTestId("side-panel-tab-lvs").click();
		await page.getByTestId("lvs-open-view").click();
		await expect(page.getByTestId("lvs-dock")).toBeVisible();
		await page.waitForFunction(
			() => !!(window as unknown as { __GDSJAM_LVS__?: unknown }).__GDSJAM_LVS__,
		);
		await page.evaluate(() =>
			(window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: 200_000 }),
		);

		// The layer panel covers most of the narrow viewer: L hides it (a viewer key the LVS pane passes on).
		if (!isTouchProject(testInfo)) {
			await page.getByTestId("lvs-tree").getByRole("tree").focus();
			await page.keyboard.press("l");
			await expect(page.getByText("Layers (")).toBeHidden();
		}
		// Select the TE1 block in the LVS tree: the layout flies to it, so its components are large.
		await page.getByTestId("lvs-tree").getByRole("searchbox").fill("TE1");
		await page
			.getByTestId("lvs-tree")
			.getByRole("treeitem", { name: te1?.name ?? "", exact: false })
			.first()
			.click();
		await expect(page.getByTestId("lvs-view")).toHaveAttribute("data-pin", "hier:tx1_te");
		await page.waitForTimeout(600);
		await renderIdle(page);

		// A TE1 component on screen whose layout a click at (x, y) picks.
		const target = await page.evaluate(() => {
			type Probe = {
				getClientRect(p: string): { x: number; y: number; width: number; height: number } | null;
				pickClient(x: number, y: number): { path: string } | null;
			};
			type Index = {
				manifest: {
					components: {
						id: string;
						subsystem: string | null;
						layout: { paths: string[]; match: string };
					}[];
				};
			};
			const h = (window as unknown as { __GDSJAM_LVS__: { probe: Probe; index: Index } })
				.__GDSJAM_LVS__;
			const canvas = document.querySelector("[data-testid='viewer-canvas']") as HTMLCanvasElement;
			const view = canvas.getBoundingClientRect();
			const within = (hit: string, p: string) => hit === p || hit.startsWith(`${p}/`);
			let best: { id: string; x: number; y: number; area: number } | null = null;
			for (const c of h.index.manifest.components) {
				const p = c.layout.paths[0];
				if (c.subsystem !== "tx1_te" || c.layout.match === "none" || !p) continue;
				const r = h.probe.getClientRect(p);
				if (!r || r.width < 10 || r.height < 10) continue;
				const area = r.width * r.height;
				if (best && area <= best.area) continue;
				search: for (let j = 1; j < 8; j++)
					for (let i = 1; i < 8; i++) {
						const x = r.x + (r.width * i) / 8;
						const y = r.y + (r.height * j) / 8;
						if (x < view.left + 4 || x > view.right - 4 || y < view.top + 4 || y > view.bottom - 4)
							continue;
						if (document.elementFromPoint(x, y) !== canvas) continue;
						const hit = h.probe.pickClient(x, y);
						if (!hit || !within(hit.path, p)) continue;
						best = { id: c.id, x, y, area };
						break search;
					}
			}
			return best;
		});
		expect(target, "no TE1 component large enough on screen").not.toBeNull();
		const t = target as { id: string; x: number; y: number };
		const tap = isTouchProject(testInfo);
		const lvsView = page.getByTestId("lvs-view");

		// One click: the LVS view pins the component and the hierarchy selects its layout path.
		await clickAt(page, t, { tap });
		await expect(lvsView).toHaveAttribute("data-pin", /^comp:/, { timeout: 5_000 });
		const pin = ((await lvsView.getAttribute("data-pin")) ?? "").slice(5);
		const comp = manifest.components.find((c) => c.id === pin);
		await expect.poll(async () => (await selectedPaths(page)).length).toBe(1);
		const [selected] = await selectedPaths(page);
		expect(comp?.layout.paths, `hierarchy selected ${selected}, LVS pinned ${pin}`).toContain(
			selected,
		);
		// Both highlights are present (merged by the compositor in exact mode).
		if ((await rendererKind(page)) === "webgl") {
			const sets = await page.evaluate(() =>
				(window.__GDSJAM_PICKING__ as PickingTestApi).highlightSets(),
			);
			expect(sets.some((s) => s.paths.includes(selected as string))).toBe(true);
			expect(sets.length).toBeGreaterThan(1);
		}
		await screenshot(page, testInfo, "lvs-click");

		// The same click again clears both (the LVS view toggles its pin).
		await clickAt(page, t, { tap });
		await expect(lvsView).toHaveAttribute("data-pin", "");
		await expect.poll(() => selectedPaths(page)).toEqual([]);

		// Again, then the hierarchy tab shows the same occurrence.
		await clickAt(page, t, { tap });
		await expect(lvsView).toHaveAttribute("data-pin", `comp:${pin}`);
		await expect.poll(() => selectedPaths(page)).toEqual([selected]);
		await openHierarchyTab(page);
		const row = page.locator(`[data-testid="hierarchy-row"][data-path="${selected}"]`);
		await expect(row).toBeVisible();
		await expect(row).toHaveClass(/primary/);
		await screenshot(page, testInfo, "lvs-hierarchy");

		expect(
			consoleMessages.filter(
				(line) => line.startsWith("[error]") && !line.includes("VITE_FILE_SERVER_URL"),
			),
		).toEqual([]);
	});
});
