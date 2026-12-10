/**
 * OverlayLayer - renderer-independent Canvas2D overlays for the layout viewer.
 *
 * Mounts two DPR-aware canvases around the layout canvas inside its parent element:
 * - underlay (before the layout canvas): viewer background and the world-anchored grid, so the grid
 *   stays below the geometry. The layout renderer must therefore clear to transparent.
 * - overlay (after the layout canvas): measurements, scale bar, coordinate readout, FPS/memory.
 * Both ignore pointer events; input keeps going to the layout canvas.
 *
 * The layer is driven only by the viewport state (`{x, y, scale}`, see overlayMath.ts), its own
 * CSS size, document units, and the inputs set through its methods. Redraws are coalesced into one
 * animation frame and never touch layout geometry. Renderers delegate their overlay API here,
 * through the OverlayHost members (shared with the WebGL2 renderer) plus `setUnits`.
 */

import type { BoundingBox } from "../../types/gds";
import type { ActiveMeasurement, DistanceMeasurement } from "../measurements/types";
import { formatDistance } from "../measurements/utils";
import type { OverlayHost, OverlayHostViewportState } from "./OverlayHost";
import {
	type DrawnRect,
	drawCoordinates,
	drawFpsAndMemory,
	drawMeasurements,
	drawScaleBar,
	drawUnderlay,
	type MeasurementOverlayState,
	type OverlayContext,
} from "./overlayDraw";
import {
	formatCoordinates,
	formatWorldCoordinates,
	INITIAL_COORDINATES_TEXT,
	type OverlayUnits,
	type OverlayViewport,
	scaleBarSpec,
	viewportWorldBounds,
} from "./overlayMath";

export type { MeasurementOverlayState } from "./overlayDraw";
export type { OverlayUnits, OverlayViewport } from "./overlayMath";

interface PerformanceWithMemory extends Performance {
	memory?: { usedJSHeapSize: number };
}

export interface OverlayLayerOptions {
	/** FPS/memory text refresh interval in ms (VITE_FPS_UPDATE_INTERVAL, default 500). */
	fpsUpdateIntervalMs?: number;
	/** Initial grid visibility (default true). */
	gridVisible?: boolean;
	/** Draw the FPS and memory readout (default true; off in embeds). */
	showFps?: boolean;
}

/** Readout values mirrored for tests and diagnostics. */
export interface OverlayLayerSnapshot {
	widthPx: number;
	heightPx: number;
	devicePixelRatio: number;
	viewport: OverlayViewport;
	gridVisible: boolean;
	gridSpacingDBU: number | null;
	scaleBarLabel: string | null;
	scaleBarWidthPx: number | null;
	coordinatesText: string;
	fpsText: string;
	memoryText: string | null;
	measurementCount: number;
	/** Labels of the completed measurements, in drawing order. */
	measurementLabels: string[];
}

const EMPTY_MEASUREMENTS: MeasurementOverlayState = {
	measurements: new Map(),
	activeMeasurement: null,
	cursorWorldPos: null,
	visible: true,
	highlightedMeasurementId: null,
};

function createLayerCanvas(role: "underlay" | "overlay"): HTMLCanvasElement {
	const canvas = document.createElement("canvas");
	canvas.dataset.testid = `${role}-canvas`;
	canvas.setAttribute("aria-hidden", "true");
	Object.assign(canvas.style, {
		position: "absolute",
		left: "0",
		top: "0",
		width: "100%",
		height: "100%",
		pointerEvents: "none",
		display: "block",
	});
	return canvas;
}

export class OverlayLayer implements OverlayHost {
	readonly underlayCanvas: HTMLCanvasElement;
	readonly overlayCanvas: HTMLCanvasElement;
	private readonly underlayContext: OverlayContext | null;
	private readonly overlayContext: OverlayContext | null;
	private readonly resizeObserver: ResizeObserver | null = null;

	private widthPx = 0;
	private heightPx = 0;
	private dpr = 1;
	private viewport: OverlayViewport = { x: 0, y: 0, scale: 1 };
	private units: OverlayUnits = { database: 1e-9, user: 1e-6 };
	private gridVisible: boolean;
	private gridSpacing: number | null = null;
	private coordinatesText = INITIAL_COORDINATES_TEXT;
	private measurementState: MeasurementOverlayState = EMPTY_MEASUREMENTS;
	private lastScreen = { width: 0, height: 0 };

