import { describe, expect, it } from "vitest";
import type { DistanceMeasurement } from "../../src/lib/measurements/types";
import {
	drawCoordinates,
	drawFpsAndMemory,
	drawMeasurements,
	drawScaleBar,
	drawTextBox,
	drawUnderlay,
	type OverlayContext,
} from "../../src/lib/overlays2d/overlayDraw";
import { callsOf, createRecordingContext } from "./recordingContext";

const asOverlay = (ctx: ReturnType<typeof createRecordingContext>) =>
	ctx as unknown as OverlayContext;

describe("overlay drawing", () => {
	it("paints the background and a world-anchored grid of 1 px lines", () => {
		const ctx = createRecordingContext();
		// 1000 x 500 px, scale 1: world x 0..1000, y -500..0 -> spacing 100.
		const spacing = drawUnderlay(asOverlay(ctx), 1000, 500, { x: 0, y: 0, scale: 1 }, true);
		expect(spacing).toBe(100);
		expect(callsOf(ctx, "fillRect")[0]).toMatchObject({
			args: [0, 0, 1000, 500],
			fillStyle: "#1a1a1a",
		});
		const strokes = callsOf(ctx, "stroke");
		expect(strokes).toHaveLength(2);
		expect(strokes[0]).toMatchObject({ lineWidth: 1, strokeStyle: "rgba(51, 51, 51, 0.3)" });
		const firstStroke = ctx.calls.findIndex((call) => call.op === "stroke");
		const verticals = ctx.calls.slice(0, firstStroke).filter((call) => call.op === "moveTo");
		expect(verticals.map((call) => call.args[0])).toEqual([
			0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000,
		]);
	});

	it("draws only the background when the grid is hidden", () => {
		const ctx = createRecordingContext();
		expect(drawUnderlay(asOverlay(ctx), 10, 10, { x: 0, y: 0, scale: 1 }, false)).toBeNull();
		expect(callsOf(ctx, "stroke")).toHaveLength(0);
		expect(callsOf(ctx, "fillRect")).toHaveLength(1);
	});

	it("draws the scale bar at its fixed position and size", () => {
		const ctx = createRecordingContext();
		drawScaleBar(asOverlay(ctx), 600, { widthMicrometers: 10, widthPx: 120, label: "10 µm" });
		expect(callsOf(ctx, "fillRect").map((call) => call.args)).toEqual([
			[20, 560, 120, 4],
			[20, 556, 2, 12],
			[138, 556, 2, 12],
		]);
		const text = callsOf(ctx, "fillText")[0];
		// Box top at y + 8 = 568; baseline = top + ascent (9).
		expect(text?.args).toEqual(["10 µm", 20, 577]);
		expect(text?.font).toBe("12px monospace");
	});

	it("right-aligns FPS and memory and places the coordinate readout above the scale bar", () => {
		const ctx = createRecordingContext();
		drawFpsAndMemory(asOverlay(ctx), 800, "FPS: 60", "Mem: 25 MB");
		drawCoordinates(asOverlay(ctx), 800, 600, "X: 1.000 µm, Y: 2.000 µm");
		const texts = callsOf(ctx, "fillText");
		expect(texts[0]?.args).toEqual(["FPS: 60", 800 - 10 - 7 * 7, 19]);
		expect(texts[1]?.args).toEqual(["Mem: 25 MB", 800 - 10 - 10 * 7, 37]);
		expect(texts[0]?.fillStyle).toBe("rgb(0, 255, 0)");
		// Bottom left, box top at 600 - 64 = 536 (8 px above the scale bar ticks); baseline + 9.
		expect(texts[2]?.args).toEqual(["X: 1.000 µm, Y: 2.000 µm", 20, 545]);
	});

	it("centers outlined labels with anchor 0.5", () => {
		const ctx = createRecordingContext();
		drawTextBox(
			asOverlay(ctx),
			"ab",
			100,
			50,
			{ font: "12px monospace", fill: "#fff", stroke: "#000", strokeWidth: 3 },
			0.5,
			0.5,
		);
		// Box: width 14 + 3, height 12 + 3 -> left 91.5, top 42.5; text at +1.5 / +1.5 + ascent.
		expect(callsOf(ctx, "strokeText")[0]?.args).toEqual(["ab", 93, 53]);
		expect(callsOf(ctx, "fillText")[0]?.args).toEqual(["ab", 93, 53]);
	});

	it("draws completed, highlighted and in-progress measurements in screen space", () => {
		const ctx = createRecordingContext();
		const measurement = (id: string): DistanceMeasurement => ({
			id,
			point1: { worldX: 0, worldY: 0 },
			point2: { worldX: 100, worldY: 0 },
			distanceMicrometers: 0.1,
			createdAt: 0,
		});
		drawMeasurements(
			asOverlay(ctx),
			{ x: 10, y: 200, scale: 2 },
			{
				measurements: new Map([
					["a", measurement("a")],
					["b", measurement("b")],
				]),
				activeMeasurement: { point1: { worldX: 0, worldY: 50 }, point2: null },
				cursorWorldPos: { worldX: 30, worldY: 50 },
				visible: true,
				highlightedMeasurementId: "b",
			},
		);
		const strokes = callsOf(ctx, "stroke");
		// 2 x (line + 2 ticks) + dashed line + start tick.
		expect(strokes).toHaveLength(8);
		expect(strokes[0]).toMatchObject({ lineWidth: 2, strokeStyle: "rgba(204, 204, 204, 0.8)" });
		expect(strokes[3]).toMatchObject({ lineWidth: 3, strokeStyle: "rgb(255, 255, 255)" });
		expect(strokes[6]).toMatchObject({ lineWidth: 2, strokeStyle: "rgba(204, 204, 204, 0.6)" });
		// Main line from world (0,0) -> screen (10,200) to world (100,0) -> (210,200).
		const moves = callsOf(ctx, "moveTo");
		expect(moves[0]?.args).toEqual([10, 200]);
		const labels = callsOf(ctx, "fillText");
		expect(labels.map((call) => call.args[0])).toEqual(["100.00 nm", "100.00 nm"]);
		expect(labels[1]?.font).toBe("13px monospace");
		// Dashed preview: 60 px long -> 4 full 15 px periods (10 px dashes), no remainder.
		const dashMoves = moves.filter((call) => call.args[1] === 100);
		expect(dashMoves.map((call) => call.args[0])).toEqual([10, 25, 40, 55]);
	});

	it("draws nothing when measurements are hidden", () => {
		const ctx = createRecordingContext();
		drawMeasurements(
			asOverlay(ctx),
			{ x: 0, y: 0, scale: 1 },
			{
				measurements: new Map(),
				activeMeasurement: null,
				cursorWorldPos: null,
				visible: false,
				highlightedMeasurementId: null,
			},
		);
		expect(ctx.calls).toHaveLength(0);
	});
});
