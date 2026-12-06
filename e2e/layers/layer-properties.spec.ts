/**
 * Layer properties (KLayout `.lyp`) in the real app (DevLog-008-09): the Infinera example applies
 * its file by default, a `.lyp` from the Files tab, `?lyp=`, the panel picker, drag-drop, reset.
 *
 * No network: the Hugging Face URLs are served from the git-ignored cache
 * (`artifacts/devlog-008/cache/`, override with GDSJAM_E2E_CACHE) and committed fixtures. The
 * Infinera test is skipped when the cached GDS is absent. Panel screenshots go to
 * LAYERS_SCREENSHOT_DIR when set.
 */
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page, TestInfo } from "@playwright/test";
import type { GDSJamTestApi } from "../../src/lib/testing/e2eTestApi";
import { expect, test } from "../fixtures";

const repo = (rel: string) => fileURLToPath(new URL(`../../${rel}`, import.meta.url));
const cacheDir =
	process.env.GDSJAM_E2E_CACHE ??
	fileURLToPath(new URL("../../artifacts/devlog-008/cache/", import.meta.url));
const infineraGdsPath = path.resolve(cacheDir, "infinera_pic_layout.gds");
// the real Infinera file (symlinked into the cache), else the committed copy
const infineraLypPath = existsSync(path.resolve(cacheDir, "infinera_pic.lyp"))
	? path.resolve(cacheDir, "infinera_pic.lyp")
	: repo("tests/fixtures/devlog-008/infinera_pic.lyp");
const smallGdsPath = repo("tests/fixtures/devlog-007/non_default_dbu.gds"); // layers 1/7 and 2/0
const lvsMiniPath = repo("tests/fixtures/devlog-008/lvs-mini.lvs.json");

const HF = "https://huggingface.co/datasets/jwt625/gdsii/resolve/main";
const GDS_URL = `${HF}/infinera_pic_layout_20261205.gds`;
const LVS_URL = `${HF}/infinera_pic_layout_20261205.lvs.json`;
const LYP_URL = `${HF}/infinera_pic_layout_20261205.lyp`;
const TEST_HOST = "https://layers.example.test";

const SMALL_LYP = `<?xml version="1.0" encoding="utf-8"?>
<layer-properties>
 <properties>
  <name>Waveguides</name>
  <source>*/*@*</source>
  <group-members>
   <fill-color>#ff8000</fill-color>
   <dither-pattern>I5</dither-pattern>
   <name>Rib core</name>
   <source>1/7@1</source>
  </group-members>
 </properties>
 <properties>
  <fill-color>#3070ff</fill-color>
  <visible>false</visible>
  <name>Heater</name>
  <source>2/0@1</source>
 </properties>
 <properties>
  <name>Not here</name>
  <source>99/0@1</source>
 </properties>
</layer-properties>
`;

const screenshotDir = process.env.LAYERS_SCREENSHOT_DIR;
let rendererKind: "webgl" | "pixi" = "webgl";

async function shotPanel(page: Page, testInfo: TestInfo, name: string): Promise<void> {
	if (!screenshotDir) return;
	await mkdir(screenshotDir, { recursive: true });
	const base = `${rendererKind}-${testInfo.project.name}-${name}`;
	await page
		.getByTestId("layer-panel")
		.screenshot({ path: path.join(screenshotDir, `${base}-panel.png`) });
	await page.screenshot({ path: path.join(screenshotDir, `${base}-page.png`) });
}

function consoleErrors(messages: string[]): string[] {
	return messages.filter(
		(line) =>
			line.startsWith("[error]") &&
			!line.includes("VITE_FILE_SERVER_URL is not configured") &&
			// expected failures in the error-path test
			!line.includes("Failed to load resource"),
	);
}

async function serve(page: Page, files: Record<string, { body: Buffer; type: string }>) {
	await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, async (route) => {
		const hit = files[route.request().url()];
		if (!hit) return route.abort();
		return route.fulfill({
			status: 200,
			contentType: hit.type,
			headers: { "access-control-allow-origin": "*", "content-length": String(hit.body.length) },
			body: hit.body,
		});
	});
}

