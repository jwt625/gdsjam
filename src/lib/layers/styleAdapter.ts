/**
 * Thin adapter from the layer style model (layerStore) to the renderer style API and the pattern
 * registry owned by W9 (DevLog-008-08). Every call is behind a capability check, so names,
 * visibility and panel/minimap colors work with a renderer that has no style API (Pixi fallback)
 * or a build without the registry.
 */

import type { FillMode, LayerStyle } from "../../stores/layerStore";
import type { LypCustomPattern } from "./lyp";

/** Registry surface used here (`src/lib/layers/patterns.ts`). */
export interface PatternRegistryLike {
	getPattern(id: string): { id: string; name: string; width: number; height: number } | undefined;
	registerCustomPattern(id: string, rows: string | readonly string[], name?: string): unknown;
	listBuiltins(): readonly { id: string; name: string }[];
	autoPatternsForKeys?(keys: Iterable<string>): Map<string, string>;
	renderPatternPreview(
		ctx: CanvasRenderingContext2D,
		id: string,
		size: number,
		options?: { color?: string; background?: string; frameColor?: string },
	): void;
}

/** Style entry the renderer accepts (`LayerStyle` in `src/lib/gl/layerStyle.ts`). */
export interface RendererLayerStyle {
	fillColor?: string | number;
	frameColor?: string | number;
	pattern?: string;
	transparent?: boolean;
	frameWidthPx?: number;
	/** Pattern rows shift down by this many pixels (KLayout stipple offset). */
	stippleOffset?: number;
}

/** Renderer surface used here; every method is optional. */
export interface StyleRendererLike {
	setLayerStyles?: (styles: Readonly<Record<string, RendererLayerStyle>>) => void;
	/** Stacking order, keys bottom first (later file entries are drawn on top, as in KLayout). */
	setLayerOrder?: (keysBottomFirst: readonly string[] | null) => void;
	setFillMode?: (mode: FillMode) => void;
	getFillMode?: () => FillMode;
	subscribeStyle?: (listener: () => void) => () => void;
	toggleFill?: () => void;
	isFillMode?: () => boolean;
}

// Present once W9's registry is in the tree; empty before (no static import, so the build works either way).
const registryModules = import.meta.glob("./patterns.ts", { eager: true });

function findRegistry(): PatternRegistryLike | null {
	const mod = Object.values(registryModules)[0] as Partial<PatternRegistryLike> | undefined;
	if (
		mod &&
		typeof mod.getPattern === "function" &&
		typeof mod.registerCustomPattern === "function" &&
		typeof mod.listBuiltins === "function" &&
		typeof mod.renderPatternPreview === "function"
	)
		return mod as PatternRegistryLike;
	return null;
}

let registryOverride: PatternRegistryLike | null | undefined;

/** The pattern registry, or null when absent. */
export function patternRegistry(): PatternRegistryLike | null {
	return registryOverride !== undefined ? registryOverride : findRegistry();
}

/** Tests: replace the registry (undefined restores the real lookup). */
export function setPatternRegistryForTest(registry: PatternRegistryLike | null | undefined): void {
	registryOverride = registry;
}

export function rendererHasStyles(r: StyleRendererLike | null | undefined): boolean {
	return !!r && typeof r.setLayerStyles === "function";
}

export function rendererHasFillModes(r: StyleRendererLike | null | undefined): boolean {
	return !!r && typeof r.setFillMode === "function" && typeof r.getFillMode === "function";
}

/** Pattern rendering available: registry present and the renderer draws patterns. */
export function patternsSupported(r: StyleRendererLike | null | undefined): boolean {
	return patternRegistry() !== null && rendererHasStyles(r) && rendererHasFillModes(r);
}

/** Register the file's custom patterns with the registry (no-op without one). */
export function registerCustomPatterns(patterns: readonly LypCustomPattern[]): number {
	const reg = patternRegistry();
	if (!reg) return 0;
	let n = 0;
	for (const p of patterns) {
		try {
			reg.registerCustomPattern(p.id, p.rows, p.name ?? undefined);
			n++;
		} catch (error) {
			console.warn(`[layers] custom pattern ${p.id} rejected by the registry:`, error);
		}
	}
	return n;
}

function hex(n: number): string {
	return `#${(n & 0xffffff).toString(16).padStart(6, "0")}`;
}

