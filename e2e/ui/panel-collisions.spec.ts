/**
 * Panel collisions (DevLog-008-18): floating panels, the docked layer column and minimap, the menu
 * button and the canvas readouts do not cover each other by default, in every dock state, with the
 * LVS split view open, at 1440 x 900, 1280 x 720, a 900 px window and on iPad. The docked layer
 * column folds to its rail instead of being squeezed by the LVS pane. The menu button keeps clear
 * of the corner-docked minimap.
 *
 * Checks are rect-overlap assertions between the elements' boxes (DOM rects, and for the canvas
 * readouts the drawn text boxes the overlay canvas publishes). Screenshots go to
 * PANEL_COLLISIONS_SCREENSHOT_DIR when set. Infinera tests are skipped when the cached GDS is
 * absent (`artifacts/devlog-008/cache/`, or GDSJAM_E2E_CACHE).
 */
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page, TestInfo } from "@playwright/test";
import type { GDSJamTestApi } from "../../src/lib/testing/e2eTestApi";
import { PANEL_GAP_PX, SLOT_MARGIN_PX } from "../../src/lib/viewer/panelLayout";
import { expect as baseExpect, test } from "../fixtures";

// DevLog-008-14 policy: layout and panel updates on the Infinera layout settle within a few
// seconds; 20 s covers a loaded machine (5 s polls failed under load, DevLog-008-19).
const expect = baseExpect.configure({ timeout: 20_000 });

const repo = (rel: string) => fileURLToPath(new URL(`../../${rel}`, import.meta.url));
const cacheDir =
	process.env.GDSJAM_E2E_CACHE ??
	fileURLToPath(new URL("../../artifacts/devlog-008/cache/", import.meta.url));
const infineraGdsPath = path.resolve(cacheDir, "infinera_pic_layout.gds");
const infineraLvsPath = path.resolve(cacheDir, "infinera_pic.lvs.json");
const lypPath = repo("tests/fixtures/devlog-008/infinera_pic.lyp");
const smallGdsPath = repo("tests/fixtures/devlog-007/non_default_dbu.gds");
const HF = "https://huggingface.co/datasets/jwt625/gdsii/resolve/main";
const screenshotDir = process.env.PANEL_COLLISIONS_SCREENSHOT_DIR;

interface Box {
	l: number;
	t: number;
	r: number;
	b: number;
}

interface Layout {
	window: { w: number; h: number };
	viewer: Box;
	canvas: Box;
	layersDocked: boolean;
	minimapPlacement: string | null;
	items: Record<string, Box | null>;
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	if (!screenshotDir) return;
	await mkdir(screenshotDir, { recursive: true });
	// Off the canvas and controls, past the menu button's hover and rotate transitions.
	await page.mouse.move(1, 1);
	await page.waitForTimeout(350);
	await page.screenshot({ path: path.join(screenshotDir, `${testInfo.project.name}-${name}.png`) });
}

function consoleErrors(messages: string[]): string[] {
	return messages.filter(
		(line) =>
			line.startsWith("[error]") &&
			!line.includes("VITE_FILE_SERVER_URL is not configured") &&
			!line.includes("Failed to load resource"),
	);
}

