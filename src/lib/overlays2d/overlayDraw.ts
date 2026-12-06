/**
 * Canvas2D drawing for the viewer overlays. Each function draws in CSS pixel units; the caller sets
 * the device-pixel-ratio transform. Styles (unchanged since DevLog-001):
 * - grid: 1 px lines, #333333 at alpha 0.3, under the layout
 * - scale bar: white at alpha 0.7, 4 px bar, 2 x 12 px end ticks, 12 px monospace label
 * - measurements: #cccccc (white when highlighted) lines, perpendicular ticks, outlined labels
 * - FPS / memory: 14 px monospace #00ff00, right-aligned; coordinates: 12 px monospace #cccccc
 */

import type { ActiveMeasurement, DistanceMeasurement } from "../measurements/types";
import { formatDistance } from "../measurements/utils";
import {
	cssColor,
	gridLinePositions,
	gridSpacingDBU,
	type OverlayViewport,
	type ScaleBarSpec,
	viewportWorldBounds,
	worldToScreenPoint,
} from "./overlayMath";

/** The subset of CanvasRenderingContext2D the overlay drawing uses (eases testing). */
export type OverlayContext = Pick<
	CanvasRenderingContext2D,
	| "beginPath"
	| "moveTo"
	| "lineTo"
	| "stroke"
	| "fillRect"
	| "clearRect"
	| "fillText"
	| "strokeText"
	| "measureText"
	| "setTransform"
	| "save"
	| "restore"
> & {
	fillStyle: string | CanvasGradient | CanvasPattern;
	strokeStyle: string | CanvasGradient | CanvasPattern;
	lineWidth: number;
	lineJoin: CanvasLineJoin;
	lineCap: CanvasLineCap;
	miterLimit: number;
	font: string;
	textAlign: CanvasTextAlign;
	textBaseline: CanvasTextBaseline;
};

export const VIEWER_BACKGROUND = "#1a1a1a";
const GRID_STROKE = cssColor(0x333333, 0.3);
const SCALE_BAR_FILL = cssColor(0xffffff, 0.7);
const MEASUREMENT_COLOR = 0xcccccc;
const MEASUREMENT_HIGHLIGHT_COLOR = 0xffffff;
const FPS_COLOR = cssColor(0x00ff00);
const COORDINATES_COLOR = cssColor(0xcccccc);

/** Font ascent/descent are measured on this string ("|ÉqÅ" plus the baseline symbol "M"). */
const FONT_METRICS_STRING = "|ÉqÅM";

export interface TextStyle {
	font: string;
	fill: string;
	stroke?: string;
	strokeWidth?: number;
}

export interface TextBox {
	width: number;
	height: number;
	ascent: number;
}

/** Text box size: glyph ascent + descent, plus the stroke width. */
export function measureTextBox(ctx: OverlayContext, text: string, style: TextStyle): TextBox {
	const strokeWidth = style.strokeWidth ?? 0;
	ctx.font = style.font;
	const metrics = ctx.measureText(FONT_METRICS_STRING);
	const ascent = metrics.actualBoundingBoxAscent;
	const descent = metrics.actualBoundingBoxDescent;
	return {
		width: ctx.measureText(text).width + strokeWidth,
		height: ascent + descent + strokeWidth,
		ascent,
	};
}

/**
 * Draw text whose box (as measured by measureTextBox) is anchored at `(x, y)` with the given
 * anchor fractions (0.5, 0.5 centers the box on the point).
 */
export function drawTextBox(
	ctx: OverlayContext,
	text: string,
	x: number,
	y: number,
	style: TextStyle,
	anchorX = 0,
	anchorY = 0,
): TextBox {
	const box = measureTextBox(ctx, text, style);
	const strokeWidth = style.strokeWidth ?? 0;
	const left = x - box.width * anchorX;
	const top = y - box.height * anchorY;
	const baselineX = left + strokeWidth / 2;
	const baselineY = top + strokeWidth / 2 + box.ascent;
	ctx.textAlign = "left";
	ctx.textBaseline = "alphabetic";
	if (style.stroke && strokeWidth > 0) {
		ctx.strokeStyle = style.stroke;
		ctx.lineWidth = strokeWidth;
		ctx.lineJoin = "miter";
		ctx.miterLimit = 10;
		ctx.strokeText(text, baselineX, baselineY);
	}
	ctx.fillStyle = style.fill;
	ctx.fillText(text, baselineX, baselineY);
	return box;
}

