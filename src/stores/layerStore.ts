/**
 * Layer Store - layer visibility, colors and display style for the UI
 * Syncs with gdsStore for the actual layer visibility data
 * Provides updateVersion for triggering minimap re-renders
 *
 * Style model (DevLog-008-09, contract C5): a style per "layer:datatype" key with a display name,
 * fill and frame colors, a fill pattern and a group, plus a global fill mode. Styles, names and the
 * fill mode are local view state (not synced to collaboration). Visibility keeps its own map and
 * the existing `layer-visibility-changed` / LayerSync path.
 */

import { writable } from "svelte/store";
import type { LypCustomPattern, LypIssue } from "../lib/layers/lyp";
import type { ResolvedLayerStyle, UnusedLypEntry } from "../lib/layers/lypApply";
import type { Layer } from "../types/gds";

interface LayerVisibility {
	[key: string]: boolean; // key: "layer:datatype"
}

interface LayerColors {
	[key: string]: number; // key: "layer:datatype", value: hex color as number
}

/** solid = filled polygons; pattern = per-layer fill pattern plus frame; outline = frames only. */
export type FillMode = "solid" | "pattern" | "outline";

export interface LayerStyle {
	/** Display name from a layer properties file, or null. */
	name: string | null;
	/** 0xRRGGBB; also mirrored in `colors`. */
	fillColor: number;
	/** 0xRRGGBB. */
	frameColor: number;
	/** Pattern id (`I<n>` built-in, `C<n>` custom), or null for the automatic pattern. */
	pattern: string | null;
	/** Group path from a layer properties file (" / "-separated), or null. */
	group: string | null;
	transparent: boolean;
	/** Frame width in CSS pixels, or null for the default. */
	frameWidthPx: number | null;
	/** True when a layer properties file set this style. */
	fromFile: boolean;
	/** Source text of the file entry (for tooltips), or null. */
	fileSource: string | null;
	/** Order in the file (panel ordering), or null. */
	fileOrder: number | null;
}

/** Summary of the layer properties file applied to the current layout. */
export interface AppliedLayerProperties {
	/** Plain-words origin: example name, URL or file name. */
	label: string;
	kind: "example" | "url" | "file";
	url?: string;
	/** Leaf entries in the file. */
	entryCount: number;
	/** Loaded layers styled by the file. */
	matchedLayerCount: number;
	/** File entries that match no loaded layer. */
	unused: UnusedLypEntry[];
	/** Group sections in file order. */
	groups: string[];
	warnings: LypIssue[];
	unknownFieldCount: number;
	overlapCount: number;
	customPatterns: LypCustomPattern[];
	/** ISO timestamp. */
	appliedAt: string;
}

interface LayerStoreState {
	visibility: LayerVisibility;
	colors: LayerColors;
	syncEnabled: boolean; // Whether to sync with other users (for future collaboration)
	updateVersion: number; // Increments on any change (for triggering minimap re-renders)
	styles: Record<string, LayerStyle>;
	fillMode: FillMode;
	properties: AppliedLayerProperties | null;
	/** Increments when styles or the fill mode change (renderer style push). */
	styleVersion: number;
}

function hexToNumber(color: string): number {
	return parseInt(color.replace("#", ""), 16);
}

function autoStyle(color: number): LayerStyle {
	return {
		name: null,
		fillColor: color,
		frameColor: color,
		pattern: null,
		group: null,
		transparent: false,
		frameWidthPx: null,
		fromFile: false,
		fileSource: null,
		fileOrder: null,
	};
}

function colorsOf(styles: Record<string, LayerStyle>): LayerColors {
	const colors: LayerColors = {};
	for (const [key, s] of Object.entries(styles)) colors[key] = s.fillColor;
	return colors;
}

const INITIAL: LayerStoreState = {
	visibility: {},
	colors: {},
	syncEnabled: false, // Default: local only
	updateVersion: 0,
	styles: {},
	fillMode: "solid",
	properties: null,
	styleVersion: 0,
};

