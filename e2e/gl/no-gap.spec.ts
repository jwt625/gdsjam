import { appendFileSync, mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { ARTIFACT_DIR, loadScene, onlyGlProject, openHarness, type SceneName } from "./harness";

/**
 * No-gap check (DevLog-008-02): the WebGL2 frame rendered off-screen at
 * DPR 1 must cover every pixel whose center the exact reference rasterizer
 * (src/lib/testing/referenceRasterizer.ts) puts inside an oracle polygon.
 *
 * Crops use an odd integer DBU per pixel and an integer origin, so pixel
 * centers sit on half-integers and never on integer-DBU polygon edges.
 * Diagonal edges can still pass exactly through a pixel center, and GPUs snap
 * vertices to a sub-pixel grid (Vulkan minimum 1/16 px, used by SwiftShader;
 * Metal 1/256 px). A reference pixel whose center lies within 1/16 px of an
 * oracle edge may rasterize either way and is counted as a boundaryTie, not
 * missing. A genuine gap narrower than 1/16 px is therefore not detected.
 * Aliased (samples 0) frames must have zero missing pixels. MSAA x4 frames
 * use the same center-sample rule only approximately (a pixel whose center
 * is inside may have 0 of 4 samples covered on sub-pixel slivers), so their
 * tolerance is MSAA_MISSING_FRACTION of the reference-covered pixels.
 * Proxies and outlines may only add pixels ("extra"), never remove them.
 */
const MSAA_MISSING_FRACTION = 0.005;

interface Crop {
	scene: SceneName;
	/** Occurrence path whose bbox anchors the crop; "" = root. */
	path: string;
	/** Crop centered on the bbox center (default), its min corner, or its max corner. */
	anchor?: "center" | "corner" | "max";
	/** DBU per pixel (odd integer). */
	pixel: number;
	size: number;
}

const CROPS: Crop[] = [
	{ scene: "aref-1000x100", path: "/array[417,63]", pixel: 1, size: 128 },
	{ scene: "aref-1000x100", path: "/array[417,63]", pixel: 47, size: 128 },
	{ scene: "aref-1000x100", path: "/array[417,63]", pixel: 3001, size: 64 },
	{ scene: "deep-8", path: "/q1/q2/q3/q0", pixel: 3, size: 128 },
	{ scene: "deep-8", path: "/q1/q2/q3/q0/q1/q2/q3", pixel: 1, size: 128, anchor: "corner" },
	{ scene: "deep-8", path: "/q1/q2", pixel: 63, size: 128 },
	{ scene: "far-2e31", path: "/c0", pixel: 1, size: 64 },
	{ scene: "far-2e31", path: "/c1", pixel: 1, size: 64 },
	{ scene: "far-2e31", path: "/c2", pixel: 1, size: 64 },
	{ scene: "transforms", path: "/m_r90", pixel: 3, size: 128 },
	{ scene: "transforms", path: "/mag2", pixel: 7, size: 128 },
	{ scene: "transforms", path: "/h/abs", pixel: 3, size: 128 },
	{ scene: "transforms", path: "/h/rel", pixel: 5, size: 128 },
	{ scene: "tiny-cells", path: "/@0", pixel: 1, size: 128 },
	{ scene: "tiny-cells", path: "/@777", pixel: 3, size: 128 },
	{ scene: "tiny-cells", path: "/@4242", pixel: 2001, size: 64 },
	{ scene: "skewed-aref", path: "/skew[150,100]", pixel: 3, size: 128 },
	{ scene: "skewed-aref", path: "/skew[150,100]", pixel: 101, size: 64 },
	{ scene: "skewed-aref", path: "/skew[150,100]", pixel: 301, size: 64 },
	// ~30 mm flat cell at 1 nm DBU: exactness beyond 2^24 DBU via chunk origins.
	{ scene: "flat-30mm", path: "/", pixel: 1, size: 128, anchor: "max" },
	{ scene: "flat-30mm", path: "/", pixel: 3, size: 128, anchor: "max" },
	{ scene: "flat-30mm", path: "/", pixel: 401, size: 128 },
];

test.describe("WebGL2 no-gap vs reference rasterizer", () => {
	for (const crop of CROPS) {
		test(`${crop.scene} ${crop.path} @${crop.pixel} DBU/px`, async ({ page }, testInfo) => {
			onlyGlProject(testInfo);
			await openHarness(page, crop.scene, "&ui=0");
			await loadScene(page, crop.scene);
			const result = await page.evaluate((c) => {
				const h = window.__GL_HARNESS__;
				if (!h) throw new Error("harness missing");
				const bbox = h.occurrenceBBox(c.path);
				if (!bbox) throw new Error(`unresolved ${c.path}`);
				const half = (c.pixel * c.size) / 2;
				const ax =
					c.anchor === "corner"
						? bbox.minX
						: c.anchor === "max"
							? bbox.maxX
							: (bbox.minX + bbox.maxX) / 2;
				const ay =
					c.anchor === "corner"
						? bbox.minY
						: c.anchor === "max"
							? bbox.maxY
							: (bbox.minY + bbox.maxY) / 2;
				const minX = Math.round(ax - half);
				const minY = Math.round(ay - half);
				const box = { minX, minY, maxX: minX + c.pixel * c.size, maxY: minY + c.pixel * c.size };
				const aliased = h.noGapCheck(box, c.size, c.size, 0);
				const msaa = h.noGapCheck(box, c.size, c.size, 4);
				return { crop: box, aliased, msaa };
			}, crop);
			mkdirSync(ARTIFACT_DIR, { recursive: true });
			appendFileSync(`${ARTIFACT_DIR}/no-gap.jsonl`, `${JSON.stringify({ ...crop, ...result })}\n`);
			const { aliased, msaa } = result;
			expect(aliased.referenceCovered, "crop must contain geometry").toBeGreaterThan(0);
			expect(aliased.missing, JSON.stringify(aliased.missingPixels)).toBe(0);
			expect(msaa.missing).toBeLessThanOrEqual(
				Math.ceil(MSAA_MISSING_FRACTION * msaa.referenceCovered),
			);
		});
	}
});
