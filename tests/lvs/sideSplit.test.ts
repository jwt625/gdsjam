import { describe, expect, it } from "vitest";
import {
	CENTER_MIN_HEIGHT,
	clampSideHeight,
	clampSideWidth,
	maxSideHeight,
	maxSideWidth,
	readSideHeightFrac,
	readSideWidth,
	SCHEMATIC_MIN_WIDTH,
	SIDE_HEIGHT_FRAC_DEFAULT,
	SIDE_HEIGHT_KEY,
	SIDE_HEIGHT_MIN,
	SIDE_SPLITTER_PX,
	SIDE_WIDTH_DEFAULT,
	SIDE_WIDTH_KEY,
	SIDE_WIDTH_MIN,
	writeSideSize,
} from "../../src/lib/lvs/sideSplit";

function memStorage(init: Record<string, string> = {}) {
	const m = new Map(Object.entries(init));
	return {
		getItem: (k: string) => m.get(k) ?? null,
		setItem: (k: string, v: string) => void m.set(k, v),
		removeItem: (k: string) => void m.delete(k),
		map: m,
	};
}

describe("LVS side column size", () => {
	it("clamps the width between the minimum and the schematic minimum", () => {
		const avail = 800;
		const max = avail - SIDE_SPLITTER_PX - SCHEMATIC_MIN_WIDTH;
		expect(clampSideWidth(250, avail)).toBe(250);
		expect(clampSideWidth(10, avail)).toBe(SIDE_WIDTH_MIN);
		expect(clampSideWidth(5000, avail)).toBe(max);
		expect(maxSideWidth(avail)).toBe(max);
	});

	it("keeps the side minimum when the pane is too small for both", () => {
		expect(clampSideWidth(250, 300)).toBe(SIDE_WIDTH_MIN);
		expect(maxSideWidth(300)).toBe(SIDE_WIDTH_MIN);
	});

	it("applies only the minimum before the pane is measured", () => {
		expect(clampSideWidth(600, 0)).toBe(600);
		expect(clampSideWidth(20, 0)).toBe(SIDE_WIDTH_MIN);
		expect(clampSideHeight(20, 0)).toBe(SIDE_HEIGHT_MIN);
	});

	it("clamps the stacked height", () => {
		const avail = 700;
		const max = avail - SIDE_SPLITTER_PX - CENTER_MIN_HEIGHT;
		expect(clampSideHeight(280, avail)).toBe(280);
		expect(clampSideHeight(1, avail)).toBe(SIDE_HEIGHT_MIN);
		expect(clampSideHeight(9999, avail)).toBe(max);
		expect(maxSideHeight(avail)).toBe(max);
	});

	it("reads stored values and falls back to defaults", () => {
		expect(readSideWidth(memStorage())).toBe(SIDE_WIDTH_DEFAULT);
		expect(readSideWidth(memStorage({ [SIDE_WIDTH_KEY]: "320" }))).toBe(320);
		expect(readSideWidth(memStorage({ [SIDE_WIDTH_KEY]: "abc" }))).toBe(SIDE_WIDTH_DEFAULT);
		expect(readSideWidth(memStorage({ [SIDE_WIDTH_KEY]: "20" }))).toBe(SIDE_WIDTH_DEFAULT);
		expect(readSideWidth(null)).toBe(SIDE_WIDTH_DEFAULT);
		expect(readSideHeightFrac(memStorage({ [SIDE_HEIGHT_KEY]: "0.55" }))).toBe(0.55);
		expect(readSideHeightFrac(memStorage({ [SIDE_HEIGHT_KEY]: "1.5" }))).toBe(
			SIDE_HEIGHT_FRAC_DEFAULT,
		);
		const throwing = {
			getItem: () => {
				throw new Error("denied");
			},
		};
		expect(readSideWidth(throwing)).toBe(SIDE_WIDTH_DEFAULT);
	});

	it("writes and removes values", () => {
		const s = memStorage();
		writeSideSize(s, SIDE_WIDTH_KEY, 300);
		expect(s.map.get(SIDE_WIDTH_KEY)).toBe("300");
		writeSideSize(s, SIDE_WIDTH_KEY, null);
		expect(s.map.has(SIDE_WIDTH_KEY)).toBe(false);
	});
});