	private readonly fpsUpdateIntervalMs: number;
	private readonly showFps: boolean;
	private readonly memorySupported: boolean;
	private frameCount = 0;
	private lastFpsTime = performance.now();
	private currentFPS = 0;
	private fpsText = "FPS: 0";
	private memoryText = "Mem: 0 MB";

	private drawnRects: {
		coordinates: DrawnRect | null;
		scaleBar: DrawnRect | null;
		fps: DrawnRect | null;
	} = { coordinates: null, scaleBar: null, fps: null };
	private underlayDirty = true;
	private overlayDirty = true;
	private frameHandle: number | null = null;
	private destroyed = false;

	constructor(layoutCanvas: HTMLCanvasElement, options: OverlayLayerOptions = {}) {
		this.fpsUpdateIntervalMs = options.fpsUpdateIntervalMs ?? 500;
		this.showFps = options.showFps ?? true;
		this.gridVisible = options.gridVisible ?? true;
		this.memorySupported = Boolean((performance as PerformanceWithMemory).memory);

		this.underlayCanvas = createLayerCanvas("underlay");
		this.overlayCanvas = createLayerCanvas("overlay");
		const parent = layoutCanvas.parentElement;
		if (parent) {
			const isStatic = (element: HTMLElement) => {
				const position = getComputedStyle(element).position;
				return !position || position === "static";
			};
			if (isStatic(parent)) parent.style.position = "relative";
			// Positioned siblings stack in DOM order: underlay < layout canvas < overlay < later panels.
			if (isStatic(layoutCanvas)) layoutCanvas.style.position = "relative";
			parent.insertBefore(this.underlayCanvas, layoutCanvas);
			parent.insertBefore(this.overlayCanvas, layoutCanvas.nextSibling);
		}
		this.underlayContext = this.underlayCanvas.getContext("2d") as OverlayContext | null;
		this.overlayContext = this.overlayCanvas.getContext("2d") as OverlayContext | null;

		if (typeof ResizeObserver !== "undefined") {
			this.resizeObserver = new ResizeObserver(() => this.resize());
			this.resizeObserver.observe(this.overlayCanvas);
		}
		this.resize();
	}

	/** Re-measure the CSS size (and device pixel ratio). Pass a size to override the measurement. */
	resize(widthPx?: number, heightPx?: number): void {
		const width = widthPx ?? this.overlayCanvas.clientWidth;
		const height = heightPx ?? this.overlayCanvas.clientHeight;
		const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
		if (width === this.widthPx && height === this.heightPx && dpr === this.dpr) return;
		this.widthPx = width;
		this.heightPx = height;
		this.dpr = dpr;
		for (const canvas of [this.underlayCanvas, this.overlayCanvas]) {
			canvas.width = Math.max(1, Math.round(width * dpr));
			canvas.height = Math.max(1, Math.round(height * dpr));
		}
		this.invalidate(true, true);
	}

	setViewport(viewport: OverlayViewport): void {
		if (
			viewport.x === this.viewport.x &&
			viewport.y === this.viewport.y &&
			viewport.scale === this.viewport.scale
		) {
			return;
		}
		this.viewport = { x: viewport.x, y: viewport.y, scale: viewport.scale };
		this.invalidate(true, true);
	}

	getViewport(): OverlayViewport {
		return { ...this.viewport };
	}

	setUnits(units: OverlayUnits): void {
		if (units.database === this.units.database && units.user === this.units.user) return;
		this.units = { database: units.database, user: units.user };
		this.invalidate(false, true);
	}

	setGridVisible(visible: boolean): void {
		if (visible === this.gridVisible) return;
		this.gridVisible = visible;
		this.invalidate(true, true);
	}

	toggleGrid(): void {
		this.setGridVisible(!this.gridVisible);
	}

	isGridVisible(): boolean {
		return this.gridVisible;
	}

