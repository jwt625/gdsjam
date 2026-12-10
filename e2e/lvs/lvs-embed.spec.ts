/**
 * The app inside an iframe on another site (DevLog-008-23): the iframe URL's `lvsmode` / `lvssel`
 * open the LVS view with that selection (read once, the iframe URL is never written), the parent's
 * `gdsjam:lvsSelect` changes it, and a selection made by the user reaches the parent as
 * `gdsjam:lvsSelection`.
 *
 * No network: the Infinera example files are served from the git-ignored cache
 * (`artifacts/devlog-008/cache/`, override with GDSJAM_E2E_CACHE). Skipped when they are absent.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Frame, Page } from "@playwright/test";
import { expect as baseExpect, test } from "../fixtures";

const expect = baseExpect.configure({ timeout: 20_000 });

const cacheDir =
	process.env.GDSJAM_E2E_CACHE ??
	fileURLToPath(new URL("../../artifacts/devlog-008/cache/", import.meta.url));
const gdsPath = path.resolve(cacheDir, "infinera_pic_layout.gds");
const manifestPath = path.resolve(cacheDir, "infinera_pic.lvs.json");
const lypPath = fileURLToPath(
	new URL("../../tests/fixtures/devlog-008/infinera_pic.lyp", import.meta.url),
);
const HF = "https://huggingface.co/datasets/jwt625/gdsii/resolve/main";
/** A layout and side files that are not an example's (for `loadFile` with `lvsUrl` / `lypUrl`). */
const OTHER = "https://files.example.test/designs";
const COMP = "tx1_gain";

test.skip(
	!existsSync(gdsPath) || !existsSync(manifestPath),
	`Infinera GDS or manifest not cached in ${cacheDir}`,
);

/**
 * The parent page (`embed-parent.html`, served by the dev server) on another origin with the app
 * in an iframe; it records the app's messages. The parent is `localhost` and the app `127.0.0.1`
 * (same server): cross-origin, and both loopback, so Chromium's local-network-access check does
 * not block the iframe.
 */
