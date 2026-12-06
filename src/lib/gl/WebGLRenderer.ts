/**
 * WebGLRenderer: WebGL2 instanced renderer behind the PixiRenderer public API
 * (DevLog-008-00 contract C3, DevLog-008-02).
 *
 * Viewport convention (identical to Pixi): state {x, y, scale} in CSS px with
 * screenX = x + worldX * scale and screenY = y - worldY * scale (Y-up world,
 * container scale.y = -scale). The collaboration wire format is unchanged.
 *
 * Overlays (grid, scale bar, coordinates, FPS, measurement) and the minimap
 * belong to W3: this class keeps their state and notifies an optional overlay
 * host; the corresponding methods are marked as delegating stubs.
 */

import type { BoundingBox, GDSDocument } from "../../types/gds";
import {
	buildRenderDiagnostics,
	failedRenderDiagnostics,
	renderStatusMessage,
} from "../diagnostics/renderDiagnostics";
import { subscribePatterns } from "../layers/patterns";
import type { ActiveMeasurement, DistanceMeasurement } from "../measurements/types";
import { InputController } from "../renderer/controls/InputController";
import { ZoomLimits } from "../renderer/lod/ZoomLimits";
import type { DocumentRenderScope, ViewportState } from "../renderer/PixiRenderer";
import type { RenderProgressCallback } from "../renderer/rendering/GDSRenderer";
import { renderSourceFromGDSDocument } from "./fromGDSDocument";
import {
	DEFAULT_STYLE,
	type DrawStats,
	type DrawStyle,
	GLBackend,
	type HighlightDraw,
} from "./glBackend";
import {
	FILL_MODES,
	type FillMode,
	type LayerStyle,
	type LayerStyleArrays,
	type ResolvedLayerStyle,
	resolvedStyleMap,
	resolveLayerStyles,
} from "./layerStyle";
import { resolvedOccurrenceBBox, resolvePath, type WorldBBox } from "./paths";
import { type PickHit, type PickOptions, pickAll } from "./picking";
import { type PreparedScene, prepareScene, visibilityMask } from "./prepareScene";
import { layerKeyOf, type RenderSource } from "./renderSource";
import {
	type Camera,
	DEFAULT_MAX_FRAME_ITEMS,
	DEFAULT_PROXY_PX,
	FrameBuilder,
	type FrameTelemetry,
	type TraversalRoot,
} from "./traversal";

export type { FillMode, LayerStyle, ResolvedLayerStyle } from "./layerStyle";
export type { PickHit, PickOptions } from "./picking";

export interface HighlightStyle {
	/** CSS hex color. */
	color: string;
	/** Fill alpha (default 0.45). */
	fillAlpha?: number;
	/** Outline width in CSS px (default 2). */
	outlineWidthPx?: number;
}

export interface HighlightSet {
	paths: string[];
	style: HighlightStyle;
	/** Root cell name the paths are relative to (default: first render-scope root). */
	rootCellName?: string;
}

export interface FlyToOptions {
	animate?: boolean;
	durationMs?: number;
	/** Fraction of the view left as margin (default 0.1). */
	padding?: number;
}

export interface WebGLFrameTelemetry {
	traversal: FrameTelemetry | null;
	draw: DrawStats | null;
	/** Traversal + highlight traversal + GL submission, ms. */
	cpuFrameMs: number;
	/** GPU time of a recent frame (EXT_disjoint_timer_query_webgl2), ms; null when unavailable. */
	gpuFrameMs: number | null;
	frameCount: number;
}

/** Optional overlay host (W3 OverlayLayer); every member optional. */
export interface OverlayHost {
	onViewportChanged?(state: ViewportState, screen: { width: number; height: number }): void;
	onCursorMoved?(screenX: number, screenY: number, worldX: number, worldY: number): void;
	setGridVisible?(visible: boolean): void;
	updateMeasurementOverlay?(
		measurements: Map<string, DistanceMeasurement>,
		activeMeasurement: ActiveMeasurement | null,
		cursorWorldPos: { worldX: number; worldY: number } | null,
		visible: boolean,
		highlightedMeasurementId: string | null,
		viewport: ViewportState,
	): void;
	onFrame?(fps: number): void;
	/** Document units changed (every document or source load). */
	onUnitsChanged?(units: { database: number; user: number }): void;
	destroy?(): void;
}

export interface WebGLRendererOptions {
	/** Builds the RenderSource for a document (default: legacy adapter; W1 store at Wave 1). */
	sourceProvider?: (document: GDSDocument) => RenderSource;
	antialias?: boolean;
	proxyPx?: number;
	maxFrameItems?: number;
	outlineWidthCss?: number;
	/** Attach mouse/touch/keyboard controllers (default true). */
	enableInput?: boolean;
	overlayHost?: OverlayHost;
	/**
	 * Clear to (0, 0, 0, 0) instead of the opaque background: the app's
	 * OverlayLayer underlay canvas paints background and grid beneath (default false).
	 */
	transparentBackground?: boolean;
	/** Split large flat cells into spatial chunks (default true; false for benchmarks). */
	chunkLargeCells?: boolean;
}

const CONTEXT_CELL = (name: string) => name.includes("CONTEXT_INFO") || name.startsWith("$$$");

interface Animation {
	from: { cx: number; cy: number; scale: number };
	to: { cx: number; cy: number; scale: number };
	start: number;
	duration: number;
}

export class WebGLRenderer {
	private canvas: HTMLCanvasElement | null = null;
	private backend: GLBackend | null = null;
	private readonly options: WebGLRendererOptions;
	private isInitialized = false;

