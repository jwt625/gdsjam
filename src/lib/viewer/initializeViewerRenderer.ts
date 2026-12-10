import { get } from "svelte/store";
import { gdsStore } from "../../stores/gdsStore";
import type { GDSDocument } from "../../types/gds";
import { FPS_UPDATE_INTERVAL } from "../config";
import type { RenderDiagnostics } from "../diagnostics/renderDiagnostics";
import { isEmbeddedPage } from "../embed/embedMode";
import { renderSourceFromGDSDocument } from "../gl/fromGDSDocument";
import { renderSourceFromLayoutGeometry } from "../gl/fromLayoutGeometry";
import type { RenderSource } from "../gl/renderSource";
import type { WebGLRenderer } from "../gl/WebGLRenderer";
import type { DocumentRenderScope, ViewportState } from "../renderer/types";

/** Methods viewer consumers may call on the renderer (DevLog-008 C3 plus picking and styles). */
type ViewerRendererMethods =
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
	| "getPerformanceMetrics"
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

/** Renderer type for viewer consumers: the WebGL2 renderer's public surface. */
export type ViewerRenderer = Pick<WebGLRenderer, ViewerRendererMethods>;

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

async function createRenderer(): Promise<ViewerRenderer> {
	const { WebGLRenderer } = await import("../gl/WebGLRenderer");
	return new WebGLRenderer({
		sourceProvider: renderSourceForDocument,
		// The OverlayLayer underlay paints the background and grid beneath the GL canvas.
		transparentBackground: true,
	});
}

/**
 * Creates and initializes the WebGL2 renderer, including optional initial document render.
 */
export async function initializeViewerRenderer(
	options: ViewerRendererBootstrapOptions,
): Promise<ViewerRendererBootstrapResult> {
	const renderer = await createRenderer();
	await renderer.init(options.canvas);
	// Canvas2D overlays: grid, scale bar, coordinates, FPS, measurements.
	const { OverlayLayer } = await import("../overlays2d/OverlayLayer");
	renderer.setOverlayHost(
		new OverlayLayer(options.canvas, {
			fpsUpdateIntervalMs: FPS_UPDATE_INTERVAL,
			// embeds show the layout without the FPS / memory readout (DevLog-008-23)
			showFps: !isEmbeddedPage(),
		}),
	);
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
