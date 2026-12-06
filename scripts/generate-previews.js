#!/usr/bin/env node
/**
 * Preview Generator Script
 *
 * Loads each example layout in the real viewer (Playwright, Chromium) and saves a
 * screenshot of the canvas as the example's preview thumbnail.
 *
 * The example list comes from src/lib/examples/examples.ts (no second copy here).
 * Node 23.6+ strips TypeScript types natively; on Node 22 pass --experimental-strip-types.
 *
 * Usage:
 *   1. Start the dev server: pnpm dev            (or set GDSJAM_URL to a running viewer)
 *   2. node scripts/generate-previews.js [options]
 *
 * Options:
 *   --only <id,id>        Only these example ids.
 *   --force               Overwrite existing preview files (default: skip existing ones).
 *   --cache-dir <dir>     Serve example files from this local directory instead of the network
 *                         when a file with the same base name exists there.
 *   --file <id>=<path>    Serve one example from a local file (repeatable).
 *   --offline             Fail instead of downloading when no local file is found.
 *
 * Output: public/previews/<file name from previewOverviewUrl>, or <id>.png when unset.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const PREVIEWS_DIR = path.join(ROOT_DIR, "public", "previews");
const EXAMPLES_MODULE = path.join(ROOT_DIR, "src", "lib", "examples", "examples.ts");

const DEV_SERVER_URL = process.env.GDSJAM_URL ?? "http://localhost:5173";
const PREVIEW_WIDTH = 600;
const PREVIEW_HEIGHT = 400;
const DEVICE_SCALE_FACTOR = 2;
const RENDER_SETTLE_MS = 2000;

function parseArgs(argv) {
	const options = { only: null, force: false, cacheDir: null, files: new Map(), offline: false };
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		const next = () => {
			const value = argv[++i];
			if (value === undefined) throw new Error(`Missing value for ${arg}`);
			return value;
		};
		if (arg === "--only") options.only = new Set(next().split(","));
		else if (arg === "--force") options.force = true;
		else if (arg === "--offline") options.offline = true;
		else if (arg === "--cache-dir") options.cacheDir = path.resolve(next());
		else if (arg === "--file") {
			const [id, file] = next().split("=");
			if (!id || !file) throw new Error("--file expects <id>=<path>");
			options.files.set(id, path.resolve(file));
		} else throw new Error(`Unknown option: ${arg}`);
	}
	return options;
}

function previewFileName(example) {
	if (example.previewOverviewUrl) return path.basename(example.previewOverviewUrl);
	return `${example.id}.png`;
}

function localFileFor(example, options) {
	const explicit = options.files.get(example.id);
	if (explicit) return explicit;
	if (!options.cacheDir) return null;
	const candidate = path.join(options.cacheDir, path.basename(new URL(example.url).pathname));
	return fs.existsSync(candidate) ? candidate : null;
}

/**
 * Layouts with several top cells ask which one to render. Pick the single design top cell
 * (ignoring KLayout "$$$CONTEXT_INFO$$$" metadata cells), else show all top cells.
 */
async function chooseTopCell(page) {
	const select = page.locator("[data-testid='top-cell-selector'] select");
	if ((await select.count()) === 0) return;
	const values = await select
		.locator("option")
		.evaluateAll((options) => options.map((option) => option.value));
	const designCells = values.filter((v) => v && v !== "__all__" && !v.startsWith("$$$"));
	const choice = designCells.length === 1 ? designCells[0] : "__all__";
	console.log(`  top cell: ${choice === "__all__" ? "all top cells" : choice}`);
	await select.selectOption(choice);
	await page.waitForFunction(() => !document.querySelector(".loading-overlay"), null, {
		timeout: 120_000,
	});
}

async function generatePreview(browser, example, options) {
	const outputPath = path.join(PREVIEWS_DIR, previewFileName(example));
	if (fs.existsSync(outputPath) && !options.force) {
		console.log(`skip ${example.id}: ${path.relative(ROOT_DIR, outputPath)} exists (use --force)`);
		return;
	}

	const localFile = localFileFor(example, options);
	if (!localFile && options.offline) {
		throw new Error(`No local file for ${example.id} and --offline is set`);
	}

	const context = await browser.newContext({
		viewport: { width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT },
		deviceScaleFactor: DEVICE_SCALE_FACTOR,
	});
	const page = await context.newPage();
	try {
		await page.addInitScript(() => localStorage.setItem("gdsjam_help_modal_seen", "true"));
		if (localFile) {
			const body = fs.readFileSync(localFile);
			await page.route(example.url, (route) =>
				route.fulfill({
					status: 200,
					contentType: "application/octet-stream",
					headers: { "access-control-allow-origin": "*" },
					body,
				}),
			);
			console.log(`${example.id}: serving ${path.basename(localFile)} locally`);
		}

		// Embed mode hides the header, footer and side panel, so the canvas fills the viewport.
		const appUrl = `${DEV_SERVER_URL}/?embed=true&url=${encodeURIComponent(example.url)}`;
		await page.goto(appUrl, { waitUntil: "load", timeout: 60_000 });
		await page.waitForSelector("canvas", { timeout: 60_000 });
		await page.waitForFunction(() => !document.querySelector(".loading-overlay"), null, {
			timeout: 120_000,
		});
		await chooseTopCell(page);
		await page.waitForTimeout(RENDER_SETTLE_MS);

		// Hide panels, prompts and controls drawn over the canvas.
		await page.evaluate(() => {
			const overlays = document.querySelectorAll(
				".viewer-container *:not(canvas), [data-testid='top-cell-selector'], .render-warning",
			);
			for (const element of overlays) {
				element.style.visibility = "hidden";
			}
		});

		await page.locator("canvas").first().screenshot({ path: outputPath });
		console.log(`${example.id}: saved ${path.relative(ROOT_DIR, outputPath)}`);
	} finally {
		await context.close();
	}
}

async function main() {
	const options = parseArgs(process.argv.slice(2));
	const { EXAMPLES } = await import(pathToFileURL(EXAMPLES_MODULE).href);
	const selected = EXAMPLES.filter((example) => !options.only || options.only.has(example.id));
	if (options.only) {
		const known = new Set(EXAMPLES.map((example) => example.id));
		const unknown = [...options.only].filter((id) => !known.has(id));
		if (unknown.length > 0) throw new Error(`Unknown example ids: ${unknown.join(", ")}`);
	}

	try {
		const response = await fetch(DEV_SERVER_URL);
		if (!response.ok) throw new Error(`status ${response.status}`);
	} catch (error) {
		console.error(`Viewer not reachable at ${DEV_SERVER_URL} (${error.message}).`);
		console.error("Start it with `pnpm dev`, or set GDSJAM_URL.");
		process.exit(1);
	}

	fs.mkdirSync(PREVIEWS_DIR, { recursive: true });
	const browser = await chromium.launch({ headless: true });
	let failures = 0;
	try {
		for (const example of selected) {
			try {
				await generatePreview(browser, example, options);
			} catch (error) {
				failures++;
				console.error(`${example.id}: ERROR ${error.message}`);
			}
		}
	} finally {
		await browser.close();
	}
	if (failures > 0) process.exit(1);
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