/** Rects of every panel, control, pane and canvas readout (window CSS px). */
function layout(page: Page): Promise<Layout> {
	return page.evaluate(() => {
		const box = (el: Element | null): Box | null => {
			if (!el) return null;
			const style = getComputedStyle(el as HTMLElement);
			if (style.display === "none" || style.visibility === "hidden") return null;
			const r = el.getBoundingClientRect();
			if (r.width < 1 || r.height < 1) return null;
			return { l: r.left, t: r.top, r: r.right, b: r.bottom };
		};
		const q = (s: string) => document.querySelector(s);
		const must = (b: Box | null) => {
			if (!b) throw new Error("viewer layout missing");
			return b;
		};
		const canvas = must(box(q("canvas[data-testid='viewer-canvas']")));
		const overlay = q("canvas[data-testid='overlay-canvas']") as HTMLCanvasElement | null;
		const drawn = (key: string): Box | null => {
			const v = overlay?.dataset[key];
			if (!v) return null;
			const [l = 0, t = 0, r = 0, b = 0] = v.split(",").map(Number);
			return { l: canvas.l + l, t: canvas.t + t, r: canvas.l + r, b: canvas.t + b };
		};
		const layer = q("[data-testid='layer-panel']");
		const layersDocked = !!layer?.closest("[data-layer-dock-slot]");
		const minimap = q("[data-testid='minimap-panel']") as HTMLElement | null;
		const placement = minimap?.dataset.placement ?? null;
		return {
			window: { w: innerWidth, h: innerHeight },
			viewer: must(box(q(".viewer-wrapper"))),
			canvas,
			layersDocked,
			minimapPlacement: placement,
			items: {
				// The docked layer panel and the column minimap are parts of the dock column.
				layerPanel: layersDocked ? null : box(layer),
				minimap: placement === "column" ? null : box(minimap),
				// The dock column with the right rail beside it (DevLog-008-22).
				dockColumn: ((a: Box | null, b: Box | null): Box | null =>
					a && b
						? {
								l: Math.min(a.l, b.l),
								t: Math.min(a.t, b.t),
								r: Math.max(a.r, b.r),
								b: Math.max(a.b, b.b),
							}
						: (a ?? b))(box(q("[data-layer-dock-slot]")), box(q("[data-testid='right-rail']"))),
				menuButton: box(q("[data-testid='menu-button']")),
				performancePanel: box(q(".performance-panel")),
				commentPanel: box(q(".comment-panel")),
				coordinates: drawn("coordinatesRect"),
				scaleBar: drawn("scaleBarRect"),
				fps: drawn("fpsRect"),
				sidePanel: box(q("[data-testid='side-panel']")),
				lvsPane: box(q("[data-testid='lvs-dock']")),
				footer: box(q(".controls-info")),
				header: box(q("header")),
			},
		};
	});
}

/** Panes laid out side by side by the app; only overlaps involving a floating item count. */
const PANES = new Set(["dockColumn", "sidePanel", "lvsPane", "footer", "header"]);
/** The menu button's long-standing default spot overlaps the footer edge (DevLog-008-16). */
const ACCEPTED = new Set(["menuButton|footer"]);

function overlapsOf(g: Layout, skip: ReadonlySet<string> = new Set()): string[] {
	const names = Object.keys(g.items).filter((k) => g.items[k]);
	const hits: string[] = [];
	for (let i = 0; i < names.length; i++) {
		for (let j = i + 1; j < names.length; j++) {
			const a = names[i] as string;
			const b = names[j] as string;
			if (PANES.has(a) && PANES.has(b)) continue;
			const key = `${a}|${b}`;
			if (ACCEPTED.has(key) || skip.has(key) || skip.has(`${b}|${a}`)) continue;
			const A = g.items[a] as Box;
			const B = g.items[b] as Box;
			const w = Math.min(A.r, B.r) - Math.max(A.l, B.l);
			const h = Math.min(A.b, B.b) - Math.max(A.t, B.t);
			if (w > 0.5 && h > 0.5) hits.push(`${key} ${Math.round(w)}x${Math.round(h)}`);
		}
	}
	return hits;
}

/** The canvas readouts are drawn inside the canvas. */
function expectReadoutsInside(g: Layout) {
	for (const key of ["coordinates", "scaleBar", "fps"]) {
		const r = g.items[key];
		expect(r, key).not.toBeNull();
		if (!r) continue;
		expect(r.l, key).toBeGreaterThanOrEqual(g.canvas.l);
		expect(r.r, key).toBeLessThanOrEqual(g.canvas.r);
		expect(r.t, key).toBeGreaterThanOrEqual(g.canvas.t);
		expect(r.b, key).toBeLessThanOrEqual(g.canvas.b);
	}
}

