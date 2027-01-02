import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveLayerStyles } from "../../src/lib/gl/layerStyle";
import { createMinimapSource } from "../../src/lib/gl/minimapSource";
import { prepareScene } from "../../src/lib/gl/prepareScene";
import { CoverageRaster, isAxisAlignedQuad } from "../../src/lib/gl/proxyCoverage";
import type { RenderSource } from "../../src/lib/gl/renderSource";
import { RenderSourceBuilder } from "../../src/lib/gl/sourceBuilder";

afterEach(() => vi.restoreAllMocks());

describe("coverage raster", () => {
	it("accumulates the exact pixel-area overlap of boxes", () => {
		const raster = new CoverageRaster();
		raster.reset(4, 3);
		expect(raster.isEmpty()).toBe(true);
		raster.addBox(0.5, 0.25, 2.5, 0.75);
		expect(raster.at(0, 0)).toBeCloseTo(0.25);
		expect(raster.at(1, 0)).toBeCloseTo(0.5);
		expect(raster.at(2, 0)).toBeCloseTo(0.25);
		expect(raster.at(3, 0)).toBe(0);
		expect(raster.at(1, 1)).toBe(0);
		expect([raster.minX, raster.minY, raster.maxX, raster.maxY]).toEqual([0, 0, 3, 1]);
		// Sub-pixel boxes add up; coverage clamps at 1.
		for (let k = 0; k < 6; k++) raster.addBox(3.1, 2.1, 3.4, 2.4);
		expect(raster.at(3, 2)).toBeCloseTo(0.54);
		raster.addBox(-5, -5, 10, 10);
		expect(raster.at(3, 2)).toBe(1);
		expect([raster.minX, raster.minY, raster.maxX, raster.maxY]).toEqual([0, 0, 4, 3]);
	});

	it("clips to the target, ignores empty boxes and clears on reset", () => {
		const raster = new CoverageRaster();
		raster.reset(2, 2);
		raster.addBox(5, 5, 6, 6);
		raster.addBox(1, 1, 1, 2);
		expect(raster.isEmpty()).toBe(true);
		raster.addBox(1.5, 1.5, 3, 3);
		expect(raster.at(1, 1)).toBeCloseTo(0.25);
		raster.reset(2, 2);
		expect(raster.isEmpty()).toBe(true);
		expect(raster.at(1, 1)).toBe(0);
	});

	it("writes alpha = clamped coverage for the touched rectangle", () => {
		const raster = new CoverageRaster();
		raster.reset(3, 3);
		raster.addBox(1, 1, 1.5, 3);
		const data = new Uint8ClampedArray(1 * 2 * 4);
		raster.writeAlpha(data);
		expect(Array.from(data)).toEqual([255, 255, 255, 128, 255, 255, 255, 128]);
	});

	it("accumulates the exact pixel-area overlap of tilted quads", () => {
		const raster = new CoverageRaster();
		raster.reset(4, 4);
		// Diamond of area 2 around a pixel corner: 0.5 in each of the four pixels, either winding.
		raster.addQuad([2, 1, 3, 2, 2, 3, 1, 2]);
		for (const [x, y] of [
			[1, 1],
			[2, 1],
			[1, 2],
			[2, 2],
		] as const)
			expect(raster.at(x, y)).toBeCloseTo(0.5);
		expect([raster.minX, raster.minY, raster.maxX, raster.maxY]).toEqual([1, 1, 3, 3]);
		raster.reset(4, 4);
		raster.addQuad([1, 2, 2, 3, 3, 2, 2, 1]);
		expect(raster.at(1, 1)).toBeCloseTo(0.5);
		// Inside one pixel: the area of the quad.
		raster.addQuad([0.5, 0.2, 0.8, 0.5, 0.5, 0.8, 0.2, 0.5]);
		expect(raster.at(0, 0)).toBeCloseTo(0.18);
		// An axis-aligned quad gives the same coverage as the box.
		const box = new CoverageRaster();
		box.reset(4, 4);
		box.addBox(0.3, 0.6, 2.7, 3.2);
		raster.reset(4, 4);
		raster.addQuad([0.3, 0.6, 2.7, 0.6, 2.7, 3.2, 0.3, 3.2]);
		for (let y = 0; y < 4; y++)
			for (let x = 0; x < 4; x++) expect(raster.at(x, y)).toBeCloseTo(box.at(x, y));
	});

	it("clips tilted quads to the target", () => {
		const raster = new CoverageRaster();
		raster.reset(2, 2);
		raster.addQuad([10, 9, 11, 10, 10, 11, 9, 10]);
		expect(raster.isEmpty()).toBe(true);
		// Diamond around the origin: one quadrant is on the target.
		raster.addQuad([0, -1, 1, 0, 0, 1, -1, 0]);
		expect(raster.at(0, 0)).toBeCloseTo(0.5);
		expect([raster.minX, raster.minY, raster.maxX, raster.maxY]).toEqual([0, 0, 1, 1]);
	});

	it("recognizes axis-aligned quads in either winding", () => {
		expect(isAxisAlignedQuad([0, 0, 2, 0, 2, 1, 0, 1])).toBe(true);
		expect(isAxisAlignedQuad([0, 0, 0, 1, 2, 1, 2, 0])).toBe(true);
		expect(isAxisAlignedQuad([0, 0, 2, 1, 1, 3, -1, 2])).toBe(false);
	});
});

/**
 * Dense dummy fill: 21,000 one-row AREFs of 1.8 um squares at 3 um pitch (rows 12 um apart) over a
 * 3 mm x 2.5 mm die, under one 20 um waveguide strip on a second layer. More lattice proxies than
 * the old 20,000-item minimap cap.
 */
