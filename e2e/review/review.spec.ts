/**
 * Review lists in the real app (DevLog-010-00): `?review=`, zoom to a region, layer focus, verdict,
 * comments from the tab and from the canvas, reload, export, drag-drop. No network: the files are
 * committed fixtures (the layout has a 5 nm database unit).
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import type { GDSJamTestApi } from "../../src/lib/testing/e2eTestApi";
import { expect, test } from "../fixtures";

const repo = (rel: string) => fileURLToPath(new URL(`../../${rel}`, import.meta.url));
const gdsPath = repo("tests/fixtures/devlog-007/non_default_dbu.gds");
const reviewPath = repo("tests/fixtures/devlog-010/non_default_dbu.review.json");
const HOST = "https://review.example.test";
const GDS_URL = `${HOST}/non_default_dbu.gds`;
const REVIEW_URL = `${HOST}/non_default_dbu.review.json`;
const UM_PER_DBU = 0.005;

async function open(page: Page, search: string) {
	await page.addInitScript(() => localStorage.setItem("gdsjam_help_modal_seen", "true"));
	await page.route(`${HOST}/**`, async (route) =>
		route.fulfill({
			path: route.request().url() === GDS_URL ? gdsPath : reviewPath,
			headers: { "access-control-allow-origin": "*" },
		}),
	);
	await page.goto(`/?url=${encodeURIComponent(GDS_URL)}${search}`);
	await waitIdle(page);
}

async function waitIdle(page: Page) {
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	await page.evaluate(() =>
		(window.__GDSJAM_TEST__ as GDSJamTestApi).waitForRenderIdle({ timeoutMs: 20_000 }),
	);
}

/** The view in um contains the region, and the region fills a good part of it. */
async function expectViewOn(page: Page, [x0, y0, x1, y1]: [number, number, number, number]) {
	await expect
		.poll(async () => {
			const v = await page.evaluate(() =>
				(window.__GDSJAM_TEST__ as GDSJamTestApi).getWorldViewport(),
			);
			const um = [v.minX, v.minY, v.maxX, v.maxY].map((n) => n * UM_PER_DBU) as [
				number,
				number,
				number,
				number,
			];
			const inside = um[0] <= x0 && um[1] <= y0 && um[2] >= x1 && um[3] >= y1;
			const fill = Math.max((x1 - x0) / (um[2] - um[0]), (y1 - y0) / (um[3] - um[1]));
			return inside && Math.abs(fill - 0.7) < 0.02;
		})
		.toBe(true);
}

