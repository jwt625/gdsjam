/**
 * Minimap docked to the bottom right (DevLog-008-15): flush in the viewer's corner when the layer
 * panel floats, at the bottom of the right dock column when the layer panel is docked there.
 * Canvas size, click-to-navigate mapping, floating panels keeping out of the corner, scale bar and
 * FPS readout, persistence, undock to the floating position, drag-to-corner snap, collapse, M and
 * L keys, narrow screens, and with the Infinera example the LVS split view next to the column.
 *
 * The Infinera test is skipped when the cached GDS is absent (`artifacts/devlog-008/cache/`, or
 * GDSJAM_E2E_CACHE). Screenshots go to MINIMAP_DOCK_SCREENSHOT_DIR when set.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page, TestInfo } from "@playwright/test";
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
const COLUMN_WIDTH = 300;
/** MinimapRenderer fit padding (CSS px). */
const MAP_PADDING = 10;

const screenshotDir = process.env.MINIMAP_DOCK_SCREENSHOT_DIR;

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

interface Box {
	x: number;
	y: number;
	right: number;
	bottom: number;
	width: number;
	height: number;
}

interface Geometry {
	innerWidth: number;
	dpr: number;
	wrapper: Box;
	viewerCanvas: Box;
	slot: Box;
	placement: string | null;
	minimap: (Box & { inSlot: boolean; inViewer: boolean }) | null;
	map: (Box & { backingW: number; backingH: number }) | null;
	layerPanel: (Box & { inSlot: boolean }) | null;
	savedMinimap: { docked?: boolean; position?: { x: number; y: number } } | null;
}

function geometry(page: Page): Promise<Geometry> {
	return page.evaluate(() => {
		const box = (el: Element | null) => {
			const r = el?.getBoundingClientRect();
			return r
				? { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
				: null;
		};
		const must = <T>(b: T | null): T => {
			if (!b) throw new Error("viewer layout missing");
			return b;
		};
		const panel = document.querySelector<HTMLElement>("[data-testid='minimap-panel']");
		const map = document.querySelector<HTMLCanvasElement>("[data-testid='minimap-canvas']");
		const layer = document.querySelector("[data-testid='layer-panel']");
		const shown = panel && panel.style.display !== "none";
		const mapBox = shown ? box(map) : null;
		const panelBox = shown ? box(panel) : null;
		const layerBox = box(layer);
		return {
			innerWidth: window.innerWidth,
			dpr: window.devicePixelRatio,
			wrapper: must(box(document.querySelector(".viewer-wrapper"))),
			viewerCanvas: must(box(document.querySelector("canvas[data-testid='viewer-canvas']"))),
			slot: must(box(document.querySelector("[data-layer-dock-slot]"))),
			placement: panel?.dataset.placement ?? null,
			minimap: panelBox
				? {
						...panelBox,
						inSlot: !!panel?.closest("[data-layer-dock-slot]"),
						inViewer: !!panel?.closest(".viewer-container"),
					}
				: null,
			map: mapBox && map ? { ...mapBox, backingW: map.width, backingH: map.height } : null,
			layerPanel: layerBox
				? { ...layerBox, inSlot: !!layer?.closest("[data-layer-dock-slot]") }
				: null,
			savedMinimap: JSON.parse(localStorage.getItem("minimap-state") ?? "null"),
		};
	});
}

/**
 * The backing store follows the CSS box at the device pixel ratio (no stretching). The canvas is
 * resized from a ResizeObserver, which reports in the next rendering step, hence the poll.
 */
async function expectCrisp(page: Page) {
	await expect
		.poll(async () => {
			const g = await geometry(page);
			if (!g.map) return "no minimap canvas";
			const w = Math.max(1, Math.round(g.map.width * g.dpr));
			const h = Math.max(1, Math.round(g.map.height * g.dpr));
			return `${g.map.backingW - w},${g.map.backingH - h}`;
		})
		.toBe("0,0");
}

/**
 * Click two points on the minimap and check where the main view goes: the canvas center maps to
 * the layout center, and a point a quarter width right of it maps to the matching world x.
 */
async function expectMinimapNavigation(page: Page) {
	const map = page.getByTestId("minimap-canvas");
	const mapBox = await map.boundingBox();
	if (!mapBox) throw new Error("no minimap box");
	const bounds = await page.evaluate(() => {
		const scope = (window.__GDSJAM_TEST__ as GDSJamTestApi).getRenderScope();
		return scope.selectedBounds ?? scope.aggregateBounds;
	});
	if (!bounds) throw new Error("no bounds");
	const bw = bounds.maxX - bounds.minX;
	const bh = bounds.maxY - bounds.minY;
	const scale = Math.min(
		(mapBox.width - 2 * MAP_PADDING) / bw,
		(mapBox.height - 2 * MAP_PADDING) / bh,
	);
	const cx = (bounds.minX + bounds.maxX) / 2;
	const cy = (bounds.minY + bounds.maxY) / 2;
	const viewCenter = async () => {
		const v = await page.evaluate(() =>
			(window.__GDSJAM_TEST__ as GDSJamTestApi).getWorldViewport(),
		);
		return { x: (v.minX + v.maxX) / 2, y: (v.minY + v.maxY) / 2 };
	};
	const tol = bw * 0.02;
	await page.mouse.click(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2);
	await expect.poll(async () => Math.abs((await viewCenter()).x - cx)).toBeLessThan(tol);
	expect(Math.abs((await viewCenter()).y - cy)).toBeLessThan(bh * 0.02 + tol);
	const dx = mapBox.width / 4;
	await page.mouse.click(mapBox.x + mapBox.width / 2 + dx, mapBox.y + mapBox.height / 2);
	await expect
		.poll(async () => Math.abs((await viewCenter()).x - (cx + dx / scale)))
		.toBeLessThan(tol);
}

/** Nothing (other than the menu button) covers the docked minimap: hit-test a grid over it. */
async function coveringElements(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		const panel = document.querySelector<HTMLElement>("[data-testid='minimap-panel']");
		if (!panel) return ["no minimap"];
		const r = panel.getBoundingClientRect();
		const fab = document.querySelector(".mobile-controls")?.getBoundingClientRect();
		const hits: string[] = [];
		for (let i = 1; i < 10; i++) {
			for (let j = 1; j < 10; j++) {
				const x = r.left + (r.width * i) / 10;
				const y = r.top + (r.height * j) / 10;
				// The menu button is made to avoid this rectangle by its own workstream.
				if (fab && x >= fab.left && x <= fab.right && y >= fab.top && y <= fab.bottom) continue;
				const el = document.elementFromPoint(x, y);
				if (el && !panel.contains(el)) hits.push(`${el.tagName}.${el.className}`);
			}
		}
		return [...new Set(hits)];
	});
}

