/**
 * Per-layer display style for the WebGL2 renderer and its minimap
 * (DevLog-008-00 contract C5, DevLog-008-08).
 */

import { autoPatternsForKeys, getPattern, HOLLOW_PATTERN_ID } from "../layers/patterns";
import type { PreparedScene } from "./prepareScene";
import { layerKeyOf } from "./renderSource";

export type FillMode = "solid" | "pattern" | "outline";

export const FILL_MODES: readonly FillMode[] = ["solid", "pattern", "outline"];

/** Style for one "layer:datatype" key; every field optional (defaults below). */
export interface LayerStyle {
	/** CSS hex "#rrggbb" or 0xRRGGBB. Default: the layer color. */
	fillColor?: string | number;
	/** CSS hex or 0xRRGGBB. Default: the fill color. */
	frameColor?: string | number;
	/** Pattern id ("I<n>", a registered custom id, or a built-in name). Default: auto pattern. */
	pattern?: string;
	/** When given, also updates layer visibility. */
	visible?: boolean;
	/** Accepted and stored; no visual effect (fills are always blended). */
	transparent?: boolean;
	/** Frame width in CSS px (0 or missing = 1). */
	frameWidthPx?: number;
	/**
	 * Pattern rows shift down by this many pixels (KLayout "stipple offset",
	 * on by default there): the layer's depth-first node index in the KLayout
	 * layer list, group nodes included. Default: the layer's rank in the
	 * stacking order, bottom first.
	 */
	stippleOffset?: number;
}

export interface ResolvedLayerStyle {
	fillColor: string;
	frameColor: string;
	pattern: string;
	frameWidthPx: number;
	stippleOffset: number;
	/** The pattern came from the auto cycle. */
	auto: boolean;
}

/** Style resolved per scene layer id. */
export interface LayerStyleArrays {
	mode: FillMode;
	/** 3 floats per layer id, 0..1. */
	fillRGB: Float32Array;
	frameRGB: Float32Array;
	/** Resolved pattern id per layer id. */
	patterns: string[];
	frameWidthCss: Float32Array;
	/** Layer has a fill draw in pattern mode (false for hollow). */
	patternFill: Uint8Array;
	/** Pattern row shift per layer id (KLayout stipple offset). */
	patternOffset: Int32Array;
	/** Layer ids bottom to top (default order, then `setLayerOrder` keys above it). */
	drawOrder: Int32Array;
	/** Bumps on every change (minimap cache key). */
	version: number;
}

export function colorToRGB(color: string | number | undefined): [number, number, number] | null {
	if (color === undefined || color === null) return null;
	let value: number;
	if (typeof color === "number") value = color;
	else {
		const hex = color.trim().replace(/^#/, "");
		if (!/^[0-9a-fA-F]{6}$/.test(hex) && !/^[0-9a-fA-F]{3}$/.test(hex)) return null;
		const full =
			hex.length === 3
				? hex
						.split("")
						.map((c) => c + c)
						.join("")
				: hex;
		value = Number.parseInt(full, 16);
	}
	if (!Number.isFinite(value)) return null;
	return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

export function rgbToHex(rgb: ArrayLike<number>, offset = 0): string {
	let out = "#";
	for (let i = 0; i < 3; i++) {
		const v = Math.round(Math.min(1, Math.max(0, rgb[offset + i] as number)) * 255);
		out += v.toString(16).padStart(2, "0");
	}
	return out;
}

/** Resolve styles for every layer of `scene` (defaults, auto patterns). */
export function resolveLayerStyles(
	scene: PreparedScene,
	styles: ReadonlyMap<string, LayerStyle>,
	mode: FillMode,
	version: number,
	order: readonly string[] | null = null,
): LayerStyleArrays {
	const layers = scene.source.layers;
	const count = layers.length;
	const keys = layers.map((layer) => layerKeyOf(layer));
	const auto = autoPatternsForKeys(keys);
	const fillRGB = new Float32Array(3 * count);
	const frameRGB = new Float32Array(3 * count);
	const frameWidthCss = new Float32Array(count);
	const patternFill = new Uint8Array(count);
	const patternOffset = new Int32Array(count);
	const drawOrder = layerDrawOrder(scene, keys, order);
	const rank = new Int32Array(count);
	drawOrder.forEach((layerId, r) => {
		rank[layerId] = r;
	});
	const patterns: string[] = [];
	for (let l = 0; l < count; l++) {
		const key = keys[l] as string;
		const style = styles.get(key);
		const fill = colorToRGB(style?.fillColor) ?? [
			scene.layerRGB[3 * l] as number,
			scene.layerRGB[3 * l + 1] as number,
			scene.layerRGB[3 * l + 2] as number,
		];
		const frame = colorToRGB(style?.frameColor) ?? fill;
		fillRGB.set(fill, 3 * l);
		frameRGB.set(frame, 3 * l);
		const width = style?.frameWidthPx;
		frameWidthCss[l] = width !== undefined && width > 0 ? width : 1;
		const explicit = style?.pattern ? getPattern(style.pattern) : undefined;
		const pattern = explicit?.id ?? (auto.get(key) as string);
		patterns.push(pattern);
		patternFill[l] = pattern === HOLLOW_PATTERN_ID ? 0 : 1;
		const offset = style?.stippleOffset;
		patternOffset[l] =
			offset !== undefined && Number.isFinite(offset) ? Math.trunc(offset) : (rank[l] as number);
	}
	return {
		mode,
		fillRGB,
		frameRGB,
		patterns,
		frameWidthCss,
		patternFill,
		patternOffset,
		drawOrder,
		version,
	};
}

/**
 * Bottom-to-top layer ids. `order` lists keys bottom first, as in a KLayout
 * layer list (later entries are drawn on top; verified with the klayout
 * module, 2026-12-05). Listed layers are drawn above unlisted ones, which keep
 * the scene's default order.
 */
export function layerDrawOrder(
	scene: PreparedScene,
	keys: readonly string[],
	order: readonly string[] | null,
): Int32Array {
	if (!order || order.length === 0) return scene.layerDrawOrder;
	const idByKey = new Map(keys.map((key, id) => [key, id]));
	const listed: number[] = [];
	const seen = new Set<number>();
	for (const key of order) {
		const id = idByKey.get(key);
		if (id === undefined || seen.has(id)) continue;
		seen.add(id);
		listed.push(id);
	}
	const out: number[] = [];
	for (const id of scene.layerDrawOrder) if (!seen.has(id)) out.push(id);
	out.push(...listed);
	return Int32Array.from(out);
}

/** Public per-key view of resolved styles. */
export function resolvedStyleMap(
	scene: PreparedScene,
	arrays: LayerStyleArrays,
	styles: ReadonlyMap<string, LayerStyle>,
): Map<string, ResolvedLayerStyle> {
	const out = new Map<string, ResolvedLayerStyle>();
	scene.source.layers.forEach((layer, l) => {
		const key = layerKeyOf(layer);
		const explicit = styles.get(key)?.pattern;
		out.set(key, {
			fillColor: rgbToHex(arrays.fillRGB, 3 * l),
			frameColor: rgbToHex(arrays.frameRGB, 3 * l),
			pattern: arrays.patterns[l] as string,
			frameWidthPx: arrays.frameWidthCss[l] as number,
			stippleOffset: arrays.patternOffset[l] as number,
			auto: !(explicit && getPattern(explicit)),
		});
	});
	return out;
}
