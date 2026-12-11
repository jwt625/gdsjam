/**
 * Layer panel docked to the right edge of the viewer (DevLog-008-12): dock control, canvas
 * shrinks by the column width, persistence, undock to the last floating position, L while
 * docked, drag-to-edge snap, right-anchored panels, narrow screens, and with the Infinera
 * example: picking after docking and the LVS split view next to the docked column.
 *
 * The Infinera test is skipped when the cached GDS is absent (`artifacts/devlog-008/cache/`, or
 * GDSJAM_E2E_CACHE). Screenshots go to LAYER_DOCK_SCREENSHOT_DIR when set.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page, TestInfo } from "@playwright/test";
import type { PickingTestApi } from "../../src/lib/picking/e2eHook";
import type { GDSJamTestApi } from "../../src/lib/testing/e2eTestApi";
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
const GDS_URL = `${HF}/infinera_pic_layout_20261205.gds`;
const LVS_URL = `${HF}/infinera_pic_layout_20261205.lvs.json`;
const LYP_URL = `${HF}/infinera_pic_layout_20261205.lyp`;
const PAD = "/tx1/mod_te/pad_q2p";
const COLUMN_WIDTH = 300;
const RAIL_WIDTH = 32;

const screenshotDir = process.env.LAYER_DOCK_SCREENSHOT_DIR;

declare global {
	interface Window {
		__GDSJAM_PICKING__?: PickingTestApi;
	}
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	if (!screenshotDir) return;
	await mkdir(screenshotDir, { recursive: true });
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

async function renderIdle(page: Page, timeoutMs = 45_000) {
	await page.evaluate(
		(t) => (window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: t }),
		timeoutMs,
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

interface Geometry {
	innerWidth: number;
	canvas: { x: number; right: number; width: number; height: number; backing: number };
	dpr: number;
	wrapper: { x: number; right: number; top: number; bottom: number };
	panel: { x: number; right: number; top: number; bottom: number; inSlot: boolean } | null;
	minimapRight: number | null;
	fabRight: number | null;
}

function geometry(page: Page): Promise<Geometry> {
	return page.evaluate(() => {
		const r = (el: Element | null) => el?.getBoundingClientRect() ?? null;
		const canvas = document.querySelector<HTMLCanvasElement>("canvas[data-testid='viewer-canvas']");
		const c = r(canvas);
		const w = r(document.querySelector(".viewer-wrapper"));
		const panelEl = document.querySelector("[data-testid='layer-panel']");
		const p = r(panelEl);
		const minimap = document.querySelector<HTMLElement>(".minimap-panel");
		const fab = document.querySelector(".mobile-controls");
		if (!c || !canvas || !w) throw new Error("no viewer");
		return {
			innerWidth: window.innerWidth,
			canvas: { x: c.x, right: c.right, width: c.width, height: c.height, backing: canvas.width },
			dpr: window.devicePixelRatio,
			wrapper: { x: w.x, right: w.right, top: w.top, bottom: w.bottom },
			panel: p
				? {
						x: p.x,
						right: p.right,
						top: p.top,
						bottom: p.bottom,
						inSlot: !!panelEl?.closest("[data-layer-dock-slot]"),
					}
				: null,
			minimapRight:
				minimap && minimap.style.display !== "none" ? (r(minimap)?.right ?? null) : null,
			fabRight: r(fab)?.right ?? null,
		};
	});
}

const savedState = (page: Page) =>
	page.evaluate(() => JSON.parse(localStorage.getItem("layer-panel-state") ?? "null"));

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem("gdsjam_help_modal_seen", "true");
	});
});

test("dock, reload, L while docked, undock to the floating position, snap by dragging", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.skip(testInfo.project.name.includes("ipad"), "docking is offered from 1024 px up");
	await page.addInitScript(() => {
		// first visit only (the reload below keeps what the test saved)
		if (!sessionStorage.getItem("dock-test-started")) {
			sessionStorage.setItem("dock-test-started", "1");
			localStorage.setItem("layer-panel-state", '{"docked":false}');
			localStorage.setItem("minimap-state", '{"version":2,"docked":false}');
		}
	});
	await loadSmall(page);
	const panel = page.getByTestId("layer-panel");
	await expect(panel).toBeVisible();
	await expect(panel).toHaveAttribute("data-docked", "false");

	const floating = await geometry(page);
	expect(floating.panel?.inSlot).toBe(false);
	expect(Math.abs(floating.canvas.right - floating.innerWidth)).toBeLessThanOrEqual(1);
	const floatingPos = { x: floating.panel?.x ?? 0, y: floating.panel?.top ?? 0 };

	// Dock: a full-height column right of the viewer; the canvas loses exactly the column width.
	await page.getByTestId("layer-dock-toggle").click();
	await expect(panel).toHaveAttribute("data-docked", "true");
	await expect
		.poll(async () => (await geometry(page)).canvas.width)
		.toBeCloseTo(floating.canvas.width - COLUMN_WIDTH, 0);
	const docked = await geometry(page);
	expect(docked.panel?.inSlot).toBe(true);
	expect(Math.abs((docked.panel?.right ?? 0) - docked.innerWidth)).toBeLessThanOrEqual(1);
	expect(Math.abs((docked.panel?.x ?? 0) - docked.canvas.right)).toBeLessThanOrEqual(1);
	expect(Math.abs((docked.panel?.top ?? 0) - docked.wrapper.top)).toBeLessThanOrEqual(1);
	expect(Math.abs((docked.panel?.bottom ?? 0) - docked.wrapper.bottom)).toBeLessThanOrEqual(1);
	expect(docked.canvas.backing).toBe(Math.round(docked.canvas.width * docked.dpr));
	// No stretch: the world viewport has the canvas aspect ratio.
	const vp = await page.evaluate(() =>
		(window.__GDSJAM_TEST__ as GDSJamTestApi).getWorldViewport(),
	);
	expect((vp.maxX - vp.minX) / (vp.maxY - vp.minY)).toBeCloseTo(
		docked.canvas.width / docked.canvas.height,
		2,
	);
	// Right-anchored floating UI moved with the viewer's edge.
	if (docked.minimapRight !== null)
		expect(docked.minimapRight).toBeLessThanOrEqual(docked.wrapper.right);
	if (docked.fabRight !== null) expect(docked.fabRight).toBeLessThanOrEqual(docked.wrapper.right);
	expect((await savedState(page)).docked).toBe(true);
	await shot(page, testInfo, "dock-01-docked");

	// Reload keeps it docked.
	await page.reload();
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await page.evaluate(async () => {
		const api = window.__GDSJAM_TEST__ as GDSJamTestApi;
		const buffer = await (await fetch("/__e2e_fixture__/small.gds")).arrayBuffer();
		await api.loadFixture(buffer, "non_default_dbu.gds");
		await api.waitForRenderIdle({ timeoutMs: 20_000 });
	});
	await expect(panel).toHaveAttribute("data-docked", "true");
	await expect
		.poll(async () => (await geometry(page)).canvas.width)
		.toBeCloseTo(floating.canvas.width - COLUMN_WIDTH, 0);
	const reloaded = await geometry(page);
	if (reloaded.minimapRight !== null)
		expect(reloaded.minimapRight).toBeLessThanOrEqual(reloaded.wrapper.right);

	// L hides the column (the viewer regains the width) and shows it again, still docked.
	await page.getByTestId("viewer-canvas").click({ position: { x: 5, y: 5 } });
	await page.keyboard.press("l");
	await expect(panel).toHaveCount(0);
	await expect
		.poll(async () => (await geometry(page)).canvas.width)
		.toBeCloseTo(floating.canvas.width, 0);
	await page.keyboard.press("l");
	await expect(panel).toHaveAttribute("data-docked", "true");
	await expect
		.poll(async () => (await geometry(page)).canvas.width)
		.toBeCloseTo(floating.canvas.width - COLUMN_WIDTH, 0);

	// Collapse while docked: a rail like the side panel's (32 px + 1 px divider) with one icon
	// button and no title; the canvas takes the rest; the button expands the column again.
	await panel.locator(".panel-header h3").click();
	const expand = page.getByTestId("layer-dock-expand");
	await expect(expand).toBeVisible();
	await expect(expand).toHaveAttribute("title", /^Layers \(\d+\)$/);
	await expect(panel.locator(".panel-header")).toHaveCount(0);
	const railButton = await expand.boundingBox();
	expect(Math.round(railButton?.width ?? 0)).toBe(RAIL_WIDTH);
	expect(Math.round(railButton?.height ?? 0)).toBe(RAIL_WIDTH);
	// The rail is App's right rail (DevLog-008-22); the collapsed panel itself is not shown.
	const rail = page.getByTestId("right-rail");
	await expect(panel).toBeHidden();
	await expect
		.poll(async () => Math.round((await rail.boundingBox())?.width ?? 0))
		.toBe(RAIL_WIDTH + 1);
	await expect
		.poll(async () => (await geometry(page)).canvas.width)
		.toBeCloseTo(floating.canvas.width - RAIL_WIDTH - 1, 0);
	const railLeft = (await rail.boundingBox())?.x ?? 0;
	expect(Math.abs(railLeft + RAIL_WIDTH + 1 - floating.innerWidth)).toBeLessThanOrEqual(1);
	await shot(page, testInfo, "dock-01b-collapsed-rail");
	await expand.click();
	await expect(page.getByTestId("layer-dock-expand")).toHaveCount(0);
	await expect
		.poll(async () => Math.round((await panel.boundingBox())?.width ?? 0))
		.toBe(COLUMN_WIDTH);
	await expect(page.getByTestId("layer-dock-toggle")).toBeVisible();

	// Undock: back to the floating position, full canvas width.
	await page.getByTestId("layer-dock-toggle").click();
	await expect(panel).toHaveAttribute("data-docked", "false");
	await expect
		.poll(async () => (await geometry(page)).canvas.width)
		.toBeCloseTo(floating.canvas.width, 0);
	const undocked = await geometry(page);
	expect(undocked.panel?.inSlot).toBe(false);
	expect(Math.round(undocked.panel?.x ?? 0)).toBe(Math.round(floatingPos.x));
	expect(Math.round(undocked.panel?.top ?? 0)).toBe(Math.round(floatingPos.y));
	if (floating.minimapRight !== null && undocked.minimapRight !== null)
		expect(Math.round(undocked.minimapRight)).toBe(Math.round(floating.minimapRight));
	expect((await savedState(page)).docked).toBe(false);

	// A small vertical drag near the right edge does not dock.
	const header = panel.locator(".panel-header h3");
	const hb = await header.boundingBox();
	if (!hb) throw new Error("no header");
	await page.mouse.move(hb.x + 10, hb.y + 5);
	await page.mouse.down();
	await page.mouse.move(hb.x + 10, hb.y + 60, { steps: 6 });
	await page.mouse.up();
	await expect(panel).toHaveAttribute("data-docked", "false");
	const afterNudge = await geometry(page);

	// Dragging the pointer to the viewer's right edge shows the preview and docks on release.
	await page.mouse.move(hb.x + 10, hb.y + 65);
	await page.mouse.down();
	await page.mouse.move(undocked.wrapper.right - 8, hb.y + 120, { steps: 10 });
	await expect(page.getByTestId("layer-dock-preview")).toBeVisible();
	await shot(page, testInfo, "dock-02-snap-preview");
	await page.mouse.up();
	await expect(panel).toHaveAttribute("data-docked", "true");
	await expect(page.getByTestId("layer-dock-preview")).toHaveCount(0);
	// The floating position kept is the one before the drag.
	const kept = (await savedState(page)).position as { x: number; y: number };
	expect(Math.abs(kept.x - (afterNudge.panel?.x ?? 0))).toBeLessThanOrEqual(1);
	expect(Math.abs(kept.y - (afterNudge.panel?.top ?? 0))).toBeLessThanOrEqual(1);
	expect(consoleErrors(consoleMessages)).toEqual([]);
});

test("narrow screens keep the floating panel and offer no dock control", async ({
	page,
	consoleMessages,
}, testInfo) => {
	await page.addInitScript(() => {
		// a docked state saved on a wide screen
		localStorage.setItem(
			"layer-panel-state",
			JSON.stringify({ position: { x: 20, y: 120 }, collapsed: false, docked: true }),
		);
	});
	if (!testInfo.project.name.includes("ipad"))
		await page.setViewportSize({ width: 900, height: 800 });
	await loadSmall(page);
	const panel = page.getByTestId("layer-panel");
	if (!(await panel.isVisible())) {
		await page.getByTestId("viewer-canvas").click({ position: { x: 5, y: 5 } });
		await page.keyboard.press("l");
	}
	await expect(panel).toBeVisible();
	await expect(panel).toHaveAttribute("data-docked", "false");
	await expect(page.getByTestId("layer-dock-toggle")).toHaveCount(0);
	const g = await geometry(page);
	expect(g.panel?.inSlot).toBe(false);
	expect(Math.abs(g.canvas.right - g.wrapper.right)).toBeLessThanOrEqual(1);
	// the saved preference is kept for wide screens
	expect((await savedState(page)).docked).toBe(true);
	await shot(page, testInfo, "dock-03-narrow");
	expect(consoleErrors(consoleMessages)).toEqual([]);
});

test("Infinera: picking after docking, LVS split view next to the docked column", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.skip(testInfo.project.name.includes("ipad"), "docking is offered from 1024 px up");
	test.skip(!existsSync(infineraGdsPath), `Infinera GDS not cached in ${cacheDir}`);
	test.setTimeout(60_000);
	const served: Record<string, { body: Buffer; type: string }> = {
		[GDS_URL]: { body: await readFile(infineraGdsPath), type: "application/octet-stream" },
		[LVS_URL]: { body: await readFile(infineraLvsPath), type: "application/json" },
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
		localStorage.setItem("layer-panel-state", '{"docked":false}');
		localStorage.setItem("minimap-state", '{"version":2,"docked":false}');
		localStorage.removeItem("gdsjam_lvs_dock_width");
		localStorage.setItem(
			"gdsjam_side_panel",
			JSON.stringify({ collapsed: false, activeTabId: "examples", width: 280 }),
		);
	});
	await page.goto("/");
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await page.getByTestId("side-panel-example-infinera-pic").click();
	await renderIdle(page);
	await page.waitForFunction(() => window.__GDSJAM_PICKING__ !== undefined);
	await shot(page, testInfo, "dock-04-infinera-floating");

	const before = await geometry(page);
	await page.getByTestId("layer-dock-toggle").click();
	await expect
		.poll(async () => (await geometry(page)).canvas.width)
		.toBeCloseTo(before.canvas.width - COLUMN_WIDTH, 0);
	await renderIdle(page);
	await shot(page, testInfo, "dock-05-infinera-docked");

	// A click on the pad picks the pad after the resize.
	const b = await page.evaluate(
		(p) => (window.__GDSJAM_PICKING__ as PickingTestApi).occurrenceBBox(p),
		PAD,
	);
	if (!b) throw new Error("no pad bbox");
	const pad = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.6;
	await page.evaluate((v) => (window.__GDSJAM_TEST__ as GDSJamTestApi).setWorldViewport(v), {
		minX: b.minX - pad,
		minY: b.minY - pad,
		maxX: b.maxX + pad,
		maxY: b.maxY + pad,
	});
	await renderIdle(page);
	const center = await page.evaluate(
		(w) => (window.__GDSJAM_PICKING__ as PickingTestApi).worldToClient(w.x, w.y),
		{ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 },
	);
	if (!center) throw new Error("no viewport");
	const g = await geometry(page);
	expect(center.x).toBeGreaterThan(g.canvas.x);
	expect(center.x).toBeLessThan(g.canvas.right);
	await page.mouse.click(center.x, center.y);
	await expect
		.poll(async () =>
			(
				await page.evaluate(() => (window.__GDSJAM_PICKING__ as PickingTestApi).getState())
			).selected.map((e) => e.path),
		)
		.toEqual([PAD]);
	await page.locator("body").press("Escape");
	await page.evaluate(() => (window.__GDSJAM_TEST__ as GDSJamTestApi).fitToView());

	// LVS split view: [LVS pane][viewer][layer column], each edge meeting the next.
	await page.getByTestId("side-panel-tab-lvs").click();
	const dock = page.getByTestId("lvs-dock");
	await expect(dock).toBeVisible();
	const splitSizes = () =>
		page.evaluate(() => {
			const d = document.querySelector("[data-testid='lvs-dock']")?.getBoundingClientRect();
			const c = document
				.querySelector("canvas[data-testid='viewer-canvas']")
				?.getBoundingClientRect();
			// The expanded column, or the right rail it folds to (DevLog-008-22).
			const column = document.querySelector("[data-testid='layer-panel']")?.getBoundingClientRect();
			const p =
				column && column.width > 0
					? column
					: document.querySelector("[data-testid='right-rail']")?.getBoundingClientRect();
			if (!d || !c || !p) return null;
			return {
				dockRight: d.right,
				canvasX: c.x,
				canvasRight: c.right,
				canvasWidth: c.width,
				panelX: p.x,
				panelWidth: p.width,
				panelRight: p.right,
				innerWidth: window.innerWidth,
			};
		});
	const checkSplit = async (minCanvas = 239) => {
		await expect
			.poll(async () => {
				const s = await splitSizes();
				return s ? Math.abs(s.canvasX - s.dockRight) + Math.abs(s.panelX - s.canvasRight) : 999;
			})
			.toBeLessThanOrEqual(2);
		const s = await splitSizes();
		if (!s) throw new Error("no split");
		expect(Math.abs(s.panelRight - s.innerWidth)).toBeLessThanOrEqual(1);
		expect(s.canvasWidth).toBeGreaterThanOrEqual(minCanvas);
		return s;
	};
	const split = await checkSplit();
	expect(split.panelWidth).toBeCloseTo(COLUMN_WIDTH, 0);
	await renderIdle(page);
	await shot(page, testInfo, "dock-06-infinera-docked-lvs");

	// Splitter all the way right: no room for the 220 px column, so it folds to its 33 px rail
	// (the LVS pane leaves the viewer's 240 px plus the rail).
	const sp = await page.getByTestId("lvs-splitter").boundingBox();
	if (!sp) throw new Error("no splitter");
	await page.mouse.move(sp.x + 2, sp.y + sp.height / 2);
	await page.mouse.down();
	await page.mouse.move(split.innerWidth - 10, sp.y + sp.height / 2, { steps: 8 });
	await page.mouse.up();
	const folded = await checkSplit();
	expect(folded.panelWidth).toBeCloseTo(33, 0);
	await expect(page.getByTestId("layer-dock-expand")).toBeVisible();
	// And back to the middle: the automatic fold is undone, the column is full width again.
	const sp2 = await page.getByTestId("lvs-splitter").boundingBox();
	if (!sp2) throw new Error("no splitter");
	await page.mouse.move(sp2.x + 2, sp2.y + sp2.height / 2);
	await page.mouse.down();
	await page.mouse.move(split.dockRight, sp2.y + sp2.height / 2, { steps: 8 });
	await page.mouse.up();
	const back = await checkSplit();
	expect(back.panelWidth).toBeCloseTo(COLUMN_WIDTH, 0);
	expect(consoleErrors(consoleMessages)).toEqual([]);
});