/**
 * The minimap's dock button. The floating layer panel can overlap the floating minimap at small
 * windows (both default to the right side), so the button is clicked directly.
 */
async function clickMinimapDock(page: Page) {
	await page.getByTestId("minimap-dock-toggle").evaluate((el) => (el as HTMLElement).click());
}

async function pressViewerKey(page: Page, key: string) {
	await page.getByTestId("viewer-canvas").click({ position: { x: 5, y: 5 } });
	await page.keyboard.press(key);
}

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem("gdsjam_help_modal_seen", "true");
	});
});

test("corner dock with the layer panel floating: size, navigation, panels, reload, collapse, M, undock, snap", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.skip(testInfo.project.name.includes("ipad"), "docking is offered from 1024 px up");
	await page.addInitScript(() => {
		if (!sessionStorage.getItem("minimap-dock-started")) {
			sessionStorage.setItem("minimap-dock-started", "1");
			localStorage.setItem("layer-panel-state", '{"docked":false}');
			localStorage.setItem("minimap-state", '{"version":2,"docked":false}');
		}
	});
	await loadSmall(page);
	const panel = page.getByTestId("minimap-panel");
	await expect(panel).toHaveAttribute("data-placement", "floating");
	const floating = await geometry(page);
	if (!floating.minimap || !floating.map) throw new Error("no floating minimap");
	await expectCrisp(page);
	// The floating layer panel defaults to the right side, above where the corner minimap goes.
	expect(floating.layerPanel?.inSlot).toBe(false);
	// Show the performance panel too (P) so it is checked against the docked minimap.
	await pressViewerKey(page, "p");
	await expect(page.locator(".performance-panel")).toBeVisible();

	// Dock: flush in the viewer's bottom-right corner, canvas size unchanged.
	await clickMinimapDock(page);
	await expect(panel).toHaveAttribute("data-placement", "corner");
	const corner = await geometry(page);
	if (!corner.minimap || !corner.map) throw new Error("no docked minimap");
	expect(corner.minimap.inViewer).toBe(true);
	expect(Math.abs(corner.minimap.right - corner.wrapper.right)).toBeLessThanOrEqual(1);
	expect(Math.abs(corner.minimap.bottom - corner.wrapper.bottom)).toBeLessThanOrEqual(1);
	expect(corner.map.width).toBeCloseTo(floating.map.width, 0);
	expect(corner.map.height).toBeCloseTo(floating.map.height, 0);
	await expectCrisp(page);
	// The viewer canvas keeps its full width (the corner minimap overlays it).
	expect(corner.viewerCanvas.width).toBeCloseTo(floating.viewerCanvas.width, 0);
	// Border on top and left only, no rounded corners.
	const css = await panel.evaluate((el) => {
		const s = getComputedStyle(el);
		return {
			top: s.borderTopWidth,
			left: s.borderLeftWidth,
			right: s.borderRightWidth,
			bottom: s.borderBottomWidth,
			radius: s.borderRadius,
		};
	});
	expect(css).toEqual({ top: "1px", left: "1px", right: "0px", bottom: "0px", radius: "0px" });
	// One resize grip, top-left (the corner is anchored).
	await expect(panel.locator(".resize-handle.top-left")).toHaveCount(1);
	// Floating panels keep out of it: the layer panel ends above it, nothing covers it.
	const lp = corner.layerPanel;
	if (lp && lp.right > corner.minimap.x) expect(lp.bottom).toBeLessThanOrEqual(corner.minimap.y);
	expect(await coveringElements(page)).toEqual([]);
	// Scale bar (bottom left, at most a quarter of the view wide) and FPS readout (top right) stay clear.
	expect(corner.minimap.x).toBeGreaterThan(
		corner.viewerCanvas.x + 20 + corner.viewerCanvas.width / 4,
	);
	expect(corner.minimap.y).toBeGreaterThan(corner.viewerCanvas.y + 50);
	expect(corner.savedMinimap?.docked).toBe(true);
	await expectMinimapNavigation(page);

	// Reload keeps it docked in the corner.
	await page.reload();
	await loadSmallFixture(page);
	await expect(panel).toHaveAttribute("data-placement", "corner");
	const reloaded = await geometry(page);
	expect(Math.abs((reloaded.minimap?.right ?? 0) - reloaded.wrapper.right)).toBeLessThanOrEqual(1);
	expect(Math.abs((reloaded.minimap?.bottom ?? 0) - reloaded.wrapper.bottom)).toBeLessThanOrEqual(
		1,
	);
	await expectCrisp(page);

	// Minimize: an icon on the right rail (DevLog-008-22, `minimap-rail.spec.ts`); the rail icon
	// restores it in the corner at its size.
	await page.getByTestId("minimap-minimize").click();
	await expect(panel).toBeHidden();
	await page.getByTestId("minimap-rail-restore").click();
	await expect(panel).toHaveAttribute("data-placement", "corner");
	await expect(page.getByTestId("right-rail")).toHaveCount(0);
	await expect
		.poll(async () => (await geometry(page)).map?.height ?? 0)
		.toBeCloseTo(corner.map.height, 0);

	// The top-left grip resizes the corner-docked minimap up and left; it stays flush.
	const grip = await page.getByTestId("minimap-resize").boundingBox();
	if (!grip) throw new Error("no corner grip");
	const beforeResize = await geometry(page);
	await page.mouse.move(grip.x + 4, grip.y + 4);
	await page.mouse.down();
	await page.mouse.move(grip.x + 4 - 60, grip.y + 4 - 40, { steps: 6 });
	await page.mouse.up();
	const resized = await geometry(page);
	if (!resized.map || !resized.minimap || !beforeResize.map) throw new Error("no minimap");
	expect(resized.map.width).toBeCloseTo(beforeResize.map.width + 60, 0);
	expect(resized.map.height).toBeCloseTo(beforeResize.map.height + 40, 0);
	expect(Math.abs(resized.minimap.right - resized.wrapper.right)).toBeLessThanOrEqual(1);
	expect(Math.abs(resized.minimap.bottom - resized.wrapper.bottom)).toBeLessThanOrEqual(1);
	await expectCrisp(page);
	expect(resized.savedMinimap?.docked).toBe(true);
	// Clamped to the viewer: a huge drag keeps a margin to the viewer's top-left.
	const grip2 = await page.getByTestId("minimap-resize").boundingBox();
	if (!grip2) throw new Error("no corner grip");
	await page.mouse.move(grip2.x + 4, grip2.y + 4);
	await page.mouse.down();
	await page.mouse.move(resized.wrapper.x - 200, resized.wrapper.y - 200, { steps: 6 });
	await page.mouse.up();
	const huge = await geometry(page);
	expect(huge.minimap?.x ?? 0).toBeGreaterThanOrEqual(huge.wrapper.x + 39);
	expect(huge.minimap?.y ?? 0).toBeGreaterThanOrEqual(huge.wrapper.y + 39);
	await expectCrisp(page);
	// Back to the earlier size for the rest of the test (undock keeps this size).
	const grip3 = await page.getByTestId("minimap-resize").boundingBox();
	if (!grip3) throw new Error("no corner grip");
	await page.mouse.move(grip3.x + 4, grip3.y + 4);
	await page.mouse.down();
	await page.mouse.move(
		grip3.x + 4 + ((huge.map?.width ?? 0) - beforeResize.map.width),
		grip3.y + 4 + ((huge.map?.height ?? 0) - beforeResize.map.height),
		{ steps: 6 },
	);
	await page.mouse.up();
	await expect
		.poll(async () => Math.round((await geometry(page)).map?.width ?? 0))
		.toBe(Math.round(beforeResize.map.width));

	// M hides and shows it, still docked.
	await pressViewerKey(page, "m");
	await expect(panel).toBeHidden();
	await pressViewerKey(page, "m");
	await expect(panel).toBeVisible();
	await expect(panel).toHaveAttribute("data-placement", "corner");

	// Undock: back at the floating position with the same size.
	await clickMinimapDock(page);
	await expect(panel).toHaveAttribute("data-placement", "floating");
	const undocked = await geometry(page);
	expect(Math.round(undocked.minimap?.x ?? 0)).toBe(Math.round(floating.minimap.x));
	expect(Math.round(undocked.minimap?.y ?? 0)).toBe(Math.round(floating.minimap.y));
	expect(undocked.map?.width).toBeCloseTo(floating.map.width, 0);
	expect(undocked.savedMinimap?.docked).toBe(false);

	// A drag that ends away from the corner does not dock.
	const header = panel.locator(".panel-header h3");
	const hb = await header.boundingBox();
	if (!hb) throw new Error("no header");
	await page.mouse.move(hb.x + 5, hb.y + 5);
	await page.mouse.down();
	await page.mouse.move(hb.x - 60, hb.y - 40, { steps: 6 });
	await page.mouse.up();
	await expect(panel).toHaveAttribute("data-placement", "floating");
	const moved = await geometry(page);

	// Dragging the pointer to the viewer's bottom-right corner previews and docks on release.
	const hb2 = await header.boundingBox();
	if (!hb2) throw new Error("no header");
	await page.mouse.move(hb2.x + 5, hb2.y + 5);
	await page.mouse.down();
	await page.mouse.move(moved.wrapper.right - 6, moved.wrapper.bottom - 6, { steps: 10 });
	await expect(page.getByTestId("minimap-dock-preview")).toBeVisible();
	const preview = await page.getByTestId("minimap-dock-preview").boundingBox();
	expect(
		Math.abs((preview?.x ?? 0) + (preview?.width ?? 0) - moved.wrapper.right),
	).toBeLessThanOrEqual(1);
	expect(
		Math.abs((preview?.y ?? 0) + (preview?.height ?? 0) - moved.wrapper.bottom),
	).toBeLessThanOrEqual(1);
	await page.mouse.up();
	await expect(panel).toHaveAttribute("data-placement", "corner");
	await expect(page.getByTestId("minimap-dock-preview")).toHaveCount(0);
	const kept = (await geometry(page)).savedMinimap?.position;
	expect(Math.abs((kept?.x ?? 0) - (moved.minimap?.x ?? 0))).toBeLessThanOrEqual(1);
	expect(Math.abs((kept?.y ?? 0) - (moved.minimap?.y ?? 0))).toBeLessThanOrEqual(1);
	expect(consoleErrors(consoleMessages)).toEqual([]);
});

