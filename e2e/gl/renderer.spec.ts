import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { ARTIFACT_DIR, idle, loadScene, onlyGlProject, openHarness, SCENES } from "./harness";

/** Visual states per scene; screenshots go to the run's artifact folder for review. */
test.describe("WebGL2 renderer harness", () => {
	test("screenshots of every scene: fit, zoom, pan, outline, highlight + spotlight", async ({
		page,
	}, testInfo) => {
		onlyGlProject(testInfo);
		const dir = `${ARTIFACT_DIR}/screens`;
		mkdirSync(dir, { recursive: true });
		await openHarness(page, "deep-8");
		const highlightPaths: Record<(typeof SCENES)[number], string> = {
			"aref-1000x100": "/array",
			"deep-8": "/q1/q2",
			"far-2e31": "/c1",
			transforms: "/h/abs",
			"tiny-cells": "/@0",
			"skewed-aref": "/skew",
			"flat-30mm": "/",
		};
		const zoomPaths: Record<(typeof SCENES)[number], string> = {
			"aref-1000x100": "/array[417,63]",
			"deep-8": "/q1/q2/q3/q0/q1",
			"far-2e31": "/c1",
			transforms: "/h",
			"tiny-cells": "/@0",
			"skewed-aref": "/skew[150,100]",
			"flat-30mm": "/",
		};
		for (const scene of SCENES) {
			await loadScene(page, scene);
			const shot = async (state: string) => {
				await idle(page);
				await page.screenshot({ path: `${dir}/${scene}-${state}.png` });
			};
			await shot("fit");
			const fitMetrics = await page.evaluate(() => window.__GL_HARNESS__?.metrics());
			expect(fitMetrics?.renderer).toBe("webgl2");
			expect((fitMetrics?.instances ?? 0) + (fitMetrics?.proxies ?? 0)).toBeGreaterThan(0);
			// Zoom onto a known occurrence (sparse scenes are empty at a blind zoom point).
			await page.evaluate((path) => {
				const h = window.__GL_HARNESS__;
				const bbox = h?.occurrenceBBox(path);
				if (bbox) h?.flyTo(bbox);
			}, zoomPaths[scene]);
			await shot("zoom");
			await page.evaluate(() => window.__GL_HARNESS__?.panBy(-300, 180));
			await shot("pan");
			await page.evaluate(() => window.__GL_HARNESS__?.setFillMode("outline"));
			await shot("outline");
			await page.evaluate(() => window.__GL_HARNESS__?.setFillMode("pattern"));
			await shot("pattern");
			await page.evaluate(() => window.__GL_HARNESS__?.setFillMode("solid"));
			const unresolved = await page.evaluate((path) => {
				const h = window.__GL_HARNESS__;
				h?.fit();
				return h?.highlight([path], "#ffd400", true).unresolved;
			}, highlightPaths[scene]);
			expect(unresolved).toEqual([]);
			await shot("highlight-spotlight");
			await page.evaluate((path) => {
				const h = window.__GL_HARNESS__;
				const bbox = h?.occurrenceBBox(path);
				if (!bbox) return;
				const w = bbox.maxX - bbox.minX;
				const hh = bbox.maxY - bbox.minY;
				h?.flyTo({
					minX: bbox.minX - 2 * w,
					minY: bbox.minY - 2 * hh,
					maxX: bbox.maxX + 2 * w,
					maxY: bbox.maxY + 2 * hh,
				});
			}, highlightPaths[scene]);
			await shot("highlight-spotlight-zoom");
			await page.evaluate(() => window.__GL_HARNESS__?.highlight([], "#ffd400", false));
		}
	});

	test("picking returns a leaf-to-root chain with C1 paths", async ({ page }, testInfo) => {
		onlyGlProject(testInfo);
		await openHarness(page, "aref-1000x100");
		const chain = await page.evaluate(() => {
			const h = window.__GL_HARNESS__;
			if (!h) return null;
			const bbox = h.occurrenceBBox("/array[417,63]");
			if (!bbox) return null;
			h.flyTo(bbox);
			h.renderNow();
			const s = h.getViewport();
			// Center of the element's layer-1 square (0..6000 in the unit cell).
			const wx = bbox.minX + 3000;
			const wy = bbox.minY + 300;
			return h.pick(s.x + wx * s.scale, s.y - wy * s.scale);
		});
		expect(chain).not.toBeNull();
		expect(chain?.[0]?.path).toBe("/array[417,63]");
		expect(chain?.[0]?.cellName).toBe("unit");
		expect(chain?.at(-1)?.path).toBe("/");
	});

	test("layer visibility toggles without rebuild and hides proxies", async ({ page }, testInfo) => {
		onlyGlProject(testInfo);
		await openHarness(page, "skewed-aref");
		const before = await page.evaluate(() => window.__GL_HARNESS__?.metrics());
		await page.evaluate(() => {
			window.__GL_HARNESS__?.setLayerVisible("1:0", false);
			window.__GL_HARNESS__?.setLayerVisible("4:0", false);
		});
		await idle(page);
		const hidden = await page.evaluate(() => window.__GL_HARNESS__?.metrics());
		expect(before?.proxies).toBeGreaterThan(0);
		expect(hidden?.proxies).toBe(0);
		expect(hidden?.instances).toBe(0);
	});

	test("survives WebGL context loss and restore", async ({ page }, testInfo) => {
		onlyGlProject(testInfo);
		await openHarness(page, "deep-8");
		const result = await page.evaluate(() => window.__GL_HARNESS__?.loseContext());
		expect(result?.supported).toBe(true);
		expect(result).toMatchObject({ lost: true, restored: true });
		const metrics = await page.evaluate(() => window.__GL_HARNESS__?.metrics());
		expect((metrics?.instances ?? 0) + (metrics?.proxies ?? 0)).toBeGreaterThan(0);
		await page.screenshot({ path: `${ARTIFACT_DIR}/screens/deep-8-after-context-restore.png` });
	});

	test("render-idle covers deferred re-renders after view changes", async ({ page }, testInfo) => {
		onlyGlProject(testInfo);
		await openHarness(page, "deep-8");
		const settled = await page.evaluate(async () => {
			const h = window.__GL_HARNESS__;
			if (!h) return null;
			const before = h.telemetry().frameCount;
			h.panBy(120, -40);
			const pendingAfterPan = !h.isIdle();
			await h.whenIdle();
			return { before, after: h.telemetry().frameCount, pendingAfterPan, idle: h.isIdle() };
		});
		expect(settled).not.toBeNull();
		expect(settled?.pendingAfterPan).toBe(true);
		expect(settled?.after).toBeGreaterThan(settled?.before ?? 0);
		expect(settled?.idle).toBe(true);
	});
});