/** Viewer background plus the world-anchored grid. Returns the grid spacing in DBU (or null). */
export function drawUnderlay(
	ctx: OverlayContext,
	widthPx: number,
	heightPx: number,
	viewport: OverlayViewport,
	gridVisible: boolean,
): number | null {
	ctx.fillStyle = VIEWER_BACKGROUND;
	ctx.fillRect(0, 0, widthPx, heightPx);
	if (!gridVisible || !(viewport.scale > 0)) return null;

	const bounds = viewportWorldBounds(viewport, widthPx, heightPx);
	const spacing = gridSpacingDBU(bounds);
	if (spacing === null) return null;

	ctx.strokeStyle = GRID_STROKE;
	ctx.lineWidth = 1;
	ctx.lineCap = "butt";

	// Vertical lines (one stroke), then horizontal lines (second stroke).
	ctx.beginPath();
	for (const x of gridLinePositions(bounds.minX, bounds.maxX, spacing)) {
		const sx = viewport.x + x * viewport.scale;
		ctx.moveTo(sx, heightPx);
		ctx.lineTo(sx, 0);
	}
	ctx.stroke();

	ctx.beginPath();
	for (const y of gridLinePositions(bounds.minY, bounds.maxY, spacing)) {
		const sy = viewport.y - y * viewport.scale;
		ctx.moveTo(0, sy);
		ctx.lineTo(widthPx, sy);
	}
	ctx.stroke();
	return spacing;
}