	// Viewport (Pixi convention).
	private vx = 0;
	private vy = 0;
	private vscale = 1;
	private cssWidth = 1;
	private cssHeight = 1;
	private dpr = 1;

	// Document and scene.
	private currentDocument: GDSDocument | null = null;
	private currentRenderScope: DocumentRenderScope | null = null;
	private documentUnits = { database: 1e-9, user: 1e-6 };
	private source: RenderSource | null = null;
	private scene: PreparedScene | null = null;
	private roots: number[] = [];
	private readonly sourceCache = new WeakMap<GDSDocument, RenderSource>();
	private readonly sceneCache = new WeakMap<RenderSource, PreparedScene>();

	// Style and visibility.
	private style: DrawStyle;
	private layerVisibility = new Map<string, boolean>();
	private visibleMask: Uint32Array = new Uint32Array(1);
	private proxyPx: number;
	private maxFrameItems: number;
	private gridVisible = true;
	private fillMode: FillMode = "solid";
	private layerStyles = new Map<string, LayerStyle>();
	private layerOrder: string[] | null = null;
	private styleArrays: LayerStyleArrays | null = null;
	private styleArraysScene: PreparedScene | null = null;
	private styleVersion = 0;
	private styleListeners = new Set<() => void>();
	private unsubscribePatterns: (() => void) | null = null;

	// Frame state.
	private readonly frame = new FrameBuilder();
	private highlightSets: { roots: TraversalRoot[]; style: HighlightStyle; frame: FrameBuilder }[] =
		[];
	private spotlight = false;
	private dirty = true;
	private rafHandle: number | null = null;
	private lastTelemetry: WebGLFrameTelemetry = {
		traversal: null,
		draw: null,
		cpuFrameMs: 0,
		gpuFrameMs: null,
		frameCount: 0,
	};
	private frameTimes: number[] = [];
	private animation: Animation | null = null;
	private idleWaiters: (() => void)[] = [];

	// Input and callbacks.
	private zoomLimits = new ZoomLimits();
	private inputController: InputController | null = null;
	private resizeObserver: ResizeObserver | null = null;
	private onViewportChangedCallback: ((state: ViewportState) => void) | null = null;
	private onViewportBlockedCallback: (() => void) | null = null;
	private viewportListeners = new Set<(state: ViewportState) => void>();
	private isViewportLocked = false;
	private overlayHost: OverlayHost | null;
	private readonly layerVisibilityChangeHandler: EventListener;
	private readonly contextLostHandler = (event: Event) => {
		event.preventDefault();
		this.backend?.onContextLost();
	};
	private readonly contextRestoredHandler = () => {
		this.backend?.onContextRestored();
		this.backend?.setScene(this.scene);
		this.requestRender();
	};

	constructor(options: WebGLRendererOptions = {}) {
		this.options = options;
		this.proxyPx = options.proxyPx ?? DEFAULT_PROXY_PX;
		this.maxFrameItems = options.maxFrameItems ?? DEFAULT_MAX_FRAME_ITEMS;
		this.style = {
			...DEFAULT_STYLE,
			outlineWidthCss: options.outlineWidthCss ?? 1,
			backgroundAlpha: options.transparentBackground ? 0 : 1,
		};
		this.overlayHost = options.overlayHost ?? null;
		this.layerVisibilityChangeHandler = (event: Event) => {
			const detail = (event as CustomEvent).detail as { visibility?: Record<string, boolean> };
			if (detail?.visibility) this.updateLayerVisibility(detail.visibility);
		};
	}

	// ------------------------------------------------------------------ lifecycle

	async init(canvas: HTMLCanvasElement): Promise<void> {
		this.canvas = canvas;
		const gl = canvas.getContext("webgl2", {
			antialias: this.options.antialias ?? true,
			alpha: this.options.transparentBackground ?? false,
			premultipliedAlpha: true,
			depth: false,
			stencil: false,
			preserveDrawingBuffer: false,
			powerPreference: "high-performance",
		});
		if (!gl) throw new Error("WebGL2 is not available in this browser");
		this.backend = new GLBackend(gl);
		canvas.addEventListener("webglcontextlost", this.contextLostHandler);
		canvas.addEventListener("webglcontextrestored", this.contextRestoredHandler);
		this.resizeToParent();
		const parent = canvas.parentElement;
		if (parent && typeof ResizeObserver !== "undefined") {
			this.resizeObserver = new ResizeObserver(() => this.resizeToParent());
			this.resizeObserver.observe(parent);
		}
		if (this.options.enableInput ?? true) {
			this.inputController = new InputController(canvas, {
				onZoom: this.handleZoom.bind(this),
				onPan: this.handlePan.bind(this),
				onFitToView: this.fitToView.bind(this),
				onToggleGrid: this.toggleGrid.bind(this),
				onCoordinatesUpdate: this.handleCoordinatesUpdate.bind(this),
				getScreenCenter: () => ({ x: this.cssWidth / 2, y: this.cssHeight / 2 }),
			});
		}
		window.addEventListener("layer-visibility-changed", this.layerVisibilityChangeHandler);
		this.unsubscribePatterns = subscribePatterns(() => this.styleChanged());
		this.isInitialized = true;
		this.rafHandle = requestAnimationFrame(this.tick);
	}

