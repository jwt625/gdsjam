import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import type { GDSJamTestApi } from "../../src/lib/testing/e2eTestApi";
import { expect, test } from "../fixtures";

const fixturePath = fileURLToPath(
	new URL("../../tests/fixtures/devlog-007/transformed_sref.gds", import.meta.url),
);

async function loadFixture(page: Page) {
	const fixture = Array.from(await readFile(fixturePath));
	await page.evaluate(async (bytes) => {
		const api = window.__GDSJAM_TEST__ as GDSJamTestApi;
		await api.loadFixture(Uint8Array.from(bytes).buffer, "transformed_sref.gds");
		// Generous: the suite runs next to Infinera loads that saturate the CPU.
		await api.waitForRenderIdle({ timeoutMs: 60_000 });
	}, fixture);
	// Overlays redraw in the next animation frame.
	await page.evaluate(
		() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
	);
}

/** Meters per DBU as parsed (the fixture's 1 nm is stored as 9.99...e-10, which moves decade edges). */
async function metersPerDBU(page: Page) {
	const digest = await page.evaluate(() => window.__GDSJAM_TEST__?.getSemanticDigest());
	const database = digest?.snapshot.units?.database;
	if (!database) throw new Error("no document units");
	return database;
}

/** Expected labels from the world viewport, using the documented rules. */
function expectedOverlayState(viewport: { minX: number; maxX: number }, metersPerDBU: number) {
	const width = viewport.maxX - viewport.minX;
	const gridSpacing = 10 ** Math.floor(Math.log10(width / 10));
	const barMicrometers = 10 ** Math.floor(Math.log10((width * metersPerDBU) / 1e-6 / 4));
	const scaleBar =
		barMicrometers >= 1000
			? `${(barMicrometers / 1000).toFixed(0)} mm`
			: barMicrometers >= 1
				? `${barMicrometers.toFixed(0)} µm`
				: `${(barMicrometers * 1000).toFixed(0)} nm`;
	return { gridSpacing, scaleBar };
}

/** Fraction of near-white pixels in a screenshot region of the canvases only (DOM panels hidden). */
async function whiteFraction(
	page: Page,
	clip: { x: number; y: number; width: number; height: number },
) {
	const style = await page.addStyleTag({
		content: ".viewer-container > :not(canvas) { visibility: hidden !important; }",
	});
	const png = await page.screenshot({ clip });
	await style.evaluate((node) => (node as HTMLElement).remove());
	return page.evaluate(async (base64) => {
		const image = new Image();
		image.src = `data:image/png;base64,${base64}`;
		await image.decode();
		const canvas = document.createElement("canvas");
		canvas.width = image.width;
		canvas.height = image.height;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("no 2d context");
		ctx.drawImage(image, 0, 0);
		const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
		let white = 0;
		for (let i = 0; i < data.length; i += 4) {
			if ((data[i] ?? 0) > 235 && (data[i + 1] ?? 0) > 235 && (data[i + 2] ?? 0) > 235) white++;
		}
		return white / (data.length / 4);
	}, png.toString("base64"));
}

test.beforeEach(async ({ page }) => {
	await page.addInitScript(() => {
		localStorage.setItem("gdsjam_help_modal_seen", "true");
		localStorage.removeItem("minimap-state");
	});
	await page.goto("/");
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1);
});

