/**
 * Proxy coverage raster for the Canvas2D minimap.
 *
 * At minimap scale a dense layout (dummy fill, pad dot arrays) becomes tens of
 * thousands of sub-pixel proxy boxes. Filling and framing them as Canvas2D
 * paths took 0.74 s for 29k boxes (DevLog-008-26), and a frame around each
 * one paints the layer as an opaque blanket. Instead the axis-aligned
 * proxies of a layer are accumulated here as exact per-pixel area coverage
 * (clamped to 1) and painted once as an alpha mask in the layer's fill.
 */

/** Pixel area covered by axis-aligned boxes, accumulated per pixel of a width x height target. */
export class CoverageRaster {
	width = 0;
	height = 0;
	coverage = new Float32Array(0);
	/** Touched pixel rectangle [minX, maxX) x [minY, maxY); empty when minX >= maxX. */
	minX = 0;
	minY = 0;
	maxX = 0;
	maxY = 0;

	/** Clear to zero coverage for a width x height target (reuses the buffer). */
	reset(width: number, height: number): void {
		const w = Math.max(0, Math.floor(width));
		const h = Math.max(0, Math.floor(height));
		if (this.coverage.length < w * h) this.coverage = new Float32Array(w * h);
		else if (this.maxX > this.minX) {
			// Only the touched rectangle can be non-zero.
			for (let y = this.minY; y < this.maxY; y++) {
				this.coverage.fill(0, y * this.width + this.minX, y * this.width + this.maxX);
			}
		}
		this.width = w;
		this.height = h;
		this.minX = w;
		this.minY = h;
		this.maxX = 0;
		this.maxY = 0;
	}

	isEmpty(): boolean {
		return this.maxX <= this.minX || this.maxY <= this.minY;
	}

	/** Add the exact pixel-area overlap of the box [x0, x1] x [y0, y1] (target pixels, y down). */
	addBox(x0: number, y0: number, x1: number, y1: number): void {
		const w = this.width;
		const h = this.height;
		const ax = Math.max(0, Math.min(x0, x1));
		const bx = Math.min(w, Math.max(x0, x1));
		const ay = Math.max(0, Math.min(y0, y1));
		const by = Math.min(h, Math.max(y0, y1));
		if (!(bx > ax && by > ay)) return;
		const c0 = Math.floor(ax);
		const c1 = Math.min(w, Math.ceil(bx));
		const r0 = Math.floor(ay);
		const r1 = Math.min(h, Math.ceil(by));
		const cov = this.coverage;
		for (let r = r0; r < r1; r++) {
			const wy = Math.min(by, r + 1) - Math.max(ay, r);
			if (wy <= 0) continue;
			const row = r * w;
			for (let c = c0; c < c1; c++) {
				const wx = Math.min(bx, c + 1) - Math.max(ax, c);
				if (wx > 0) cov[row + c] = (cov[row + c] as number) + wx * wy;
			}
		}
		if (c0 < this.minX) this.minX = c0;
		if (c1 > this.maxX) this.maxX = c1;
		if (r0 < this.minY) this.minY = r0;
		if (r1 > this.maxY) this.maxY = r1;
	}

	/** Coverage of pixel (x, y), clamped to [0, 1]. */
	at(x: number, y: number): number {
		return Math.min(1, this.coverage[y * this.width + x] ?? 0);
	}

	/**
	 * Write the touched rectangle into `data` (RGBA, touched-rectangle sized, row-major) as
	 * white with alpha = clamped coverage.
	 */
	writeAlpha(data: Uint8ClampedArray): void {
		const dw = this.maxX - this.minX;
		const cov = this.coverage;
		for (let y = this.minY; y < this.maxY; y++) {
			const src = y * this.width + this.minX;
			let o = (y - this.minY) * dw * 4;
			for (let x = 0; x < dw; x++) {
				const c = cov[src + x] as number;
				data[o] = 255;
				data[o + 1] = 255;
				data[o + 2] = 255;
				data[o + 3] = c >= 1 ? 255 : Math.round(c * 255);
				o += 4;
			}
		}
	}
}

/**
 * True when the quad (4 corners, x/y interleaved, ring order) is an axis-aligned rectangle: its
 * area equals its bounding-box area (to a relative 1e-6).
 */
export function isAxisAlignedQuad(q: ArrayLike<number>): boolean {
	const x0 = q[0] as number;
	const y0 = q[1] as number;
	const x1 = q[2] as number;
	const y1 = q[3] as number;
	const x2 = q[4] as number;
	const y2 = q[5] as number;
	const x3 = q[6] as number;
	const y3 = q[7] as number;
	const area = Math.abs(
		(x0 * y1 - x1 * y0 + (x1 * y2 - x2 * y1) + (x2 * y3 - x3 * y2) + (x3 * y0 - x0 * y3)) / 2,
	);
	const bw = Math.max(x0, x1, x2, x3) - Math.min(x0, x1, x2, x3);
	const bh = Math.max(y0, y1, y2, y3) - Math.min(y0, y1, y2, y3);
	const box = bw * bh;
	return Math.abs(box - area) <= 1e-6 * box;
}

type ScratchContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Offscreen 2D context of at least width x height, made next to the target canvas; null when unavailable (tests). */
export function scratchContextFor(
	target: CanvasRenderingContext2D,
	previous: ScratchContext | null,
	width: number,
	height: number,
): ScratchContext | null {
	let ctx = previous;
	if (!ctx) {
		const canvas = (target as { canvas?: unknown }).canvas;
		if (typeof OffscreenCanvas !== "undefined" && canvas instanceof OffscreenCanvas) {
			ctx = new OffscreenCanvas(width, height).getContext("2d");
		} else if (
			typeof HTMLCanvasElement !== "undefined" &&
			canvas instanceof HTMLCanvasElement &&
			canvas.ownerDocument
		) {
			const scratch = canvas.ownerDocument.createElement("canvas");
			scratch.width = width;
			scratch.height = height;
			ctx = scratch.getContext("2d");
		}
		if (!ctx) return null;
	}
	if (ctx.canvas.width < width) ctx.canvas.width = width;
	if (ctx.canvas.height < height) ctx.canvas.height = height;
	return ctx;
}

/**
 * Paint the raster's coverage onto `target` (identity transform) in `paint` (color or pattern
 * anchored at the target origin) at `alpha`, through the scratch context.
 */
export function paintCoverage(
	target: CanvasRenderingContext2D,
	scratch: ScratchContext,
	raster: CoverageRaster,
	paint: string | CanvasPattern,
	alpha: number,
): void {
	if (raster.isEmpty()) return;
	const x = raster.minX;
	const y = raster.minY;
	const w = raster.maxX - x;
	const h = raster.maxY - y;
	const image = scratch.createImageData(w, h);
	raster.writeAlpha(image.data);
	scratch.putImageData(image, x, y);
	scratch.globalCompositeOperation = "source-in";
	scratch.fillStyle = paint;
	scratch.fillRect(x, y, w, h);
	scratch.globalCompositeOperation = "source-over";
	const restoreAlpha = target.globalAlpha;
	target.globalAlpha = alpha;
	target.drawImage(scratch.canvas, x, y, w, h, x, y, w, h);
	target.globalAlpha = restoreAlpha;
}
