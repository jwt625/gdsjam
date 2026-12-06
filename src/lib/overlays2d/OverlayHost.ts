/**
 * OverlayHost - the callbacks a layout renderer uses to drive the overlays.
 *
 * Structurally identical to `OverlayHost` in the WebGL2 renderer (DevLog-008-02,
 * `src/lib/gl/WebGLRenderer.ts`), so the same OverlayLayer instance can be handed to either renderer
 * (`WebGLRenderer.setOverlayHost(layer)`); PixiRenderer drives it through the same members. Every
 * member is optional for the renderer's side.
 */

import type { ActiveMeasurement, DistanceMeasurement } from "../measurements/types";

/** Main-view transform: screenX = x + worldX * scale, screenY = y - worldY * scale (CSS px, DBU). */
export interface OverlayHostViewportState {
	x: number;
	y: number;
	scale: number;
}

export interface OverlayHost {
	onViewportChanged?(
		state: OverlayHostViewportState,
		screen: { width: number; height: number },
	): void;
	onCursorMoved?(screenX: number, screenY: number, worldX: number, worldY: number): void;
	setGridVisible?(visible: boolean): void;
	updateMeasurementOverlay?(
		measurements: Map<string, DistanceMeasurement>,
		activeMeasurement: ActiveMeasurement | null,
		cursorWorldPos: { worldX: number; worldY: number } | null,
		visible: boolean,
		highlightedMeasurementId: string | null,
		viewport: OverlayHostViewportState,
	): void;
	/** Called once per rendered frame with the renderer's frames-per-second count. */
	onFrame?(fps: number): void;
	destroy?(): void;
}
