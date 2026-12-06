import { existsSync, mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { ARTIFACT_DIR, idle, onlyGlProject, openHarness } from "./harness";

/**
 * Fill patterns (DevLog-008-08): per-layer patterns, exact screen-anchored
 * tiling, frames, custom patterns, proxies, solid mode unchanged, and the app
 * `O` key cycle. Screenshots go to the run's artifact folder for review.
 */

const cacheDir =
	process.env.GDSJAM_E2E_CACHE ??
	fileURLToPath(new URL("../../artifacts/devlog-008/cache/", import.meta.url));
const infineraPath = resolve(cacheDir, "infinera_pic_layout.gds");
const BG = 0x1a;
const SIZE = 64;

/** layers-8 square of layer n (1..8): 100 um at (col * 120 um, row * 120 um). */
function squareInterior(n: number) {
	const x = ((n - 1) % 4) * 120_000;
	const y = (1 - Math.floor((n - 1) / 4)) * 120_000;
	// 80 um crop centred in the square: the frame is outside the crop.
	return { minX: x + 10_000, minY: y + 10_000, maxX: x + 90_000, maxY: y + 90_000 };
}

async function readback(
	page: Page,
	crop: { minX: number; minY: number; maxX: number; maxY: number },
	mode: "solid" | "pattern" | "outline",
): Promise<number[]> {
	return (await page.evaluate(
		({ crop, mode, size }) => window.__GL_HARNESS__?.readbackStyled(crop, size, size, mode),
		{ crop, mode, size: SIZE },
	)) as number[];
}

/** Pixels that differ from the background, as a 0/1 mask (rows top to bottom). */
function coverageMask(pixels: number[]): Uint8Array {
	const mask = new Uint8Array(SIZE * SIZE);
	for (let i = 0; i < mask.length; i++) {
		const r = pixels[4 * i] as number;
		const g = pixels[4 * i + 1] as number;
		const b = pixels[4 * i + 2] as number;
		mask[i] = Math.abs(r - BG) + Math.abs(g - BG) + Math.abs(b - BG) > 6 ? 1 : 0;
	}
	return mask;
}

/**
 * Mismatches between the mask and the pattern tiled from the target's
 * bottom-left (as in KLayout: row = (-1 - yFromBottom - offset) mod h, rows
 * running top to bottom), shifted down by the layer's stipple offset.
 */
function tileMismatches(
	mask: Uint8Array,
	pattern: { width: number; height: number; bits: number[] },
	offset = 0,
): number {
	let mismatches = 0;
	const h = pattern.height;
	for (let y = 0; y < SIZE; y++) {
		const row = (((y - SIZE - offset) % h) + h) % h;
		for (let x = 0; x < SIZE; x++) {
			const expected = pattern.bits[row * pattern.width + (x % pattern.width)] ?? 0;
			if ((mask[y * SIZE + x] as number) !== expected) mismatches++;
		}
	}
	return mismatches;
}

function hexToRGB(hex: string): [number, number, number] {
	const v = Number.parseInt(hex.slice(1), 16);
	return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Premultiplied source over the opaque background (the renderer's blend). */
function blended(rgb: [number, number, number], alpha: number): [number, number, number] {
	return rgb.map((c) => Math.round(c * alpha + BG * (1 - alpha))) as [number, number, number];
}

function expectColor(pixels: number[], index: number, rgb: [number, number, number]): void {
	for (let c = 0; c < 3; c++) {
		expect(Math.abs((pixels[4 * index + c] as number) - (rgb[c] as number))).toBeLessThanOrEqual(1);
	}
}

test.describe("Fill patterns", () => {
	test("auto patterns: distinct per layer, exact periodic coverage, solid unchanged", async ({
		page,
	}, testInfo) => {
		onlyGlProject(testInfo);
		const dir = `${ARTIFACT_DIR}/patterns`;
		mkdirSync(dir, { recursive: true });
		await openHarness(page, "layers-8", "&ui=0");
		await page.evaluate(() => window.__GL_HARNESS__?.setFillMode("pattern"));
		await idle(page);
		await page.screenshot({ path: `${dir}/layers-8-pattern.png` });
		const styles = (await page.evaluate(() =>
			window.__GL_HARNESS__?.effectiveLayerStyles(),
		)) as Record<
			string,
			{ pattern: string; fillColor: string; auto: boolean; stippleOffset: number }
		>;
		const patterns = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => styles[`${n}:0`]?.pattern);
		expect(new Set(patterns).size).toBe(8);
		expect(patterns.every((p) => p && p !== "I0" && p !== "I1")).toBe(true);
		const report: string[] = [];
		for (let n = 1; n <= 8; n++) {
			const key = `${n}:0`;
			const style = styles[key] as { pattern: string; fillColor: string; stippleOffset: number };
			// Default stipple offset: the layer's stacking rank (layers 1..8 -> 0..7).
			expect(style.stippleOffset).toBe(n - 1);
			const bits = (await page.evaluate(
				(id) => window.__GL_HARNESS__?.patternBits(id),
				style.pattern,
			)) as { width: number; height: number; bits: number[] };
			const pixels = await readback(page, squareInterior(n), "pattern");
			const mask = coverageMask(pixels);
			const coverage = mask.reduce((a, b) => a + b, 0) / mask.length;
			const density = bits.bits.reduce((a, b) => a + b, 0) / bits.bits.length;
			const mismatches = tileMismatches(mask, bits, style.stippleOffset);
			report.push(
				`${key} ${style.pattern} coverage ${coverage.toFixed(4)} density ${density.toFixed(4)} mismatches ${mismatches}`,
			);
			expect(mismatches).toBe(0);
			expect(Math.abs(coverage - density)).toBeLessThan(0.02);
			// Set bits: fill color at the pattern alpha (1, opaque as in KLayout).
			const first = mask.indexOf(1);
			expectColor(pixels, first, blended(hexToRGB(style.fillColor), 1));
			// Solid mode: uniform fill color at alpha 0.7, as before patterns existed.
			const solid = await readback(page, squareInterior(n), "solid");
			const expected = blended(hexToRGB(style.fillColor), 0.7);
			for (const index of [0, 17, SIZE * SIZE - 1, (SIZE * SIZE) / 2 + 5])
				expectColor(solid, index, expected);
		}
		console.log(report.join("\n"));
		await page.evaluate(() => window.__GL_HARNESS__?.setFillMode("solid"));
		await idle(page);
		await page.screenshot({ path: `${dir}/layers-8-solid.png` });
	});

	test("explicit styles: custom 5 x 3 pattern, hollow, frame color and width", async ({
		page,
	}, testInfo) => {
		onlyGlProject(testInfo);
		const dir = `${ARTIFACT_DIR}/patterns`;
		mkdirSync(dir, { recursive: true });
		await openHarness(page, "layers-8", "&ui=0");
		const rows = ["*....", ".*.*.", "..*.."];
		await page.evaluate((r) => {
			const h = window.__GL_HARNESS__;
			h?.registerCustomPattern("C0", r);
			h?.setLayerStyles({
				"1:0": {
					pattern: "C0",
					fillColor: "#ff4040",
					frameColor: "#40ff40",
					frameWidthPx: 3,
					stippleOffset: 7,
				},
				"2:0": { pattern: "I1", fillColor: "#4080ff" },
				"3:0": { pattern: "I0", fillColor: "#ffffff" },
			});
			h?.setFillMode("pattern");
		}, rows);
		await idle(page);
		await page.screenshot({ path: `${dir}/layers-8-explicit.png` });
		const c0 = (await page.evaluate(() => window.__GL_HARNESS__?.patternBits("C0"))) as {
			width: number;
			height: number;
			bits: number[];
		};
		expect(c0.width).toBe(5);
		expect(c0.height).toBe(3);
		const p1 = await readback(page, squareInterior(1), "pattern");
		expect(tileMismatches(coverageMask(p1), c0, 7)).toBe(0);
		expect(tileMismatches(coverageMask(p1), c0, 0)).toBeGreaterThan(0);
		// Hollow: nothing inside.
		const p2 = await readback(page, squareInterior(2), "pattern");
		expect(coverageMask(p2).reduce((a, b) => a + b, 0)).toBe(0);
		// I0 in pattern mode is an opaque solid fill (as in KLayout).
		const p3 = await readback(page, squareInterior(3), "pattern");
		expectColor(p3, 100, blended([255, 255, 255], 1));
		// Frame of layer 1: a crop across the left edge (x = 0) shows the frame color.
		const edge = await page.evaluate(
			({ size }) =>
				window.__GL_HARNESS__?.readbackStyled(
					{ minX: -32_000, minY: 150_000, maxX: 32_000, maxY: 214_000 },
					size,
					size,
					"pattern",
				),
			{ size: SIZE },
		);
		const row = 20;
		const green = [];
		for (let x = 0; x < SIZE; x++) {
			const i = 4 * (row * SIZE + x);
			const e = edge as number[];
			if ((e[i + 1] as number) > 200 && (e[i] as number) < 120) green.push(x);
		}
		// 1000 DBU per pixel, frame 3 px wide centred on x = 0 (pixel 32).
		expect(green.length).toBeGreaterThanOrEqual(3);
		expect(green.length).toBeLessThanOrEqual(4);
		expect(Math.min(...green)).toBeGreaterThanOrEqual(30);
		expect(Math.max(...green)).toBeLessThanOrEqual(33);
	});

	test("pattern-mode frames land on whole pixels, as in KLayout", async ({ page }, testInfo) => {
		onlyGlProject(testInfo);
		await openHarness(page, "layers-8", "&ui=0");
		await page.evaluate(() => window.__GL_HARNESS__?.setFillMode("pattern"));
		await idle(page);
		const styles = (await page.evaluate(() =>
			window.__GL_HARNESS__?.effectiveLayerStyles(),
		)) as Record<string, { fillColor: string }>;
		const color = hexToRGB((styles["1:0"] as { fillColor: string }).fillColor);
		// Square 1 spans x 0..100 um, y 120..220 um. 0.3 um per pixel; the left
		// edge sits 16.4 px from the crop's left side and the top edge 12.6 px
		// below its top: KLayout draws them on pixel columns/rows round(s).
		const minX = -4_920;
		const maxY = 223_780;
		const crop = { minX, minY: maxY - 19_200, maxX: minX + 19_200, maxY };
		const pixels = (await page.evaluate(
			({ crop, size }) => window.__GL_HARNESS__?.readbackStyled(crop, size, size, "pattern", 4),
			{ crop, size: SIZE },
		)) as number[];
		// With 4x MSAA, any partial coverage would blend: only background and the
		// layer color may appear.
		let blendedPixels = 0;
		for (let i = 0; i < SIZE * SIZE; i++) {
			const px = [0, 1, 2].map((c) => pixels[4 * i + c] as number);
			const isBg = px.every((v) => Math.abs(v - BG) <= 1);
			const isLayer = px.every((v, c) => Math.abs(v - (color[c] as number)) <= 1);
			if (!isBg && !isLayer) blendedPixels++;
		}
		expect(blendedPixels).toBe(0);
		// Left frame on column round(16.4) = 16, top frame on row (from the top) 64 - 1 - round(64 - 12.6) = 12.
		const at = (x: number, y: number) => pixels[4 * (y * SIZE + x)] as number;
		for (const y of [30, 40, 50]) {
			expect(Math.abs(at(16, y) - (color[0] as number))).toBeLessThanOrEqual(1);
			expect(Math.abs(at(15, y) - BG)).toBeLessThanOrEqual(1);
		}
		for (const x of [30, 40, 50]) {
			expect(Math.abs(at(x, 12) - (color[0] as number))).toBeLessThanOrEqual(1);
			expect(Math.abs(at(x, 11) - BG)).toBeLessThanOrEqual(1);
		}
	});

	test("proxies use the layer pattern with a frame; highlight stays solid", async ({
		page,
	}, testInfo) => {
		onlyGlProject(testInfo);
		const dir = `${ARTIFACT_DIR}/patterns`;
		mkdirSync(dir, { recursive: true });
		await openHarness(page, "layers-8", "&ui=0");
		await page.evaluate(() => {
			const h = window.__GL_HARNESS__;
			h?.setFillMode("pattern");
			h?.setProxyPx(4000);
		});
		await idle(page);
		const metrics = await page.evaluate(() => window.__GL_HARNESS__?.metrics());
		expect(metrics?.proxies ?? 0).toBeGreaterThan(0);
		await page.screenshot({ path: `${dir}/layers-8-proxies-pattern.png` });
		// The top cell is one proxy (dominant layer): its interior is patterned, not solid.
		const styles = (await page.evaluate(() =>
			window.__GL_HARNESS__?.effectiveLayerStyles(),
		)) as Record<string, { pattern: string }>;
		expect(Object.keys(styles).length).toBe(8);
		const pixels = await readback(page, squareInterior(6), "pattern");
		const covered = coverageMask(pixels).reduce((a, b) => a + b, 0) / (SIZE * SIZE);
		expect(covered).toBeGreaterThan(0.05);
		expect(covered).toBeLessThan(0.95);
		await page.evaluate(() => {
			const h = window.__GL_HARNESS__;
			h?.setProxyPx(3);
			h?.highlight(["/dots"], "#ffd400", true);
		});
		await idle(page);
		await page.screenshot({ path: `${dir}/layers-8-highlight-pattern.png` });
	});

	test("Infinera: pattern mode screenshots and distinct auto patterns", async ({
		page,
	}, testInfo) => {
		onlyGlProject(testInfo);
		test.skip(!existsSync(infineraPath), `Infinera layout not cached at ${infineraPath}`);
		const dir = `${ARTIFACT_DIR}/patterns`;
		mkdirSync(dir, { recursive: true });
		const bytes = await readFile(infineraPath);
		await page.route("**/__e2e_fixture__/infinera_pic_layout.gds", (route) =>
			route.fulfill({ body: bytes, contentType: "application/octet-stream" }),
		);
		await openHarness(page, "deep-8", "&ui=0");
		await page.evaluate(() =>
			window.__GL_HARNESS__?.loadGdsUrl("/__e2e_fixture__/infinera_pic_layout.gds"),
		);
		await idle(page);
		await page.screenshot({ path: `${dir}/infinera-solid.png` });
		await page.evaluate(() => window.__GL_HARNESS__?.setFillMode("pattern"));
		await idle(page);
		await page.screenshot({ path: `${dir}/infinera-pattern.png` });
		const styles = (await page.evaluate(() =>
			window.__GL_HARNESS__?.effectiveLayerStyles(),
		)) as Record<string, { pattern: string }>;
		const keys = Object.keys(styles).sort((a, b) => {
			const [la, da] = a.split(":").map(Number) as [number, number];
			const [lb, db] = b.split(":").map(Number) as [number, number];
			return la - lb || da - db;
		});
		expect(keys.length).toBeGreaterThan(5);
		for (let i = 1; i < keys.length; i++) {
			expect(styles[keys[i] as string]?.pattern).not.toBe(styles[keys[i - 1] as string]?.pattern);
		}
		// Zoom into the die center, then pan: patterns stay screen-anchored.
		const view = await page.evaluate(() => window.__GL_HARNESS__?.getViewportBounds());
		if (view) {
			const cx = (view.minX + view.maxX) / 2;
			const cy = (view.minY + view.maxY) / 2;
			const w = (view.maxX - view.minX) / 12;
			const h = (view.maxY - view.minY) / 12;
			await page.evaluate((b) => window.__GL_HARNESS__?.setViewportBounds(b), {
				minX: cx - w,
				minY: cy - h,
				maxX: cx + w,
				maxY: cy + h,
			});
		}
		await idle(page);
		await page.screenshot({ path: `${dir}/infinera-pattern-zoom.png` });
		await page.evaluate(() => window.__GL_HARNESS__?.setFillMode("outline"));
		await idle(page);
		await page.screenshot({ path: `${dir}/infinera-outline-zoom.png` });
	});

	test("app: the O key cycles solid, pattern, outline (main view and minimap)", async ({
		page,
		baseURL,
	}, testInfo) => {
		onlyGlProject(testInfo);
		test.skip(!existsSync(infineraPath), `Infinera layout not cached at ${infineraPath}`);
		const dir = `${ARTIFACT_DIR}/patterns`;
		mkdirSync(dir, { recursive: true });
		const errors: string[] = [];
		page.on("pageerror", (error) => errors.push(error.message));
		const bytes = await readFile(infineraPath);
		await page.route("**/__e2e_fixture__/infinera_pic_layout.gds", (route) =>
			route.fulfill({ body: bytes, contentType: "application/octet-stream" }),
		);
		const url = `${baseURL}/__e2e_fixture__/infinera_pic_layout.gds`;
		await page.goto(`/?url=${encodeURIComponent(url)}`);
		const canvas = page.locator("canvas").first();
		await canvas.waitFor();
		// No test API in this config: wait for the load, then let frames settle.
		await page.waitForTimeout(6000);
		// Hide the layer panel so the minimap (bottom right) is visible.
		await page.keyboard.press("l");
		await page.waitForTimeout(500);
		const shots: Buffer[] = [];
		shots.push(await page.screenshot({ path: `${dir}/app-infinera-solid.png` }));
		for (const mode of ["pattern", "outline", "solid-again"]) {
			await page.keyboard.press("o");
			await page.waitForTimeout(1200);
			shots.push(await page.screenshot({ path: `${dir}/app-infinera-${mode}.png` }));
		}
		expect(shots[1]?.equals(shots[0] as Buffer)).toBe(false);
		expect(shots[2]?.equals(shots[1] as Buffer)).toBe(false);
		expect(errors).toEqual([]);
	});
});