	destroy(): void {
		if (this.rafHandle !== null) cancelAnimationFrame(this.rafHandle);
		this.rafHandle = null;
		this.inputController?.destroy();
		this.inputController = null;
		this.resizeObserver?.disconnect();
		this.resizeObserver = null;
		window.removeEventListener("layer-visibility-changed", this.layerVisibilityChangeHandler);
		this.unsubscribePatterns?.();
		this.unsubscribePatterns = null;
		this.styleListeners.clear();
		this.canvas?.removeEventListener("webglcontextlost", this.contextLostHandler);
		this.canvas?.removeEventListener("webglcontextrestored", this.contextRestoredHandler);
		this.overlayHost?.destroy?.();
		this.backend?.dispose();
		this.backend = null;
		this.isInitialized = false;
		this.resolveIdle();
	}

	isReady(): boolean {
		return this.isInitialized;
	}

	setOverlayHost(host: OverlayHost | null): void {
		this.overlayHost = host;
		host?.setGridVisible?.(this.gridVisible);
		host?.onUnitsChanged?.({ ...this.documentUnits });
		this.notifyOverlay();
	}

	// ------------------------------------------------------------------ sizing

	private resizeToParent(): void {
		const parent = this.canvas?.parentElement;
		if (!parent) return;
		this.resize(parent.clientWidth, parent.clientHeight);
	}

	resize(width: number, height: number): void {
		const canvas = this.canvas;
		if (!canvas) return;
		const w = Math.max(1, Math.round(width));
		const h = Math.max(1, Math.round(height));
		const dpr = window.devicePixelRatio || 1;
		this.cssWidth = w;
		this.cssHeight = h;
		this.dpr = dpr;
		canvas.style.width = `${w}px`;
		canvas.style.height = `${h}px`;
		const pw = Math.max(1, Math.round(w * dpr));
		const ph = Math.max(1, Math.round(h * dpr));
		if (canvas.width !== pw) canvas.width = pw;
		if (canvas.height !== ph) canvas.height = ph;
		this.requestRender();
		this.notifyOverlay();
	}

	triggerResize(): void {
		this.resizeToParent();
	}

	getScreenDimensions(): { width: number; height: number } {
		return { width: this.cssWidth, height: this.cssHeight };
	}

	// ------------------------------------------------------------------ documents

	async renderGDSDocument(
		document: GDSDocument,
		onProgress?: RenderProgressCallback,
		skipFitToView = false,
		_overrideScale?: number,
		renderScope?: DocumentRenderScope,
	): Promise<void> {
		this.currentDocument = document;
		this.currentRenderScope = renderScope
			? { topCellNames: [...renderScope.topCellNames], bounds: { ...renderScope.bounds } }
			: { topCellNames: [...document.topCells], bounds: { ...document.boundingBox } };
		this.documentUnits = { ...document.units };
		this.overlayHost?.onUnitsChanged?.({ ...this.documentUnits });
		onProgress?.(0, "Preparing to render...");
		await new Promise((resolve) => setTimeout(resolve, 0));
		try {
			let source = this.sourceCache.get(document);
			if (!source) {
				source = (this.options.sourceProvider ?? renderSourceFromGDSDocument)(document);
				this.sourceCache.set(document, source);
			}
			onProgress?.(60, "Preparing scene...");
			this.setRenderSource(source, this.currentRenderScope.topCellNames, { fit: false });
			if (!skipFitToView) {
				onProgress?.(90, "Fitting to view...");
				this.fitToView();
			}
			let polygons = 0;
			for (const cell of source.cells) {
				for (const batch of cell.batches)
					polygons += Math.max(0, batch.polygonVertexStart.length - 1);
			}
			const diagnostics = buildRenderDiagnostics(document, {
				budgetExhausted: false,
				depthLimited: false,
				renderedPolygons: polygons,
				polygonBudget: Number.POSITIVE_INFINITY,
			});
			onProgress?.(100, renderStatusMessage(diagnostics), diagnostics);
		} catch (error) {
			this.clear();
			onProgress?.(100, "Rendering failed", failedRenderDiagnostics(error));
			throw error;
		}
	}

	/**
	 * Attach a RenderSource directly (W1 store adapter, harness). `topCellNames`
	 * selects the render scope; default = the source's top cells.
	 */
	setRenderSource(
		source: RenderSource,
		topCellNames?: readonly string[],
		options: { fit?: boolean } = {},
	): void {
		const sourceChanged = this.source !== source;
		if (
			sourceChanged &&
			this.currentDocument &&
			this.sourceCache.get(this.currentDocument) !== source
		) {
			// A direct source replaces the document-backed one: drop the stale document scope.
			this.currentDocument = null;
			this.currentRenderScope = null;
		}
		if (sourceChanged) {
			let scene = this.sceneCache.get(source);
			if (!scene) {
				scene = prepareScene(source, { chunking: this.options.chunkLargeCells ?? true });
				this.sceneCache.set(source, scene);
			}
			this.source = source;
			this.scene = scene;
			this.backend?.setScene(scene);
			this.highlightSets = [];
			this.styleChanged();
		}
		const scene = this.scene as PreparedScene;
		if (!this.currentDocument) {
			this.documentUnits = { ...source.units };
			this.overlayHost?.onUnitsChanged?.({ ...this.documentUnits });
		}
		const names = topCellNames ?? source.topCellIds.map((id) => source.cellNames[id] as string);
		const idByName = new Map(source.cellNames.map((name, id) => [name, id]));
		this.roots = names
			.filter((name) => !CONTEXT_CELL(name))
			.map((name) => idByName.get(name))
			.filter((id): id is number => id !== undefined);
		// Harness / direct sources own the scope; renderGDSDocument sets its own scope first.
		if (
			!this.currentDocument &&
			(sourceChanged || topCellNames !== undefined || !this.currentRenderScope)
		) {
			const bounds = this.rootsBounds() ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
			this.currentRenderScope = { topCellNames: names, bounds };
		}
		this.updateVisibleMask(scene);
		if (options.fit ?? true) this.fitToView();
		this.requestRender();
	}

