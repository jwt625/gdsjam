import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import type { Page, TestInfo } from "@playwright/test";
import type { GDSJamTestApi } from "../../src/lib/testing/e2eTestApi";
import { expect, test } from "../fixtures";

const fixturePath = fileURLToPath(
	new URL("../../tests/fixtures/devlog-007/non_default_dbu.gds", import.meta.url),
);
const INFINERA_URL =
	"https://huggingface.co/datasets/jwt625/gdsii/resolve/main/infinera_pic_layout_20261205.gds";
// The Infinera example also loads its LVS manifest (DevLog-008-05); serve a small one whose top
// cell matches the fixture served in place of the Infinera GDS, so no LVS error is reported.
const INFINERA_LVS_URL =
	"https://huggingface.co/datasets/jwt625/gdsii/resolve/main/infinera_pic_layout_20261205.lvs.json";
const lvsFixturePath = fileURLToPath(
	new URL("../../tests/fixtures/devlog-008/lvs-mini.lvs.json", import.meta.url),
);
// It also loads its layer properties file (DevLog-008-09); serve the committed copy.
const INFINERA_LYP_URL =
	"https://huggingface.co/datasets/jwt625/gdsii/resolve/main/infinera_pic_layout_20261205.lyp";
const lypFixturePath = fileURLToPath(
	new URL("../../tests/fixtures/devlog-008/infinera_pic.lyp", import.meta.url),
);
const TT02_RISCV_URL =
	"https://raw.githubusercontent.com/TinyTapeout/tinytapeout-02/tt02/gds/gregdavill_serv_top.gds.gz";

async function lvsManifestFor(topCell: string): Promise<Buffer> {
	const manifest = JSON.parse(await readFile(lvsFixturePath, "utf8"));
	manifest.design.topCell = topCell;
	return Buffer.from(JSON.stringify(manifest));
}

/** Optional: directory for the review screenshots (not written unless set). */
const screenshotDir = process.env.SIDE_PANEL_SCREENSHOT_DIR;

async function screenshot(page: Page, testInfo: TestInfo, name: string) {
	if (!screenshotDir) return;
	await mkdir(screenshotDir, { recursive: true });
	await page.screenshot({ path: path.join(screenshotDir, `${testInfo.project.name}-${name}.png`) });
}

/** Console errors, minus the Python-editor notice printed when no file server is configured locally. */
function consoleErrors(messages: string[]): string[] {
	return messages.filter(
		(line) =>
			line.startsWith("[error]") && !line.includes("VITE_FILE_SERVER_URL is not configured"),
	);
}

function isTouchProject(testInfo: TestInfo): boolean {
	return testInfo.project.name.includes("ipad");
}

/** Route every request except the dev server; fail the test on unexpected network. */
async function blockExternalNetwork(page: Page, allowed: Record<string, Buffer>) {
	await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, async (route) => {
		const body = allowed[route.request().url()];
		if (body) {
			await route.fulfill({
				status: 200,
				contentType: "application/octet-stream",
				headers: { "access-control-allow-origin": "*", "content-length": String(body.length) },
				body,
			});
		} else {
			await route.abort();
		}
	});
}

async function waitForLayout(page: Page) {
	return page.evaluate(async () => {
		const api = window.__GDSJAM_TEST__ as GDSJamTestApi;
		const diagnostics = await api.waitForRenderIdle({ timeoutMs: 30_000 });
		const digest = await api.getSemanticDigest();
		return { status: diagnostics.status, fileName: digest.snapshot.fileName };
	});
}

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem("gdsjam_help_modal_seen", "true");
	});
});

test("panel opens, collapses, resizes and remembers its width", async ({ page }, testInfo) => {
	await page.goto("/");
	const panel = page.getByTestId("side-panel");
	const content = page.getByTestId("side-panel-content");
	await expect(panel).toBeVisible();

	// No stored state: open on wide windows, collapsed on narrow ones (iPad portrait).
	const viewportWidth = page.viewportSize()?.width ?? 0;
	if (viewportWidth >= 1024) {
		await expect(content).toBeVisible();
	} else {
		await expect(content).toBeHidden();
		await page.getByTestId("side-panel-tab-examples").click();
		await expect(content).toBeVisible();
	}
	await expect(page.getByTestId("side-panel-tab-examples")).toHaveAttribute("aria-pressed", "true");
	await screenshot(page, testInfo, "landing");

	// Clicking the active tab collapses; clicking another tab reopens on that tab.
	await page.getByTestId("side-panel-tab-examples").click();
	await expect(content).toBeHidden();
	await page.getByTestId("side-panel-tab-files").click();
	await expect(content).toBeVisible();
	await expect(page.getByTestId("side-panel-body-files")).toBeVisible();
	await expect(page.getByTestId("side-panel-body-examples")).toBeHidden();
	await page.getByTestId("side-panel-tab-examples").click();

	// Drag the handle 80 px to the right.
	const before = (await content.boundingBox())?.width ?? 0;
	const handle = (await page.getByTestId("side-panel-resize").boundingBox()) ?? {
		x: 0,
		y: 0,
		width: 0,
		height: 0,
	};
	const startX = handle.x + handle.width / 2;
	const startY = handle.y + 200;
	await page.mouse.move(startX, startY);
	await page.mouse.down();
	await page.mouse.move(startX + 40, startY, { steps: 4 });
	await page.mouse.move(startX + 80, startY, { steps: 4 });
	await page.mouse.up();
	const after = (await content.boundingBox())?.width ?? 0;
	expect(after).toBeGreaterThan(before + 70);
	expect(after).toBeLessThan(before + 90);

	const stored = await page.evaluate(() =>
		JSON.parse(localStorage.getItem("gdsjam_side_panel") ?? "{}"),
	);
	expect(stored).toMatchObject({
		collapsed: false,
		activeTabId: "examples",
		width: Math.round(after),
	});

	await page.reload();
	await expect(content).toBeVisible();
	expect(Math.round((await content.boundingBox())?.width ?? 0)).toBe(Math.round(after));

	// The landing page sits beside the panel, not under it.
	const panelBox = await panel.boundingBox();
	const uploadBox = await page.getByTestId("file-upload").boundingBox();
	expect(uploadBox?.x ?? 0).toBeGreaterThanOrEqual((panelBox?.x ?? 0) + (panelBox?.width ?? 0));
});

