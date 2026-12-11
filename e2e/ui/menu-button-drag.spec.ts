/**
 * Movable menu button (DevLog-008-16): a click opens the menu; a press-and-drag moves the button
 * without opening the menu or panning the layout; the button stays inside the viewer area; the
 * position survives a reload; "Reset Position" returns it to the corner; it follows a docked
 * layer column; the menu opens below / to the right when the button is near the top / left edge.
 * The iPad project drags with touch events (Chrome DevTools Protocol), desktop with the mouse.
 *
 * Review screenshots at 1440 x 900 DPR 2 with the Infinera example go to
 * MENU_BUTTON_SCREENSHOT_DIR when set (the test is skipped when the cached GDS is absent).
 */
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page, TestInfo } from "@playwright/test";
import type { GDSJamTestApi } from "../../src/lib/testing/e2eTestApi";
import { expect, test } from "../fixtures";

const repo = (rel: string) => fileURLToPath(new URL(`../../${rel}`, import.meta.url));
const cacheDir =
	process.env.GDSJAM_E2E_CACHE ??
	fileURLToPath(new URL("../../artifacts/devlog-008/cache/", import.meta.url));
const infineraGdsPath = path.resolve(cacheDir, "infinera_pic_layout.gds");
const infineraLvsPath = path.resolve(cacheDir, "infinera_pic.lvs.json");
const lypPath = repo("tests/fixtures/devlog-008/infinera_pic.lyp");
const smallGdsPath = repo("tests/fixtures/devlog-007/non_default_dbu.gds");
const HF = "https://huggingface.co/datasets/jwt625/gdsii/resolve/main";

const KEY = "gdsjam_menu_button_position";
const SIZE = 56;
const MARGIN = 8;
const DEFAULT_INSET = 20;
const COLUMN_WIDTH = 300;
const screenshotDir = process.env.MENU_BUTTON_SCREENSHOT_DIR;

interface Box {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

const isTouch = (testInfo: TestInfo) => testInfo.project.name.includes("ipad");

function consoleErrors(messages: string[]): string[] {
	return messages.filter(
		(line) =>
			line.startsWith("[error]") &&
			!line.includes("VITE_FILE_SERVER_URL is not configured") &&
			!line.includes("Failed to load resource"),
	);
}

async function shot(page: Page, name: string): Promise<void> {
	if (!screenshotDir) return;
	await mkdir(screenshotDir, { recursive: true });
	await page.screenshot({ path: path.join(screenshotDir, `${name}.png`) });
}

async function loadSmall(page: Page) {
	await page.evaluate(async () => {
		const api = window.__GDSJAM_TEST__ as GDSJamTestApi;
		const buffer = await (await fetch("/__e2e_fixture__/small.gds")).arrayBuffer();
		await api.loadFixture(buffer, "non_default_dbu.gds");
		await api.waitForRenderIdle({ timeoutMs: 20_000 });
	});
}

async function openSmall(page: Page) {
	const bytes = await readFile(smallGdsPath);
	await page.route("**/__e2e_fixture__/small.gds", (route) =>
		route.fulfill({ body: bytes, contentType: "application/octet-stream" }),
	);
	await page.goto("/");
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await loadSmall(page);
}

/** Button rect (the untransformed wrapper; the button itself scales on hover). */
function fabBox(page: Page): Promise<Box> {
	return page.evaluate(() => {
		const el = document.querySelector("[data-testid='menu-button-root']");
		if (!el) throw new Error("no menu button");
		const r = el.getBoundingClientRect();
		return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
	});
}

function viewerBox(page: Page): Promise<Box & { innerWidth: number; innerHeight: number }> {
	return page.evaluate(() => {
		const el = document.querySelector(".viewer-wrapper");
		if (!el) throw new Error("no viewer");
		const r = el.getBoundingClientRect();
		return {
			left: r.left,
			top: r.top,
			right: r.right,
			bottom: r.bottom,
			innerWidth: window.innerWidth,
			innerHeight: window.innerHeight,
		};
	});
}

const worldViewport = (page: Page) =>
	page.evaluate(() => (window.__GDSJAM_TEST__ as GDSJamTestApi).getWorldViewport());

const savedPosition = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KEY);

/** Press at `from`, move in steps to `to`, release: mouse on desktop, touch on the iPad project. */
async function drag(
	page: Page,
	testInfo: TestInfo,
	from: { x: number; y: number },
	to: { x: number; y: number },
	steps = 12,
): Promise<void> {
	if (isTouch(testInfo)) {
		const cdp = await page.context().newCDPSession(page);
		const point = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
		await cdp.send("Input.dispatchTouchEvent", {
			type: "touchStart",
			touchPoints: point(from.x, from.y),
		});
		for (let i = 1; i <= steps; i++) {
			const x = from.x + ((to.x - from.x) * i) / steps;
			const y = from.y + ((to.y - from.y) * i) / steps;
			await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(x, y) });
		}
		await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
		await cdp.detach();
		return;
	}
	await page.mouse.move(from.x, from.y);
	await page.mouse.down();
	await page.mouse.move(to.x, to.y, { steps });
	await page.mouse.up();
}