/** Box of drawn overlay text or marks in canvas CSS px (for tests and diagnostics). */
export interface DrawnRect {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/** Bottom-left overlay column: scale bar and, above it, the coordinate readout. */
const BOTTOM_LEFT_X = 20;
/** Scale bar line top above the canvas bottom (its end ticks start 4 px higher). */
const SCALE_BAR_OFFSET = 40;
/** Coordinate readout box top above the canvas bottom: 8 px above the scale bar's end ticks. */
const COORDINATES_OFFSET = 64;

export function drawScaleBar(ctx: OverlayContext, heightPx: number, spec: ScaleBarSpec): DrawnRect {
	const x = BOTTOM_LEFT_X;
	const y = heightPx - SCALE_BAR_OFFSET;
	ctx.fillStyle = SCALE_BAR_FILL;
	ctx.fillRect(x, y, spec.widthPx, 4);
	ctx.fillRect(x, y - 4, 2, 12);
	ctx.fillRect(x + spec.widthPx - 2, y - 4, 2, 12);
	const label = drawTextBox(ctx, spec.label, x, y + 8, {
		font: "12px monospace",
		fill: cssColor(0xffffff),
	});
	return {
		left: x,
		top: y - 4,
		right: x + Math.max(spec.widthPx, label.width),
		bottom: y + 8 + label.height,
	};
}

export function drawFpsAndMemory(
	ctx: OverlayContext,
	widthPx: number,
	fpsText: string,
	memoryText: string | null,
): DrawnRect {
	const style = { font: "14px monospace", fill: FPS_COLOR };
	const fps = drawTextBox(ctx, fpsText, widthPx - 10, 10, style, 1, 0);
	const mem =
		memoryText !== null ? drawTextBox(ctx, memoryText, widthPx - 10, 28, style, 1, 0) : null;
	return {
		left: widthPx - 10 - Math.max(fps.width, mem?.width ?? 0),
		top: 10,
		right: widthPx - 10,
		bottom: mem ? 28 + mem.height : 10 + fps.height,
	};
}

/**
 * Cursor readout at the bottom left, above the scale bar (DevLog-008-18): the bottom-right corner
 * belongs to the minimap and the menu button, which used to cover it there.
 */
export function drawCoordinates(
	ctx: OverlayContext,
	_widthPx: number,
	heightPx: number,
	text: string,
): DrawnRect {
	const top = heightPx - COORDINATES_OFFSET;
	const box = drawTextBox(ctx, text, BOTTOM_LEFT_X, top, {
		font: "12px monospace",
		fill: COORDINATES_COLOR,
	});
	return { left: BOTTOM_LEFT_X, top, right: BOTTOM_LEFT_X + box.width, bottom: top + box.height };
}

export interface MeasurementOverlayState {
	measurements: ReadonlyMap<string, DistanceMeasurement>;
	activeMeasurement: ActiveMeasurement | null;
	cursorWorldPos: { worldX: number; worldY: number } | null;
	visible: boolean;
	highlightedMeasurementId: string | null;
}

function strokeSegment(
	ctx: OverlayContext,
	x1: number,
	y1: number,
	x2: number,
	y2: number,
	width: number,
	color: string,
): void {
	ctx.strokeStyle = color;
	ctx.lineWidth = width;
	ctx.beginPath();
	ctx.moveTo(x1, y1);
	ctx.lineTo(x2, y2);
	ctx.stroke();
}

/** Perpendicular end tick offsets for a screen-space segment. */
function tickOffset(dx: number, dy: number, tickHeight: number): { x: number; y: number } {
	const perpendicular = Math.atan2(dy, dx) + Math.PI / 2;
	return {
		x: Math.cos(perpendicular) * (tickHeight / 2),
		y: Math.sin(perpendicular) * (tickHeight / 2),
	};
}

export function drawMeasurements(
	ctx: OverlayContext,
	viewport: OverlayViewport,
	state: MeasurementOverlayState,
): void {
	if (!state.visible) return;
	ctx.lineCap = "butt";
	ctx.lineJoin = "miter";

	for (const measurement of state.measurements.values()) {
		const highlighted = measurement.id === state.highlightedMeasurementId;
		const p1 = worldToScreenPoint(viewport, measurement.point1.worldX, measurement.point1.worldY);
		const p2 = worldToScreenPoint(viewport, measurement.point2.worldX, measurement.point2.worldY);
		const color = highlighted ? MEASUREMENT_HIGHLIGHT_COLOR : MEASUREMENT_COLOR;

		strokeSegment(
			ctx,
			p1.x,
			p1.y,
			p2.x,
			p2.y,
			highlighted ? 3 : 2,
			cssColor(color, highlighted ? 1 : 0.8),
		);
		const tick = tickOffset(p2.x - p1.x, p2.y - p1.y, highlighted ? 14 : 12);
		const tickColor = cssColor(color);
		strokeSegment(ctx, p1.x - tick.x, p1.y - tick.y, p1.x + tick.x, p1.y + tick.y, 2, tickColor);
		strokeSegment(ctx, p2.x - tick.x, p2.y - tick.y, p2.x + tick.x, p2.y + tick.y, 2, tickColor);

		drawTextBox(
			ctx,
			formatDistance(measurement.distanceMicrometers),
			(p1.x + p2.x) / 2,
			(p1.y + p2.y) / 2 - 15,
			{
				font: `${highlighted ? 13 : 12}px monospace`,
				fill: tickColor,
				stroke: cssColor(0x000000),
				strokeWidth: 3,
			},
			0.5,
			0.5,
		);
	}

	const active = state.activeMeasurement;
	if (!active?.point1) return;
	const end = active.point2 ?? state.cursorWorldPos;
	if (!end) return;
	drawActiveMeasurement(ctx, viewport, active.point1, end);
}

function drawActiveMeasurement(
	ctx: OverlayContext,
	viewport: OverlayViewport,
	point1: { worldX: number; worldY: number },
	point2: { worldX: number; worldY: number },
): void {
	const p1 = worldToScreenPoint(viewport, point1.worldX, point1.worldY);
	const p2 = worldToScreenPoint(viewport, point2.worldX, point2.worldY);
	const dx = p2.x - p1.x;
	const dy = p2.y - p1.y;
	const distance = Math.sqrt(dx * dx + dy * dy);
	const dashLength = 10;
	const totalLength = dashLength + 5;

	ctx.strokeStyle = cssColor(MEASUREMENT_COLOR, 0.6);
	ctx.lineWidth = 2;
	ctx.beginPath();
	if (distance > 0) {
		const segments = Math.floor(distance / totalLength);
		for (let i = 0; i < segments; i++) {
			const t1 = (i * totalLength) / distance;
			const t2 = (i * totalLength + dashLength) / distance;
			ctx.moveTo(p1.x + dx * t1, p1.y + dy * t1);
			ctx.lineTo(p1.x + dx * t2, p1.y + dy * t2);
		}
		if (distance - segments * totalLength > 0) {
			const t1 = (segments * totalLength) / distance;
			const t2 = Math.min(1, (segments * totalLength + dashLength) / distance);
			ctx.moveTo(p1.x + dx * t1, p1.y + dy * t1);
			ctx.lineTo(p1.x + dx * t2, p1.y + dy * t2);
		}
	}
	ctx.stroke();

	const tick = tickOffset(dx, dy, 12);
	strokeSegment(
		ctx,
		p1.x - tick.x,
		p1.y - tick.y,
		p1.x + tick.x,
		p1.y + tick.y,
		2,
		cssColor(MEASUREMENT_COLOR),
	);
}