test("column dock below the docked layer panel: no overlap, navigation, rail and L fall back to the corner, reload, undock", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.skip(testInfo.project.name.includes("ipad"), "docking is offered from 1024 px up");
	await page.addInitScript(() => {
		if (!sessionStorage.getItem("minimap-column-started")) {
			sessionStorage.setItem("minimap-column-started", "1");
			localStorage.setItem("layer-panel-state", '{"docked":false}');
			localStorage.setItem("minimap-state", '{"version":2,"docked":false}');
		}
	});
	await loadSmall(page);
	const panel = page.getByTestId("minimap-panel");
	const layer = page.getByTestId("layer-panel");
	const floating = await geometry(page);
	await page.getByTestId("layer-dock-toggle").click();
	await expect(layer).toHaveAttribute("data-docked", "true");
	await clickMinimapDock(page);
	await expect(panel).toHaveAttribute("data-placement", "column");

	const checkColumn = async () => {
		await expect
			.poll(async () => {
				const g = await geometry(page);
				return g.minimap ? Math.abs(g.minimap.bottom - g.wrapper.bottom) : 999;
			})
			.toBeLessThanOrEqual(1);
		const g = await geometry(page);
		if (!g.minimap || !g.layerPanel || !g.map) throw new Error("column parts missing");
		expect(g.minimap.inSlot).toBe(true);
		expect(g.layerPanel.inSlot).toBe(true);
		// Column: layer panel from the viewer top down to the minimap, minimap to the bottom.
		expect(Math.abs(g.layerPanel.y - g.wrapper.y)).toBeLessThanOrEqual(1);
		expect(g.layerPanel.bottom).toBeLessThanOrEqual(g.minimap.y + 0.5);
		expect(g.minimap.y - g.layerPanel.bottom).toBeLessThanOrEqual(1);
		expect(Math.abs(g.minimap.width - g.slot.width)).toBeLessThanOrEqual(1);
		expect(Math.abs(g.minimap.right - g.innerWidth)).toBeLessThanOrEqual(1);
		expect(g.map.height).toBeGreaterThanOrEqual(160);
		expect(g.map.height).toBeLessThanOrEqual(260);
		await expectCrisp(page);
		// The viewer canvas still ends at the column.
		await expect
			.poll(async () => {
				const n = await geometry(page);
				return Math.abs(n.viewerCanvas.right - n.slot.x);
			})
			.toBeLessThanOrEqual(1);
		expect((await geometry(page)).viewerCanvas.width).toBeCloseTo(
			floating.viewerCanvas.width - COLUMN_WIDTH,
			0,
		);
		return g;
	};
	const column = await checkColumn();
	expect(column.slot.width).toBeCloseTo(COLUMN_WIDTH, 0);
	// The layer list scrolls inside the shortened panel.
	const listScrolls = await layer.evaluate((el) =>
		[...el.querySelectorAll<HTMLElement>("*")].some(
			(c) => ["auto", "scroll"].includes(getComputedStyle(c).overflowY) && c.clientHeight > 0,
		),
	);
	expect(listScrolls).toBe(true);
	await expectMinimapNavigation(page);

	// Layer panel collapsed to the rail: too narrow, the minimap docks in the viewer's corner.
	await layer.locator(".panel-header h3").click();
	await expect(page.getByTestId("layer-dock-expand")).toBeVisible();
	await expect(panel).toHaveAttribute("data-placement", "corner");
	await expect
		.poll(async () => {
			const g = await geometry(page);
			return g.minimap ? Math.abs(g.minimap.right - g.wrapper.right) : 999;
		})
		.toBeLessThanOrEqual(1);
	await expectCrisp(page);
	await page.getByTestId("layer-dock-expand").click();
	await expect(panel).toHaveAttribute("data-placement", "column");
	await checkColumn();

	// L hides the layer column: the minimap goes to the corner; L again: back in the column.
	await pressViewerKey(page, "l");
	await expect(layer).toHaveCount(0);
	await expect(panel).toHaveAttribute("data-placement", "corner");
	await expect
		.poll(async () => (await geometry(page)).viewerCanvas.width)
		.toBeCloseTo(floating.viewerCanvas.width, 0);
	await pressViewerKey(page, "l");
	await expect(panel).toHaveAttribute("data-placement", "column");
	await checkColumn();

	// M hides it: the layer panel takes the whole column again.
	await pressViewerKey(page, "m");
	await expect(panel).toBeHidden();
	await expect
		.poll(async () => {
			const g = await geometry(page);
			return g.layerPanel ? Math.abs(g.layerPanel.bottom - g.wrapper.bottom) : 999;
		})
		.toBeLessThanOrEqual(1);
	await pressViewerKey(page, "m");
	await checkColumn();

	// Minimize: the layer panel takes the whole column; the rail icon restores the minimap there.
	await page.getByTestId("minimap-minimize").click();
	await expect(panel).toBeHidden();
	await expect
		.poll(async () => {
			const g = await geometry(page);
			return g.layerPanel ? Math.abs(g.layerPanel.bottom - g.wrapper.bottom) : 999;
		})
		.toBeLessThanOrEqual(1);
	await page.getByTestId("minimap-rail-restore").click();
	await expect(panel).toHaveAttribute("data-placement", "column");
	await checkColumn();
	await shot(page, testInfo, "column-small");

	// Reload: both stay docked, the minimap in the column.
	await page.reload();
	await loadSmallFixture(page);
	await expect(panel).toHaveAttribute("data-placement", "column");
	await checkColumn();

	// Undock: floating at its last position; the layer panel fills the column again.
	await clickMinimapDock(page);
	await expect(panel).toHaveAttribute("data-placement", "floating");
	const undocked = await geometry(page);
	expect(undocked.minimap?.inSlot).toBe(false);
	expect(
		Math.abs((undocked.layerPanel?.bottom ?? 0) - undocked.wrapper.bottom),
	).toBeLessThanOrEqual(1);
	expect(undocked.savedMinimap?.position).toEqual(
		floating.savedMinimap?.position ?? undocked.savedMinimap?.position,
	);
	await expectCrisp(page);
	expect(consoleErrors(consoleMessages)).toEqual([]);
});

