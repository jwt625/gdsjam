/**
 * Canvas2D minimap source built on the frame traversal (DevLog-008-02, for
 * W3's Minimap). Same culling, proxy and cap rules as the main view, so the
 * minimap cost is bounded by its pixel size, not by the layout size.
 */

import type { BoundingBox } from "../../types/gds";
import { type PreparedScene, visibilityMask } from "./prepareScene";
import { layerKeyOf, type RenderBatch } from "./renderSource";
import { type Camera, FrameBuilder, INSTANCE_STRIDE, PROXY_STRIDE } from "./traversal";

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
					maxFrameItems: options.maxFrameItems ?? 20_000,
					visible,
				},
			);
			const alpha = options.fillAlpha ?? 0.7;
			const unitBatches = scene.unitBatches;
			ctx.save();
			ctx.globalAlpha = alpha;
			for (let k = 0; k < scene.layerDrawOrder.length; k++) {
				const layerId = scene.layerDrawOrder[k] as number;
				if (((visible[layerId >>> 5] as number) & (1 << (layerId & 31))) === 0) continue;
				ctx.fillStyle = (layers[layerId] as { color: string }).color;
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
						fillBatch(ctx, batch);
					}
				}
				ctx.setTransform(1, 0, 0, 1, 0, 0);
				for (let r = 0; r < frame.proxyRunCount; r++) {
					if (frame.proxyRuns[3 * r] !== layerId) continue;
					const first = frame.proxyRuns[3 * r + 1] as number;
					const count = frame.proxyRuns[3 * r + 2] as number;
					const p = frame.proxyData;
					ctx.beginPath();
					for (let i = first; i < first + count; i++) {
						const o = i * PROXY_STRIDE;
						for (let c = 0; c < PROXY_STRIDE; c += 2) {
							const x = width / 2 + scale * (p[o + c] as number);
							const y = height / 2 - scale * (p[o + c + 1] as number);
							if (c === 0) ctx.moveTo(x, y);
							else ctx.lineTo(x, y);
						}
						ctx.closePath();
					}
					ctx.fill("nonzero");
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
