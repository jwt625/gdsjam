/**
 * App wiring for layer properties (DevLog-008-09): the session singleton, the Files-tab handler
 * for `.lyp`, drag-drop onto the viewer, `?lyp=`, the reset action and the renderer binding.
 * Installed once from LayerPanel (module scope), so it is active from app start-up.
 */

import { get } from "svelte/store";
import { registerFileHandler } from "../../components/sidepanel/fileHandlers";
import { gdsStore } from "../../stores/gdsStore";
import { type AppliedLayerProperties, layerStore } from "../../stores/layerStore";
import type { GDSDocument } from "../../types/gds";
import { EXAMPLES } from "../examples/examples";
import { exampleLoadingId } from "../examples/openInViewer";
import { applyLayerVisibility, currentVisibility } from "./layerVisibility";
import { isLypFileName, type LypDocument, lypParamFromSearch } from "./lyp";
import { resolveLyp } from "./lypApply";
import { LypSession, type LypSourceInfo } from "./lypSession";
import {
	patternRegistry,
	patternsSupported,
	pushFillMode,
	pushStyles,
	readFillMode,
	registerCustomPatterns,
	type StyleRendererLike,
} from "./styleAdapter";

let session: LypSession<GDSDocument | null> | null = null;
let boundRenderer: StyleRendererLike | null = null;

function reportError(message: string): void {
	// setError also ends the loading state; while another layout is loading, only log
	if (get(gdsStore).isLoading) console.warn(`[layers] ${message}`);
	else gdsStore.setError(message);
}

/** Apply a parsed file to a document: styles, names, groups, default visibility, fill mode. */
export function applyParsedLayerProperties(
	doc: GDSDocument,
	parsed: LypDocument,
	source: LypSourceInfo,
): AppliedLayerProperties {
	if (!layerStore.isInitializedFor(doc.layers)) layerStore.setLayers(doc.layers);
	const resolution = resolveLyp(parsed, doc.layers.values());
	registerCustomPatterns(parsed.customPatterns);
	const summary: AppliedLayerProperties = {
		label: source.label,
		kind: source.kind,
		...(source.url ? { url: source.url } : {}),
		entryCount: parsed.entries.length,
		matchedLayerCount: resolution.byKey.size,
		unused: resolution.unused,
		groups: resolution.groups,
		warnings: parsed.diagnostics.warnings,
		unknownFieldCount: parsed.diagnostics.unknownCount,
		overlapCount: resolution.overlapCount,
		customPatterns: parsed.customPatterns,
		appliedAt: new Date().toISOString(),
	};
	// C5: a loaded file switches to pattern mode where patterns can be drawn
	const canPattern =
		patternRegistry() !== null && (boundRenderer ? patternsSupported(boundRenderer) : true);
	layerStore.applyLayerProperties(resolution.byKey, summary, canPattern ? "pattern" : undefined);
	const visibility: { [key: string]: boolean } = {};
	for (const [key, r] of resolution.byKey) visibility[key] = r.visible;
	applyLayerVisibility(visibility);
	if (parsed.diagnostics.warnings.length > 0 || parsed.diagnostics.unknownCount > 0)
		console.warn(
			`[layers] ${source.label}: ${parsed.diagnostics.warnings.length} warnings, ${parsed.diagnostics.unknownCount} unknown fields`,
			parsed.diagnostics,
		);
	return summary;
}

/** The app-wide layer properties session (created on first use). */
export function lypSession(): LypSession<GDSDocument | null> {
	if (!session) {
		session = new LypSession<GDSDocument | null>({
			layout: gdsStore,
			exampleLoadingId,
			examples: EXAMPLES,
			reportError,
			apply: applyParsedLayerProperties,
			initialLypUrl: typeof location !== "undefined" ? lypParamFromSearch(location.search) : null,
		});
	}
	return session;
}

/** Apply a `.lyp` file to the current layout. */
export function applyLypFile(file: Blob, name: string): Promise<boolean> {
	return lypSession().loadFromFile(file, name);
}

/** Reset: drop file styles and names, show every layer, solid fill. */
export function resetLayerProperties(): void {
	lypSession().clear();
	layerStore.resetStyles();
	const doc = get(gdsStore).document;
	if (!doc) return;
	const visibility: { [key: string]: boolean } = {};
	for (const key of doc.layers.keys()) visibility[key] = true;
	applyLayerVisibility(visibility);
}