async function waitIdle(page: Page, timeoutMs = 120_000) {
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	rendererKind = await page.evaluate(() =>
		(window.__GDSJAM_TEST__ as GDSJamTestApi).getRendererKind(),
	);
	await page.waitForFunction(() => {
		const api = window.__GDSJAM_TEST__ as GDSJamTestApi | undefined;
		return !!api;
	});
	await page.evaluate(async (t) => {
		await (window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: t });
	}, timeoutMs);
}

/** The layer panel is hidden by default below 1024 px (iPad); L shows it. */
async function showLayerPanel(page: Page) {
	const panel = page.getByTestId("layer-panel");
	if (!(await panel.isVisible())) {
		await page.getByTestId("viewer-canvas").click({ position: { x: 5, y: 5 } });
		await page.keyboard.press("l");
	}
	await expect(panel).toBeVisible();
}

/** Last `layer-visibility-changed` detail seen by the page. */
function lastVisibilityEvent(page: Page): Promise<Record<string, boolean> | null> {
	return page.evaluate(() => {
		const w = window as unknown as { __lypVisEvents?: Record<string, boolean>[] };
		return w.__lypVisEvents?.at(-1) ?? null;
	});
}

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem("gdsjam_help_modal_seen", "true");
		localStorage.removeItem("layer-panel-state");
		const w = window as unknown as { __lypVisEvents: Record<string, boolean>[] };
		w.__lypVisEvents = [];
		window.addEventListener("layer-visibility-changed", (e) => {
			w.__lypVisEvents.push({ ...(e as CustomEvent).detail.visibility });
		});
	});
});