test("examples tree filters and loads an example through the shared path", async ({
	page,
	consoleMessages,
}, testInfo) => {
	const fixture = await readFile(fixturePath);
	await blockExternalNetwork(page, {
		[INFINERA_URL]: fixture,
		[INFINERA_LVS_URL]: await lvsManifestFor("TOP_NON_DEFAULT_DBU"),
		[INFINERA_LYP_URL]: await readFile(lypFixturePath),
	});
	await page.addInitScript(() => {
		localStorage.setItem(
			"gdsjam_side_panel",
			JSON.stringify({ collapsed: false, activeTabId: "examples", width: 300 }),
		);
	});
	await page.goto("/");
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);

	const examples = page.getByTestId("side-panel-examples");
	await expect(examples.getByRole("treeitem", { name: /reconstructions/ })).toBeVisible();
	await expect(examples.getByRole("treeitem", { name: /tinytapeout/ })).toBeVisible();

	const row = page.getByTestId("side-panel-example-infinera-pic");
	await expect(row).toContainText("Infinera 1.6 Tb/s PIC (reconstruction)");
	await expect(row).toContainText("SCH");
	await expect(row).toContainText("2.04 MB");
	await expect(page.getByTestId("side-panel-example-tt02-riscv")).toContainText("GZ");

	await page.getByTestId("side-panel-examples-search").fill("infinera");
	await expect(examples.getByRole("treeitem")).toHaveCount(3);
	await page.getByTestId("side-panel-examples-search").fill("");
	await expect(page.getByTestId("side-panel-example-tt02-riscv")).toBeVisible();

	if (!isTouchProject(testInfo)) {
		await row.hover();
		const card = page.getByTestId("side-panel-example-card");
		await expect(card).toBeVisible();
		await expect(card).toContainText("evilmonkeyz");
		await expect(card).toContainText("derived reconstruction, educational use");
		await screenshot(page, testInfo, "examples-hover");
		await page.mouse.move(800, 10);
	}

	await row.click();
	const loaded = await waitForLayout(page);
	expect(loaded.fileName).toBe("Infinera_1.6_Tb-s_PIC_(reconstruction).gds");
	await expect(page.getByTestId("viewer-canvas")).toBeVisible();
	await expect(page.getByTestId("side-panel")).toBeVisible();

	// The viewer sits beside the panel.
	const panelBox = await page.getByTestId("side-panel").boundingBox();
	const canvasBox = await page.getByTestId("viewer-canvas").boundingBox();
	expect(canvasBox?.x ?? 0).toBeGreaterThanOrEqual((panelBox?.x ?? 0) + (panelBox?.width ?? 0) - 1);
	await screenshot(page, testInfo, "viewer");

	// Collapsing the panel widens the canvas (viewer-resize reaches the renderer).
	const widthBefore = canvasBox?.width ?? 0;
	await page.getByTestId("side-panel-tab-examples").click();
	await expect
		.poll(async () => (await page.getByTestId("viewer-canvas").boundingBox())?.width ?? 0)
		.toBeGreaterThan(widthBefore + 200);
	await screenshot(page, testInfo, "viewer-collapsed");

	// Unexpected requests to other hosts would have been aborted and logged as errors.
	expect(consoleErrors(consoleMessages)).toEqual([]);
});

test("a gzip example loads via the native decompressor", async ({ page }) => {
	const fixture = await readFile(fixturePath);
	await blockExternalNetwork(page, { [TT02_RISCV_URL]: gzipSync(fixture) });
	await page.addInitScript(() => {
		localStorage.setItem(
			"gdsjam_side_panel",
			JSON.stringify({ collapsed: false, activeTabId: "examples", width: 300 }),
		);
	});
	await page.goto("/");
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await page.getByTestId("side-panel-example-tt02-riscv").click();
	const loaded = await waitForLayout(page);
	expect(loaded.fileName).toBe("RISC-V_SERV_Core.gds");
	expect(loaded.status).toBe("complete");
});