test("narrow screens show the minimap floating with no dock control", async ({
	page,
	consoleMessages,
}, testInfo) => {
	await page.addInitScript(() => {
		// a docked state saved on a wide screen
		localStorage.setItem(
			"minimap-state",
			JSON.stringify({
				position: { x: 40, y: 300 },
				size: { width: 200, height: 150 },
				collapsed: false,
				docked: true,
			}),
		);
	});
	if (!testInfo.project.name.includes("ipad"))
		await page.setViewportSize({ width: 900, height: 800 });
	await loadSmall(page);
	const panel = page.getByTestId("minimap-panel");
	await expect(panel).toHaveAttribute("data-placement", "floating");
	await expect(page.getByTestId("minimap-dock-toggle")).toHaveCount(0);
	const g = await geometry(page);
	if (g.minimap) {
		expect(g.minimap.inSlot).toBe(false);
		expect(Math.round(g.minimap.x)).toBe(40);
	}
	expect(g.savedMinimap?.docked).toBe(true);
	expect(consoleErrors(consoleMessages)).toEqual([]);
});

test.describe("Infinera at 1440 x 900", () => {
	test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

	test("floating, corner, column, column with the LVS split view", async ({
		page,
		consoleMessages,
	}, testInfo) => {
		test.skip(testInfo.project.name.includes("ipad"), "docking is offered from 1024 px up");
		test.skip(!existsSync(infineraGdsPath), `Infinera GDS not cached in ${cacheDir}`);
		test.setTimeout(90_000);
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
		const panel = page.getByTestId("minimap-panel");
		await expect(panel).toHaveAttribute("data-placement", "floating");
		await expect
			.poll(async () =>
				Number(await page.getByTestId("minimap-canvas").getAttribute("data-minimap-renders")),
			)
			.toBeGreaterThan(0);
		await shot(page, testInfo, "01-floating");

		await clickMinimapDock(page);
		await expect(panel).toHaveAttribute("data-placement", "corner");
		const corner = await geometry(page);
		await expectCrisp(page);
		expect(Math.abs((corner.minimap?.right ?? 0) - corner.wrapper.right)).toBeLessThanOrEqual(1);
		expect(Math.abs((corner.minimap?.bottom ?? 0) - corner.wrapper.bottom)).toBeLessThanOrEqual(1);
		expect(await coveringElements(page)).toEqual([]);
		await renderIdle(page);
		await shot(page, testInfo, "02-docked-corner");

		await page.getByTestId("layer-dock-toggle").click();
		await expect(panel).toHaveAttribute("data-placement", "column");
		await expect
			.poll(async () => {
				const g = await geometry(page);
				return g.minimap ? Math.abs(g.minimap.bottom - g.wrapper.bottom) : 999;
			})
			.toBeLessThanOrEqual(1);
		const column = await geometry(page);
		await expectCrisp(page);
		expect(column.layerPanel?.bottom ?? 0).toBeLessThanOrEqual((column.minimap?.y ?? 0) + 0.5);
		await renderIdle(page);
		await expectMinimapNavigation(page);
		await page.evaluate(() => (window.__GDSJAM_TEST__ as GDSJamTestApi).fitToView());
		await renderIdle(page);
		await shot(page, testInfo, "03-docked-column");

		// LVS split view: [LVS pane][viewer][column with the minimap at the bottom].
		await page.getByTestId("side-panel-tab-lvs").click();
		await expect(page.getByTestId("lvs-dock")).toBeVisible();
		await expect
			.poll(async () => {
				const g = await geometry(page);
				return g.minimap
					? Math.abs(g.minimap.bottom - g.wrapper.bottom) +
							Math.abs(g.viewerCanvas.right - g.slot.x)
					: 999;
			})
			.toBeLessThanOrEqual(2);
		const lvs = await geometry(page);
		await expectCrisp(page);
		expect(lvs.layerPanel?.bottom ?? 0).toBeLessThanOrEqual((lvs.minimap?.y ?? 0) + 0.5);
		await renderIdle(page);
		await shot(page, testInfo, "04-docked-column-lvs");

		// Column splitter with the LVS view open: [LVS pane][viewer][column] stay edge to edge.
		const cs = await page.getByTestId("layer-dock-splitter").boundingBox();
		if (!cs) throw new Error("no column splitter");
		await page.mouse.move(cs.x + cs.width / 2, cs.y + cs.height / 2);
		await page.mouse.down();
		await page.mouse.move(cs.x + cs.width / 2 - 60, cs.y + cs.height / 2, { steps: 8 });
		await page.mouse.up();
		await expect
			.poll(async () => (await geometry(page)).slot.width)
			.toBeCloseTo(COLUMN_WIDTH + 60, 0);
		const lvsWide = await page.evaluate(() => {
			const d = document.querySelector("[data-testid='lvs-dock']")?.getBoundingClientRect();
			const c = document
				.querySelector("canvas[data-testid='viewer-canvas']")
				?.getBoundingClientRect();
			const p = document.querySelector("[data-testid='layer-panel']")?.getBoundingClientRect();
			return d && c && p
				? {
						gap1: Math.abs(c.x - d.right),
						gap2: Math.abs(p.x - c.right),
						end: Math.abs(p.right - window.innerWidth),
					}
				: null;
		});
		expect(lvsWide).not.toBeNull();
		expect(lvsWide?.gap1 ?? 9).toBeLessThanOrEqual(1);
		expect(lvsWide?.gap2 ?? 9).toBeLessThanOrEqual(1);
		expect(lvsWide?.end ?? 9).toBeLessThanOrEqual(1);
		await expectCrisp(page);
		await page.getByTestId("layer-dock-splitter").dblclick();
		await expect.poll(async () => (await geometry(page)).slot.width).toBeCloseTo(COLUMN_WIDTH, 0);

		// LVS splitter moved right until the column would get about 150 px next to the viewer's
		// 240 px: the column folds to its rail (DevLog-008-18) instead of being squeezed, and the
		// minimap moves to the viewer's corner; dragged back, the column and minimap return.
		const sp = await page.getByTestId("lvs-splitter").boundingBox();
		if (!sp) throw new Error("no splitter");
		await page.mouse.move(sp.x + 2, sp.y + sp.height / 2);
		await page.mouse.down();
		await page.mouse.move(lvs.innerWidth - 240 - 150, sp.y + sp.height / 2, { steps: 8 });
		await page.mouse.up();
		await expect(page.getByTestId("layer-dock-expand")).toBeVisible();
		await expect(panel).toHaveAttribute("data-placement", "corner");
		const folded = await geometry(page);
		const rail = await page.getByTestId("right-rail").boundingBox();
		if (!rail || !folded.minimap) throw new Error("rail or minimap missing");
		expect(Math.round(rail.width)).toBe(33);
		expect(Math.abs(rail.x + rail.width - folded.innerWidth)).toBeLessThanOrEqual(1);
		expect(Math.abs(folded.minimap.right - folded.wrapper.right)).toBeLessThanOrEqual(1);
		await expectCrisp(page);
		const back = await page.getByTestId("lvs-splitter").boundingBox();
		if (!back) throw new Error("no splitter");
		await page.mouse.move(back.x + 2, back.y + back.height / 2);
		await page.mouse.down();
		await page.mouse.move(back.x - 300, back.y + back.height / 2, { steps: 8 });
		await page.mouse.up();
		await expect(panel).toHaveAttribute("data-placement", "column");
		await expect.poll(async () => (await geometry(page)).slot.width).toBeCloseTo(COLUMN_WIDTH, 0);
		await expectMinimapNavigation(page);
		expect(consoleErrors(consoleMessages)).toEqual([]);
	});
});