test("Infinera example applies its layer properties: names, groups, hidden layers", async ({
	page,
	consoleMessages,
}, testInfo) => {
	test.skip(!existsSync(infineraGdsPath), `Infinera GDS not cached in ${cacheDir}`);
	test.setTimeout(300_000);
	const lvs = JSON.parse(await readFile(lvsMiniPath, "utf8"));
	lvs.design.topCell = "infinera_pic";
	await serve(page, {
		[GDS_URL]: { body: await readFile(infineraGdsPath), type: "application/octet-stream" },
		[LVS_URL]: { body: Buffer.from(JSON.stringify(lvs)), type: "application/json" },
		[LYP_URL]: { body: await readFile(infineraLypPath), type: "application/xml" },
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
	await waitIdle(page, 240_000);
	await showLayerPanel(page);

	const panel = page.getByTestId("layer-panel");
	await expect(page.getByTestId("layer-properties-summary")).toContainText("Infinera", {
		timeout: 20_000,
	});
	await expect(page.getByTestId("layer-properties-summary")).toContainText("26 styled");
	await expect(panel.getByTestId("layer-section")).toHaveCount(4);
	expect(
		await panel
			.getByTestId("layer-section")
			.evaluateAll((els) => els.map((e) => e.getAttribute("data-section"))),
	).toEqual(["Optical", "Active and doping", "Metal and via", "Die and markers"]);
	const wg = page.getByTestId("layer-row-1-0");
	await expect(wg.getByTestId("layer-name")).toHaveText("WG - waveguide core");
	await expect(wg).toContainText("1/0");
	await expect(wg).toHaveAttribute("title", /Group: Optical/);

	// default-hidden layers
	const hidden = ["83-0", "84-0", "85-0", "87-0", "88-0", "90-0"];
	for (const k of hidden)
		await expect(
			page.getByTestId(`layer-row-${k}`).locator("input[type=checkbox]"),
		).not.toBeChecked();
	await expect(wg.locator("input[type=checkbox]")).toBeChecked();
	const vis = await lastVisibilityEvent(page);
	expect(vis).not.toBeNull();
	for (const k of hidden) expect(vis?.[k.replace("-", ":")], k).toBe(false);
	expect(vis?.["1:0"]).toBe(true);
	await expect(page.locator(".error-toast")).toHaveCount(0);
	await shotPanel(page, testInfo, "infinera");

	// the renderer really hides them (the file can arrive before the renderer exists)
	if (rendererKind === "webgl") {
		const drawn = () =>
			page.evaluate(async () => {
				const api = window.__GDSJAM_TEST__ as GDSJamTestApi;
				await api.waitForRenderIdle({ timeoutMs: 60_000 });
				await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
				return Number(api.getRendererMetrics()?.visiblePolygons ?? 0);
			});
		const withHidden = await drawn();
		await panel.getByRole("button", { name: "Show All" }).click();
		await expect.poll(drawn, { timeout: 60_000 }).toBeGreaterThan(withHidden);
		// hide the six again by hand: back to the file state
		for (const k of hidden) await page.getByTestId(`layer-row-${k}`).click();
		await expect.poll(drawn, { timeout: 60_000 }).toBe(withHidden);
	}

	// a toggle still goes out on the visibility event
	await wg.click();
	await expect(wg.locator("input[type=checkbox]")).not.toBeChecked();
	expect((await lastVisibilityEvent(page))?.["1:0"]).toBe(false);
	await wg.click();
	expect((await lastVisibilityEvent(page))?.["1:0"]).toBe(true);

	// per-layer pattern picker (only with the pattern registry and a pattern-capable renderer)
	const swatch = page.getByTestId("layer-pattern-1-0");
	if ((await swatch.count()) > 0) {
		await expect(page.getByTestId("layer-fill-pattern")).toHaveAttribute("aria-checked", "true");
		await swatch.click();
		await expect(page.getByTestId("layer-pattern-picker")).toBeVisible();
		await page.getByTestId("pattern-choice-I12").click();
		await expect(page.getByTestId("layer-pattern-picker")).toHaveCount(0);
		await expect(wg).toHaveAttribute("title", /\(I12\)/);
		await expect(wg.locator("input[type=checkbox]")).toBeChecked();
	}

	// search by name and by number
	await page.getByTestId("layer-search").fill("heater");
	await page.getByTestId("layer-search").press("Enter");
	await expect(panel.locator(".layer-item")).toHaveCount(2); // HEATER, VIA1 (by name)
	await page.getByTestId("layer-search").fill("metal and");
	await page.getByTestId("layer-search").press("Enter");
	await expect(panel.locator(".layer-item")).toHaveCount(8); // the whole group
	await page.getByTestId("layer-search").fill("8");
	await page.getByTestId("layer-search").press("Enter");
	await expect(panel.locator(".layer-item")).toHaveCount(10); // 80-89/0
	await page.getByTestId("layer-search").fill("");
	await page.getByTestId("layer-search").press("Enter");
	await expect(panel.locator(".layer-item")).toHaveCount(26);

	expect(consoleErrors(consoleMessages)).toEqual([]);
});

test.describe("other load paths", () => {
	let folder: string;
	test.beforeEach(async () => {
		folder = await mkdtemp(path.join(tmpdir(), "gdsjam-layers-"));
		await mkdir(path.join(folder, "chip"), { recursive: true });
		await writeFile(path.join(folder, "chip", "top.gds"), await readFile(smallGdsPath));
		await writeFile(path.join(folder, "chip", "styles.lyp"), SMALL_LYP);
	});
	test.afterEach(async () => {
		await rm(folder, { recursive: true, force: true });
	});

	async function expectSmallApplied(page: Page) {
		await showLayerPanel(page);
		const core = page.getByTestId("layer-row-1-7");
		await expect(core.getByTestId("layer-name")).toHaveText("Rib core", { timeout: 20_000 });
		await expect(page.getByTestId("layer-row-2-0").getByTestId("layer-name")).toHaveText("Heater");
		await expect(
			page.getByTestId("layer-row-2-0").locator("input[type=checkbox]"),
		).not.toBeChecked();
		await expect(page.getByTestId("layer-panel").getByTestId("layer-section")).toHaveCount(1);
		await expect(page.getByTestId("layer-unused-row")).toHaveText(/Not here/);
		expect((await lastVisibilityEvent(page))?.["2:0"]).toBe(false);
	}

	test("Files tab: open a layout, then apply a .lyp; Reset", async ({
		page,
		consoleMessages,
	}, testInfo) => {
		await serve(page, {});
		await page.addInitScript(() => {
			delete (Window.prototype as unknown as Record<string, unknown>).showDirectoryPicker;
			delete (window as unknown as Record<string, unknown>).showDirectoryPicker;
			localStorage.setItem(
				"gdsjam_side_panel",
				JSON.stringify({ collapsed: false, activeTabId: "files", width: 300 }),
			);
		});
		await page.goto("/");
		await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
		const chooser = page.waitForEvent("filechooser");
		await page.getByTestId("side-panel-open-folder").click();
		await (await chooser).setFiles(path.join(folder, "chip"));
		const files = page.getByTestId("side-panel-files");
		await expect(files.getByRole("treeitem")).toHaveCount(2);
		const lypRow = files.locator('[data-path="chip/styles.lyp"]');
		await expect(lypRow).toHaveAttribute("title", /Apply layer properties/);
		await files.locator('[data-path="chip/top.gds"]').click();
		await waitIdle(page);
		await lypRow.click();
		await expectSmallApplied(page);
		await expect(page.getByTestId("layer-properties-summary")).toContainText("styles.lyp");
		await shotPanel(page, testInfo, "files-tab");

		await page.getByTestId("layer-reset").click();
		await expect(page.getByTestId("layer-properties-summary")).toHaveCount(0);
		await expect(page.getByTestId("layer-row-1-7").getByTestId("layer-name")).toHaveText("1/7");
		await expect(page.getByTestId("layer-row-2-0").locator("input[type=checkbox]")).toBeChecked();
		await expect(page.getByTestId("layer-panel").getByTestId("layer-section")).toHaveCount(0);
		expect((await lastVisibilityEvent(page))?.["2:0"]).toBe(true);
		await expect(page.getByTestId("layer-fill-solid")).toHaveAttribute("aria-checked", "true");
		expect(consoleErrors(consoleMessages)).toEqual([]);
	});

	test("?lyp= applies after the ?url= layout loads", async ({ page, consoleMessages }) => {
		await serve(page, {
			[`${TEST_HOST}/top.gds`]: {
				body: await readFile(smallGdsPath),
				type: "application/octet-stream",
			},
			[`${TEST_HOST}/styles.lyp`]: { body: Buffer.from(SMALL_LYP), type: "application/xml" },
		});
		await page.goto(
			`/?url=${encodeURIComponent(`${TEST_HOST}/top.gds`)}&lyp=${encodeURIComponent(`${TEST_HOST}/styles.lyp`)}`,
		);
		await waitIdle(page);
		await expectSmallApplied(page);
		await expect(page.getByTestId("layer-properties-summary")).toContainText(
			`${TEST_HOST}/styles.lyp`,
		);
		expect(consoleErrors(consoleMessages)).toEqual([]);
	});

	test("panel picker and drag-drop; a bad file goes to the error toast", async ({ page }) => {
		await serve(page, {
			[`${TEST_HOST}/top.gds`]: {
				body: await readFile(smallGdsPath),
				type: "application/octet-stream",
			},
		});
		await page.goto(`/?url=${encodeURIComponent(`${TEST_HOST}/top.gds`)}`);
		await waitIdle(page);
		await showLayerPanel(page);

		// bad file through the picker
		await page.getByTestId("layer-lyp-input").setInputFiles({
			name: "broken.lyp",
			mimeType: "application/xml",
			buffer: Buffer.from("<layer-properties><properties>"),
		});
		await expect(page.locator(".error-toast")).toContainText(
			"Layer properties from broken.lyp: line 1: not a valid XML file (column 31: Premature end of data",
		);
		await expect(page.getByTestId("layer-properties-summary")).toHaveCount(0);

		// good file dropped on the viewer
		await page.evaluate((text) => {
			const dt = new DataTransfer();
			dt.items.add(new File([text], "dropped.lyp", { type: "application/xml" }));
			const target = document.querySelector(
				".viewer-wrapper canvas, [data-testid='viewer-canvas']",
			) as HTMLElement;
			target.dispatchEvent(
				new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }),
			);
			target.dispatchEvent(
				new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }),
			);
		}, SMALL_LYP);
		await expectSmallApplied(page);
		await expect(page.getByTestId("layer-properties-summary")).toContainText("dropped.lyp");
	});
});
