import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page, TestInfo } from "@playwright/test";
import type { GDSJamTestApi } from "../src/lib/testing/e2eTestApi";
import { expect, test } from "./fixtures";

const fixturePath = fileURLToPath(
	new URL("../tests/fixtures/devlog-007/non_default_dbu.gds", import.meta.url),
);
const screenshotDir = process.env.FOOTER_INFO_SCREENSHOT_DIR;

async function screenshot(page: Page, testInfo: TestInfo, name: string) {
	if (!screenshotDir) return;
	await mkdir(screenshotDir, { recursive: true });
	await page.screenshot({ path: path.join(screenshotDir, `${testInfo.project.name}-${name}.png`) });
}

test.beforeEach(async ({ page }) => {
	// Suppress the first-visit help modal so it does not cover the footer.
	await page.addInitScript(() => {
		window.localStorage.setItem("gdsjam_help_modal_seen", "true");
	});
	await page.goto("/");
});

test("footer starts with Created by and the info icon reveals the usage notes", async ({
	page,
}, testInfo) => {
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
	const fixture = Array.from(await readFile(fixturePath));
	await page.evaluate(async (bytes) => {
		const api = window.__GDSJAM_TEST__ as GDSJamTestApi;
		await api.loadFixture(Uint8Array.from(bytes).buffer, "non_default_dbu.gds");
		await api.waitForRenderIdle();
	}, fixture);

	const footer = page.locator(".controls-info");
	await expect(footer).toBeVisible();
	// innerText skips the hidden popover, so this is the visible footer line.
	const visibleText = (await footer.innerText()).trim();
	expect(visibleText).toMatch(
		/^Created by Wentao Jiang\. Read or Contribute to source code on GitHub\./,
	);
	expect(visibleText).toContain("GDSJam ");
	expect(visibleText).not.toContain("Controls");
	expect(visibleText).not.toContain("client-side only");

	const icon = footer.getByRole("button", { name: "Controls and privacy notes" });
	await expect(icon).toBeVisible();
	const tooltip = page.getByRole("tooltip");
	await expect(tooltip).toBeHidden();
	await screenshot(page, testInfo, "footer-closed");

	// Hover (mouse) opens it on desktop; tap pins it on touch devices.
	if (test.info().project.name.includes("ipad")) {
		await icon.tap();
	} else {
		await icon.hover();
	}
	await expect(tooltip).toBeVisible();
	await expect(tooltip).toContainText("Ctrl/Cmd+O");
	await expect(tooltip).toContainText("client-side only");
	await expect(tooltip).toContainText("One finger to pan, two fingers to zoom");
	await expect(icon).toHaveAttribute("aria-describedby", (await tooltip.getAttribute("id")) ?? "");
	// The popover stays inside the viewport.
	const box = await tooltip.boundingBox();
	const viewport = page.viewportSize();
	expect(box).not.toBeNull();
	expect(viewport).not.toBeNull();
	if (box && viewport) {
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.y).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
	}
	await screenshot(page, testInfo, "footer-open");

	await page.keyboard.press("Escape");
	await expect(tooltip).toBeHidden();

	if (testInfo.project.name.includes("ipad")) {
		// Tap toggles: open, then a second tap closes.
		await icon.tap();
		await expect(tooltip).toBeVisible();
		await icon.tap();
		await expect(tooltip).toBeHidden();
	}
});

test("embed mode has no footer", async ({ page }) => {
	await page.goto("/?embed=true");
	await expect(page.locator(".app-main")).toBeVisible();
	await expect(page.locator(".controls-info")).toHaveCount(0);
	await expect(page.getByRole("button", { name: "Controls and privacy notes" })).toHaveCount(0);
});

test("info popover opens on keyboard focus and closes on Escape", async ({ page }) => {
	const icon = page.getByRole("button", { name: "Controls and privacy notes" });
	const tooltip = page.getByRole("tooltip");
	await page.mouse.move(0, 0);
	// Tab until the info icon receives keyboard focus.
	for (let i = 0; i < 60; i++) {
		await page.keyboard.press("Tab");
		if (await icon.evaluate((el) => el === document.activeElement)) break;
	}
	await expect(icon).toBeFocused();
	await expect(tooltip).toBeVisible();
	await expect(tooltip).toContainText("Ctrl/Cmd+O");
	await page.keyboard.press("Escape");
	await expect(tooltip).toBeHidden();
});
