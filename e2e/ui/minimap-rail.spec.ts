/**
 * Right icon rail (DevLog-008-22): a docked minimap minimizes to an icon at the bottom of the rail
 * at the window's right edge; the collapsed layer column is the Layers icon at its top. One rail,
 * shown only while a docked panel is minimized. Cases: column collapsed + minimap minimized (both
 * icons), column collapsed + minimap shown (Layers only), column expanded + minimap minimized
 * (active Layers icon right of the column), layer panel floating or hidden + minimap minimized
 * (minimap icon only). Restore on click, keyboard, reload, migration of old saved states, viewer
 * width with the rail, auto-fold counting the rail, and the menu button kept clear of the rail.
 *
 * Infinera tests are skipped when the cached GDS is absent (`artifacts/devlog-008/cache/`, or
 * GDSJAM_E2E_CACHE). Screenshots go to MINIMAP_RAIL_SCREENSHOT_DIR when set.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page, TestInfo } from "@playwright/test";
import type { GDSJamTestApi } from "../../src/lib/testing/e2eTestApi";
import { expect as baseExpect, test } from "../fixtures";

// DevLog-008-14 policy: panel updates settle within a few frames; 20 s covers a loaded machine.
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
const screenshotDir = process.env.MINIMAP_RAIL_SCREENSHOT_DIR;

/** Rail: 32 px buttons plus the 1 px divider on its left. */
const RAIL = 33;
const BUTTON = 32;
const FAB_GAP = 8;

interface Box {
	l: number;
	t: number;
	r: number;
	b: number;
}

interface RailItemGeom {
	id: string;
	testId: string;
	active: boolean;
	label: string;
	title: string;
	box: Box;
	/** The element at the icon's center is the icon button (nothing covers it). */
	onTop: boolean;
}

interface Geom {
	window: { w: number; h: number };
	wrapper: Box;
	canvas: Box;
	slot: Box | null;
	rail: Box | null;
	railBorderLeft: string | null;
	items: RailItemGeom[];
	fab: Box | null;
	minimap: { placement: string | null; minimized: boolean; box: Box | null };
	layerDocked: boolean;
	/** Panels over the viewer (floating layer panel, corner or floating minimap). */
	floating: Record<string, Box | null>;
	savedMinimap: Record<string, unknown> | null;
}

function geom(page: Page): Promise<Geom> {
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
		const rail = q("[data-testid='right-rail']");
		const minimap = q("[data-testid='minimap-panel']") as HTMLElement | null;
		const items = Array.from(document.querySelectorAll<HTMLElement>("[data-rail-item]")).map(
			(el) => {
				const b = must(box(el));
				const hit = document.elementFromPoint((b.l + b.r) / 2, (b.t + b.b) / 2);
				return {
					id: el.dataset.railItem ?? "",
					testId: el.dataset.testid ?? "",
					active: el.getAttribute("aria-pressed") === "true",
					label: el.getAttribute("aria-label") ?? "",
					title: el.getAttribute("title") ?? "",
					box: b,
					onTop: !!hit && el.contains(hit),
				};
			},
		);
		return {
			window: { w: innerWidth, h: innerHeight },
			wrapper: must(box(q(".viewer-wrapper"))),
			canvas: must(box(q("canvas[data-testid='viewer-canvas']"))),
			slot: box(q("[data-layer-dock-slot]")),
			rail: box(rail),
			railBorderLeft: rail ? getComputedStyle(rail).borderLeft : null,
			items,
			fab: box(q("[data-testid='menu-button']")),
			minimap: {
				placement: minimap?.dataset.placement ?? null,
				minimized: minimap?.dataset.minimized === "true",
				box: box(minimap),
			},
			layerDocked: q("[data-testid='layer-panel']")?.getAttribute("data-docked") === "true",
			floating: {
				layerPanel: q("[data-testid='layer-panel'][data-docked='false']")
					? box(q("[data-testid='layer-panel']"))
					: null,
				minimap: minimap?.dataset.placement === "column" ? null : box(minimap),
			},
			savedMinimap: JSON.parse(localStorage.getItem("minimap-state") ?? "null"),
		};
	});
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	if (!screenshotDir) return;
	await mkdir(screenshotDir, { recursive: true });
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

