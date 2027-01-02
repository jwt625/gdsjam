/**
 * Canvas2D minimap source built on the frame traversal (DevLog-008-02, for
 * W3's Minimap). Same culling, proxy and cap rules as the main view, so the
 * minimap cost is bounded by its pixel size, not by the layout size.
 */

import type { BoundingBox } from "../../types/gds";
import {
	createPatternTile,
	getPattern,
	patternRegistryVersion,
	SOLID_PATTERN_ID,
} from "../layers/patterns";
import { type LayerStyleArrays, rgbToHex } from "./layerStyle";
import { type PreparedScene, visibilityMask } from "./prepareScene";
import {
	CoverageRaster,
	isAxisAlignedQuad,
	paintCoverage,
	scratchContextFor,
	shortSide,
} from "./proxyCoverage";
import { layerKeyOf, type RenderBatch } from "./renderSource";
import {
	type Camera,
	DEFAULT_MAX_FRAME_ITEMS,
	FrameBuilder,
	INSTANCE_STRIDE,
	PROXY_STRIDE,
} from "./traversal";

export interface MinimapSource {
	/**
	 * Draw the render scope into `ctx`, fitting `worldBBox` (uniform scale,
	 * centered) into width x height pixels of the context's backing store (not
	 * CSS px). `ctx` must have the identity transform; `drawInto` does not clear.
	 */
	drawInto(
		ctx: CanvasRenderingContext2D,
		worldBBox: BoundingBox,
		width: number,
		height: number,
		layerVisibility?: ReadonlyMap<string, boolean> | Readonly<Record<string, boolean>>,
	): { instances: number; proxies: number; ms: number };
}

export interface MinimapSourceOptions {
	proxyPx?: number;
	maxFrameItems?: number;
	fillAlpha?: number;
	/** Alpha of set pattern bits in pattern mode (default 1, as the main view and KLayout). */
	patternAlpha?: number;
	/**
	 * Resolved layer styles and fill mode (WebGLRenderer.getLayerStyleArrays).
	 * Colors apply in every mode; patterns and frames in pattern mode
	 * (DevLog-008-08). Default: scene layer colors, solid.
	 */
	getStyle?: () => LayerStyleArrays | null;
}

function visibilityLookup(
	visibility: ReadonlyMap<string, boolean> | Readonly<Record<string, boolean>> | undefined,
	key: string,
): boolean {
	if (!visibility) return true;
	if (visibility instanceof Map) return visibility.get(key) ?? true;
	return (visibility as Record<string, boolean>)[key] ?? true;
}