	/** World bounds of the render-scope roots (hierarchical, exact for absolute STRANS). */
	private rootsBounds(): BoundingBox | null {
		const scene = this.scene;
		if (!scene) return null;
		let bounds: BoundingBox | null = null;
		for (const root of this.roots) {
			const occurrence = resolvePath(scene, root, "");
			const box = occurrence ? resolvedOccurrenceBBox(scene, occurrence) : null;
			if (!box) continue;
			bounds = bounds
				? {
						minX: Math.min(bounds.minX, box.minX),
						minY: Math.min(bounds.minY, box.minY),
						maxX: Math.max(bounds.maxX, box.maxX),
						maxY: Math.max(bounds.maxY, box.maxY),
					}
				: box;
		}
		return bounds;
	}

	clear(_preserveOverview = true): void {
		this.source = null;
		this.scene = null;
		this.roots = [];
		this.highlightSets = [];
		this.backend?.setScene(null);
		this.requestRender();
	}

	unloadDocument(): void {
		this.clear(false);
		this.currentDocument = null;
		this.currentRenderScope = null;
	}

	getDocumentBoundingBox(): BoundingBox | null {
		return this.currentRenderScope ? { ...this.currentRenderScope.bounds } : null;
	}

	getCurrentDocument(): GDSDocument | null {
		return this.currentDocument;
	}

	getRenderSource(): RenderSource | null {
		return this.source;
	}

	getPreparedScene(): PreparedScene | null {
		return this.scene;
	}

	getRootCellIds(): readonly number[] {
		return this.roots;
	}

	/** Pixi-path prototype telemetry; not applicable to the WebGL renderer. */
	getCompleteOverviewTelemetry(): null {
		return null;
	}

	getDocumentUnits(): { database: number; user: number } {
		return { ...this.documentUnits };
	}

	// ------------------------------------------------------------------ style and layers

	/** Cycle the fill mode: solid -> pattern -> outline -> solid (the `O` key). */
	toggleFill(): void {
		const next = FILL_MODES[(FILL_MODES.indexOf(this.fillMode) + 1) % FILL_MODES.length];
		this.setFillMode(next as FillMode);
	}

	/** Legacy meaning: true unless in outline mode. */
	isFillMode(): boolean {
		return this.fillMode !== "outline";
	}

	setFillMode(mode: FillMode): void {
		if (!FILL_MODES.includes(mode)) throw new Error(`Unknown fill mode "${mode}"`);
		if (mode === this.fillMode) return;
		this.fillMode = mode;
		this.style = { ...this.style, fill: mode !== "outline" };
		this.styleChanged();
	}

	getFillMode(): FillMode {
		return this.fillMode;
	}

	/**
	 * Replace all layer styles, keyed by "layer:datatype" (DevLog-008-08).
	 * Missing keys and fields get defaults (layer color, auto pattern). A
	 * `visible` field also updates layer visibility.
	 */
	setLayerStyles(
		styles: ReadonlyMap<string, LayerStyle> | Readonly<Record<string, LayerStyle>>,
	): void {
		const entries = styles instanceof Map ? [...styles.entries()] : Object.entries(styles);
		this.layerStyles = new Map(entries.map(([key, style]) => [key, { ...style }]));
		let visibilityChanged = false;
		for (const [key, style] of this.layerStyles) {
			if (style.visible === undefined) continue;
			if (this.layerVisibility.get(key) !== style.visible) visibilityChanged = true;
			this.layerVisibility.set(key, style.visible);
		}
		if (visibilityChanged && this.scene) this.updateVisibleMask(this.scene);
		this.styleChanged();
	}

	/**
	 * Stacking order, keys bottom first: pass a KLayout layer list in file order
	 * (later entries are drawn on top). Listed layers draw above unlisted ones;
	 * null resets to the default (ascending layer, datatype; higher on top).
	 * Applies in every fill mode, to the minimap and to pick priority.
	 */
	setLayerOrder(keysBottomFirst: readonly string[] | null): void {
		this.layerOrder = keysBottomFirst ? [...keysBottomFirst] : null;
		this.styleChanged();
	}

	getLayerStyles(): Map<string, LayerStyle> {
		return new Map([...this.layerStyles].map(([key, style]) => [key, { ...style }]));
	}

	/** Per loaded layer: colors, pattern and frame width after defaults and auto patterns. */
	getEffectiveLayerStyles(): Map<string, ResolvedLayerStyle> {
		const arrays = this.getLayerStyleArrays();
		if (!arrays || !this.scene) return new Map();
		return resolvedStyleMap(this.scene, arrays, this.layerStyles);
	}

	/** Resolved per-layer-id arrays (minimap); null without a scene. */
	getLayerStyleArrays(): LayerStyleArrays | null {
		const scene = this.scene;
		if (!scene) return null;
		if (!this.styleArrays || this.styleArraysScene !== scene) {
			this.styleArrays = resolveLayerStyles(
				scene,
				this.layerStyles,
				this.fillMode,
				this.styleVersion,
				this.layerOrder,
			);
			this.styleArraysScene = scene;
		}
		return this.styleArrays;
	}

	/** Called on fill mode, style, pattern registry or scene changes. */
	subscribeStyle(listener: () => void): () => void {
		this.styleListeners.add(listener);
		return () => this.styleListeners.delete(listener);
	}

	getStyleVersion(): number {
		return this.styleVersion;
	}

