import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import type { GDSJamTestApi } from "../../src/lib/testing/e2eTestApi";
import { expect, test } from "../fixtures";

const fixturePath = fileURLToPath(
	new URL("../../tests/fixtures/devlog-007/non_default_dbu.gds", import.meta.url),
);
// Git-ignored DevLog-008 cache (or GDSJAM_E2E_CACHE); the review screenshots use the Infinera PIC.
const cacheDir =
	process.env.GDSJAM_E2E_CACHE ??
	fileURLToPath(new URL("../../artifacts/devlog-008/cache/", import.meta.url));
const infineraPath = path.resolve(cacheDir, "infinera_pic_layout.gds");
const infineraLypPath = fileURLToPath(
	new URL("../../tests/fixtures/devlog-008/infinera_pic.lyp", import.meta.url),
);
/** Optional: directory for review screenshots (the screenshot test is skipped unless set). */
const screenshotDir = process.env.HEADER_HELP_SCREENSHOT_DIR;

const FOLD_KEY = "gdsjam_header_folded";

async function suppressWelcome(page: Page) {
	await page.addInitScript(() => {
		window.localStorage.setItem("gdsjam_help_modal_seen", "true");
	});
}

/** Serve the bytes at a same-origin fixture URL, then load them through the E2E test API. */
async function loadFixture(page: Page, bytes: Buffer, fileName: string) {
	const url = `/__e2e_fixture__/${fileName}`;
	// Match the pathname only: a glob would also match a page URL that carries this path in its query.
	await page.route(
		(u) => u.pathname === url,
		(route) => route.fulfill({ body: bytes, contentType: "application/octet-stream" }),
	);
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await page.evaluate(
		async ([fixtureUrl, name]) => {
			const api = window.__GDSJAM_TEST__ as GDSJamTestApi;
			const buffer = await (await fetch(fixtureUrl)).arrayBuffer();
			await api.loadFixture(buffer, name);
			await api.waitForRenderIdle({ timeoutMs: 45_000 });
		},
		[url, fileName] as const,
	);
}

async function heightOf(page: Page, selector: string): Promise<number> {
	const box = await page.locator(selector).first().boundingBox();
	expect(box).not.toBeNull();
	return box?.height ?? 0;
}

/** CSS height of the viewer canvas and whether its backing store matches it (no stretch). */
async function canvasState(page: Page) {
	return page.locator("canvas.viewer-canvas").evaluate((el) => {
		const canvas = el as HTMLCanvasElement;
		const rect = canvas.getBoundingClientRect();
		return { cssHeight: rect.height, backingHeight: canvas.height, dpr: window.devicePixelRatio };
	});
}

// The dev server without a local .env logs this one (the Python editor backend is optional).
const ENV_NOTICE = "VITE_FILE_SERVER_URL is not configured";
const errors = (lines: string[]) =>
	lines.filter((line) => line.startsWith("[error]") && !line.includes(ENV_NOTICE));

test("header folds to a slim bar, stays folded after reload, and the viewer grows", async ({
	page,
	consoleMessages,
}) => {
	await suppressWelcome(page);
	await page.goto("/");
	await loadFixture(page, await readFile(fixturePath), "non_default_dbu.gds");

	const header = page.getByTestId("app-header");
	const toggle = page.getByTestId("header-fold-toggle");
	await expect(toggle).toHaveAttribute("aria-expanded", "true");
	await expect(page.locator(".file-name")).toContainText("non_default_dbu.gds");
	const expandedHeader = await heightOf(page, '[data-testid="app-header"]');
	const before = await canvasState(page);

	await toggle.click();
	await expect(toggle).toHaveAttribute("aria-expanded", "false");
	const foldedHeader = await heightOf(page, '[data-testid="app-header"]');
	expect(foldedHeader).toBeLessThanOrEqual(32);
	expect(foldedHeader).toBeGreaterThanOrEqual(24);
	await expect(header.getByText("Upload File")).toHaveCount(0);
	await expect(header.getByText("Create Session")).toHaveCount(0);
	const file = page.getByTestId("header-folded-file");
	await expect(file).toHaveText("non_default_dbu.gds");
	await expect(file).toHaveAttribute("title", "non_default_dbu.gds");
	expect(await page.evaluate((key) => localStorage.getItem(key), FOLD_KEY)).toBe("true");

	// The viewer takes the freed height, and the backing store follows (no stretched or blank strip).
	const freed = expandedHeader - foldedHeader;
	await expect
		.poll(async () => (await canvasState(page)).cssHeight)
		.toBeGreaterThanOrEqual(before.cssHeight + freed - 2);
	await expect
		.poll(async () => {
			const s = await canvasState(page);
			return Math.abs(s.backingHeight - Math.round(s.cssHeight * s.dpr));
		})
		.toBeLessThanOrEqual(1);

	await page.reload();
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await expect(page.getByTestId("header-fold-toggle")).toHaveAttribute("aria-expanded", "false");
	expect(await heightOf(page, '[data-testid="app-header"]')).toBeLessThanOrEqual(32);

	await page.getByTestId("header-fold-toggle").click();
	await expect(page.getByTestId("header-fold-toggle")).toHaveAttribute("aria-expanded", "true");
	await expect(header.getByText("Collaborative GDSII Viewer")).toBeVisible();
	expect(await page.evaluate((key) => localStorage.getItem(key), FOLD_KEY)).toBe("false");
	expect(errors(consoleMessages)).toEqual([]);
});

