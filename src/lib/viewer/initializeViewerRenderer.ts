import { get } from "svelte/store";
import { gdsStore } from "../../stores/gdsStore";
import type { GDSDocument } from "../../types/gds";
import { FPS_UPDATE_INTERVAL } from "../config";
import type { RenderDiagnostics } from "../diagnostics/renderDiagnostics";
import { renderSourceFromGDSDocument } from "../gl/fromGDSDocument";
import { renderSourceFromLayoutGeometry } from "../gl/fromLayoutGeometry";
import type { RenderSource } from "../gl/renderSource";
import type { WebGLRenderer } from "../gl/WebGLRenderer";
import type { DocumentRenderScope, PixiRenderer, ViewportState } from "../renderer/PixiRenderer";

/** Renderer implementation selected at build time: `VITE_RENDERER=webgl|pixi` (default webgl; pixi is a temporary fallback). */
export type RendererKind = "pixi" | "webgl";

export function selectedRendererKind(): RendererKind {
	return import.meta.env.VITE_RENDERER === "pixi" ? "pixi" : "webgl";
}

/** Methods every viewer consumer may call; both renderers implement them (DevLog-008 C3). */
type CommonRendererMethods =
	| "init"
	| "destroy"
	| "isReady"
	| "renderGDSDocument"
	| "unloadDocument"
	| "fitToView"
	| "toggleFill"
	| "toggleGrid"
	| "triggerResize"
	| "getScreenDimensions"
	| "getViewportState"
	| "setViewportState"
	| "setViewportCenter"
	| "setViewportCenterAndScale"
	| "getPublicViewportBounds"
	| "setPublicViewportBounds"
	| "setViewportLocked"
	| "setOnViewportChanged"
	| "setOnViewportBlocked"
	| "updateMeasurementOverlay"
	| "getCompleteOverviewTelemetry";

/** WebGL2-only capabilities; absent on the Pixi renderer. */
type WebGLOnlyMethods =
	| "whenRenderIdle"
	| "isRenderIdle"
	| "pick"
	| "pickAll"
	| "setHighlight"
	| "setSpotlight"
	| "getOccurrenceBBox"
	| "flyTo"
	| "setOverlayHost"
	| "getPreparedScene"
	| "getRootCellIds"
	| "getFrameTelemetry"
	// Layer styles and fill patterns (DevLog-008-08).
	| "setLayerStyles"
	| "setLayerOrder"
	| "getLayerStyles"
	| "getEffectiveLayerStyles"
	| "getLayerStyleArrays"
	| "setFillMode"
	| "getFillMode"
	| "subscribeStyle";

/**
 * Shared renderer type for viewer consumers. `getPerformanceMetrics` is typed
 * by the common legacy fields; WebGL2 adds fields at runtime.
 */
export type ViewerRenderer = Pick<PixiRenderer, CommonRendererMethods> & {
	getPerformanceMetrics(): ReturnType<PixiRenderer["getPerformanceMetrics"]> &
		Record<string, unknown>;
} & Partial<Pick<WebGLRenderer, WebGLOnlyMethods>>;

/** Both renderers must satisfy ViewerRenderer (checked at compile time here). */
function asViewerRenderer(renderer: WebGLRenderer | PixiRenderer): ViewerRenderer {
	return renderer;
}

export interface InitialRenderProgress {
	progress: number;
	message: string;
	diagnostics?: RenderDiagnostics;
}

export interface ViewerRendererBootstrapOptions {
	canvas: HTMLCanvasElement;
	initialDocument: GDSDocument | null;
	initialRenderScope?: DocumentRenderScope;
	onViewportChanged: (viewportState: ViewportState) => void;
	onInitialRenderProgress: (update: InitialRenderProgress) => void;
}

export interface ViewerRendererBootstrapResult {
	renderer: ViewerRenderer;
	initialDocumentRendered: boolean;
}

/**
 * RenderSource for a document: the W1 geometry store when the store's
 * geometry belongs to this document (zero-copy), else the legacy adapter
 * (DXF, `VITE_PARSER=legacy`).
 */
export function renderSourceForDocument(document: GDSDocument): RenderSource {
	const state = get(gdsStore);
	if (state.geometry && state.document === document) {
		return renderSourceFromLayoutGeometry(state.geometry);
	}
	return renderSourceFromGDSDocument(document);
}

async function createRenderer(kind: RendererKind): Promise<ViewerRenderer> {
	if (kind === "webgl") {
		const { WebGLRenderer } = await import("../gl/WebGLRenderer");
		return asViewerRenderer(
			new WebGLRenderer({
				sourceProvider: renderSourceForDocument,
				// The OverlayLayer underlay paints the background and grid beneath the GL canvas.
				transparentBackground: true,
			}),
		);
	}
	const { PixiRenderer } = await import("../renderer/PixiRenderer");
	return asViewerRenderer(new PixiRenderer());
}

/**
 * Creates and initializes the selected renderer, including optional initial document render.
 */
export async function initializeViewerRenderer(
	options: ViewerRendererBootstrapOptions,
): Promise<ViewerRendererBootstrapResult> {
	const kind = selectedRendererKind();
	const renderer = await createRenderer(kind);
	await renderer.init(options.canvas);
	if (kind === "webgl") {
		// Same Canvas2D overlays as PixiRenderer (grid, scale bar, coordinates, FPS, measurements).
		const { OverlayLayer } = await import("../overlays2d/OverlayLayer");
		renderer.setOverlayHost?.(
			new OverlayLayer(options.canvas, { fpsUpdateIntervalMs: FPS_UPDATE_INTERVAL }),
		);
	}
	renderer.setOnViewportChanged(options.onViewportChanged);

	let initialDocumentRendered = false;
	if (options.initialDocument) {
		await renderer.renderGDSDocument(
			options.initialDocument,
			(progress, message, diagnostics) => {
				options.onInitialRenderProgress({ progress, message, diagnostics });
			},
			false,
			undefined,
			options.initialRenderScope,
		);
		initialDocumentRendered = true;
	}

	return { renderer, initialDocumentRendered };
}