	private styleChanged(): void {
		this.styleVersion++;
		this.styleArrays = null;
		this.requestRender();
		for (const listener of this.styleListeners) listener();
	}

	/** DrawStyle for the backend, with the fill mode and resolved layer styles. */
	private drawStyle(): DrawStyle {
		return {
			...this.style,
			pattern: this.fillMode === "pattern",
			layerStyles: this.getLayerStyleArrays(),
		};
	}

	/** Grid drawing is W3's OverlayLayer; this keeps the state and forwards it. */
	toggleGrid(): void {
		this.gridVisible = !this.gridVisible;
		this.overlayHost?.setGridVisible?.(this.gridVisible);
	}

	isGridVisible(): boolean {
		return this.gridVisible;
	}

	setStyle(style: Partial<DrawStyle>): void {
		this.style = { ...this.style, ...style };
		if (style.fill !== undefined && style.fill !== (this.fillMode !== "outline")) {
			this.fillMode = style.fill ? "solid" : "outline";
			this.styleChanged();
		}
		this.requestRender();
	}

	setProxyPx(px: number): void {
		this.proxyPx = Math.max(0, px);
		this.requestRender();
	}

	setMaxFrameItems(items: number): void {
		this.maxFrameItems = Math.max(1, items);
		this.requestRender();
	}

	private updateLayerVisibility(visibility: Record<string, boolean>): void {
		this.layerVisibility.clear();
		for (const [key, visible] of Object.entries(visibility)) this.layerVisibility.set(key, visible);
		if (this.scene) this.updateVisibleMask(this.scene);
		this.requestRender();
	}

	setLayerVisibility(visibility: Record<string, boolean>): void {
		this.updateLayerVisibility(visibility);
	}

	private updateVisibleMask(scene: PreparedScene): void {
		const layers = scene.source.layers;
		this.visibleMask = visibilityMask(
			scene,
			(layerId) => this.layerVisibility.get(layerKeyOf(layers[layerId] as never)) ?? true,
		);
	}

	// ------------------------------------------------------------------ viewport

	getViewportState(): ViewportState {
		return { x: this.vx, y: this.vy, scale: this.vscale };
	}

	setViewportState(state: ViewportState): void {
		this.vx = state.x;
		this.vy = state.y;
		this.vscale = state.scale;
		this.viewportChanged();
	}

	setOnViewportChanged(callback: ((state: ViewportState) => void) | null): void {
		this.onViewportChangedCallback = callback;
	}

	setOnViewportBlocked(callback: (() => void) | null): void {
		this.onViewportBlockedCallback = callback;
	}

	/** Additional viewport listeners (overlays, minimap). Returns an unsubscribe function. */
	subscribeViewport(listener: (state: ViewportState) => void): () => void {
		this.viewportListeners.add(listener);
		return () => this.viewportListeners.delete(listener);
	}

	setViewportLocked(locked: boolean): void {
		this.isViewportLocked = locked;
	}

	isViewportLockedState(): boolean {
		return this.isViewportLocked;
	}

	/** The view's camera (no pattern-mode grid shift). */
	private viewCamera(): Camera {
		return {
			centerX: (this.cssWidth / 2 - this.vx) / this.vscale,
			centerY: (this.vy - this.cssHeight / 2) / this.vscale,
			scale: this.vscale,
			widthCss: this.cssWidth,
			heightCss: this.cssHeight,
		};
	}

	/** Camera for drawing. */
	private camera(): Camera {
		return this.patternGridCamera(this.viewCamera());
	}

	/**
	 * Pattern mode samples the layout as KLayout does: KLayout puts a coordinate
	 * s (CSS px from the bottom-left) on pixel round(s), i.e. it samples pixel p
	 * at s = p, while WebGL samples at the pixel center p + 0.5. Moving the
	 * geometry up and right by half a CSS pixel makes fills and frames land on the
	 * same pixels as in KLayout. Solid and outline modes are unchanged.
	 */
	private patternGridCamera(camera: Camera): Camera {
		if (this.fillMode !== "pattern") return camera;
		const half = 0.5 / camera.scale;
		return { ...camera, centerX: camera.centerX - half, centerY: camera.centerY - half };
	}

	private viewportBounds(): BoundingBox {
		return {
			minX: -this.vx / this.vscale,
			minY: (this.vy - this.cssHeight) / this.vscale,
			maxX: (this.cssWidth - this.vx) / this.vscale,
			maxY: this.vy / this.vscale,
		};
	}

	getPublicViewportBounds(): BoundingBox {
		return this.viewportBounds();
	}

	setPublicViewportBounds(bounds: BoundingBox): void {
		if (this.isViewportLocked) {
			this.onViewportBlockedCallback?.();
			return;
		}
		const width = bounds.maxX - bounds.minX;
		const height = bounds.maxY - bounds.minY;
		if (
			![bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].every(Number.isFinite) ||
			width <= 0 ||
			height <= 0
		) {
			throw new Error("Viewport bounds must be finite and have positive width and height");
		}
		const scale = Math.min(this.cssWidth / width, this.cssHeight / height);
		this.setViewportCenterAndScale(
			(bounds.minX + bounds.maxX) / 2,
			(bounds.minY + bounds.maxY) / 2,
			scale,
		);
	}

	setViewportCenter(worldX: number, worldY: number): void {
		if (this.isViewportLocked) {
			this.onViewportBlockedCallback?.();
			return;
		}
		this.vx = this.cssWidth / 2 - worldX * this.vscale;
		this.vy = this.cssHeight / 2 + worldY * this.vscale;
		this.viewportChanged();
	}