/** First visit: no saved panel state; `seed` adds entries. Runs once per test (not on reload). */
async function firstVisit(page: Page, seed: Record<string, string> = {}) {
	await page.addInitScript((extra) => {
		if (sessionStorage.getItem("minimap-rail-init")) return;
		sessionStorage.setItem("minimap-rail-init", "1");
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
		for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
	}, seed);
}

async function loadSmallFixture(page: Page) {
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await page.evaluate(async () => {
		const api = window.__GDSJAM_TEST__ as GDSJamTestApi;
		const buffer = await (await fetch("/__e2e_fixture__/small.gds")).arrayBuffer();
		await api.loadFixture(buffer, "non_default_dbu.gds");
		await api.waitForRenderIdle({ timeoutMs: 20_000 });
	});
}

async function loadSmall(page: Page) {
	const bytes = await readFile(smallGdsPath);
	await page.route("**/__e2e_fixture__/small.gds", (route) =>
		route.fulfill({ body: bytes, contentType: "application/octet-stream" }),
	);
	await page.goto("/");
	await loadSmallFixture(page);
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

async function loadInfinera(page: Page) {
	await page.goto("/?example=infinera-pic");
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await page.waitForFunction(() => !!document.querySelector("[data-testid='layer-panel']"), null, {
		timeout: 45_000,
	});
	await page.evaluate(() =>
		(window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: 45_000 }),
	);
}

async function pressViewerKey(page: Page, key: string) {
	await page.getByTestId("viewer-canvas").click({ position: { x: 5, y: 5 } });
	await page.keyboard.press(key);
}

/** The rail check once the layout has settled (canvas resize, menu button hover off). */
async function expectRailSettled(page: Page, expected: string) {
	await page.mouse.move(1, 1);
	await expect(async () => expectRail(await geom(page), expected)).toPass({ timeout: 20_000 });
}

const ids = (g: Geom) => g.items.map((i) => `${i.id}${i.active ? ":active" : ""}`).join(",");

/**
 * The rail sits at the window's right edge over the viewer's full height, 33 px wide with its
 * divider; the viewer (and the column, when expanded) end at its left edge; top icons at its top,
 * the minimap icon at its bottom; every icon is 32 x 32 and uncovered; the menu button keeps clear.
 */
function expectRail(g: Geom, expected: string) {
	expect(ids(g)).toBe(expected);
	const rail = g.rail as Box;
	expect(rail, "rail").not.toBeNull();
	expect(Math.round(rail.r - rail.l)).toBe(RAIL);
	expect(Math.abs(rail.r - g.window.w)).toBeLessThanOrEqual(0.5);
	expect(Math.abs(rail.t - g.wrapper.t)).toBeLessThanOrEqual(0.5);
	expect(Math.abs(rail.b - g.wrapper.b)).toBeLessThanOrEqual(0.5);
	expect(g.railBorderLeft).toMatch(/^1px solid/);
	const columnRight = g.slot ? g.slot.r : g.wrapper.r;
	expect(Math.abs(columnRight - rail.l)).toBeLessThanOrEqual(0.5);
	expect(g.canvas.r).toBeLessThanOrEqual(rail.l + 0.5);
	for (const item of g.items) {
		expect(Math.round(item.box.r - item.box.l), item.id).toBe(BUTTON);
		expect(Math.round(item.box.b - item.box.t), item.id).toBe(BUTTON);
		expect(Math.abs(item.box.r - rail.r), item.id).toBeLessThanOrEqual(0.5);
		expect(item.onTop, `${item.id} covered`).toBe(true);
	}
	const layers = g.items.find((i) => i.id === "layers");
	if (layers) expect(Math.abs(layers.box.t - rail.t)).toBeLessThanOrEqual(0.5);
	const map = g.items.find((i) => i.id === "minimap");
	if (map) {
		expect(Math.abs(map.box.b - rail.b)).toBeLessThanOrEqual(0.5);
		expect(map.title).toBe("Show minimap");
		expect(map.label).toBe("Show minimap");
	}
	if (g.fab) expect(g.fab.r).toBeLessThanOrEqual(rail.l - FAB_GAP + 0.5);
	for (const [name, b] of Object.entries(g.floating))
		if (b) expect(b.r, `${name} over the rail`).toBeLessThanOrEqual(rail.l + 0.5);
}