	/** Cursor position in CSS px relative to the layout canvas; updates the coordinate readout. */
	setCursor(screenX: number, screenY: number): void {
		const text = formatCoordinates(this.viewport, screenX, screenY, this.units);
		if (text === this.coordinatesText) return;
		this.coordinatesText = text;
		this.invalidate(false, true);
	}

	setMeasurements(state: MeasurementOverlayState): void {
		this.measurementState = state;
		this.invalidate(false, true);
	}

	// ---------------------------------------------------------------- OverlayHost

	/**
	 * Viewport transform plus the renderer's CSS size. A size change re-measures the overlay's own
	 * CSS box (the pixels actually shown), so a renderer resize redraws at the new size at once.
	 */
	onViewportChanged(
		state: OverlayHostViewportState,
		screen: { width: number; height: number },
	): void {
		if (screen.width !== this.lastScreen.width || screen.height !== this.lastScreen.height) {
			this.lastScreen = { width: screen.width, height: screen.height };
			this.resize();
		}
		this.setViewport(state);
	}

	/** Cursor in CSS px and the world point under it (DBU); updates the coordinate readout. */
	onCursorMoved(_screenX: number, _screenY: number, worldX: number, worldY: number): void {
		const text = formatWorldCoordinates(worldX, worldY, this.units);
		if (text === this.coordinatesText) return;
		this.coordinatesText = text;
		this.invalidate(false, true);
	}

	updateMeasurementOverlay(
		measurements: Map<string, DistanceMeasurement>,
		activeMeasurement: ActiveMeasurement | null,
		cursorWorldPos: { worldX: number; worldY: number } | null,
		visible: boolean,
		highlightedMeasurementId: string | null,
		viewport: OverlayHostViewportState,
	): void {
		this.setViewport(viewport);
		this.setMeasurements({
			measurements,
			activeMeasurement,
			cursorWorldPos,
			visible,
			highlightedMeasurementId,
		});
	}

	/** Per-frame hook; `fps` is the renderer's own count and is shown at the next text refresh. */
	onFrame(fps: number): void {
		this.tick(performance.now(), fps);
	}

	/**
	 * Document units changed. Not (yet) an OverlayHost member: the WebGL2 renderer keeps units to
	 * itself, so its host glue calls this (or `setUnits`) after each document load.
	 */
	onUnitsChanged(units: OverlayUnits): void {
		this.setUnits(units);
	}

	// ---------------------------------------------------------------- frame counter

	/**
	 * Call once per rendered frame; refreshes the FPS/memory readout every `fpsUpdateIntervalMs`.
	 * Without `reportedFps` the layer counts frames itself.
	 */
	tick(now: number = performance.now(), reportedFps?: number): void {
		this.frameCount++;
		const elapsed = now - this.lastFpsTime;
		if (elapsed < this.fpsUpdateIntervalMs) return;
		this.currentFPS =
			reportedFps !== undefined && Number.isFinite(reportedFps)
				? Math.round(reportedFps)
				: Math.round((this.frameCount * 1000) / elapsed);
		this.fpsText = `FPS: ${this.currentFPS}`;
		if (this.memorySupported) {
			const memory = (performance as PerformanceWithMemory).memory;
			if (memory) this.memoryText = `Mem: ${Math.round(memory.usedJSHeapSize / (1024 * 1024))} MB`;
		}
		this.frameCount = 0;
		this.lastFpsTime = now;
		this.invalidate(false, true);
	}

	getCurrentFPS(): number {
		return this.currentFPS;
	}

	/** Visible world bounds (DBU) for the current viewport and CSS size. */
	getViewportBounds(): BoundingBox {
		return viewportWorldBounds(this.viewport, this.widthPx, this.heightPx);
	}

	getSnapshot(): OverlayLayerSnapshot {
		const scaleBar = this.currentScaleBar();
		return {
			widthPx: this.widthPx,
			heightPx: this.heightPx,
			devicePixelRatio: this.dpr,
			viewport: { ...this.viewport },
			gridVisible: this.gridVisible,
			gridSpacingDBU: this.gridVisible ? this.gridSpacing : null,
			scaleBarLabel: scaleBar?.label ?? null,
			scaleBarWidthPx: scaleBar?.widthPx ?? null,
			coordinatesText: this.coordinatesText,
			fpsText: this.fpsText,
			memoryText: this.memorySupported ? this.memoryText : null,
			measurementCount: this.measurementState.visible ? this.measurementState.measurements.size : 0,
			measurementLabels: this.measurementState.visible
				? [...this.measurementState.measurements.values()].map((measurement) =>
						formatDistance(measurement.distanceMicrometers),
					)
				: [],
		};
	}