/**
 * Keep a renderer in step with the store: styles and fill mode go out on every style change and
 * after each render; the renderer's own fill-mode changes (the O key) come back. Returns an unbind
 * function.
 */
export function bindStyleRenderer(renderer: StyleRendererLike | null): () => void {
	boundRenderer = renderer;
	if (!renderer) return () => {};
	if (!patternsSupported(renderer) && get(layerStore).fillMode === "pattern")
		layerStore.setFillMode("solid");
	let lastStyleVersion = -1;
	let lastStyles: unknown = null;
	// push the fill mode only when the store's mode changes, so a legacy renderer's own toggle
	// (O key) is not undone by an unrelated style push
	let lastMode = readFillMode(renderer, get(layerStore).fillMode) ?? get(layerStore).fillMode;
	const push = (force = false) => {
		const s = get(layerStore);
		if (!force && s.styleVersion === lastStyleVersion) return;
		lastStyleVersion = s.styleVersion;
		if (force || s.styles !== lastStyles) pushStyles(renderer, s.styles);
		lastStyles = s.styles;
		if (s.fillMode !== lastMode) {
			lastMode = s.fillMode;
			pushFillMode(renderer, s.fillMode);
		}
	};
	// Visibility set before this renderer existed (a fast `.lyp` load while the viewer was still
	// starting) never reached it; hand the current state over, locally only (no broadcast).
	// Renderers start with every layer visible, so only a state with hidden layers is re-sent.
	const republishVisibility = () => {
		if (!get(gdsStore).document) return;
		const visibility = currentVisibility();
		if (Object.values(visibility).every(Boolean)) return;
		window.dispatchEvent(new CustomEvent("layer-visibility-changed", { detail: { visibility } }));
	};
	const offStore = layerStore.subscribe(() => push());
	republishVisibility();
	let wasRendering = get(gdsStore).isRendering;
	const offRender = gdsStore.subscribe((g) => {
		if (wasRendering && !g.isRendering) {
			push(true);
			republishVisibility();
		}
		wasRendering = g.isRendering;
	});
	const offRenderer = renderer.subscribeStyle?.(() => {
		const mode = readFillMode(renderer, get(layerStore).fillMode);
		if (mode && mode !== get(layerStore).fillMode) {
			lastMode = mode;
			layerStore.setFillMode(mode);
		}
	});
	return () => {
		offStore();
		offRender();
		offRenderer?.();
		if (boundRenderer === renderer) boundRenderer = null;
	};
}

/** Fill mode change from a renderer without a style subscription (legacy O key). */
export function syncFillModeFromRenderer(): void {
	const mode = readFillMode(boundRenderer, get(layerStore).fillMode);
	// pushing it back is a no-op: the renderer already shows this mode
	if (mode && mode !== get(layerStore).fillMode) layerStore.setFillMode(mode);
}

function lypFileFrom(dt: DataTransfer | null): File | null {
	if (!dt) return null;
	for (const f of Array.from(dt.files)) if (isLypFileName(f.name)) return f;
	return null;
}

function overViewer(target: EventTarget | null): boolean {
	const el = target instanceof Element ? target : null;
	return !!el?.closest(".viewer-wrapper");
}

let installed = false;

/** Session, Files-tab handler and drag-drop. Idempotent; lives for the app's lifetime. */
export function installLypIntegration(): void {
	if (installed || typeof window === "undefined") return;
	installed = true;
	lypSession();
	registerFileHandler({
		id: "layer-properties",
		label: "Apply layer properties to the open layout",
		test: isLypFileName,
		open: async (file) => {
			await applyLypFile(new Blob([await file.read()]), file.name);
		},
	});
	window.addEventListener(
		"dragover",
		(ev: DragEvent) => {
			if (!get(gdsStore).document || !overViewer(ev.target)) return;
			if (!ev.dataTransfer?.types.includes("Files")) return;
			ev.preventDefault();
		},
		true,
	);
	window.addEventListener(
		"drop",
		(ev: DragEvent) => {
			if (!get(gdsStore).document || !overViewer(ev.target)) return;
			const f = lypFileFrom(ev.dataTransfer);
			if (!f) return;
			ev.preventDefault();
			ev.stopPropagation();
			void applyLypFile(f, f.name);
		},
		true,
	);
}