test.describe("desktop", () => {
	test.use({ viewport: { width: 1440, height: 900 } });

	test("column expanded, then collapsed, with the minimap minimized; restore; reload", async ({
		page,
		consoleMessages,
	}, testInfo) => {
		test.skip(testInfo.project.name.includes("ipad"), "docking is offered from 1024 px up");
		await firstVisit(page);
		await loadSmall(page);
		const map = page.getByTestId("minimap-panel");
		await expect(map).toHaveAttribute("data-placement", "column");
		// Rail only when needed: both panels shown, no rail.
		await expect(page.getByTestId("right-rail")).toHaveCount(0);
		const before = await geom(page);

		// Column expanded + minimap minimized: rail right of the column, Layers icon active.
		await page.getByTestId("minimap-minimize").click();
		await expect(map).toHaveAttribute("data-minimized", "true");
		await expect(map).toBeHidden();
		await expect.poll(async () => ids(await geom(page))).toBe("layers:active,minimap");
		await expect
			.poll(async () => Math.round((await geom(page)).wrapper.r))
			.toBe(Math.round(before.wrapper.r - RAIL));
		await expectRailSettled(page, "layers:active,minimap");
		let g = await geom(page);
		expect(g.slot).not.toBeNull();
		expect(Math.round((g.slot as Box).r - (g.slot as Box).l)).toBe(300);
		expect(g.savedMinimap).toMatchObject({ docked: true, minimized: true });
		await page.getByTestId("minimap-rail-restore").focus();
		await shot(page, testInfo, "small-01-column-expanded-minimap-minimized");

		// The active Layers icon collapses the column to the rail: one rail, both icons.
		await page.getByTestId("layer-dock-collapse").click();
		await expect.poll(async () => ids(await geom(page))).toBe("layers,minimap");
		await expectRailSettled(page, "layers,minimap");
		g = await geom(page);
		expect(g.slot).toBeNull();
		expect(Math.round(g.wrapper.r)).toBe(g.window.w - RAIL);
		expect(await page.locator("[data-testid='right-rail']").count()).toBe(1);

		// Reload: both kept.
		await page.reload();
		await loadSmallFixture(page);
		await expect.poll(async () => ids(await geom(page))).toBe("layers,minimap");
		await expectRailSettled(page, "layers,minimap");

		// Restore the minimap: back in the corner (the column is the rail); the rail keeps Layers.
		await page.getByTestId("minimap-rail-restore").click();
		await expect(map).toBeVisible();
		await expect(map).toHaveAttribute("data-placement", "corner");
		await expect.poll(async () => ids(await geom(page))).toBe("layers");
		await expectRailSettled(page, "layers");
		g = await geom(page);
		const corner = g.minimap.box as Box;
		expect(Math.abs(corner.r - g.wrapper.r)).toBeLessThanOrEqual(1);
		expect(Math.abs(corner.b - g.wrapper.b)).toBeLessThanOrEqual(1);
		expect(g.savedMinimap).toMatchObject({ minimized: false });

		// Minimize in the corner, expand the column from the rail: active Layers icon again.
		await page.getByTestId("minimap-minimize").click();
		await expect.poll(async () => ids(await geom(page))).toBe("layers,minimap");
		await page.getByTestId("layer-dock-expand").click();
		await expect.poll(async () => ids(await geom(page))).toBe("layers:active,minimap");
		await expectRailSettled(page, "layers:active,minimap");

		// Restore with the keyboard: back at the bottom of the column; no rail left; focus on the
		// minimize button. Enter there minimizes again and focus goes to the rail icon.
		await page.getByTestId("minimap-rail-restore").focus();
		await page.keyboard.press("Enter");
		await expect(map).toHaveAttribute("data-placement", "column");
		await expect(map).toBeVisible();
		await expect(page.getByTestId("right-rail")).toHaveCount(0);
		await expect(page.getByTestId("minimap-minimize")).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(page.getByTestId("minimap-rail-restore")).toBeFocused();
		await page.keyboard.press(" ");
		await expect(map).toBeVisible();
		await expect(page.getByTestId("right-rail")).toHaveCount(0);
		await expect
			.poll(async () => Math.round((await geom(page)).wrapper.r))
			.toBe(Math.round(before.wrapper.r));
		expect(consoleErrors(consoleMessages)).toEqual([]);
	});

	test("layer panel floating or hidden: the rail holds only the minimap icon; M; floating collapse unchanged", async ({
		page,
		consoleMessages,
	}, testInfo) => {
		test.skip(testInfo.project.name.includes("ipad"), "docking is offered from 1024 px up");
		await firstVisit(page, { "layer-panel-state": '{"docked":false}' });
		await loadSmall(page);
		const map = page.getByTestId("minimap-panel");
		await expect(map).toHaveAttribute("data-placement", "corner");
		const full = await geom(page);
		expect(full.rail).toBeNull();

		await page.getByTestId("minimap-minimize").click();
		await expect.poll(async () => ids(await geom(page))).toBe("minimap");
		await expectRailSettled(page, "minimap");
		let g = await geom(page);
		expect(g.slot).toBeNull();
		expect(Math.round(g.wrapper.r)).toBe(g.window.w - RAIL);
		expect(Math.round(g.canvas.r - g.canvas.l)).toBe(
			Math.round(full.canvas.r - full.canvas.l) - RAIL,
		);
		// The menu button's default spot follows the viewer edge and keeps clear of the rail.
		const fab = g.fab as Box;
		expect(Math.abs(fab.r - (g.wrapper.r - 20))).toBeLessThanOrEqual(1);
		await shot(page, testInfo, "small-02-layer-floating-minimap-minimized");

		// Menu button dragged onto the rail icon: it stays in the viewer, clear of the rail.
		const icon = g.items[0]?.box as Box;
		await page.mouse.move((fab.l + fab.r) / 2, (fab.t + fab.b) / 2);
		await page.mouse.down();
		await page.mouse.move((icon.l + icon.r) / 2, (icon.t + icon.b) / 2, { steps: 10 });
		await page.mouse.up();
		await expect.poll(async () => (await geom(page)).items[0]?.onTop).toBe(true);
		await expectRailSettled(page, "minimap");
		await page.getByTestId("menu-button").click();
		await page.getByTestId("menu-button-reset").click();

		// Layer panel hidden (L): same rail.
		await pressViewerKey(page, "l");
		await expect(page.getByTestId("layer-panel")).toHaveCount(0);
		await expectRailSettled(page, "minimap");

		// M hides the minimap entirely (no icon, no rail); M again brings the icon back.
		await pressViewerKey(page, "m");
		await expect(page.getByTestId("right-rail")).toHaveCount(0);
		await expect
			.poll(async () => Math.round((await geom(page)).wrapper.r))
			.toBe(Math.round(full.wrapper.r));
		await pressViewerKey(page, "m");
		await expect.poll(async () => ids(await geom(page))).toBe("minimap");

		// Restore from the rail; undock; the floating minimap still collapses to its header strip.
		await page.getByTestId("minimap-rail-restore").click();
		await expect(map).toHaveAttribute("data-placement", "corner");
		await expect(page.getByTestId("right-rail")).toHaveCount(0);
		await page.getByTestId("minimap-dock-toggle").click();
		await expect(map).toHaveAttribute("data-placement", "floating");
		await expect(page.getByTestId("minimap-minimize")).toHaveCount(0);
		await page.getByTestId("minimap-collapse").click();
		await expect(map).toHaveClass(/collapsed/);
		g = await geom(page);
		expect((g.minimap.box as Box).b - (g.minimap.box as Box).t).toBeLessThan(40);
		expect(g.rail).toBeNull();
		expect(g.savedMinimap).toMatchObject({ collapsed: true, docked: false, minimized: false });
		await page.getByTestId("minimap-collapse").click();
		expect(consoleErrors(consoleMessages)).toEqual([]);
	});

	test("an old saved docked, collapsed minimap loads minimized to the rail", async ({
		page,
		consoleMessages,
	}, testInfo) => {
		test.skip(testInfo.project.name.includes("ipad"), "docking is offered from 1024 px up");
		await firstVisit(page, {
			"layer-panel-state": '{"docked":false}',
			"minimap-state": JSON.stringify({
				position: { x: 900, y: 500 },
				size: { width: 220, height: 165 },
				collapsed: true,
				docked: true,
			}),
		});
		await loadSmall(page);
		await expect.poll(async () => ids(await geom(page))).toBe("minimap");
		await expectRailSettled(page, "minimap");
		await page.getByTestId("minimap-rail-restore").click();
		const map = page.getByTestId("minimap-panel");
		await expect(map).toHaveAttribute("data-placement", "corner");
		const g = await geom(page);
		// Shown in full, not as a header strip.
		expect((g.minimap.box as Box).b - (g.minimap.box as Box).t).toBeGreaterThan(150);
		expect(g.savedMinimap).toMatchObject({ docked: true, minimized: false });
		expect(consoleErrors(consoleMessages)).toEqual([]);
	});

	test("narrow window: a saved minimized minimap shows floating, no rail", async ({
		page,
	}, testInfo) => {
		test.skip(testInfo.project.name.includes("ipad"), "desktop width check");
		await page.setViewportSize({ width: 900, height: 800 });
		await firstVisit(page, {
			"minimap-state": JSON.stringify({ docked: true, minimized: true, collapsed: false }),
		});
		await loadSmall(page);
		await expect(page.getByTestId("minimap-panel")).toHaveAttribute("data-placement", "floating");
		await expect(page.getByTestId("minimap-panel")).toBeVisible();
		await expect(page.getByTestId("right-rail")).toHaveCount(0);
	});
});

