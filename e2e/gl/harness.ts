import { expect, type Page, type TestInfo } from "@playwright/test";

/** Run id for raw artifacts: GL_RUN_ID or an ISO-like timestamp. */
export const RUN_ID =
	process.env.GL_RUN_ID ?? `w2-gl-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`;
export const ARTIFACT_DIR = `artifacts/devlog-008/${RUN_ID}`;

export const SCENES = [
	"aref-1000x100",
	"deep-8",
	"far-2e31",
	"transforms",
	"tiny-cells",
	"skewed-aref",
	"flat-30mm",
] as const;
export type SceneName = (typeof SCENES)[number];

export function onlyGlProject(testInfo: TestInfo): void {
	// The root config also collects e2e/**. These specs need GPU-backed Chromium,
	// DPR 2 and serial workers, so they run only under e2e/gl/playwright.config.ts.
	testInfo.skip(testInfo.project.name !== "chromium-gl", "run with -c e2e/gl/playwright.config.ts");
}

export async function openHarness(
	page: Page,
	scene: SceneName | "layers-8",
	query = "",
): Promise<void> {
	const errors: string[] = [];
	page.on("pageerror", (error) => errors.push(error.message));
	await page.goto(`/gl-harness.html?scene=${scene}${query}`);
	await page.waitForSelector("body[data-ready='1']", { timeout: 30_000 });
	await idle(page);
	expect(errors).toEqual([]);
}

export async function idle(page: Page): Promise<void> {
	await page.evaluate(() => window.__GL_HARNESS__?.whenIdle());
}

export async function loadScene(page: Page, scene: SceneName): Promise<void> {
	await page.evaluate((name) => window.__GL_HARNESS__?.loadScene(name), scene);
	await idle(page);
}