export function createMinimapSource(
	getScene: () => PreparedScene | null,
	getRoots: () => readonly number[],
	options: MinimapSourceOptions = {},
): MinimapSource {
	const frame = new FrameBuilder();
	const quad = new Float64Array(PROXY_STRIDE);
	const coverageRaster = new CoverageRaster();
	let scratchCtx: ReturnType<typeof scratchContextFor> = null;
	const patternCache = new Map<string, CanvasPattern | null>();
	let patternCacheVersion = -1;
	const canvasPattern = (
		ctx: CanvasRenderingContext2D,
		id: string,
		color: string,
		rowOffset: number,
	): CanvasPattern | null => {
		if (patternCacheVersion !== patternRegistryVersion()) {
			patternCache.clear();
			patternCacheVersion = patternRegistryVersion();
		}
		const pattern = getPattern(id);
		const shift = pattern ? ((rowOffset % pattern.height) + pattern.height) % pattern.height : 0;
		const key = `${id}|${color}|${shift}`;
		let entry = patternCache.get(key);
		if (entry === undefined) {
			const tile = pattern ? createPatternTile(pattern, color, 1, shift) : null;
			entry = tile ? ctx.createPattern(tile, "repeat") : null;
			patternCache.set(key, entry);
		}
		return entry;
	};
	return {
		drawInto(ctx, worldBBox, width, height, layerVisibility) {
			const start = performance.now();
			const scene = getScene();
			if (!scene) return { instances: 0, proxies: 0, ms: 0 };
			const layers = scene.source.layers;
			const visible = visibilityMask(scene, (id) =>
				visibilityLookup(layerVisibility, layerKeyOf(layers[id] as never)),
			);
			const bw = Math.max(worldBBox.maxX - worldBBox.minX, 1e-9);
			const bh = Math.max(worldBBox.maxY - worldBBox.minY, 1e-9);
			const scale = Math.min(width / bw, height / bh);
			const camera: Camera = {
				centerX: (worldBBox.minX + worldBBox.maxX) / 2,
				centerY: (worldBBox.minY + worldBBox.maxY) / 2,
				scale,
				widthCss: width,
				heightCss: height,
			};
			const telemetry = frame.traverse(
				scene,
				getRoots().map((cellId) => ({ cellId })),
				camera,
				{
					proxyPx: options.proxyPx ?? 2,
					maxFrameItems: options.maxFrameItems ?? DEFAULT_MAX_FRAME_ITEMS,
					visible,
				},
			);
			const alpha = options.fillAlpha ?? 0.7;
			const unitBatches = scene.unitBatches;
			const style = options.getStyle?.() ?? null;
			const patternMode = style?.mode === "pattern";
			scratchCtx = scratchContextFor(ctx, scratchCtx, width, height);
			const scratch = scratchCtx;
			const raster = scratch ? coverageRaster : null;
			ctx.save();
			ctx.globalAlpha = alpha;
			const drawOrder = style?.drawOrder ?? scene.layerDrawOrder;
			for (let k = 0; k < drawOrder.length; k++) {
				const layerId = drawOrder[k] as number;
				if (((visible[layerId >>> 5] as number) & (1 << (layerId & 31))) === 0) continue;
				const fillColor = style
					? rgbToHex(style.fillRGB, 3 * layerId)
					: (layers[layerId] as { color: string }).color;
				ctx.fillStyle = fillColor;
				// Pattern mode: pattern fill (or none for hollow) plus a 1 px frame.
				let layerPattern: CanvasPattern | null = null;
				let frameColor: string | null = null;
				let fillLayer = true;
				if (patternMode && style) {
					const id = style.patterns[layerId] as string;
					fillLayer = style.patternFill[layerId] === 1;
					if (id !== SOLID_PATTERN_ID)
						layerPattern = canvasPattern(
							ctx,
							id,
							fillColor,
							// anchored at the bottom edge, as in the main view (KLayout)
							(style.patternOffset[layerId] as number) + (ctx.canvas?.height ?? 0),
						);
					frameColor = rgbToHex(style.frameRGB, 3 * layerId);
					ctx.lineWidth = 1;
					ctx.strokeStyle = frameColor;
				}
				const layerAlpha = patternMode ? (options.patternAlpha ?? 1) : alpha;
				for (let run = 0; run < frame.runCount; run++) {
					const cellId = frame.cellRuns[3 * run] as number;
					// cellId is a draw-unit id; a unit holds at most one batch per layer.
					const batch = (unitBatches[cellId] as RenderBatch[]).find((b) => b.layerId === layerId);
					if (!batch) continue;
					const first = frame.cellRuns[3 * run + 1] as number;
					const count = frame.cellRuns[3 * run + 2] as number;
					for (let i = first; i < first + count; i++) {
						const o = i * INSTANCE_STRIDE;
						const d = frame.instanceData;
						const tx = (d[o + 4] as number) + (d[o + 6] as number);
						const ty = (d[o + 5] as number) + (d[o + 7] as number);
						ctx.setTransform(
							scale * (d[o] as number),
							-scale * (d[o + 1] as number),
							scale * (d[o + 2] as number),
							-scale * (d[o + 3] as number),
							width / 2 + scale * tx,
							height / 2 - scale * ty,
						);
						if (patternMode) {
							drawPatternBatch(ctx, batch, layerPattern, fillLayer, frameColor, layerAlpha);
						} else {
							fillBatch(ctx, batch);
						}
					}
				}
				ctx.setTransform(1, 0, 0, 1, 0, 0);
				// Proxies stand for geometry below the proxy size (small cells, collapsed
				// AREF lattices such as dummy fill). They are painted as
				// per-pixel area coverage in the layer fill, without frames: a 1 px frame
				// around each sub-pixel proxy would paint dense fill as an opaque blanket
				// over the layers below it. Hollow layers keep frames on proxies of 2 px
				// and more; the rest (and every proxy without a scratch canvas) is a path.
				const p = frame.proxyData;
				let pathCount = 0;
				if (raster) raster.reset(width, height);
				for (let r = 0; r < frame.proxyRunCount; r++) {
					if (frame.proxyRuns[3 * r] !== layerId) continue;
					const first = frame.proxyRuns[3 * r + 1] as number;
					const count = frame.proxyRuns[3 * r + 2] as number;
					for (let i = first; i < first + count; i++) {
						const o = i * PROXY_STRIDE;
						for (let c = 0; c < PROXY_STRIDE; c += 2) {
							quad[c] = width / 2 + scale * (p[o + c] as number);
							quad[c + 1] = height / 2 - scale * (p[o + c + 1] as number);
						}
						if (raster && isAxisAlignedQuad(quad)) {
							const x0 = Math.min(quad[0] as number, quad[4] as number);
							const x1 = Math.max(quad[0] as number, quad[4] as number);
							const y0 = Math.min(quad[1] as number, quad[5] as number);
							const y1 = Math.max(quad[1] as number, quad[5] as number);
							if (fillLayer || Math.min(x1 - x0, y1 - y0) < 2) {
								raster.addBox(x0, y0, x1, y1);
								continue;
							}
						} else if (raster && (fillLayer || shortSide(quad) < 2)) {
							raster.addQuad(quad);
							continue;
						}
						if (pathCount === 0) ctx.beginPath();
						pathCount++;
						ctx.moveTo(quad[0] as number, quad[1] as number);
						for (let c = 2; c < PROXY_STRIDE; c += 2)
							ctx.lineTo(quad[c] as number, quad[c + 1] as number);
						ctx.closePath();
					}
				}
				if (raster && scratch && !raster.isEmpty()) {
					const paint = !patternMode
						? fillColor
						: fillLayer
							? (layerPattern ?? fillColor)
							: (frameColor ?? fillColor);
					paintCoverage(
						ctx,
						scratch,
						raster,
						paint,
						patternMode ? (fillLayer ? layerAlpha : 1) : alpha,
					);
				}
				if (pathCount > 0) {
					if (!patternMode) {
						ctx.fill("nonzero");
					} else {
						if (fillLayer) {
							ctx.globalAlpha = layerAlpha;
							ctx.fillStyle = layerPattern ?? fillColor;
							ctx.fill("nonzero");
						} else {
							ctx.globalAlpha = 1;
							ctx.stroke();
						}
						ctx.globalAlpha = alpha;
					}
				}
			}
			ctx.restore();
			return {
				instances: telemetry.instances,
				proxies: telemetry.proxies,
				ms: performance.now() - start,
			};
		},
	};
}