async function press(page: Page, testInfo: TestInfo, at: { x: number; y: number }) {
	if (isTouch(testInfo)) await page.touchscreen.tap(at.x, at.y);
	else await page.mouse.click(at.x, at.y);
}

/** Wait for the menu's existing slide-in animation to finish before measuring it. */
const settled = (menu: Locator) =>
	menu.evaluate((el) =>
		Promise.all(el.getAnimations().map((a) => a.finished)).then(() => undefined),
	);

const center = (b: Box) => ({ x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 });

function expectBox(actual: Box, expected: Box, tolerance = 1) {
	expect(Math.abs(actual.left - expected.left)).toBeLessThanOrEqual(tolerance);
	expect(Math.abs(actual.top - expected.top)).toBeLessThanOrEqual(tolerance);
	expect(Math.abs(actual.right - expected.right)).toBeLessThanOrEqual(tolerance);
	expect(Math.abs(actual.bottom - expected.bottom)).toBeLessThanOrEqual(tolerance);
}

function defaultBox(viewer: Box & { innerHeight: number }): Box {
	const right = viewer.right - DEFAULT_INSET;
	const bottom = viewer.innerHeight - DEFAULT_INSET;
	return { left: right - SIZE, top: bottom - SIZE, right, bottom };
}

test.beforeEach(async ({ page }) => {
	await page.addInitScript((k) => {
		localStorage.setItem("gdsjam_help_modal_seen", "true");
		// first visit only: reloads keep what the test saved
		if (!sessionStorage.getItem("menu-button-test-started")) {
			sessionStorage.setItem("menu-button-test-started", "1");
			localStorage.removeItem(k);
			localStorage.setItem("layer-panel-state", '{"docked":false}');
			localStorage.setItem("minimap-state", '{"version":2,"docked":false}');
		}
	}, KEY);
});

test("click opens the menu; drag moves the button, clamps, persists, resets", async ({
	page,
	consoleMessages,
}, testInfo) => {
	await openSmall(page);
	const menu = page.getByTestId("menu-button-menu");
	const viewer = await viewerBox(page);
	const def = defaultBox(viewer);
	expectBox(await fabBox(page), def);

	// A press without movement opens and closes the menu as before.
	await press(page, testInfo, center(def));
	await expect(menu).toBeVisible();
	await expect(page.getByTestId("menu-button-reset")).toHaveCount(0);
	await press(page, testInfo, center(def));
	await expect(menu).toHaveCount(0);

	// Drag: the button follows, the menu stays closed, the layout does not pan or zoom.
	const viewportBefore = await worldViewport(page);
	const start = center(def);
	await drag(page, testInfo, start, { x: start.x - 300, y: start.y - 200 });
	await expect(menu).toHaveCount(0);
	const moved = await fabBox(page);
	expectBox(moved, {
		left: def.left - 300,
		top: def.top - 200,
		right: def.right - 300,
		bottom: def.bottom - 200,
	});
	expect(await worldViewport(page)).toEqual(viewportBefore);
	expect(JSON.parse((await savedPosition(page)) ?? "null")).toEqual({
		right: Math.round(viewer.right - moved.right),
		bottom: Math.round(viewer.bottom - moved.bottom),
	});

	// A small wobble (under 5 px) is still a click.
	if (!isTouch(testInfo)) {
		const c = center(moved);
		await page.mouse.move(c.x, c.y);
		await page.mouse.down();
		await page.mouse.move(c.x + 2, c.y + 2, { steps: 2 });
		await page.mouse.up();
		await expect(menu).toBeVisible();
		await page.mouse.click(c.x, c.y);
		await expect(menu).toHaveCount(0);
		expectBox(await fabBox(page), moved);
	}

	// Clamped inside the viewer area (with the margin) past the top-left corner ...
	await drag(page, testInfo, center(moved), { x: 2, y: 2 }, 16);
	const topLeft = await fabBox(page);
	expectBox(topLeft, {
		left: viewer.left + MARGIN,
		top: viewer.top + MARGIN,
		right: viewer.left + MARGIN + SIZE,
		bottom: viewer.top + MARGIN + SIZE,
	});
	expect(await worldViewport(page)).toEqual(viewportBefore);

	// ... and the menu opens below and to the right there, fully inside the window.
	await press(page, testInfo, center(topLeft));
	await expect(menu).toBeVisible();
	await settled(menu);
	const m = await menu.boundingBox();
	if (!m) throw new Error("no menu box");
	expect(m.y).toBeGreaterThanOrEqual(topLeft.bottom);
	expect(m.x).toBeGreaterThanOrEqual(0);
	expect(m.y + m.height).toBeLessThanOrEqual(viewer.innerHeight);
	expect(m.x + m.width).toBeLessThanOrEqual(viewer.innerWidth);
	await press(page, testInfo, center(topLeft));
	await expect(menu).toHaveCount(0);

	// Past the bottom-right corner: no further than the default spot.
	await drag(
		page,
		testInfo,
		center(topLeft),
		{ x: viewer.innerWidth - 2, y: viewer.innerHeight - 2 },
		16,
	);
	expectBox(await fabBox(page), {
		left: viewer.right - MARGIN - SIZE,
		top: def.top,
		right: viewer.right - MARGIN,
		bottom: def.bottom,
	});

	// Persisted across a reload.
	await drag(page, testInfo, center(await fabBox(page)), { x: start.x - 400, y: start.y - 250 });
	const beforeReload = await fabBox(page);
	await page.reload();
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await loadSmall(page);
	await expect.poll(async () => (await fabBox(page)).left).toBeCloseTo(beforeReload.left, 0);
	expectBox(await fabBox(page), beforeReload);

	// "Reset Position" returns it to the corner and forgets the saved position.
	await press(page, testInfo, center(beforeReload));
	await expect(menu).toBeVisible();
	await page.getByTestId("menu-button-reset").click();
	await expect(menu).toHaveCount(0);
	expectBox(await fabBox(page), defaultBox(await viewerBox(page)));
	expect(await savedPosition(page)).toBeNull();

	expect(consoleErrors(consoleMessages)).toEqual([]);
});