async function expectNoOverlap(page: Page, state: string, skip?: ReadonlySet<string>) {
	// Panels settle within a frame or two (ResizeObserver, store updates).
	await expect
		.poll(async () => overlapsOf(await layout(page), skip), { message: state })
		.toEqual([]);
	expectReadoutsInside(await layout(page));
}

async function routeInfinera(page: Page) {
	const served: Record<string, { body: Buffer; type: string }> = {
		[`${HF}/infinera_pic_layout_20261205.gds`]: {
			body: await readFile(infineraGdsPath),
			type: "application/octet-stream",
		},
		[`${HF}/infinera_pic_layout_20261205.lvs.json`]: {
			body: await readFile(infineraLvsPath),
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
}

/** First visit: no saved panel state (the defaults under test). */
async function firstVisit(page: Page, extra: Record<string, string> = {}) {
	await page.addInitScript((seed) => {
		if (sessionStorage.getItem("panel-collisions-init")) return;
		sessionStorage.setItem("panel-collisions-init", "1");
		for (const key of [
			"layer-panel-state",
			"minimap-state",
			"performance-panel-state",
			"comment-panel-state",
			"gdsjam_menu_button_position",
			"gdsjam_lvs_dock_width",
		])
			localStorage.removeItem(key);
		localStorage.setItem("gdsjam_help_modal_seen", "true");
		localStorage.setItem(
			"gdsjam_side_panel",
			JSON.stringify({ collapsed: false, activeTabId: "examples", width: 280 }),
		);
		for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
	}, extra);
}

async function loadInfinera(page: Page) {
	await page.goto("/");
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await page.getByTestId("side-panel-example-infinera-pic").click();
	await page.evaluate(() =>
		(window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: 45_000 }),
	);
}

async function loadSmall(page: Page) {
	const bytes = await readFile(smallGdsPath);
	await page.route("**/__e2e_fixture__/small.gds", (route) =>
		route.fulfill({ body: bytes, contentType: "application/octet-stream" }),
	);
	await page.goto("/");
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await page.evaluate(async () => {
		const api = window.__GDSJAM_TEST__ as GDSJamTestApi;
		const buffer = await (await fetch("/__e2e_fixture__/small.gds")).arrayBuffer();
		await api.loadFixture(buffer, "non_default_dbu.gds");
		await api.waitForRenderIdle({ timeoutMs: 20_000 });
	});
}

async function pressViewerKey(page: Page, key: string) {
	await page.getByTestId("viewer-canvas").click({ position: { x: 5, y: 5 } });
	await page.keyboard.press(key);
}

async function togglePerformance(page: Page) {
	await pressViewerKey(page, "p");
}

async function toggleCommentPanel(page: Page) {
	await page.getByTestId("menu-button").click();
	const menu = page.getByTestId("menu-button-menu");
	await menu.getByRole("button", { name: "Comments", exact: true }).click();
	await menu.getByRole("button", { name: "Comment Panel", exact: true }).click();
	if (await page.getByTestId("menu-button-menu").isVisible())
		await page.getByTestId("menu-button").click();
}

async function clickLayerDock(page: Page) {
	await page.getByTestId("layer-dock-toggle").click();
}

async function clickMinimapDock(page: Page) {
	await page.getByTestId("minimap-dock-toggle").evaluate((el) => (el as HTMLElement).click());
}

async function openLvs(page: Page) {
	await page.getByTestId("side-panel-tab-lvs").click();
	await expect(page.getByTestId("lvs-dock")).toBeVisible();
}

const minimap = (page: Page) => page.getByTestId("minimap-panel");

for (const size of [
	{ name: "1440x900", viewport: { width: 1440, height: 900 }, dpr: 2 },
	{ name: "1280x720", viewport: { width: 1280, height: 720 }, dpr: 1 },
]) {
	test.describe(`Infinera at ${size.name}`, () => {
		test.use({ viewport: size.viewport, deviceScaleFactor: size.dpr });

		test("defaults docked; no default overlaps in every dock state, with and without the LVS view", async ({
			page,
			consoleMessages,
		}, testInfo) => {
			test.skip(testInfo.project.name.includes("ipad"), "docking is offered from 1024 px up");
			test.skip(!existsSync(infineraGdsPath), `Infinera GDS not cached in ${cacheDir}`);
			test.setTimeout(90_000);
			await routeInfinera(page);
			await firstVisit(page);
			await loadInfinera(page);
			const tag = size.name;

			// First visit: layer column docked at the right edge, minimap at its bottom.
			await expect(page.getByTestId("layer-panel")).toHaveAttribute("data-docked", "true");
			await expect(minimap(page)).toHaveAttribute("data-placement", "column");
			await togglePerformance(page);
			await toggleCommentPanel(page);
			await expectNoOverlap(page, "both docked");
			await shot(page, testInfo, `${tag}-01-both-docked`);

			await clickLayerDock(page);
			await expect(minimap(page)).toHaveAttribute("data-placement", "corner");
			await expectNoOverlap(page, "layer floating, minimap corner");
			await shot(page, testInfo, `${tag}-02-minimap-corner`);

			await clickMinimapDock(page);
			await expect(minimap(page)).toHaveAttribute("data-placement", "floating");
			await expectNoOverlap(page, "all floating");
			await shot(page, testInfo, `${tag}-03-floating`);

			await clickLayerDock(page);
			await expect(page.getByTestId("layer-panel")).toHaveAttribute("data-docked", "true");
			await expectNoOverlap(page, "layer docked, minimap floating");
			await shot(page, testInfo, `${tag}-04-layer-docked`);

			// LVS split view. The performance and comment panels are closed first: with the LVS pane
			// the viewer is narrower than the two panels side by side.
			await togglePerformance(page);
			await toggleCommentPanel(page);
			await openLvs(page);
			await expectNoOverlap(page, "LVS, layer docked, minimap floating");
			await shot(page, testInfo, `${tag}-05-lvs-layer-docked`);

			await clickMinimapDock(page);
			await expect(minimap(page)).toHaveAttribute("data-placement", "column");
			await expectNoOverlap(page, "LVS, both docked");
			await shot(page, testInfo, `${tag}-06-lvs-both-docked`);

			await clickLayerDock(page);
			await expect(minimap(page)).toHaveAttribute("data-placement", "corner");
			await expectNoOverlap(page, "LVS, minimap corner");
			await shot(page, testInfo, `${tag}-07-lvs-minimap-corner`);

			await clickMinimapDock(page);
			await expect(minimap(page)).toHaveAttribute("data-placement", "floating");
			await expectNoOverlap(page, "LVS, all floating");
			await shot(page, testInfo, `${tag}-08-lvs-floating`);

			// The performance panel opened in the LVS view is placed in the layout of that moment
			// (not where it was first shown, before the LVS pane moved the viewer): inside the viewer,
			// clear of the side panel and the LVS pane. When the viewer is narrower than the floating
			// layer panel and the performance panel side by side (1280 px: the LVS pane takes half,
			// the viewer is about 620 px), no free slot exists and the slot rule takes the least
			// overlap with the layer panel; that pair is checked only when both fit.
			await togglePerformance(page);
			await expect(page.locator(".performance-panel")).toBeVisible();
			const g = await layout(page);
			const lp = g.items.layerPanel as Box;
			const pp = g.items.performancePanel as Box;
			const bothFit =
				lp.r - lp.l + (pp.r - pp.l) + SLOT_MARGIN_PX + 2 * PANEL_GAP_PX <= g.viewer.r - g.viewer.l;
			await expectNoOverlap(
				page,
				"LVS, all floating, performance panel",
				bothFit ? undefined : new Set(["layerPanel|performancePanel"]),
			);
			const placed = (await layout(page)).items.performancePanel as Box;
			expect(placed.l).toBeGreaterThanOrEqual(g.viewer.l);
			if (!bothFit) expect(size.name).toBe("1280x720");
			expect(consoleErrors(consoleMessages)).toEqual([]);
		});
	});
}

test("narrow windows (900 px desktop, iPad): floating defaults do not overlap", async ({
	page,
	consoleMessages,
}, testInfo) => {
	const ipad = testInfo.project.name.includes("ipad");
	if (!ipad) await page.setViewportSize({ width: 900, height: 800 });
	await firstVisit(page);
	await loadSmall(page);
	await expect(minimap(page)).toHaveAttribute("data-placement", "floating");
	// Below 1024 px the layer panel starts hidden; shown with L it floats.
	await pressViewerKey(page, "l");
	await expect(page.getByTestId("layer-panel")).toHaveAttribute("data-docked", "false");
	await expectNoOverlap(page, "floating defaults");
	await togglePerformance(page);
	// With the layer panel open the viewer is narrower than the two panels side by side (the side
	// panel takes the rest): only the performance panel against the layer panel may overlap.
	const narrowSkip = new Set(["layerPanel|performancePanel"]);
	await expectNoOverlap(page, "performance panel", narrowSkip);
	const g = await layout(page);
	const perf = g.items.performancePanel;
	expect(perf).not.toBeNull();
	if (perf) {
		expect(perf.t).toBeGreaterThanOrEqual(g.viewer.t);
		expect(perf.l).toBeGreaterThanOrEqual(g.viewer.l);
	}
	await shot(page, testInfo, `narrow-${ipad ? "ipad" : "900"}-performance`);
	expect(consoleErrors(consoleMessages)).toEqual([]);
});

test("menu button keeps clear of the corner-docked minimap: default, after a drag, after a resize", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.skip(testInfo.project.name.includes("ipad"), "docking is offered from 1024 px up");
	await firstVisit(page, { "layer-panel-state": '{"docked":false}' });
	await loadSmall(page);
	await expect(minimap(page)).toHaveAttribute("data-placement", "corner");
	const clear = async () => {
		const g = await layout(page);
		const m = g.items.minimap;
		const b = g.items.menuButton;
		if (!m || !b) return "missing";
		const gap = 8;
		const apart = b.r <= m.l - gap + 0.5 || b.b <= m.t - gap + 0.5;
		return apart ? "clear" : `button ${JSON.stringify(b)} minimap ${JSON.stringify(m)}`;
	};
	await expect.poll(clear).toBe("clear");
	// Default: still in the bottom row (same bottom as its usual spot), left of the minimap.
	const g = await layout(page);
	const button = g.items.menuButton as Box;
	const map = g.items.minimap as Box;
	expect(Math.abs(button.b - (g.window.h - 20))).toBeLessThanOrEqual(1);
	expect(Math.abs(button.r - (map.l - 8))).toBeLessThanOrEqual(1);

	// Dragged onto the minimap's middle: released clear of it.
	const from = { x: (button.l + button.r) / 2, y: (button.t + button.b) / 2 };
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move((map.l + map.r) / 2, (map.t + map.b) / 2, { steps: 10 });
	await page.mouse.up();
	await expect.poll(clear).toBe("clear");
	await expect(page.getByTestId("menu-button-menu")).toHaveCount(0);

	// Reset, then grow the minimap with its corner grip: the button is re-resolved.
	await page.getByTestId("menu-button").click();
	await page.getByTestId("menu-button-reset").click();
	await expect.poll(clear).toBe("clear");
	const grip = await page.getByTestId("minimap-resize").boundingBox();
	if (!grip) throw new Error("no corner grip");
	await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
	await page.mouse.down();
	await page.mouse.move(grip.x - 120, grip.y - 60, { steps: 8 });
	await page.mouse.up();
	await expect
		.poll(async () => ((await layout(page)).items.minimap as Box).l)
		.toBeLessThan(map.l - 100);
	await expect.poll(clear).toBe("clear");
	expect(consoleErrors(consoleMessages)).toEqual([]);
});