function fillBatch(ctx: CanvasRenderingContext2D, batch: RenderBatch): void {
	const pos = batch.positions;
	const starts = batch.polygonVertexStart;
	ctx.beginPath();
	for (let p = 0; p + 1 < starts.length; p++) {
		const vs = starts[p] as number;
		const ve = starts[p + 1] as number;
		if (ve - vs < 3) continue;
		ctx.moveTo(pos[2 * vs] as number, pos[2 * vs + 1] as number);
		for (let v = vs + 1; v < ve; v++) ctx.lineTo(pos[2 * v] as number, pos[2 * v + 1] as number);
		ctx.closePath();
	}
	ctx.fill("nonzero");
}

/**
 * Pattern mode: build the path under the instance transform, then fill and
 * stroke under the identity transform so the pattern stays anchored to the
 * thumbnail (one bit per target pixel) and frames are 1 px.
 */
function drawPatternBatch(
	ctx: CanvasRenderingContext2D,
	batch: RenderBatch,
	pattern: CanvasPattern | null,
	fill: boolean,
	frameColor: string | null,
	fillAlpha: number,
): void {
	const pos = batch.positions;
	const starts = batch.polygonVertexStart;
	const restoreAlpha = ctx.globalAlpha;
	ctx.beginPath();
	let closed = 0;
	for (let p = 0; p + 1 < starts.length; p++) {
		const vs = starts[p] as number;
		const ve = starts[p + 1] as number;
		if (ve - vs < 2) continue;
		ctx.moveTo(pos[2 * vs] as number, pos[2 * vs + 1] as number);
		for (let v = vs + 1; v < ve; v++) ctx.lineTo(pos[2 * v] as number, pos[2 * v + 1] as number);
		if (ve - vs >= 3) {
			ctx.closePath();
			closed++;
		}
	}
	ctx.setTransform(1, 0, 0, 1, 0, 0);
	if (fill && closed > 0) {
		const style = ctx.fillStyle;
		ctx.globalAlpha = fillAlpha;
		if (pattern) ctx.fillStyle = pattern;
		ctx.fill("nonzero");
		ctx.fillStyle = style;
	}
	if (frameColor) {
		ctx.globalAlpha = 1;
		ctx.stroke();
	}
	ctx.globalAlpha = restoreAlpha;
}