test("overlay canvases sit around the layout canvas and follow the viewport", async ({
	page,
	consoleMessages,
	isMobile,
}) => {
	await loadFixture(page);
	const order = await page.evaluate(() =>
		[...(document.querySelector('[data-testid="viewer"]')?.children ?? [])]
			.slice(0, 3)
			.map((element) => element.getAttribute("data-testid")),
	);
	expect(order).toEqual(["underlay-canvas", "viewer-canvas", "overlay-canvas"]);

	const overlay = page.getByTestId("overlay-canvas");
	const database = await metersPerDBU(page);
	// PixiRenderer reports a provisional transform while an LOD re-render is in flight (the overlays
	// skip it), so compare against the viewport read in the same poll until both settle.
	const check = async () => {
		await expect
			.poll(async () => {
				const viewport = await page.evaluate(() => window.__GDSJAM_TEST__?.getWorldViewport());
				if (!viewport) throw new Error("no viewport");
				const expected = expectedOverlayState(viewport, database);
				return {
					grid:
						(await overlay.getAttribute("data-grid-spacing-dbu")) === String(expected.gridSpacing),
					scaleBar: (await overlay.getAttribute("data-scale-bar")) === expected.scaleBar,
				};
			})
			.toEqual({ grid: true, scaleBar: true });
	};
	await check();
	await page.evaluate(async () => {
		const api = window.__GDSJAM_TEST__;
		await api?.setWorldViewport({ minX: 1000, minY: 1000, maxX: 1300, maxY: 1200 });
		await api?.waitForRenderIdle({ timeoutMs: 60_000 });
	});
	await check();

	// Coordinate readout: cursor at the canvas center reads the world viewport center (hover only;
	// touch devices update it on touch).
	if (!isMobile) {
		const box = await page.getByTestId("viewer-canvas").boundingBox();
		if (!box) throw new Error("no canvas box");
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await expect(overlay).toHaveAttribute("data-coordinates", /\d\.\d{3} µm/);
		const viewport = await page.evaluate(() => window.__GDSJAM_TEST__?.getWorldViewport());
		if (!viewport) throw new Error("no viewport");
		const [x, y] = (await overlay.getAttribute("data-coordinates"))
			?.match(/-?\d+\.\d{3}/g)
			?.map(Number) ?? [Number.NaN, Number.NaN];
		expect(x).toBeCloseTo(((viewport.minX + viewport.maxX) / 2) * (database / 1e-6), 2);
		expect(y).toBeCloseTo(((viewport.minY + viewport.maxY) / 2) * (database / 1e-6), 2);
	}

	// G toggles the grid.
	await page.keyboard.press("g");
	await expect(overlay).toHaveAttribute("data-grid-visible", "false");
	await expect(overlay).toHaveAttribute("data-grid-spacing-dbu", "");
	await page.keyboard.press("g");
	await expect(overlay).toHaveAttribute("data-grid-visible", "true");
	expect(consoleMessages.filter((line) => line.startsWith("[error]"))).toEqual([]);
});

test("overlays redraw at the new size after a viewer resize", async ({ page, consoleMessages }) => {
	await loadFixture(page);
	const sizes = async () =>
		page.evaluate(() => {
			const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="viewer-canvas"]');
			const underlay = document.querySelector<HTMLCanvasElement>('[data-testid="underlay-canvas"]');
			const overlay = document.querySelector<HTMLCanvasElement>('[data-testid="overlay-canvas"]');
			if (!canvas || !underlay || !overlay) throw new Error("canvases missing");
			const ctx = underlay.getContext("2d");
			const right = ctx?.getImageData(underlay.width - 2, Math.floor(underlay.height / 2), 1, 1);
			return {
				layoutWidth: canvas.clientWidth,
				overlayWidth: Number(overlay.dataset.width),
				backingWidth: underlay.width,
				dpr: window.devicePixelRatio,
				rightEdgeAlpha: right?.data[3] ?? 0,
				gridSpacing: overlay.dataset.gridSpacingDbu,
			};
		});
	const before = await sizes();
	expect(before.overlayWidth).toBe(before.layoutWidth);

	// Shrink the viewer the way the side panel and the editor do: the wrapper changes size and the
	// app dispatches `viewer-resize`, which calls PixiRenderer.triggerResize().
	await page.evaluate(() => {
		const wrapper = document.querySelector<HTMLElement>(".viewer-wrapper");
		if (!wrapper) throw new Error("no viewer wrapper");
		wrapper.style.flex = "0 0 auto";
		wrapper.style.width = `${Math.round(wrapper.clientWidth * 0.6)}px`;
	});
	await expect
		.poll(async () => (await sizes()).overlayWidth)
		.toBeLessThan(before.overlayWidth - 50);
	await expect.poll(async () => (await sizes()).layoutWidth).toBe((await sizes()).overlayWidth);
	const after = await sizes();
	expect(after.backingWidth).toBe(Math.round(after.overlayWidth * after.dpr));
	expect(after.rightEdgeAlpha).toBe(255); // background and grid repainted to the new edge
	const viewport = await page.evaluate(() => window.__GDSJAM_TEST__?.getWorldViewport());
	if (!viewport) throw new Error("no viewport");
	expect(after.gridSpacing).toBe(
		String(expectedOverlayState(viewport, await metersPerDBU(page)).gridSpacing),
	);
	expect(consoleMessages.filter((line) => line.startsWith("[error]"))).toEqual([]);
});