/** Keys styled by a layer properties file, in file order (bottom first); empty when none. */
export function fileStackingOrder(styles: Readonly<Record<string, LayerStyle>>): string[] {
	return Object.entries(styles)
		.filter(([, s]) => s.fromFile && s.fileOrder !== null)
		.sort(([, a], [, b]) => (a.fileOrder as number) - (b.fileOrder as number))
		.map(([key]) => key);
}

/**
 * KLayout stipple offset per file-styled key: the entry's depth-first node position in the layer
 * list, group nodes included (first top-level node = 0). Derived from the leaf position
 * (`fileOrder`) plus the group nodes opened up to the entry (`group` paths). Exact when every
 * group holds at least one entry that matched the layout; a group whose entries all went unused
 * is not counted.
 */
export function fileStippleOffsets(
	styles: Readonly<Record<string, LayerStyle>>,
): Map<string, number> {
	const out = new Map<string, number>();
	let previous: string[] = [];
	let groupsOpened = 0;
	for (const key of fileStackingOrder(styles)) {
		const s = styles[key] as LayerStyle;
		const path = s.group ? s.group.split(" / ") : [];
		let common = 0;
		while (common < path.length && common < previous.length && path[common] === previous[common])
			common++;
		groupsOpened += path.length - common;
		previous = path;
		out.set(key, (s.fileOrder as number) + groupsOpened);
	}
	return out;
}

/** Renderer style map from the store styles (visibility is not included: it has its own path). */
export function toRendererStyles(
	styles: Readonly<Record<string, LayerStyle>>,
): Record<string, RendererLayerStyle> {
	const out: Record<string, RendererLayerStyle> = {};
	const reg = patternRegistry();
	const offsets = fileStippleOffsets(styles);
	for (const [key, s] of Object.entries(styles)) {
		const entry: RendererLayerStyle = {
			fillColor: hex(s.fillColor),
			frameColor: hex(s.frameColor),
			transparent: s.transparent,
		};
		if (s.pattern && (!reg || reg.getPattern(s.pattern))) entry.pattern = s.pattern;
		if (s.frameWidthPx !== null && s.frameWidthPx > 0) entry.frameWidthPx = s.frameWidthPx;
		const offset = offsets.get(key);
		if (offset !== undefined) entry.stippleOffset = offset;
		out[key] = entry;
	}
	return out;
}

/** Push styles to the renderer when it has the style API. Returns whether it did. */
export function pushStyles(
	r: StyleRendererLike | null | undefined,
	styles: Readonly<Record<string, LayerStyle>>,
): boolean {
	if (!r || !rendererHasStyles(r)) return false;
	r.setLayerStyles?.(toRendererStyles(styles));
	if (typeof r.setLayerOrder === "function") {
		const order = fileStackingOrder(styles);
		r.setLayerOrder(order.length > 0 ? order : null);
	}
	return true;
}

/**
 * Set the renderer's fill mode. Without the style API, solid and outline map onto the legacy
 * fill toggle and pattern is treated as solid.
 */
export function pushFillMode(r: StyleRendererLike | null | undefined, mode: FillMode): void {
	if (!r) return;
	if (rendererHasFillModes(r)) {
		if (r.getFillMode?.() !== mode) r.setFillMode?.(mode);
		return;
	}
	if (typeof r.isFillMode !== "function" || typeof r.toggleFill !== "function") return;
	const wantFill = mode !== "outline";
	if (r.isFillMode() !== wantFill) r.toggleFill();
}

/** Fill mode the renderer shows, or null when unknown. */
export function readFillMode(
	r: StyleRendererLike | null | undefined,
	storeMode: FillMode,
): FillMode | null {
	if (!r) return null;
	if (rendererHasFillModes(r)) return r.getFillMode?.() ?? null;
	if (typeof r.isFillMode !== "function") return null;
	if (!r.isFillMode()) return "outline";
	return storeMode === "outline" ? "solid" : storeMode === "pattern" ? "solid" : storeMode;
}

/** Automatic pattern per key (W9's deterministic cycle), or an empty map without the registry. */
export function autoPatterns(keys: Iterable<string>): Map<string, string> {
	const reg = patternRegistry();
	return reg?.autoPatternsForKeys ? reg.autoPatternsForKeys(keys) : new Map();
}