test("docked layer column: splitter drag, bounds, keys, double-click reset, reload, window clamp", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.skip(testInfo.project.name.includes("ipad"), "docking is offered from 1024 px up");
	await page.addInitScript(() => {
		if (!sessionStorage.getItem("dock-width-started")) {
			sessionStorage.setItem("dock-width-started", "1");
			localStorage.setItem("layer-panel-state", '{"docked":false}');
			localStorage.setItem("minimap-state", '{"version":2,"docked":false}');
		}
	});
	await loadSmall(page);
	const layer = page.getByTestId("layer-panel");
	const floating = await geometry(page);
	await page.getByTestId("layer-dock-toggle").click();
	await expect(layer).toHaveAttribute("data-docked", "true");
	await clickMinimapDock(page);
	await expect(page.getByTestId("minimap-panel")).toHaveAttribute("data-placement", "column");
	const splitter = page.getByTestId("layer-dock-splitter");
	await expect(splitter).toHaveAttribute("role", "separator");
	await expect(splitter).toHaveAttribute("aria-orientation", "vertical");
	const savedWidth = () =>
		page.evaluate(() => JSON.parse(localStorage.getItem("layer-panel-state") ?? "null")?.dockWidth);
	const columnWidth = async () => (await geometry(page)).slot.width;
	const viewport = () =>
		page.evaluate(() => (window.__GDSJAM_TEST__ as GDSJamTestApi).getWorldViewport());

	const expectColumn = async (width: number) => {
		await expect.poll(columnWidth).toBeCloseTo(width, 0);
		await expect
			.poll(async () => (await geometry(page)).viewerCanvas.width)
			.toBeCloseTo(floating.viewerCanvas.width - width, 0);
		const g = await geometry(page);
		await expect
			.poll(async () => {
				const n = await geometry(page);
				return Math.abs(n.viewerCanvas.right - n.slot.x);
			})
			.toBeLessThanOrEqual(1);
		expect(Math.abs((g.layerPanel?.width ?? 0) - width)).toBeLessThanOrEqual(1);
		expect(Math.abs((g.minimap?.width ?? 0) - width)).toBeLessThanOrEqual(1);
		await expectCrisp(page);
		const backing = await page.evaluate(() => {
			const c = document.querySelector<HTMLCanvasElement>("canvas[data-testid='viewer-canvas']");
			return c ? { w: c.width, css: c.getBoundingClientRect().width } : null;
		});
		expect(backing?.w).toBe(Math.round((backing?.css ?? 0) * g.dpr));
		return g;
	};
	await expectColumn(COLUMN_WIDTH);

	// Drag 80 px left: the column and the canvas change by the drag; the view does not pan.
	const before = await viewport();
	const sb = await splitter.boundingBox();
	if (!sb) throw new Error("no splitter");
	const y = sb.y + sb.height / 2;
	await page.mouse.move(sb.x + sb.width / 2, y);
	await page.mouse.down();
	await page.mouse.move(sb.x + sb.width / 2 - 80, y, { steps: 8 });
	await page.mouse.up();
	await expectColumn(COLUMN_WIDTH + 80);
	expect(await savedWidth()).toBe(COLUMN_WIDTH + 80);
	const after = await viewport();
	// No pan: a resize keeps the view's top-left world point and its scale (the canvas only got
	// narrower); a pan would move the top-left point.
	const spanX = before.maxX - before.minX;
	expect(Math.abs(after.minX - before.minX)).toBeLessThan(spanX * 1e-4);
	expect(Math.abs(after.maxY - before.maxY)).toBeLessThan(spanX * 1e-4);
	expect((after.maxX - after.minX) / (before.maxX - before.minX)).toBeCloseTo(
		(floating.viewerCanvas.width - COLUMN_WIDTH - 80) /
			(floating.viewerCanvas.width - COLUMN_WIDTH),
		2,
	);
	const picked = await page.evaluate(
		() =>
			(
				window as unknown as { __GDSJAM_PICKING__?: { getState(): { selected: unknown[] } } }
			).__GDSJAM_PICKING__?.getState().selected.length ?? 0,
	);
	expect(picked).toBe(0);
	await shot(page, testInfo, "splitter-380");

	// Bounds: far right = minimum 220; far left = half the window or the viewer's 240 px.
	const drag = async (toX: number) => {
		const b = await splitter.boundingBox();
		if (!b) throw new Error("no splitter");
		await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
		await page.mouse.down();
		await page.mouse.move(toX, b.y + b.height / 2, { steps: 8 });
		await page.mouse.up();
	};
	await drag(floating.innerWidth - 5);
	await expectColumn(220);
	await drag(0);
	const widest = await geometry(page);
	const maxWidth = Math.min(
		Math.round(widest.innerWidth / 2),
		Math.round(widest.innerWidth - widest.wrapper.x - 240),
	);
	await expectColumn(maxWidth);
	expect(widest.viewerCanvas.width).toBeGreaterThanOrEqual(239);

	// Window narrower: the displayed width is clamped, the preference kept; wider again: restored.
	const size = page.viewportSize();
	if (!size) throw new Error("no viewport size");
	await page.setViewportSize({ width: 1024, height: size.height });
	await expect.poll(columnWidth).toBeLessThanOrEqual(512.5);
	expect(await savedWidth()).toBe(maxWidth);
	await page.setViewportSize(size);
	await expect.poll(columnWidth).toBeCloseTo(maxWidth, 0);

	// Double-click resets to 300.
	await splitter.dblclick();
	await expectColumn(COLUMN_WIDTH);
	expect(await savedWidth()).toBe(COLUMN_WIDTH);

	// Keys: Left widens by 16, Shift+Left by 64, Right narrows by 16.
	await splitter.focus();
	await page.keyboard.press("ArrowLeft");
	await expectColumn(COLUMN_WIDTH + 16);
	await page.keyboard.press("Shift+ArrowLeft");
	await expectColumn(COLUMN_WIDTH + 80);
	await page.keyboard.press("ArrowRight");
	await expectColumn(COLUMN_WIDTH + 64);
	expect(await savedWidth()).toBe(COLUMN_WIDTH + 64);

	// Reload keeps the width.
	await page.reload();
	await loadSmallFixture(page);
	await expect(layer).toHaveAttribute("data-docked", "true");
	await expectColumn(COLUMN_WIDTH + 64);

	// The collapsed rail has no splitter.
	await layer.locator(".panel-header h3").click();
	await expect(page.getByTestId("layer-dock-expand")).toBeVisible();
	await expect(splitter).toHaveCount(0);
	await page.getByTestId("layer-dock-expand").click();
	await expectColumn(COLUMN_WIDTH + 64);
	expect(consoleErrors(consoleMessages)).toEqual([]);
});