function createLayerStore() {
	const { subscribe, set, update } = writable<LayerStoreState>({ ...INITIAL });
	/** Layer map the store was last initialised from (same map = same document). */
	let currentLayers: Map<string, Layer> | null = null;
	/** Parser colors per key (the auto style). */
	let autoColors: Record<string, number> = {};

	return {
		subscribe,

		/**
		 * Initialize layer visibility and colors from GDS document layers.
		 * The same map again (for example after a top-cell change) keeps the styles.
		 */
		setLayers: (layers: Map<string, Layer>) => {
			const sameDocument = layers === currentLayers;
			currentLayers = layers;
			autoColors = {};
			for (const [key, layer] of layers) autoColors[key] = hexToNumber(layer.color);
			update((state) => {
				const visibility: LayerVisibility = {};
				const styles: Record<string, LayerStyle> = {};
				for (const [key, layer] of layers) {
					visibility[key] = layer.visible;
					const kept = sameDocument ? state.styles[key] : undefined;
					styles[key] = kept ?? autoStyle(autoColors[key] as number);
				}
				return {
					...state,
					visibility,
					colors: colorsOf(styles),
					styles,
					// a new document without a file falls back from pattern to solid (C5); outline stays
					fillMode: sameDocument || state.fillMode !== "pattern" ? state.fillMode : "solid",
					properties: sameDocument ? state.properties : null,
					updateVersion: state.updateVersion + 1,
					styleVersion: state.styleVersion + 1,
				};
			});
		},

		/** True when `setLayers` was last called with this map. */
		isInitializedFor: (layers: Map<string, Layer>): boolean => layers === currentLayers,

		/**
		 * Toggle visibility of a single layer
		 */
		toggleLayer: (key: string) => {
			update((state) => ({
				...state,
				visibility: {
					...state.visibility,
					[key]: !state.visibility[key],
				},
				updateVersion: state.updateVersion + 1,
			}));
		},

		/**
		 * Set visibility of a single layer
		 */
		setLayerVisibility: (key: string, visible: boolean) => {
			update((state) => ({
				...state,
				visibility: {
					...state.visibility,
					[key]: visible,
				},
				updateVersion: state.updateVersion + 1,
			}));
		},

		/** Set visibility of several layers at once (merged into the current map). */
		setVisibilityMap: (visibility: { [key: string]: boolean }) => {
			update((state) => ({
				...state,
				visibility: { ...state.visibility, ...visibility },
				updateVersion: state.updateVersion + 1,
			}));
		},

		/**
		 * Set color of a single layer
		 */
		setLayerColor: (key: string, color: number) => {
			update((state) => {
				const prev = state.styles[key] ?? autoStyle(color);
				return {
					...state,
					colors: {
						...state.colors,
						[key]: color,
					},
					styles: { ...state.styles, [key]: { ...prev, fillColor: color } },
					updateVersion: state.updateVersion + 1,
					styleVersion: state.styleVersion + 1,
				};
			});
		},

		/** Set the fill pattern of one layer (null = automatic). */
		setLayerPattern: (key: string, pattern: string | null) => {
			update((state) => {
				const prev = state.styles[key];
				if (!prev) return state;
				return {
					...state,
					styles: { ...state.styles, [key]: { ...prev, pattern } },
					updateVersion: state.updateVersion + 1,
					styleVersion: state.styleVersion + 1,
				};
			});
		},

		/** Set the global fill mode. */
		setFillMode: (mode: FillMode) => {
			update((state) =>
				state.fillMode === mode
					? state
					: { ...state, fillMode: mode, styleVersion: state.styleVersion + 1 },
			);
		},

		/**
		 * Apply resolved layer properties: covered layers take the file style, the others return to
		 * their auto style. Visibility is not changed here (it goes through the visibility path).
		 */
		applyLayerProperties: (
			resolved: Map<string, ResolvedLayerStyle>,
			summary: AppliedLayerProperties,
			fillMode?: FillMode,
		) => {
			update((state) => {
				const styles: Record<string, LayerStyle> = {};
				for (const key of Object.keys(state.styles)) {
					const auto = autoColors[key] ?? state.styles[key]?.fillColor ?? 0x888888;
					const r = resolved.get(key);
					if (!r) {
						styles[key] = autoStyle(auto);
						continue;
					}
					const fill = r.fillColor ?? auto;
					styles[key] = {
						name: r.name,
						fillColor: fill,
						frameColor: r.frameColor ?? fill,
						pattern: r.pattern,
						group: r.group,
						transparent: r.transparent,
						frameWidthPx: r.frameWidthPx,
						fromFile: true,
						fileSource: r.sourceRaw,
						fileOrder: r.entryIndex,
					};
				}
				return {
					...state,
					styles,
					colors: colorsOf(styles),
					properties: summary,
					fillMode: fillMode ?? state.fillMode,
					updateVersion: state.updateVersion + 1,
					styleVersion: state.styleVersion + 1,
				};
			});
		},

		/** Drop file styles and names: every layer returns to its auto style; fill mode solid. */
		resetStyles: () => {
			update((state) => {
				const styles: Record<string, LayerStyle> = {};
				for (const key of Object.keys(state.styles))
					styles[key] = autoStyle(autoColors[key] ?? state.styles[key]?.fillColor ?? 0x888888);
				return {
					...state,
					styles,
					colors: colorsOf(styles),
					properties: null,
					fillMode: "solid",
					updateVersion: state.updateVersion + 1,
					styleVersion: state.styleVersion + 1,
				};
			});
		},

		/**
		 * Show all layers
		 */
		showAll: () => {
			update((state) => {
				const newVisibility = { ...state.visibility };
				for (const key in newVisibility) {
					newVisibility[key] = true;
				}
				return { ...state, visibility: newVisibility, updateVersion: state.updateVersion + 1 };
			});
		},

		/**
		 * Hide all layers
		 */
		hideAll: () => {
			update((state) => {
				const newVisibility = { ...state.visibility };
				for (const key in newVisibility) {
					newVisibility[key] = false;
				}
				return { ...state, visibility: newVisibility, updateVersion: state.updateVersion + 1 };
			});
		},

		/**
		 * Toggle sync mode (for future collaboration features)
		 */
		toggleSync: () => {
			update((state) => ({
				...state,
				syncEnabled: !state.syncEnabled,
			}));
		},

		/**
		 * Set sync enabled state
		 */
		setSyncEnabled: (enabled: boolean) => {
			update((state) => ({
				...state,
				syncEnabled: enabled,
			}));
		},

		/**
		 * Apply remote visibility state (from collaboration sync)
		 * Does not trigger re-broadcast (prevents loops)
		 */
		applyRemoteVisibility: (visibility: { [key: string]: boolean }) => {
			update((state) => ({
				...state,
				visibility: { ...state.visibility, ...visibility },
				updateVersion: state.updateVersion + 1,
			}));
		},

		/**
		 * Reset store to initial state
		 */
		reset: () => {
			currentLayers = null;
			autoColors = {};
			set({ ...INITIAL });
		},

		/**
		 * Get colors as a Map (for renderer compatibility)
		 */
		getColorsMap: (state: LayerStoreState): Map<string, number> => {
			return new Map(Object.entries(state.colors));
		},

		/**
		 * Get visibility as a Map (for renderer compatibility)
		 */
		getVisibilityMap: (state: LayerStoreState): Map<string, boolean> => {
			return new Map(Object.entries(state.visibility));
		},
	};
}

export type { LayerStoreState };

/** Style of one layer with its current visibility. */
export function layerStyleOf(
	state: LayerStoreState,
	key: string,
): (LayerStyle & { visible: boolean }) | null {
	const s = state.styles[key];
	if (!s) return null;
	return { ...s, visible: state.visibility[key] ?? true };
}

export const layerStore = createLayerStore();
