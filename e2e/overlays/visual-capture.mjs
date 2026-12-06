#!/usr/bin/env node
/**
 * Overlay and minimap visual capture (DevLog-008-03).
 *
 * Drives a running dev server (VITE_E2E=true) on E2E_PORT and saves full-viewport and cropped
 * screenshots of the grid, scale bar, coordinate readout, FPS counter, measurement overlay and
 * minimap. Run it before and after a renderer change with the same arguments and compare.
 *
 * Usage:
 *   E2E_PORT=48131 node e2e/overlays/visual-capture.mjs --label before --out artifacts/devlog-008/<run-id>
 *     [--layout path/to/file.gds] (default: committed fixtures plus the cached Infinera layout if present)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const ROOT = resolve(new URL("../..", import.meta.url).pathname);
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
	const i = argv.indexOf(name);
	return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback;
};
const label = arg("--label", "capture");
const outDir = resolve(arg("--out", join(ROOT, "artifacts/devlog-008/overlay-capture")));
const port = Number(process.env.E2E_PORT ?? 4173);
const baseURL = `http://127.0.0.1:${port}`;

const layouts = [];
const explicit = arg("--layout", null);
if (explicit) {
	layouts.push(resolve(explicit));
} else {
	layouts.push(join(ROOT, "tests/fixtures/devlog-007/transformed_sref.gds"));
	layouts.push(join(ROOT, "tests/fixtures/devlog-007/skewed_aref.gds"));
	const infinera = join(ROOT, "artifacts/devlog-008/cache/infinera_pic_layout.gds");
	if (existsSync(infinera)) layouts.push(infinera);
}

mkdirSync(outDir, { recursive: true });
const log = [];
const note = (line) => {
	const stamped = `${new Date().toISOString()} ${line}`;
	log.push(stamped);
	console.log(stamped);
};

async function captureLayout(browser, file) {
	const id = basename(file).replace(/\.gds$/, "");
	const context = await browser.newContext({
		viewport: { width: 1440, height: 900 },
		deviceScaleFactor: 2,
	});
	const page = await context.newPage();
	const errors = [];
	page.on("console", (msg) => {
		if (msg.type() === "error") errors.push(msg.text());
	});
	page.on("pageerror", (error) => errors.push(String(error)));
	const bytes = readFileSync(file);
	await page.route("**/__capture__/layout.gds", (route) =>
		route.fulfill({ status: 200, body: bytes, contentType: "application/octet-stream" }),
	);
	await page.goto(baseURL);
	await page.evaluate(() => {
		localStorage.clear();
		localStorage.setItem("gdsjam_help_modal_seen", "true");
	});
	await page.reload();
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await page.evaluate(async (name) => {
		const api = window.__GDSJAM_TEST__;
		const response = await fetch("/__capture__/layout.gds");
		await api.loadFixture(await response.arrayBuffer(), name);
		if (api.getRenderScope().selection.mode === "required") {
			// Same rule as scripts/devlog-008/bench_viewer.mjs: the single real top cell, else Show all.
			const real = (api.getFileStatistics()?.topCellNames ?? []).filter(
				(cell) => !cell.startsWith("$$$") && !cell.includes("CONTEXT_INFO"),
			);
			api.selectRenderScope(real.length === 1 ? real[0] : null);
		}
		await api.waitForRenderIdle({ timeoutMs: 120_000 });
	}, basename(file));
	await page.waitForTimeout(3000);
	await page
		.evaluate(() => window.__GDSJAM_TEST__.waitForRenderIdle({ timeoutMs: 20_000 }))
		.catch(() => note(`${basename(file)}: second render-idle wait timed out; continuing`));
	await page.evaluate(() => window.__GDSJAM_TEST__.fitToView());
	await page.waitForTimeout(1200);

	// Cursor at a fixed screen position for the coordinate readout.
	await page.mouse.move(700, 450);
	await page.waitForTimeout(700);
	const box = await page.getByTestId("viewer-canvas").boundingBox();
	const shot = async (name, clip) => {
		const path = join(outDir, `${id}-${name}-${label}.png`);
		await page.screenshot({ path, clip, timeout: 180_000 });
		return path;
	};
	await shot("fit");
	// Keyboard shortcuts are ignored while a form control (top-cell select) has focus.
	await page.evaluate(() =>
		document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined,
	);
	// Hide the layer panel (L) so it cannot cover the minimap, then the minimap (short M) so
	// the readouts are not covered.
	await page.keyboard.press("l");
	await page.waitForTimeout(500);
	const minimap = page.locator(".minimap-panel");
	if (await minimap.isVisible()) {
		await minimap.screenshot({
			path: join(outDir, `${id}-minimap-${label}.png`),
			timeout: 180_000,
		});
	}
	await page.keyboard.press("m");
	await page.waitForTimeout(700);
	await shot("viewer-clean", box);
	await shot("fps", { x: box.x + box.width - 200, y: box.y, width: 200, height: 60 });
	await shot("coords", {
		x: box.x + box.width - 300,
		y: box.y + box.height - 50,
		width: 300,
		height: 50,
	});
	await shot("scalebar", { x: box.x, y: box.y + box.height - 70, width: 300, height: 70 });

	// Zoomed view: grid spacing and scale bar change.
	const bounds = await page.evaluate(() => window.__GDSJAM_TEST__.getWorldViewport());
	const w = bounds.maxX - bounds.minX;
	const h = bounds.maxY - bounds.minY;
	await page.evaluate((b) => window.__GDSJAM_TEST__.setWorldViewport(b), {
		minX: bounds.minX + w * 0.4,
		minY: bounds.minY + h * 0.4,
		maxX: bounds.minX + w * 0.55,
		maxY: bounds.minY + h * 0.55,
	});
	await page.waitForTimeout(1500);
	await page.mouse.move(701, 451);
	await page.mouse.move(700, 450);
	await page.waitForTimeout(300);
	await shot("zoom", box);
	await page.evaluate(() => window.__GDSJAM_TEST__.fitToView());
	await page.waitForTimeout(1200);

	// Measurement mode: hold M, then one completed measurement, one shift-snapped measurement
	// and one in-progress measurement following the cursor.
	await page.keyboard.down("m");
	await page.waitForTimeout(700);
	await page.keyboard.up("m");
	await page.waitForTimeout(300);
	await page.mouse.click(500, 300);
	await page.mouse.click(900, 600);
	await page.mouse.click(400, 700);
	await page.keyboard.down("Shift");
	await page.mouse.move(800, 760);
	await page.mouse.click(800, 760);
	await page.keyboard.up("Shift");
	await page.mouse.click(1000, 250);
	await page.mouse.move(1150, 420);
	await page.waitForTimeout(400);
	await shot("measure", box);

	// Grid off (Escape leaves measurement mode first; G toggles the grid).
	await page.keyboard.press("Escape");
	await page.keyboard.press("g");
	await page.waitForTimeout(400);
	await shot("gridoff", box);
	note(
		`${id}: captured (${errors.length} console errors)${errors.length ? ` ${errors.join(" | ")}` : ""}`,
	);
	await context.close();
}

const browser = await chromium.launch();
try {
	for (const file of layouts) await captureLayout(browser, file);
} finally {
	await browser.close();
}
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "");
writeFileSync(join(outDir, `capture-${label}-${stamp}.log`), `${log.join("\n")}\n`);