	/** Draw pending changes synchronously (otherwise they are drawn in the next animation frame). */
	renderNow(): void {
		if (this.frameHandle !== null) {
			cancelAnimationFrame(this.frameHandle);
			this.frameHandle = null;
		}
		this.draw();
	}

	destroy(): void {
		this.destroyed = true;
		if (this.frameHandle !== null) cancelAnimationFrame(this.frameHandle);
		this.frameHandle = null;
		this.resizeObserver?.disconnect();
		this.underlayCanvas.remove();
		this.overlayCanvas.remove();
	}

	private currentScaleBar() {
		if (!(this.viewport.scale > 0) || this.widthPx <= 0) return null;
		return scaleBarSpec(this.getViewportBounds(), this.viewport.scale, this.units);
	}

	private invalidate(underlay: boolean, overlay: boolean): void {
		this.underlayDirty ||= underlay;
		this.overlayDirty ||= overlay;
		if (this.destroyed || this.frameHandle !== null) return;
		if (typeof requestAnimationFrame === "undefined") return;
		this.frameHandle = requestAnimationFrame(() => {
			this.frameHandle = null;
			this.draw();
		});
	}

	private draw(): void {
		if (this.destroyed) return;
		// Device pixel ratio can change without a CSS size change (moving between monitors).
		const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
		if (dpr !== this.dpr) this.resize();

		if (this.underlayDirty && this.underlayContext) {
			const ctx = this.underlayContext;
			ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
			this.gridSpacing = drawUnderlay(
				ctx,
				this.widthPx,
				this.heightPx,
				this.viewport,
				this.gridVisible,
			);
		}
		if (this.overlayDirty && this.overlayContext) {
			const ctx = this.overlayContext;
			ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
			ctx.clearRect(0, 0, this.widthPx, this.heightPx);
			drawMeasurements(ctx, this.viewport, this.measurementState);
			const scaleBar = this.currentScaleBar();
			this.drawnRects.scaleBar = scaleBar ? drawScaleBar(ctx, this.heightPx, scaleBar) : null;
			this.drawnRects.fps = this.showFps
				? drawFpsAndMemory(
						ctx,
						this.widthPx,
						this.fpsText,
						this.memorySupported ? this.memoryText : null,
					)
				: null;
			this.drawnRects.coordinates = drawCoordinates(
				ctx,
				this.widthPx,
				this.heightPx,
				this.coordinatesText,
			);
		}
		this.underlayDirty = false;
		this.overlayDirty = false;
		this.publishTestAttributes();
	}

	private publishTestAttributes(): void {
		const snapshot = this.getSnapshot();
		const data = this.overlayCanvas.dataset;
		data.gridVisible = String(snapshot.gridVisible);
		data.gridSpacingDbu = snapshot.gridSpacingDBU === null ? "" : String(snapshot.gridSpacingDBU);
		data.scaleBar = snapshot.scaleBarLabel ?? "";
		data.coordinates = snapshot.coordinatesText;
		data.fps = snapshot.fpsText;
		data.measurementCount = String(snapshot.measurementCount);
		data.measurementLabels = snapshot.measurementLabels.join("|");
		data.width = String(snapshot.widthPx);
		data.height = String(snapshot.heightPx);
		// Drawn text boxes in canvas CSS px, "left,top,right,bottom" (DevLog-008-18 overlap checks).
		const box = (r: DrawnRect | null) =>
			r ? [r.left, r.top, r.right, r.bottom].map((v) => Math.round(v)).join(",") : "";
		data.coordinatesRect = box(this.drawnRects.coordinates);
		data.scaleBarRect = box(this.drawnRects.scaleBar);
		data.fpsRect = box(this.drawnRects.fps);
	}
}