for (const size of [
	{ name: "1440x900", viewport: { width: 1440, height: 900 }, dpr: 2 },
	{ name: "1280x720", viewport: { width: 1280, height: 720 }, dpr: 1 },
]) {
	test.describe(`Infinera at ${size.name}`, () => {
		test.use({ viewport: size.viewport, deviceScaleFactor: size.dpr });

		test("rail cases with the example layout", async ({ page, consoleMessages }, testInfo) => {
			test.skip(testInfo.project.name.includes("ipad"), "docking is offered from 1024 px up");
			test.skip(!existsSync(infineraGdsPath), `Infinera GDS not cached in ${cacheDir}`);
			test.setTimeout(90_000);
			await routeInfinera(page);
			await firstVisit(page);
			await loadInfinera(page);
			const map = page.getByTestId("minimap-panel");
			await expect(map).toHaveAttribute("data-placement", "column");
			await expect(page.getByTestId("right-rail")).toHaveCount(0);
			await shot(page, testInfo, `${size.name}-00-default`);

			// Column expanded + minimap minimized.
			await page.getByTestId("minimap-minimize").click();
			await expect.poll(async () => ids(await geom(page))).toBe("layers:active,minimap");
			await expectRailSettled(page, "layers:active,minimap");
			await shot(page, testInfo, `${size.name}-01-column-expanded-minimap-minimized`);

			// Column collapsed + minimap minimized.
			await page.getByTestId("layer-dock-collapse").click();
			await expect.poll(async () => ids(await geom(page))).toBe("layers,minimap");
			await expectRailSettled(page, "layers,minimap");
			await shot(page, testInfo, `${size.name}-02-column-collapsed-minimap-minimized`);

			// Column collapsed + minimap shown (corner).
			await page.getByTestId("minimap-rail-restore").click();
			await expect(map).toHaveAttribute("data-placement", "corner");
			await expect.poll(async () => ids(await geom(page))).toBe("layers");
			await expectRailSettled(page, "layers");
			await shot(page, testInfo, `${size.name}-03-column-collapsed-minimap-shown`);

			// Layer panel floating + corner minimap minimized.
			await page.getByTestId("layer-dock-expand").click();
			await page.getByTestId("layer-dock-toggle").click();
			await expect(page.getByTestId("layer-panel")).toHaveAttribute("data-docked", "false");
			await expect(map).toHaveAttribute("data-placement", "corner");
			await page.getByTestId("minimap-minimize").click();
			await expect.poll(async () => ids(await geom(page))).toBe("minimap");
			await expectRailSettled(page, "minimap");
			await shot(page, testInfo, `${size.name}-04-layer-floating-minimap-minimized`);

			// Layer panel hidden + corner minimap minimized.
			await pressViewerKey(page, "l");
			await expect(page.getByTestId("layer-panel")).toHaveCount(0);
			await expectRailSettled(page, "minimap");
			await shot(page, testInfo, `${size.name}-05-layer-hidden-minimap-minimized`);

			// Restored: layer panel docked again, minimap back at the bottom of the column, no rail.
			await pressViewerKey(page, "l");
			await page.getByTestId("layer-dock-toggle").click();
			await expect(page.getByTestId("layer-panel")).toHaveAttribute("data-docked", "true");
			await page.getByTestId("minimap-rail-restore").click();
			await expect(map).toHaveAttribute("data-placement", "column");
			await expect(page.getByTestId("right-rail")).toHaveCount(0);
			await page.evaluate(() =>
				(window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: 45_000 }),
			);
			await shot(page, testInfo, `${size.name}-06-restored`);
			expect(consoleErrors(consoleMessages)).toEqual([]);
		});
	});
}