test("no white block is drawn in the top-right of the viewer canvases", async ({ page }) => {
	await loadFixture(page);
	await page.waitForTimeout(700); // at least one FPS/memory refresh
	const box = await page.getByTestId("viewer-canvas").boundingBox();
	if (!box) throw new Error("no canvas box");
	const clip = { x: box.x + box.width - 320, y: box.y, width: 320, height: 200 };
	expect(await whiteFraction(page, clip)).toBeLessThan(0.002);
});

test("measurement mode draws, snaps and counts measurements", async ({ page, isMobile }) => {
	test.skip(isMobile, "touch measurement flow is covered by ViewerMeasurementController");
	await loadFixture(page);
	const overlay = page.getByTestId("overlay-canvas");
	const box = await page.getByTestId("viewer-canvas").boundingBox();
	if (!box) throw new Error("no canvas box");
	await page.keyboard.down("m");
	await page.waitForTimeout(650);
	await page.keyboard.up("m");
	await page.mouse.click(box.x + 200, box.y + 200);
	await page.keyboard.down("Shift");
	await page.mouse.move(box.x + 500, box.y + 230);
	await page.mouse.click(box.x + 500, box.y + 230);
	await page.keyboard.up("Shift");
	await expect(overlay).toHaveAttribute("data-measurement-count", "1");
	// Shift snaps the (300, 30) px drag onto the horizontal axis and keeps its length.
	const viewport = await page.evaluate(() => window.__GDSJAM_TEST__?.getWorldViewport());
	if (!viewport) throw new Error("no viewport");
	const dbuPerPx = (viewport.maxX - viewport.minX) / box.width;
	const expectedMicrometers = Math.hypot(300, 30) * dbuPerPx * ((await metersPerDBU(page)) / 1e-6);
	const labels = (await overlay.getAttribute("data-measurement-labels")) ?? "";
	const value = Number(labels.split(" ")[0]);
	const unit = labels.split(" ")[1];
	const micrometers = unit === "nm" ? value / 1000 : unit === "mm" ? value * 1000 : value;
	expect(micrometers).toBeCloseTo(expectedMicrometers, 2);
});

test("minimap renders, caches its thumbnail and navigates on click", async ({ page }) => {
	await loadFixture(page);
	const minimap = page.getByTestId("minimap-canvas");
	await expect(minimap).toHaveAttribute("data-minimap-instances", /[1-9]/);
	const renders = Number(await minimap.getAttribute("data-minimap-renders"));

	// Viewport changes recomposite only.
	await page.evaluate(() =>
		window.__GDSJAM_TEST__?.setWorldViewport({ minX: 1000, minY: 1000, maxX: 1300, maxY: 1200 }),
	);
	await page.waitForTimeout(200);
	expect(Number(await minimap.getAttribute("data-minimap-renders"))).toBe(renders);

	// Click the minimap center: the main view centers on the layout center.
	const mapBox = await minimap.boundingBox();
	if (!mapBox) throw new Error("no minimap box");
	const bounds = await page.evaluate(() => {
		const scope = window.__GDSJAM_TEST__?.getRenderScope();
		return scope?.selectedBounds ?? scope?.aggregateBounds ?? null;
	});
	await page.mouse.click(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2);
	await page.waitForTimeout(200);
	const viewport = await page.evaluate(() => window.__GDSJAM_TEST__?.getWorldViewport());
	if (!viewport || !bounds) throw new Error("no viewport or bounds");
	const tolerance = (bounds.maxX - bounds.minX) * 0.02;
	expect(
		Math.abs((viewport.minX + viewport.maxX) / 2 - (bounds.minX + bounds.maxX) / 2),
	).toBeLessThan(tolerance);
	expect(
		Math.abs((viewport.minY + viewport.maxY) / 2 - (bounds.minY + bounds.maxY) / 2),
	).toBeLessThan(tolerance);
});