async function openParent(page: Page, base: string, search: string): Promise<Frame> {
	const served: Record<string, { body: Buffer; type: string }> = {
		[`${HF}/infinera_pic_layout_20261205.gds`]: {
			body: await readFile(gdsPath),
			type: "application/octet-stream",
		},
		[`${HF}/infinera_pic_layout_20261205.lvs.json`]: {
			body: await readFile(manifestPath),
			type: "application/json",
		},
		[`${HF}/infinera_pic_layout_20261205.lyp`]: {
			body: await readFile(lypPath),
			type: "application/xml",
		},
		[`${OTHER}/chip.gds`]: { body: await readFile(gdsPath), type: "application/octet-stream" },
		[`${OTHER}/chip.lvs.json`]: { body: await readFile(manifestPath), type: "application/json" },
		[`${OTHER}/chip.lyp`]: { body: await readFile(lypPath), type: "application/xml" },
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
	const parent = `${base.replace("127.0.0.1", "localhost")}/e2e/lvs/embed-parent.html`;
	await page.goto(`${parent}?src=${encodeURIComponent(`${base}/${search}`)}`);
	const handle = await page.locator("#gdsjam").elementHandle();
	const frame = await handle?.contentFrame();
	if (!frame) throw new Error("no iframe");
	return frame;
}

function messages(
	page: Page,
): Promise<{ type: string; sel?: string | null; mode?: string; url?: string }[]> {
	return page.evaluate(() => (window as unknown as { __msgs: never[] }).__msgs);
}

/** Send a message from the parent page to the app. */
function post(page: Page, message: Record<string, unknown>): Promise<void> {
	return page.evaluate((m) => {
		(document.getElementById("gdsjam") as HTMLIFrameElement).contentWindow?.postMessage(m, "*");
	}, message);
}

test("embedded: iframe URL selection, parent lvsSelect, user selection posted to the parent", async ({
	page,
}, testInfo) => {
	test.skip(testInfo.project.name.includes("ipad"), "iframe message flow is device independent");
	test.setTimeout(60_000);
	const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as {
		components: { id: string; name: string; layout: { paths: string[] } }[];
	};
	const comp = manifest.components.find((c) => c.id === COMP);
	const compPath = comp?.layout.paths[0];
	if (!comp || !compPath) throw new Error(`${COMP} has no layout path in the manifest`);

	const base = testInfo.project.use.baseURL as string;
	const search = `?example=infinera-pic&sidepanel=1&lvsmode=category&lvssel=${encodeURIComponent(`comp:${COMP}`)}`;
	const frame = await openParent(page, base, search);
	const app = page.frameLocator("#gdsjam");

	// 1. The LVS view opens by itself with the linked mode and selection; the layout highlights it.
	const view = app.getByTestId("lvs-view");
	await expect(view).toHaveAttribute("data-pin", `comp:${COMP}`, { timeout: 45_000 });
	await expect(view).toHaveAttribute("data-mode", "category");
	await frame.waitForFunction((p) => {
		const h = (
			window as unknown as {
				__GDSJAM_LVS__?: { probe: { activeHighlight: readonly { paths: string[] }[] } };
			}
		).__GDSJAM_LVS__;
		return !!h && h.probe.activeHighlight.some((s) => s.paths.includes(p));
	}, compPath);
	// read once: the iframe's URL is not written
	await page.waitForTimeout(400);
	expect(await frame.evaluate(() => location.search)).toBe(search);
	expect((await messages(page)).map((m) => m.type)).toContain("gdsjam:ready");
	// no FPS / memory readout in an embed
	await expect(app.getByTestId("overlay-canvas")).toHaveAttribute("data-fps-rect", "");

	// 2. The parent selects: mode and selection change, nothing is echoed back.
	await post(page, { type: "gdsjam:lvsSelect", sel: "hier:tx1_te", mode: "component" });
	await expect(view).toHaveAttribute("data-pin", "hier:tx1_te");
	await expect(view).toHaveAttribute("data-mode", "component");
	expect((await messages(page)).filter((m) => m.type === "gdsjam:lvsSelection")).toEqual([]);

	// 3. The user selects in the tree: the parent receives the selection.
	await app.getByTestId("lvs-tree").getByRole("searchbox").fill(comp.name);
	await app
		.getByTestId("lvs-tree")
		.getByRole("treeitem", { name: comp.name, exact: false })
		.first()
		.click();
	await expect(view).not.toHaveAttribute("data-pin", "hier:tx1_te");
	const pinned = await view.getAttribute("data-pin");
	expect(pinned).toBeTruthy();
	await expect
		.poll(async () => (await messages(page)).filter((m) => m.type === "gdsjam:lvsSelection"))
		.toEqual([{ type: "gdsjam:lvsSelection", sel: pinned, mode: "component" }]);
	expect(await frame.evaluate(() => location.search)).toBe(search);
});

test("embedded: loadFile with side files and lvsSelect before the view is open, rendered, LVS tab by default, openExample", async ({
	page,
}, testInfo) => {
	test.skip(testInfo.project.name.includes("ipad"), "iframe message flow is device independent");
	test.setTimeout(60_000);
	const base = testInfo.project.use.baseURL as string;
	await openParent(page, base, "?sidepanel=1");
	const app = page.frameLocator("#gdsjam");
	await expect
		.poll(async () => (await messages(page)).map((m) => m.type))
		.toContain("gdsjam:ready");

	// 1. A layout with its manifest and layer properties from URLs no example has, and a selection
	// sent before any view exists (kept, applied when the LVS view opens).
	await post(page, {
		type: "gdsjam:loadFile",
		url: `${OTHER}/chip.gds`,
		lvsUrl: `${OTHER}/chip.lvs.json`,
		lypUrl: `${OTHER}/chip.lyp`,
	});
	await post(page, { type: "gdsjam:lvsSelect", sel: "hier:tx1_te", mode: "subsystem" });
	await expect
		.poll(async () => (await messages(page)).find((m) => m.type === "gdsjam:fileLoaded")?.url, {
			timeout: 45_000,
		})
		.toBe(`${OTHER}/chip.gds`);
	await expect(app.getByTestId("layer-properties-summary")).toContainText(`${OTHER}/chip.lyp`);
	const view = app.getByTestId("lvs-view");
	await expect(view).toHaveAttribute("data-pin", "hier:tx1_te", { timeout: 45_000 });
	await expect(view).toHaveAttribute("data-mode", "subsystem");

	// 2. rendered: after fileLoaded, once the loading overlay is gone.
	await expect
		.poll(async () => (await messages(page)).filter((m) => m.type === "gdsjam:rendered"))
		.toEqual([{ type: "gdsjam:rendered", fileName: "chip.gds" }]);
	const order = (await messages(page)).map((m) => m.type);
	expect(order.indexOf("gdsjam:rendered")).toBeGreaterThan(order.indexOf("gdsjam:fileLoaded"));
	await expect(app.locator(".loading-overlay")).toHaveCount(0);
	const lag = await page.evaluate(() => {
		const w = window as unknown as { __msgs: { type: string }[]; __times: number[] };
		const t = (type: string) => w.__times[w.__msgs.findIndex((m) => m.type === type)] ?? 0;
		return t("gdsjam:rendered") - t("gdsjam:fileLoaded");
	});
	testInfo.annotations.push({
		type: "fileLoaded to rendered",
		description: `${Math.round(lag)} ms`,
	});

	// 3. Invalid requests answer with an error; openExample loads a built-in example.
	await post(page, { type: "gdsjam:lvsSelect", sel: "tx1_te" });
	await post(page, { type: "gdsjam:openExample", id: "no-such-example" });
	await expect
		.poll(async () => (await messages(page)).filter((m) => m.type === "gdsjam:error").length)
		.toBe(2);
	// 4. With another tab shown, an example with a manifest opens the LVS tab again by default.
	await app.getByTestId("side-panel-tab-examples").click();
	await expect(app.getByTestId("lvs-dock")).toHaveCount(0);
	await post(page, { type: "gdsjam:openExample", id: "infinera-pic" });
	await expect
		.poll(
			async () =>
				(await messages(page)).filter((m) => m.type === "gdsjam:fileLoaded").map((m) => m.url),
			{ timeout: 45_000 },
		)
		.toEqual([`${OTHER}/chip.gds`, `${HF}/infinera_pic_layout_20261205.gds`]);
	await expect(app.getByTestId("side-panel-tab-lvs")).toHaveAttribute("aria-pressed", "true");
	await expect(app.getByTestId("lvs-dock")).toBeVisible();
	await expect
		.poll(async () => (await messages(page)).filter((m) => m.type === "gdsjam:rendered").length)
		.toBe(2);
});