test.describe("Infinera at 1440 x 900, LVS pane against the column and the rail", () => {
	test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

	test("auto-fold counts the rail; the viewer keeps 240 px", async ({
		page,
		consoleMessages,
	}, testInfo) => {
		test.skip(testInfo.project.name.includes("ipad"), "docking is offered from 1024 px up");
		test.skip(!existsSync(infineraGdsPath), `Infinera GDS not cached in ${cacheDir}`);
		test.setTimeout(90_000);
		await routeInfinera(page);
		await firstVisit(page);
		await loadInfinera(page);
		await page.getByTestId("side-panel-tab-lvs").click();
		await expect(page.getByTestId("lvs-dock")).toBeVisible();
		// LVS pane widened so the viewer and the column alone fit (column 220-252 px), but not with
		// the 33 px rail.
		const sp = await page.getByTestId("lvs-splitter").boundingBox();
		if (!sp) throw new Error("no LVS splitter");
		const target = 1440 - 240 - 236;
		await page.mouse.move(sp.x + 2, sp.y + sp.height / 2);
		await page.mouse.down();
		await page.mouse.move(target, sp.y + sp.height / 2, { steps: 10 });
		await page.mouse.up();
		const slotWidth = async () => {
			const g = await geom(page);
			return g.slot ? Math.round(g.slot.r - g.slot.l) : 0;
		};
		await expect.poll(slotWidth).toBeGreaterThanOrEqual(220);
		expect(await slotWidth()).toBeLessThan(220 + RAIL);
		await expect(page.getByTestId("right-rail")).toHaveCount(0);

		// Minimizing the minimap brings the rail: the column folds to it (one rail, both icons).
		await page.getByTestId("minimap-minimize").click();
		await expect.poll(async () => ids(await geom(page))).toBe("layers,minimap");
		await expectRailSettled(page, "layers,minimap");
		let g = await geom(page);
		expect(g.wrapper.r - g.wrapper.l).toBeGreaterThanOrEqual(239.5);
		await shot(page, testInfo, "lvs-01-folded-with-minimap-on-rail");
		// Not saved as the user's fold.
		expect(
			await page.evaluate(() => JSON.parse(localStorage.getItem("layer-panel-state") ?? "{}")),
		).not.toMatchObject({ collapsed: true });

		// Restoring the minimap gives the room back: the automatic fold is undone.
		await page.getByTestId("minimap-rail-restore").click();
		await expect.poll(slotWidth).toBeGreaterThanOrEqual(220);
		await expect(page.getByTestId("minimap-panel")).toHaveAttribute("data-placement", "column");
		await expect(page.getByTestId("right-rail")).toHaveCount(0);
		g = await geom(page);
		expect(g.wrapper.r - g.wrapper.l).toBeGreaterThanOrEqual(239.5);
		expect(consoleErrors(consoleMessages)).toEqual([]);
	});
});