test("help modal opens with H and lists the current features", async ({
	page,
	consoleMessages,
}) => {
	await suppressWelcome(page);
	await page.goto("/");
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	const modal = page.getByTestId("help-modal");
	await expect(modal).toHaveCount(0);
	await page.keyboard.press("h");
	await expect(modal).toBeVisible();
	await expect(modal).toContainText("Cycle fill: solid, pattern, outline");
	await expect(modal).toContainText("folds it to a slim bar");
	await expect(modal).toContainText("Reset Position in its menu puts it back");

	const sections: Array<[string, string]> = [
		["side-panel", "double-click the edge to reset the width"],
		["selection", "goes up one level"],
		["layers", "it folds to a rail when there is no room"],
		[
			"lvs",
			"In the LVS view, drag the divider between the Hierarchy/Report column and the schematic to resize it.",
		],
		["measurement", "Maximum 50 measurements"],
		["comments", "Hold C (500ms)"],
		["mobile", "Tap a shape to select it"],
		["collaboration", "Broadcast viewport"],
		["url", "?embed=true"],
	];
	for (const [id, text] of sections) {
		await expect(modal).not.toContainText(text);
		await page.getByTestId(`help-section-${id}`).click();
		await expect(modal).toContainText(text);
	}
	// Stale entry removed: the app has no click-to-highlight for measurements.
	await expect(modal).not.toContainText("Click completed measurement");

	await page.keyboard.press("Escape");
	await expect(modal).toHaveCount(0);
	expect(errors(consoleMessages)).toEqual([]);
});

test("review screenshots: desktop 1440 x 900 at DPR 2, phone 390 x 844, iPad", async ({
	browser,
	page,
}, testInfo) => {
	test.skip(!screenshotDir, "set HEADER_HELP_SCREENSHOT_DIR to write review screenshots");
	test.skip(!existsSync(infineraPath), `Infinera layout not cached at ${infineraPath}`);
	test.setTimeout(60_000);
	const dir = screenshotDir as string;
	await mkdir(dir, { recursive: true });
	const gds = await readFile(infineraPath);
	const lyp = await readFile(infineraLypPath);

	async function prepare(target: Page) {
		await suppressWelcome(target);
		await target.route(
			(u) => u.pathname === "/__e2e_fixture__/infinera_pic.lyp",
			(route) => route.fulfill({ body: lyp, contentType: "application/xml" }),
		);
		await target.goto("/?lyp=/__e2e_fixture__/infinera_pic.lyp");
		await loadFixture(target, gds, "infinera_pic_layout.gds");
	}
	const shot = (target: Page, name: string) =>
		target.screenshot({ path: path.join(dir, `${testInfo.project.name}-${name}.png`) });
	const idle = (target: Page) =>
		target.evaluate(() => (window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle());

	if (testInfo.project.name.includes("ipad")) {
		await prepare(page);
		await shot(page, "expanded");
		await page.getByTestId("header-fold-toggle").click();
		await page.waitForTimeout(300);
		await idle(page);
		await shot(page, "folded");
		return;
	}

	const desktop = await browser.newContext({
		viewport: { width: 1440, height: 900 },
		deviceScaleFactor: 2,
	});
	const d = await desktop.newPage();
	await prepare(d);
	await shot(d, "1440-expanded");
	await d.getByTestId("header-fold-toggle").click();
	await d.waitForTimeout(300);
	await idle(d);
	await shot(d, "1440-folded");
	await d.keyboard.press("h");
	for (const id of ["side-panel", "selection", "layers"]) {
		await d.getByTestId(`help-section-${id}`).click();
	}
	await shot(d, "1440-help-1");
	for (const id of ["side-panel", "selection", "layers"]) {
		await d.getByTestId(`help-section-${id}`).click();
	}
	for (const id of ["lvs", "collaboration", "url"]) {
		await d.getByTestId(`help-section-${id}`).click();
	}
	await d.getByTestId("help-section-url").scrollIntoViewIfNeeded();
	await shot(d, "1440-help-2");
	await desktop.close();

	const phone = await browser.newContext({
		viewport: { width: 390, height: 844 },
		deviceScaleFactor: 2,
		hasTouch: true,
		isMobile: true,
	});
	const p = await phone.newPage();
	await prepare(p);
	await shot(p, "phone-expanded");
	await p.getByTestId("header-fold-toggle").click();
	await p.waitForTimeout(300);
	await idle(p);
	await shot(p, "phone-folded");
	await phone.close();
});