	setViewportCenterAndScale(worldX: number, worldY: number, scale: number): void {
		if (this.isViewportLocked) {
			this.onViewportBlockedCallback?.();
			return;
		}
		this.vscale = scale;
		this.vx = this.cssWidth / 2 - worldX * scale;
		this.vy = this.cssHeight / 2 + worldY * scale;
		this.viewportChanged();
	}

	fitToView(): boolean {
		if (this.isViewportLocked) {
			this.onViewportBlockedCallback?.();
			return false;
		}
		if (!this.isInitialized) return true;
		const bounds = this.rootsBounds() ?? this.currentRenderScope?.bounds ?? null;
		if (!bounds) return true;
		const bw = bounds.maxX - bounds.minX;
		const bh = bounds.maxY - bounds.minY;
		if (bw === 0 || bh === 0) return true;
		const scale = Math.min(this.cssWidth / bw, this.cssHeight / bh) * 0.9;
		this.vscale = scale;
		this.vx = (this.cssWidth - bw * scale) / 2 - bounds.minX * scale;
		this.vy = (this.cssHeight + bh * scale) / 2 + bounds.minY * scale;
		this.animation = null;
		this.viewportChanged();
		return true;
	}

	/** Zoom so that `bbox` fills the view with a margin (C3 `flyTo`). */
	flyTo(bbox: BoundingBox, options: FlyToOptions = {}): boolean {
		if (this.isViewportLocked) {
			this.onViewportBlockedCallback?.();
			return false;
		}
		const padding = options.padding ?? 0.1;
		const w = Math.max(bbox.maxX - bbox.minX, 1e-9);
		const h = Math.max(bbox.maxY - bbox.minY, 1e-9);
		let scale = Math.min(this.cssWidth / w, this.cssHeight / h) * (1 - 2 * padding);
		scale = this.zoomLimits.clampZoomScale(
			scale,
			this.viewportBounds(),
			this.vscale,
			this.documentUnits,
		);
		const target = { cx: (bbox.minX + bbox.maxX) / 2, cy: (bbox.minY + bbox.maxY) / 2, scale };
		const camera = this.viewCamera();
		if (options.animate === false || (options.durationMs ?? 300) <= 0) {
			this.setViewportCenterAndScale(target.cx, target.cy, target.scale);
			return true;
		}
		this.animation = {
			from: { cx: camera.centerX, cy: camera.centerY, scale: this.vscale },
			to: target,
			start: performance.now(),
			duration: options.durationMs ?? 300,
		};
		this.requestRender();
		return true;
	}

	private stepAnimation(now: number): void {
		const animation = this.animation;
		if (!animation) return;
		const t = Math.min(1, (now - animation.start) / animation.duration);
		const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
		// Interpolate scale logarithmically, center linearly.
		const scale = Math.exp(
			Math.log(animation.from.scale) +
				(Math.log(animation.to.scale) - Math.log(animation.from.scale)) * e,
		);
		const cx = animation.from.cx + (animation.to.cx - animation.from.cx) * e;
		const cy = animation.from.cy + (animation.to.cy - animation.from.cy) * e;
		this.vscale = scale;
		this.vx = this.cssWidth / 2 - cx * scale;
		this.vy = this.cssHeight / 2 + cy * scale;
		if (t >= 1) this.animation = null;
		this.viewportChanged();
	}

	private handleZoom(zoomFactor: number, centerX: number, centerY: number): boolean {
		if (this.isViewportLocked) {
			this.onViewportBlockedCallback?.();
			return false;
		}
		this.animation = null;
		const worldX = (centerX - this.vx) / this.vscale;
		const worldY = (centerY - this.vy) / -this.vscale;
		const clamped = this.zoomLimits.clampZoomScale(
			this.vscale * zoomFactor,
			this.viewportBounds(),
			this.vscale,
			this.documentUnits,
		);
		this.vscale = clamped;
		this.vx = centerX - worldX * clamped;
		this.vy = centerY + worldY * clamped;
		this.viewportChanged();
		return true;
	}

	private handlePan(dx: number, dy: number): boolean {
		if (this.isViewportLocked) {
			this.onViewportBlockedCallback?.();
			return false;
		}
		this.animation = null;
		this.vx += dx;
		this.vy += dy;
		this.viewportChanged();
		return true;
	}

	private handleCoordinatesUpdate(mouseX: number, mouseY: number): void {
		const worldX = (mouseX - this.vx) / this.vscale;
		const worldY = (this.vy - mouseY) / this.vscale;
		this.overlayHost?.onCursorMoved?.(mouseX, mouseY, worldX, worldY);
	}

	private viewportChanged(): void {
		this.requestRender();
		const state = this.getViewportState();
		this.onViewportChangedCallback?.(state);
		for (const listener of this.viewportListeners) listener(state);
		this.notifyOverlay();
	}

	private notifyOverlay(): void {
		this.overlayHost?.onViewportChanged?.(this.getViewportState(), this.getScreenDimensions());
	}

	/** Measurement drawing is W3's OverlayLayer; forwarded with the current viewport. */
	updateMeasurementOverlay(
		measurements: Map<string, DistanceMeasurement>,
		activeMeasurement: ActiveMeasurement | null,
		cursorWorldPos: { worldX: number; worldY: number } | null,
		visible: boolean,
		highlightedMeasurementId: string | null,
	): void {
		this.overlayHost?.updateMeasurementOverlay?.(
			measurements,
			activeMeasurement,
			cursorWorldPos,
			visible,
			highlightedMeasurementId,
			this.getViewportState(),
		);
	}