test.describe("files tab", () => {
	let folder: string;

	test.beforeEach(async () => {
		folder = await mkdtemp(path.join(tmpdir(), "gdsjam-sidepanel-"));
		const root = path.join(folder, "layouts");
		const fixture = await readFile(fixturePath);
		await mkdir(path.join(root, "sub"), { recursive: true });
		await mkdir(path.join(root, ".git"), { recursive: true });
		await writeFile(path.join(root, "top.gds"), fixture);
		await writeFile(path.join(root, "sub", "packed.gds.gz"), gzipSync(fixture));
		await writeFile(path.join(root, "design.lvs.json"), "{}");
		await writeFile(path.join(root, "notes.txt"), "not a layout");
		await writeFile(path.join(root, ".git", "hidden.gds"), fixture);
	});

	test.afterEach(async () => {
		await rm(folder, { recursive: true, force: true });
	});

	test("webkitdirectory fallback lists supported files and opens them", async ({
		page,
		consoleMessages,
	}, testInfo) => {
		await blockExternalNetwork(page, {});
		await page.addInitScript(() => {
			// Behave like Firefox/Safari: no File System Access API.
			delete (Window.prototype as unknown as Record<string, unknown>).showDirectoryPicker;
			delete (window as unknown as Record<string, unknown>).showDirectoryPicker;
			localStorage.setItem(
				"gdsjam_side_panel",
				JSON.stringify({ collapsed: false, activeTabId: "files", width: 300 }),
			);
		});
		await page.goto("/");
		await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
		expect(await page.evaluate(() => "showDirectoryPicker" in window)).toBe(false);

		const files = page.getByTestId("side-panel-files");
		await expect(files).toContainText("Open a folder");
		// The button clicks the hidden webkitdirectory input; feed it the folder directly.
		const chooser = page.waitForEvent("filechooser");
		await page.getByTestId("side-panel-open-folder").click();
		await (await chooser).setFiles(path.join(folder, "layouts"));

		const rows = files.getByRole("treeitem");
		await expect(rows).toHaveCount(3);
		await expect(rows.nth(0)).toContainText("sub");
		await expect(rows.nth(1)).toContainText("design.lvs.json");
		// The LVS integration registers a handler for manifests (DevLog-008-05).
		await expect(rows.nth(1)).toBeEnabled();
		await expect(rows.nth(2)).toContainText("top.gds");
		await expect(files).not.toContainText("notes.txt");
		await expect(files).not.toContainText("hidden.gds");

		await rows.nth(0).click();
		const packed = files.locator('[data-path="layouts/sub/packed.gds.gz"]');
		await expect(packed).toContainText("GZ");
		await packed.click();
		const loaded = await waitForLayout(page);
		expect(loaded.fileName).toBe("packed.gds");
		expect(loaded.status).toBe("complete");

		await expect(page.getByTestId("side-panel-recent")).toContainText("packed.gds.gz");
		await screenshot(page, testInfo, "files");
		expect(consoleErrors(consoleMessages)).toEqual([]);
	});

	test("File System Access picker lists folders lazily", async ({ page }) => {
		const fixture = Array.from(await readFile(fixturePath));
		await page.addInitScript((bytes) => {
			const file = (name: string) => ({
				kind: "file",
				name,
				getFile: async () => new File([Uint8Array.from(bytes)], name),
			});
			const dir = (name: string, entries: unknown[]) => ({
				kind: "directory",
				name,
				async *values() {
					for (const entry of entries) yield entry;
				},
			});
			const tree = dir("picked", [
				file("b.gds"),
				dir("nested", [file("c.dxf"), file("readme.md")]),
				dir(".cache", [file("x.gds")]),
				file("a.txt"),
			]);
			Object.defineProperty(window, "showDirectoryPicker", { value: async () => tree });
			localStorage.setItem(
				"gdsjam_side_panel",
				JSON.stringify({ collapsed: false, activeTabId: "files", width: 300 }),
			);
		}, fixture);
		await page.goto("/");
		await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
		await page.getByTestId("side-panel-open-folder").click();

		const rows = page.getByTestId("side-panel-files").getByRole("treeitem");
		await expect(rows).toHaveCount(2);
		await expect(rows.nth(0)).toContainText("nested");
		await expect(rows.nth(1)).toContainText("b.gds");
		await rows.nth(0).click();
		await expect(rows).toHaveCount(3);
		await expect(rows.nth(1)).toContainText("c.dxf");

		await rows.nth(2).click();
		const loaded = await waitForLayout(page);
		expect(loaded.fileName).toBe("b.gds");
	});
});

test("embed mode hides the panel unless requested", async ({ page }) => {
	await page.goto("/?embed=true");
	await expect(page.getByText("GDSJam Embed")).toBeVisible();
	await expect(page.getByTestId("side-panel")).toHaveCount(0);
	await page.goto("/?embed=true&sidepanel=1");
	await expect(page.getByTestId("side-panel")).toBeVisible();
});
