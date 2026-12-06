import { describe, expect, it } from "vitest";
import { clampLvsPaneWidth, lvsPaneMax } from "../../src/lib/lvs/dockWidth";

describe("LVS pane width", () => {
	it("wide windows: 320 px floor, the viewer keeps 240 px", () => {
		// 1280 px window, rail 33 px, 1 px border: room 1246
		expect(lvsPaneMax(1246)).toBe(1006);
		expect(clampLvsPaneWidth(623, 1246)).toBe(623);
		expect(clampLvsPaneWidth(2000, 1246)).toBe(1006);
		expect(clampLvsPaneWidth(100, 1246)).toBe(320);
		expect(lvsPaneMax(560)).toBe(320);
	});
	it("narrow windows: the viewer gives way to 120 px, then the pane", () => {
		expect(lvsPaneMax(500)).toBe(320);
		expect(clampLvsPaneWidth(400, 500)).toBe(320);
		expect(lvsPaneMax(440)).toBe(320);
		// 390 px phone, rail 33 px, 1 px border: room 356, viewer 120
		expect(lvsPaneMax(356)).toBe(236);
		expect(clampLvsPaneWidth(320, 356)).toBe(236);
		expect(clampLvsPaneWidth(100, 356)).toBe(236);
		expect(lvsPaneMax(100)).toBe(0);
	});
	it("is continuous across the narrow threshold", () => {
		for (let room = 300; room < 700; room++)
			expect(Math.abs(lvsPaneMax(room + 1) - lvsPaneMax(room))).toBeLessThanOrEqual(1);
	});
});