	screenToWorld(screenX: number, screenY: number): { x: number; y: number } {
		return { x: (screenX - this.vx) / this.vscale, y: (this.vy - screenY) / this.vscale };
	}

	worldToScreen(worldX: number, worldY: number): { x: number; y: number } {
		return { x: this.vx + worldX * this.vscale, y: this.vy - worldY * this.vscale };
	}

	// ------------------------------------------------------------------ picking and highlight

	pick(screenX: number, screenY: number, options: PickOptions = {}): PickHit[] {
		return this.pickAll(screenX, screenY, options)[0] ?? [];
	}

	/** Every candidate hit chain, best first. */
	pickAll(screenX: number, screenY: number, options: PickOptions = {}): PickHit[][] {
		const scene = this.scene;
		if (!scene) return [];
		const world = this.screenToWorld(screenX, screenY);
		const layerRank = new Int32Array(scene.layerCount);
		(this.getLayerStyleArrays()?.drawOrder ?? scene.layerDrawOrder).forEach((layerId, rank) => {
			layerRank[layerId] = rank;
		});
		return pickAll(
			{
				scene,
				roots: this.roots,
				worldX: world.x,
				worldY: world.y,
				scale: this.vscale,
				proxyPx: this.lastTelemetry.traversal?.effectiveProxyPx ?? this.proxyPx,
				visible: this.visibleMask,
				layerRank,
			},
			options,
		);
	}

	private rootIdFor(name?: string): number | undefined {
		if (!this.source) return undefined;
		if (name === undefined) return this.roots[0];
		const id = this.source.cellNames.indexOf(name);
		return id >= 0 ? id : undefined;
	}

	getOccurrenceBBox(path: string, rootCellName?: string): BoundingBox | null {
		const scene = this.scene;
		const root = this.rootIdFor(rootCellName);
		if (!scene || root === undefined) return null;
		const occurrence = resolvePath(scene, root, path);
		return occurrence ? resolvedOccurrenceBBox(scene, occurrence) : null;
	}

	/** Replace all highlight sets. Unresolvable paths are skipped and reported. */
	setHighlight(sets: HighlightSet[]): { unresolved: string[] } {
		const unresolved: string[] = [];
		const scene = this.scene;
		this.highlightSets = [];
		if (!scene) return { unresolved: sets.flatMap((set) => set.paths) };
		for (const set of sets) {
			const root = this.rootIdFor(set.rootCellName);
			const roots: TraversalRoot[] = [];
			for (const path of set.paths) {
				const occurrence = root === undefined ? null : resolvePath(scene, root, path);
				if (!occurrence) {
					unresolved.push(path);
					continue;
				}
				if (occurrence.wholeArray) {
					const f = occurrence.wholeArray.parentFrame;
					roots.push({
						cellId: occurrence.wholeArray.parentCellId,
						affine: f.subarray(0, 6),
						rotation: f[6],
						magnification: f[7],
						parity: f[8],
						onlyRef: occurrence.wholeArray.refIndex,
					});
				} else {
					const f = occurrence.frame;
					roots.push({
						cellId: occurrence.cellId,
						affine: f.subarray(0, 6),
						rotation: f[6],
						magnification: f[7],
						parity: f[8],
					});
				}
			}
			if (roots.length > 0)
				this.highlightSets.push({ roots, style: set.style, frame: new FrameBuilder() });
		}
		this.requestRender();
		return { unresolved };
	}

	setSpotlight(enabled: boolean): void {
		this.spotlight = enabled;
		this.requestRender();
	}

	// ------------------------------------------------------------------ frame loop

	requestRender(): void {
		this.dirty = true;
	}

	private readonly tick = (now: number) => {
		this.rafHandle = requestAnimationFrame(this.tick);
		this.frameTimes.push(now);
		while (this.frameTimes.length > 0 && now - (this.frameTimes[0] as number) > 1000)
			this.frameTimes.shift();
		if (this.animation) this.stepAnimation(now);
		if (this.dirty) {
			this.dirty = false;
			this.renderNow();
		}
		this.overlayHost?.onFrame?.(this.frameTimes.length);
		if (!this.dirty && !this.animation) this.resolveIdle();
	};

	/** Traverse and draw synchronously (also used by tests and the harness). */
	renderNow(): WebGLFrameTelemetry {
		const backend = this.backend;
		const canvas = this.canvas;
		if (!backend || !canvas) return this.lastTelemetry;
		const start = performance.now();
		const camera = this.camera();
		let traversal: FrameTelemetry | null = null;
		const highlights: HighlightDraw[] = [];
		if (this.scene && this.roots.length > 0) {
			traversal = this.frame.traverse(
				this.scene,
				this.roots.map((cellId) => ({ cellId })),
				camera,
				{
					proxyPx: this.proxyPx,
					maxFrameItems: this.maxFrameItems,
					visible: this.visibleMask,
					devicePixelCss: 1 / this.dpr,
				},
			);
			for (const set of this.highlightSets) {
				set.frame.traverse(this.scene, set.roots, camera, {
					proxyPx: traversal.effectiveProxyPx,
					maxFrameItems: this.maxFrameItems,
					visible: this.visibleMask,
					devicePixelCss: 1 / this.dpr,
				});
				highlights.push({
					frame: set.frame,
					camera,
					color: set.style.color,
					fillAlpha: set.style.fillAlpha ?? 0.45,
					outlineWidthCss: set.style.outlineWidthPx ?? 2,
				});
			}
		} else {
			this.frame.runCount = 0;
			this.frame.proxyRunCount = 0;
		}
		const draw = backend.draw(
			{
				framebuffer: null,
				width: canvas.width,
				height: canvas.height,
				cssWidth: this.cssWidth,
				cssHeight: this.cssHeight,
				dpr: this.dpr,
			},
			this.frame,
			camera,
			this.drawStyle(),
			this.visibleMask,
			highlights,
			this.spotlight,
		);
		this.lastTelemetry = {
			traversal,
			draw,
			cpuFrameMs: performance.now() - start,
			gpuFrameMs: backend.lastGpuMs,
			frameCount: this.lastTelemetry.frameCount + 1,
		};
		return this.lastTelemetry;
	}