test("review a linked list: zoom, layers, answers, reload, export", async ({ page }) => {
	await open(page, `&review=${encodeURIComponent(REVIEW_URL)}`);
	const heads = page.getByTestId("review-item-head");
	await expect(heads).toHaveCount(2);
	await expect(page.getByTestId("review-progress")).toHaveText("0 of 2 reviewed");

	await heads.nth(1).click();
	await expectViewOn(page, [5, 0, 6, 1.5]);
	await expect(page.getByTestId("review-layers")).toHaveCount(0);
	await page.getByTestId("review-previous").click();
	await expectViewOn(page, [1.25, -0.5, 3.75, 2]);
	await expect(page.getByTestId("review-item-body")).toContainText(
		"Its <b>width</b> is an estimate.",
	);

	// layers: only the listed one, still while typing; the switch stays on from item to item
	const hidden = page.evaluate(
		() =>
			new Promise<Record<string, boolean>>((resolve) =>
				window.addEventListener(
					"layer-visibility-changed",
					(e) => resolve((e as CustomEvent).detail.visibility),
					{ once: true },
				),
			),
	);
	await page.getByTestId("review-layers").click();
	expect(await hidden).toEqual({ "1:7": true, "2:0": false });
	await page.getByTestId("review-verdict-wrong").click();
	await page.getByTestId("review-draft").fill("Too wide");
	await expect(page.getByTestId("review-layers")).toHaveAttribute("aria-checked", "true");
	await page.getByTestId("review-draft").press("Enter");
	await expect(page.getByTestId("review-comments")).toContainText("Too wide");

	// a comment placed on the canvas belongs to the selected item
	await expectViewOn(page, [1.25, -0.5, 3.75, 2]);
	await page.getByTestId("review-verdict-wrong").focus();
	await page.keyboard.press("c");
	await expect(page.locator(".viewer-container.comment-mode")).toBeVisible();
	const region = await page.getByTestId("review-region").boundingBox();
	if (!region) throw new Error("no region");
	await page.mouse.click(region.x + region.width * 0.25, region.y + region.height * 0.25);
	await page.locator(".modal-content textarea").fill("This corner");
	await page.locator(".modal-content textarea").press("Enter");
	await expect(page.getByTestId("review-comments")).toContainText("This corner");

	// the next item lists no layers: all are back; the first one again: still only its own
	const visible = () =>
		page.evaluate(() => (window as unknown as { visibility: unknown }).visibility);
	await page.evaluate(() =>
		window.addEventListener("layer-visibility-changed", (e) => {
			(window as unknown as { visibility: unknown }).visibility = (
				e as CustomEvent
			).detail.visibility;
		}),
	);
	await heads.nth(1).click();
	await expect.poll(visible).toEqual({ "1:7": true, "2:0": true });
	await heads.nth(0).click();
	await expect.poll(visible).toEqual({ "1:7": true, "2:0": false });
	await expect(page.getByTestId("review-layers")).toHaveAttribute("aria-checked", "true");
	await page.getByTestId("review-layers").click();
	await expect.poll(visible).toEqual({ "1:7": true, "2:0": true });
	await expect(page.getByTestId("review-layers")).toHaveAttribute("aria-checked", "false");

	await heads.nth(1).click();
	// typed key by key: letters must not reach the viewer shortcuts
	await page.getByTestId("review-draft").pressSequentially("accept");
	await expect(page.locator(".comment-panel")).toHaveCount(0);
	await page.getByTestId("review-draft").fill("not added yet");
	await expect(page.getByTestId("review-progress")).toHaveText("1 of 2 reviewed");

	await page.reload();
	await waitIdle(page);
	await expect(page.getByTestId("review-progress")).toHaveText("1 of 2 reviewed");
	await heads.nth(1).click();
	await expect(page.getByTestId("review-draft")).toHaveValue("not added yet");

	const downloading = page.waitForEvent("download");
	await page.getByTestId("review-export").click();
	const download = await downloading;
	expect(download.suggestedFilename()).toMatch(
		/^non_default_dbu\.review-result_\d{8}_\d{6}\.json$/,
	);
	const result = JSON.parse(await readFile(await download.path(), "utf8"));
	expect(result).toMatchObject({
		schema: "gdsjam-review-result/1",
		layout: { file: "non_default_dbu.gds", size_bytes: (await readFile(gdsPath)).length },
		review: { title: "Two shapes", source: REVIEW_URL },
		general_comments: [],
	});
	const [rectangle, triangle] = result.items;
	expect(rectangle.verdict).toBe("wrong");
	expect(rectangle.comments[0]).toMatchObject({ text: "Too wide", x: 2.5, y: 0.75 });
	expect(rectangle.comments[1].text).toBe("This corner");
	expect(rectangle.comments[1].x).toBeCloseTo(1.875, 1);
	expect(rectangle.comments[1].y).toBeCloseTo(1.375, 1);
	expect(triangle).toMatchObject({
		verdict: null,
		comments: [{ text: "not added yet", draft: true }],
	});
});

test("a dropped list opens the tab; a bad one is reported", async ({ page }) => {
	await open(page, "");
	await expect(page.getByTestId("side-panel-tab-review")).toHaveCount(0);
	const drop = (text: string, name: string) =>
		page.evaluate(
			([body, fileName]) => {
				const dt = new DataTransfer();
				dt.items.add(new File([body as string], fileName as string));
				document
					.querySelector("[data-testid='viewer-canvas']")
					?.dispatchEvent(
						new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }),
					);
			},
			[text, name],
		);
	await drop('{"schema":"other"}', "bad.review.json");
	await expect(page.locator(".error-toast")).toContainText(
		'Review list bad.review.json: "schema" must be "gdsjam-review/1"',
	);
	await expect(page.getByTestId("side-panel-tab-review")).toHaveCount(0);
	await drop(await readFile(reviewPath, "utf8"), "good.review.json");
	await expect(page.getByTestId("review-tab")).toContainText("Two shapes");
});
