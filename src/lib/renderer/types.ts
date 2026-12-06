import type { BoundingBox } from "../../types/gds";
import type { RenderDiagnostics } from "../diagnostics/renderDiagnostics";

/**
 * Viewer viewport in CSS px: screenX = x + worldX * scale, screenY = y - worldY * scale (Y-up
 * world). The collaboration wire format `{x, y, scale, width, height}` builds on it.
 */
export interface ViewportState {
	x: number;
	y: number;
	scale: number;
}

/** Render scope: the top cells drawn and their aggregate bounds. */
export interface DocumentRenderScope {
	topCellNames: readonly string[];
	bounds: BoundingBox;
}

export type RenderProgressCallback = (
	progress: number,
	message: string,
	diagnostics?: RenderDiagnostics,
) => void;