test("follows the docked layer column and stays left of it", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.skip(isTouch(testInfo), "docking is offered from 1024 px up");
	await openSmall(page);
	await page.getByTestId("layer-dock-toggle").click();
	await expect(page.getByTestId("layer-panel")).toHaveAttribute("data-docked", "true");
	await expect
		.poll(async () => (await viewerBox(page)).right)
		.toBeCloseTo((await viewerBox(page)).innerWidth - COLUMN_WIDTH, 0);
	const viewer = await viewerBox(page);
	await expect
		.poll(async () => (await fabBox(page)).right)
		.toBeCloseTo(viewer.right - DEFAULT_INSET, 0);

	// Dragged far right: stops at the viewer's edge (minus the margin), not over the column.
	const def = await fabBox(page);
	await drag(page, testInfo, center(def), { x: viewer.innerWidth - 10, y: center(def).y - 200 });
	const atEdge = await fabBox(page);
	expect(Math.abs(atEdge.right - (viewer.right - MARGIN))).toBeLessThanOrEqual(1);

	// Undock: the button keeps its distance from the viewer's (new) right edge.
	await page.getByTestId("layer-dock-toggle").click();
	await expect(page.getByTestId("layer-panel")).toHaveAttribute("data-docked", "false");
	await expect
		.poll(async () => (await fabBox(page)).right)
		.toBeCloseTo(viewer.innerWidth - MARGIN, 0);
	expect(Math.abs((await fabBox(page)).top - atEdge.top)).toBeLessThanOrEqual(1);
	expect(consoleErrors(consoleMessages)).toEqual([]);
});

test.describe("review screenshots", () => {
	test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

	test("Infinera: default, dragged up-left, menu opened near the top edge", async ({
		page,
		consoleMessages,
	}, testInfo) => {
		test.skip(isTouch(testInfo), "desktop screenshots");
		test.skip(!existsSync(infineraGdsPath), `Infinera GDS not cached in ${cacheDir}`);
		test.setTimeout(60_000);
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
		await page.addInitScript(() => {
			localStorage.setItem(
				"gdsjam_side_panel",
				JSON.stringify({ collapsed: false, activeTabId: "examples", width: 280 }),
			);
		});
		await page.goto("/");
		await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
		await page.getByTestId("side-panel-example-infinera-pic").click();
		await page.evaluate(() =>
			(window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: 45_000 }),
		);
		const viewer = await viewerBox(page);
		const def = await fabBox(page);
		expectBox(def, defaultBox(viewer));
		await page.mouse.move(10, 10);
		await shot(page, "menu-button-01-default");

		const viewportBefore = await worldViewport(page);
		await drag(page, testInfo, center(def), { x: center(def).x - 420, y: center(def).y - 260 });
		expect(await worldViewport(page)).toEqual(viewportBefore);
		await page.mouse.move(10, 10);
		await shot(page, "menu-button-02-dragged-up-left");

		// Near the top edge: the menu opens below the button.
		const moved = await fabBox(page);
		await drag(page, testInfo, center(moved), { x: center(moved).x, y: viewer.top + 10 });
		const nearTop = await fabBox(page);
		expect(Math.abs(nearTop.top - (viewer.top + MARGIN))).toBeLessThanOrEqual(1);
		await page.mouse.click(center(nearTop).x, center(nearTop).y);
		const menu = page.getByTestId("menu-button-menu");
		await expect(menu).toBeVisible();
		await settled(menu);
		const m = await menu.boundingBox();
		if (!m) throw new Error("no menu box");
		expect(m.y).toBeGreaterThanOrEqual(nearTop.bottom);
		expect(m.y + m.height).toBeLessThanOrEqual(viewer.innerHeight);
		await shot(page, "menu-button-03-menu-below-near-top");
		expect(consoleErrors(consoleMessages)).toEqual([]);
	});
});
