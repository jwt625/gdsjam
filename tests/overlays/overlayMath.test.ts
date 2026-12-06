import { describe, expect, it } from "vitest";
import {
	formatCoordinates,
	gridLinePositions,
	gridSpacingDBU,
	scaleBarSpec,
	screenToWorldPoint,
	viewportWorldBounds,
	worldToScreenPoint,
} from "../../src/lib/overlays2d/overlayMath";
import { ViewportManager } from "../../src/lib/renderer/viewport/ViewportManager";
import { SpatialIndex } from "../../src/lib/spatial/RTree";

const nm = { database: 1e-9, user: 1e-6 };

describe("overlay viewport math", () => {
	it("matches ViewportManager bounds for the Y-flipped container convention", () => {
		const manager = new ViewportManager(new SpatialIndex(), () => new Map());
		for (const viewport of [
			{ x: 0, y: 0, scale: 1 },
			{ x: 123.5, y: 900, scale: 0.01 },
			{ x: -4000, y: 20_000, scale: 7.25 },
		]) {
			const expected = manager.getViewportBounds(
				1440,
				775,
				viewport.x,
				viewport.y,
				viewport.scale,
				-viewport.scale,
			);
			const actual = viewportWorldBounds(viewport, 1440, 775);
			expect(actual.minX).toBeCloseTo(expected.minX, 9);
			expect(actual.minY).toBeCloseTo(expected.minY, 9);
			expect(actual.maxX).toBeCloseTo(expected.maxX, 9);
			expect(actual.maxY).toBeCloseTo(expected.maxY, 9);
		}
	});

	it("round-trips world and screen points with Y up", () => {
		const viewport = { x: 100, y: 500, scale: 0.5 };
		const screen = worldToScreenPoint(viewport, 200, 400);
		expect(screen).toEqual({ x: 200, y: 300 });
		expect(screenToWorldPoint(viewport, screen.x, screen.y)).toEqual({ x: 200, y: 400 });
	});

	it("uses power-of-ten grid spacing with about ten lines per view width", () => {
		expect(gridSpacingDBU({ minX: 0, minY: 0, maxX: 1000, maxY: 10 })).toBe(100);
		expect(gridSpacingDBU({ minX: 0, minY: 0, maxX: 999, maxY: 10 })).toBe(10);
		expect(gridSpacingDBU({ minX: 5, minY: 0, maxX: 5, maxY: 10 })).toBeNull();
		expect(gridLinePositions(-150, 250, 100)).toEqual([-200, -100, 0, 100, 200]);
	});

	it("labels the scale bar in nm, µm and mm with the Pixi steps", () => {
		const bounds = (widthDBU: number) => ({ minX: 0, minY: 0, maxX: widthDBU, maxY: 1 });
		// 1 nm DBU: view 40 µm -> 10 µm bar; 4 mm view -> 1 mm bar; 2 µm view -> 100 nm bar.
		expect(scaleBarSpec(bounds(40_000), 0.036, nm)).toMatchObject({
			label: "10 µm",
			widthMicrometers: 10,
		});
		expect(scaleBarSpec(bounds(40_000), 0.036, nm)?.widthPx).toBeCloseTo(360, 9);
		expect(scaleBarSpec(bounds(4_000_000), 1, nm)?.label).toBe("1 mm");
		expect(scaleBarSpec(bounds(2_000), 1, nm)?.label).toBe("100 nm");
		// 5 nm DBU: 8,000 DBU = 40 µm.
		const fiveNm = scaleBarSpec(bounds(8_000), 1, { database: 5e-9, user: 1e-6 });
		expect(fiveNm?.label).toBe("10 µm");
		expect(fiveNm?.widthPx).toBeCloseTo(2000, 9);
	});

	it("formats the coordinate readout in µm with nm precision using meters per DBU", () => {
		const viewport = { x: 0, y: 1000, scale: 1 };
		expect(formatCoordinates(viewport, 1500, 0, nm)).toBe("X: 1.500 µm, Y: 1.000 µm");
		expect(formatCoordinates(viewport, 1500, 0, { database: 5e-9, user: 1e-6 })).toBe(
			"X: 7.500 µm, Y: 5.000 µm",
		);
	});
});