test.describe("Infinera at 1440 x 900, LVS pane against the docked column", () => {
	test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

	test("the column folds to its rail instead of being squeezed: both orders, user fold kept, window resize", async ({
		page,
		consoleMessages,
	}, testInfo) => {
		test.skip(testInfo.project.name.includes("ipad"), "docking is offered from 1024 px up");
		test.skip(!existsSync(infineraGdsPath), `Infinera GDS not cached in ${cacheDir}`);
		test.setTimeout(90_000);
		await routeInfinera(page);
		await firstVisit(page);
		await loadInfinera(page);
		const panel = page.getByTestId("layer-panel");
		const column = async () => {
			const g = await layout(page);
			const slot = g.items.dockColumn;
			return slot ? Math.round(slot.r - slot.l) : 0;
		};
		/** The column is the rail (33 px) or at least 220 px, flush with the window edge. */
		const expectNeverSqueezed = async () => {
			const g = await layout(page);
			const slot = g.items.dockColumn as Box;
			const width = Math.round(slot.r - slot.l);
			expect(width === 33 || width >= 220, `column ${width} px`).toBe(true);
			expect(Math.abs(slot.r - g.window.w)).toBeLessThanOrEqual(1);
		};
		const dragLvs = async (toX: number) => {
			const sp = await page.getByTestId("lvs-splitter").boundingBox();
			if (!sp) throw new Error("no LVS splitter");
			await page.mouse.move(sp.x + 2, sp.y + sp.height / 2);
			await page.mouse.down();
			await page.mouse.move(toX, sp.y + sp.height / 2, { steps: 10 });
			await page.mouse.up();
		};

		// Docked first, then the LVS pane widened until the column would get 150 px.
		await openLvs(page);
		await expect.poll(column).toBe(300);
		await dragLvs(1440 - 240 - 150);
		await expect(page.getByTestId("layer-dock-expand")).toBeVisible();
		await expect.poll(column).toBe(33);
		await expect(minimap(page)).toHaveAttribute("data-placement", "corner");
		await expectNeverSqueezed();
		// (The overlap matrix is checked at the default LVS width in the other test.)
		await shot(page, testInfo, "fold-01-lvs-wide-rail");
		// Not saved as the user's choice.
		expect(
			await page.evaluate(() => JSON.parse(localStorage.getItem("layer-panel-state") ?? "{}")),
		).not.toMatchObject({ collapsed: true });
		// Space back: the automatic fold is undone.
		await dragLvs(700);
		await expect.poll(column).toBe(300);
		await expect(minimap(page)).toHaveAttribute("data-placement", "column");

		// A user's fold stays when the space comes and goes.
		await page.locator("[data-testid='layer-panel'] .panel-header").first().click();
		await expect.poll(column).toBe(33);
		await dragLvs(1440 - 240 - 150);
		await dragLvs(700);
		await expect.poll(column).toBe(33);
		await page.getByTestId("layer-dock-expand").click();
		await expect.poll(column).toBe(300);

		// LVS pane widened first, then the layer panel docked: it docks as the rail.
		await clickLayerDock(page);
		await expect(panel).toHaveAttribute("data-docked", "false");
		await dragLvs(1440 - 240 - 100);
		await clickLayerDock(page);
		await expect(panel).toHaveAttribute("data-docked", "true");
		await expect.poll(column).toBe(33);
		await expectNeverSqueezed();
		await dragLvs(700);
		await expect.poll(column).toBe(300);

		// Window resize: narrower folds (or keeps at least 220 px), wider restores.
		for (const width of [1200, 1100, 1024]) {
			await page.setViewportSize({ width, height: 900 });
			await expect
				.poll(async () => {
					const c = await column();
					return c === 33 || c >= 220;
				})
				.toBe(true);
			await expectNeverSqueezed();
		}
		await page.setViewportSize({ width: 1440, height: 900 });
		await expect.poll(column).toBe(300);
		expect(consoleErrors(consoleMessages)).toEqual([]);
	});
});