/**
 * Records every minimap placement painted from the first frame on (a requestAnimationFrame
 * sampler runs before each paint), so a floating first frame before the saved state loads shows.
 */
function recordPaintedPlacements() {
	const seen: string[] = [];
	(window as unknown as { __minimapPlacements: string[] }).__minimapPlacements = seen;
	const sample = () => {
		const panel = document.querySelector<HTMLElement>("[data-testid='minimap-panel']");
		if (panel && panel.style.display !== "none") {
			const p = panel.dataset.placement ?? "none";
			if (seen[seen.length - 1] !== p) seen.push(p);
		}
		requestAnimationFrame(sample);
	};
	requestAnimationFrame(sample);
}

const paintedPlacements = (page: Page) =>
	page.evaluate(() => (window as unknown as { __minimapPlacements: string[] }).__minimapPlacements);

test("first visits and floating states saved by older versions start docked; a later undock persists", async ({
	browser,
}, testInfo) => {
	test.skip(testInfo.project.name.includes("ipad"), "docking is offered from 1024 px up");
	test.setTimeout(90_000);
	const bytes = await readFile(smallGdsPath);
	const cases: { name: string; saved: string | null; url: string; size: [number, number] }[] = [
		{ name: "fresh", saved: null, url: "/", size: [1600, 900] },
		{ name: "old-undocked", saved: '{"docked":false}', url: "/", size: [1600, 900] },
		{
			name: "pre-docking",
			saved: JSON.stringify({
				position: { x: 1160, y: 638 },
				size: { width: 270, height: 202.5 },
				collapsed: true,
			}),
			url: "/",
			size: [1600, 900],
		},
		{
			name: "old-undocked-minimized",
			saved: JSON.stringify({ docked: false, minimized: true, collapsed: false }),
			url: "/",
			size: [1600, 900],
		},
		{ name: "embed-fresh", saved: null, url: "/?embed=true&sidepanel=1", size: [1140, 812] },
		{
			name: "embed-old-undocked",
			saved: '{"docked":false}',
			url: "/?embed=true&sidepanel=1",
			size: [1140, 812],
		},
	];
	for (const c of cases) {
		const context = await browser.newContext({
			viewport: { width: c.size[0], height: c.size[1] },
		});
		const page = await context.newPage();
		await page.addInitScript((saved) => {
			if (sessionStorage.getItem("docked-default-started")) return;
			sessionStorage.setItem("docked-default-started", "1");
			localStorage.setItem("gdsjam_help_modal_seen", "true");
			localStorage.removeItem("layer-panel-state");
			if (saved === null) localStorage.removeItem("minimap-state");
			else localStorage.setItem("minimap-state", saved);
		}, c.saved);
		await page.addInitScript(recordPaintedPlacements);
		await page.route("**/__e2e_fixture__/small.gds", (route) =>
			route.fulfill({ body: bytes, contentType: "application/octet-stream" }),
		);
		await page.goto(c.url);
		await loadSmallFixture(page);
		const panel = page.getByTestId("minimap-panel");
		// Docked below the docked layer panel (both dock by default), shown, never painted floating.
		await expect(panel, c.name).toHaveAttribute("data-placement", "column");
		await expect(panel, c.name).toHaveAttribute("data-minimized", "false");
		await expect(panel, c.name).toBeVisible();
		expect(await paintedPlacements(page), c.name).toEqual(["column"]);
		await shot(page, testInfo, `docked-default-${c.name}`);

		// An explicit undock after that is kept across reloads.
		await clickMinimapDock(page);
		await expect(panel, c.name).toHaveAttribute("data-placement", "floating");
		await page.reload();
		await loadSmallFixture(page);
		await expect(panel, c.name).toHaveAttribute("data-placement", "floating");
		// And so is docking it again.
		await clickMinimapDock(page);
		await expect(panel, c.name).toHaveAttribute("data-placement", "column");
		await page.reload();
		await loadSmallFixture(page);
		await expect(panel, c.name).toHaveAttribute("data-placement", "column");
		await context.close();
	}
});