	/** True when no render is pending and no animation is running. */
	isRenderIdle(): boolean {
		return !this.dirty && !this.animation;
	}

	/**
	 * Resolves after the next frame that leaves the renderer idle, so it also
	 * covers renders scheduled by view changes (zoom, pan, flyTo, visibility).
	 */
	whenRenderIdle(): Promise<void> {
		if (!this.isInitialized) return Promise.resolve();
		return new Promise((resolve) => {
			this.idleWaiters.push(resolve);
			this.requestRender();
		});
	}

	private resolveIdle(): void {
		if (this.idleWaiters.length === 0) return;
		const waiters = this.idleWaiters;
		this.idleWaiters = [];
		for (const resolve of waiters) resolve();
	}

	getFrameTelemetry(): WebGLFrameTelemetry {
		return { ...this.lastTelemetry };
	}

	getPerformanceMetrics() {
		const viewportBounds = this.viewportBounds();
		const t = this.lastTelemetry.traversal;
		const d = this.lastTelemetry.draw;
		let totalPolygons = 0;
		if (this.scene) for (const count of this.scene.localPolygons) totalPolygons += count;
		return {
			fps: this.frameTimes.length,
			// Legacy fields (PerformancePanel): no budget and no depth limit any more.
			visiblePolygons: t?.drawnPolygons ?? 0,
			totalPolygons,
			polygonBudget: Number.POSITIVE_INFINITY,
			budgetUtilization: 0,
			currentDepth: -1,
			zoomLevel: Math.abs(this.vscale),
			zoomThresholdLow: 0,
			zoomThresholdHigh: 0,
			viewportBounds: {
				...viewportBounds,
				width: viewportBounds.maxX - viewportBounds.minX,
				height: viewportBounds.maxY - viewportBounds.minY,
			},
			// WebGL2 metrics.
			renderer: "webgl2" as const,
			instances: t?.instances ?? 0,
			proxies: t?.proxies ?? 0,
			drawCalls: d?.drawCalls ?? 0,
			trianglesDrawn: d?.trianglesDrawn ?? 0,
			traversalMs: t?.traversalMs ?? 0,
			cpuFrameMs: this.lastTelemetry.cpuFrameMs,
			gpuFrameMs: this.lastTelemetry.gpuFrameMs,
			capHits: t?.capHits ?? 0,
			effectiveProxyPx: t?.effectiveProxyPx ?? this.proxyPx,
			gpuBytes: d?.gpuBytes ?? 0,
			gpuStreamBytes: d?.streamBytes ?? 0,
			residentBatches: d?.residentBatches ?? 0,
		};
	}

	// ------------------------------------------------------------------ test and debug

	/**
	 * Render `worldBounds` into a width x height offscreen target and return
	 * RGBA rows top to bottom. Pixel size must be square (uses width).
	 * `samples` 0 = exact pixel-center coverage, 4 = MSAA.
	 */
	readbackRegion(
		worldBounds: WorldBBox,
		width: number,
		height: number,
		options: { samples?: number; style?: Partial<DrawStyle> } = {},
	): Uint8Array {
		const backend = this.backend;
		const scene = this.scene;
		if (!backend || !scene) throw new Error("renderer has no scene");
		const scale = width / (worldBounds.maxX - worldBounds.minX);
		const camera: Camera = this.patternGridCamera({
			centerX: (worldBounds.minX + worldBounds.maxX) / 2,
			centerY: (worldBounds.minY + worldBounds.maxY) / 2,
			scale,
			widthCss: width,
			heightCss: height,
		});
		const frame = new FrameBuilder();
		frame.traverse(
			scene,
			this.roots.map((cellId) => ({ cellId })),
			camera,
			{
				proxyPx: this.proxyPx,
				maxFrameItems: this.maxFrameItems,
				visible: this.visibleMask,
				devicePixelCss: 1,
			},
		);
		// Readbacks are opaque even when the on-screen canvas is transparent.
		const style = { ...this.drawStyle(), backgroundAlpha: 1, ...options.style };
		const pixels = backend.renderToPixels(width, height, options.samples ?? 0, (target) => {
			backend.draw(target, frame, camera, style, this.visibleMask);
		});
		this.requestRender();
		return pixels;
	}

	/** Simulate context loss/restore through WEBGL_lose_context (tests). */
	loseContextForTest(): { lose: () => void; restore: () => void } | null {
		const gl = this.backend?.gl;
		const ext = gl?.getExtension("WEBGL_lose_context");
		if (!ext) return null;
		return { lose: () => ext.loseContext(), restore: () => ext.restoreContext() };
	}

	isContextLost(): boolean {
		return this.backend?.isContextLost ?? true;
	}

	getGLInfo(): { renderer: string; timerQuery: boolean; maxTextureSize: number } | null {
		const gl = this.backend?.gl;
		if (!gl) return null;
		const debug = gl.getExtension("WEBGL_debug_renderer_info");
		return {
			renderer: String(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
			timerQuery: this.backend?.timerQuerySupported ?? false,
			maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
		};
	}
}