function denseFillScene(rotation = 0): RenderSource {
	const b = new RenderSourceBuilder("dense-fill");
	const wg = b.layer(1, 0);
	const fill = b.layer(84, 0);
	const square = b.cell("fill_sq");
	b.rect(square, fill, -900, -900, 900, 900);
	const top = b.cell("top");
	for (let j = 0; j < 210; j++) {
		for (let i = 0; i < 100; i++) {
			b.aref(top, square, {
				cols: 10,
				rows: 1,
				colPitch: [3000, 0],
				rowPitch: [0, 0],
				x: i * 30_000,
				y: j * 12_000,
				rotation,
			});
		}
	}
	b.rect(top, wg, 0, 1_250_000, 3_000_000, 1_270_000);
	return b.build();
}

interface PaintedCoverage {
	alpha: number[];
	width: number;
	fillStyle: unknown;
}

function recordingContexts(width: number, height: number) {
	const painted: PaintedCoverage[] = [];
	const strokes: unknown[] = [];
	let lastImage: { data: Uint8ClampedArray; width: number } | null = null;
	const scratch = {
		canvas: { width, height },
		globalCompositeOperation: "source-over",
		fillStyle: "" as unknown,
		createImageData: (w: number, h: number) => ({
			data: new Uint8ClampedArray(w * h * 4),
			width: w,
			height: h,
		}),
		putImageData(image: { data: Uint8ClampedArray; width: number }) {
			lastImage = image;
		},
		fillRect() {
			if (!lastImage) return;
			const alpha: number[] = [];
			for (let k = 3; k < lastImage.data.length; k += 4)
				alpha.push((lastImage.data[k] as number) / 255);
			painted.push({ alpha, width: lastImage.width, fillStyle: scratch.fillStyle });
		},
	};
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
		() => scratch as unknown as RenderingContext,
	);
	const target = {
		canvas,
		globalAlpha: 1,
		fillStyle: "" as unknown,
		strokeStyle: "" as unknown,
		lineWidth: 1,
		save() {},
		restore() {},
		beginPath() {},
		moveTo() {},
		lineTo() {},
		closePath() {},
		setTransform() {},
		fill() {},
		stroke() {
			strokes.push(target.strokeStyle);
		},
		drawImage() {},
		createPattern: () => null,
	};
	return { target: target as unknown as CanvasRenderingContext2D, painted, strokes };
}

describe("minimap source on dense fill", () => {
	it("keeps every lattice proxy and paints the fill as area coverage, not a blanket", () => {
		const scene = prepareScene(denseFillScene());
		const width = 600;
		const height = 504;
		const { target, painted, strokes } = recordingContexts(width, height);
		const source = createMinimapSource(
			() => scene,
			() => scene.source.topCellIds,
			{ getStyle: () => resolveLayerStyles(scene, new Map(), "pattern", 1) },
		);
		const stats = source.drawInto(
			target,
			{ minX: -900, minY: -900, maxX: 3_000_000, maxY: 2_520_000 },
			width,
			height,
		);
		// No cap hit: one lattice proxy per AREF (the old cap coalesced them into screen bins).
		expect(stats.proxies).toBe(21_000);
		// The fill layer is painted once, as coverage, without proxy frames.
		expect(painted).toHaveLength(1);
		expect(strokes).toHaveLength(1); // the waveguide strip's frame only
		const alpha = painted[0]?.alpha ?? [];
		const mean = alpha.reduce((sum, a) => sum + a, 0) / alpha.length;
		// Strips 1.8 um tall (plus half a pixel each side) every 12 um at 5 um per pixel: about 0.36.
		expect(mean).toBeGreaterThan(0.25);
		expect(mean).toBeLessThan(0.5);
		const opaque = alpha.filter((a) => a > 0.99).length / alpha.length;
		expect(opaque).toBeLessThan(0.05);
	});

	it("paints tilted lattices as coverage too, without one path of all outlines", () => {
		const scene = prepareScene(denseFillScene(30));
		const { target, painted, strokes } = recordingContexts(600, 504);
		const lineTo = vi.spyOn(target, "lineTo");
		const source = createMinimapSource(
			() => scene,
			() => scene.source.topCellIds,
			{ getStyle: () => resolveLayerStyles(scene, new Map(), "pattern", 1) },
		);
		const stats = source.drawInto(
			target,
			{ minX: -900, minY: -900, maxX: 3_000_000, maxY: 2_520_000 },
			600,
			504,
		);
		expect(stats.proxies).toBe(21_000);
		expect(painted).toHaveLength(1);
		expect(strokes).toHaveLength(1); // the waveguide strip's frame only
		expect(lineTo.mock.calls.length).toBeLessThan(100);
	});

	it("falls back to filled paths when no scratch canvas is available", () => {
		const scene = prepareScene(denseFillScene());
		const fills: string[] = [];
		const ctx = {
			globalAlpha: 1,
			fillStyle: "" as unknown,
			strokeStyle: "" as unknown,
			lineWidth: 1,
			save() {},
			restore() {},
			beginPath() {},
			moveTo() {},
			lineTo() {},
			closePath() {},
			setTransform() {},
			fill() {
				fills.push(String(ctx.fillStyle));
			},
			stroke() {},
			createPattern: () => null,
		};
		const source = createMinimapSource(
			() => scene,
			() => scene.source.topCellIds,
		);
		const stats = source.drawInto(
			ctx as unknown as CanvasRenderingContext2D,
			{ minX: -900, minY: -900, maxX: 3_000_000, maxY: 2_520_000 },
			600,
			504,
		);
		expect(stats.proxies).toBe(21_000);
		// Solid mode: the waveguide instance and one path holding all fill proxies.
		expect(fills).toHaveLength(2);
	});
});
