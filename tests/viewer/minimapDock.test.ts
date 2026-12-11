import { get } from "svelte/store";
import { afterEach, describe, expect, it } from "vitest";
import {
	clampDockWidth,
	DOCK_VIEWER_MIN,
	DOCK_WIDTH_DEFAULT,
	DOCK_WIDTH_MIN,
	parseDockWidth,
} from "../../src/lib/layers/layerPanelDock";
import {
	COLUMN_MINIMAP_MAX_HEIGHT,
	COLUMN_MINIMAP_MIN_HEIGHT,
	CORNER_VIEWER_MARGIN,
	clampCornerSize,
	columnMinimapHeight,
	dockedMinimapRect,
	isSnapToCorner,
	MINIMAP_SNAP_PX,
	MINIMAP_STATE_VERSION,
	maxHeightAboveReserved,
	minimapPlacement,
	parseMinimapState,
	RESERVED_GAP_PX,
	RESERVED_MIN_PANEL_HEIGHT,
	setDockedMinimapRect,
} from "../../src/lib/viewer/minimapDock";

describe("parseMinimapState", () => {
	it("defaults to docked with no saved state", () => {
		expect(parseMinimapState(null)).toEqual({
			position: { x: -1, y: -1 },
			size: null,
			collapsed: false,
			docked: true,
			minimized: false,
		});
	});

	it("loads states saved before docking existed as docked, keeping the floating fields", () => {
		const s = parseMinimapState(
			JSON.stringify({
				position: { x: 1160, y: 638 },
				size: { width: 270, height: 202.5 },
				collapsed: true,
			}),
		);
		expect(s).toEqual({
			position: { x: 1160, y: 638 },
			size: { width: 270, height: 202.5 },
			collapsed: true,
			docked: true,
			minimized: false,
		});
	});

	it("loads floating states saved before the current version as docked and shown, once", () => {
		const old = parseMinimapState(
			JSON.stringify({
				position: { x: 10, y: 20 },
				size: { width: 200, height: 150 },
				collapsed: true,
				docked: false,
				minimized: true,
			}),
		);
		expect(old).toEqual({
			position: { x: 10, y: 20 },
			size: { width: 200, height: 150 },
			collapsed: true,
			docked: true,
			minimized: false,
		});
		// Saved by the current version: an explicit undock is kept.
		const now = parseMinimapState(
			JSON.stringify({ version: MINIMAP_STATE_VERSION, docked: false, collapsed: true }),
		);
		expect(now).toMatchObject({ docked: false, collapsed: true, minimized: false });
		expect(
			parseMinimapState(JSON.stringify({ version: MINIMAP_STATE_VERSION, docked: true })).docked,
		).toBe(true);
		// Another version number is treated as older.
		expect(parseMinimapState(JSON.stringify({ version: 1, docked: false })).docked).toBe(true);
	});

	it("migrates a docked, collapsed minimap saved before the rail to minimized", () => {
		const s = parseMinimapState(
			JSON.stringify({
				position: { x: 10, y: 20 },
				size: { width: 200, height: 150 },
				collapsed: true,
				docked: true,
			}),
		);
		expect(s.minimized).toBe(true);
		// Kept for the floating minimap (narrow window, undock)
		expect(s.collapsed).toBe(true);
		expect(s.docked).toBe(true);
	});

	it("keeps a saved minimized flag and the floating collapse apart", () => {
		const v = MINIMAP_STATE_VERSION;
		const both = parseMinimapState(
			JSON.stringify({ version: v, collapsed: true, docked: true, minimized: false }),
		);
		expect(both).toMatchObject({ collapsed: true, docked: true, minimized: false });
		const floating = parseMinimapState(
			JSON.stringify({ version: v, collapsed: false, docked: false, minimized: true }),
		);
		expect(floating).toMatchObject({ collapsed: false, docked: false, minimized: true });
		// An undocked, collapsed minimap stays collapsed.
		expect(
			parseMinimapState(JSON.stringify({ version: v, collapsed: true, docked: false })),
		).toMatchObject({
			collapsed: true,
			minimized: false,
		});
	});

	it("reads the docked flag and keeps the floating position", () => {
		const s = parseMinimapState(
			JSON.stringify({
				position: { x: 10, y: 20 },
				size: { width: 200, height: 150 },
				docked: true,
			}),
		);
		expect(s.docked).toBe(true);
		expect(s.position).toEqual({ x: 10, y: 20 });
	});

	it("ignores malformed fields", () => {
		const s = parseMinimapState(
			JSON.stringify({
				version: MINIMAP_STATE_VERSION,
				position: { x: "a" },
				size: { width: -1, height: 5 },
				collapsed: 1,
				docked: "yes",
			}),
		);
		expect(s).toEqual({
			position: { x: -1, y: -1 },
			size: null,
			collapsed: false,
			docked: false,
			minimized: false,
		});
		expect(parseMinimapState(JSON.stringify({ minimized: "yes" })).minimized).toBe(false);
		expect(parseMinimapState("{not json")).toEqual(parseMinimapState(null));
		expect(parseMinimapState("null")).toEqual(parseMinimapState(null));
	});
});

describe("minimapPlacement", () => {
	it("floats when not docked or when docking is not offered", () => {
		expect(minimapPlacement(false, true, "column")).toBe("floating");
		expect(minimapPlacement(true, false, "column")).toBe("floating");
		expect(minimapPlacement(true, false, "none")).toBe("floating");
	});

	it("joins the expanded layer column, otherwise the viewer corner", () => {
		expect(minimapPlacement(true, true, "column")).toBe("column");
		expect(minimapPlacement(true, true, "rail")).toBe("corner");
		expect(minimapPlacement(true, true, "none")).toBe("corner");
	});
});

describe("columnMinimapHeight", () => {
	it("follows the layout aspect inside the clamp", () => {
		expect(columnMinimapHeight(300, { minX: 0, minY: 0, maxX: 1000, maxY: 700 })).toBe(210);
	});

	it("clamps wide and tall layouts", () => {
		expect(columnMinimapHeight(300, { minX: 0, minY: 0, maxX: 1000, maxY: 100 })).toBe(
			COLUMN_MINIMAP_MIN_HEIGHT,
		);
		expect(columnMinimapHeight(300, { minX: 0, minY: 0, maxX: 100, maxY: 1000 })).toBe(
			COLUMN_MINIMAP_MAX_HEIGHT,
		);
	});

	it("uses a 4:3 box without valid bounds", () => {
		expect(columnMinimapHeight(300, null)).toBe(225);
		expect(columnMinimapHeight(300, { minX: 0, minY: 0, maxX: 0, maxY: 10 })).toBe(225);
	});
});

describe("isSnapToCorner", () => {
	const corner = { x: 1440, y: 863 };
	it("snaps within the snap distance on both axes", () => {
		expect(isSnapToCorner(1440, 863, corner)).toBe(true);
		expect(isSnapToCorner(1440 - MINIMAP_SNAP_PX, 863 + MINIMAP_SNAP_PX, corner)).toBe(true);
	});

	it("does not snap along one edge only", () => {
		expect(isSnapToCorner(1440, 863 - MINIMAP_SNAP_PX - 1, corner)).toBe(false);
		expect(isSnapToCorner(1440 - MINIMAP_SNAP_PX - 1, 863, corner)).toBe(false);
		expect(isSnapToCorner(1200, 500, corner)).toBe(false);
	});
});

describe("maxHeightAboveReserved", () => {
	const rect = { left: 1169, top: 633, right: 1440, bottom: 863 };
	it("is null without a reservation or without horizontal overlap", () => {
		expect(maxHeightAboveReserved({ x: 1130, y: 150, width: 300 }, null)).toBeNull();
		expect(maxHeightAboveReserved({ x: 800, y: 150, width: 300 }, rect)).toBeNull();
		expect(maxHeightAboveReserved({ x: 869, y: 150, width: 300 }, rect)).toBeNull();
	});

	it("keeps the bottom above the reservation with a gap", () => {
		expect(maxHeightAboveReserved({ x: 1130, y: 150, width: 300 }, rect)).toBe(
			633 - RESERVED_GAP_PX - 150,
		);
	});

	it("never goes below the minimum height and ignores panels starting below the top", () => {
		expect(maxHeightAboveReserved({ x: 1130, y: 600, width: 300 }, rect)).toBe(
			RESERVED_MIN_PANEL_HEIGHT,
		);
		expect(maxHeightAboveReserved({ x: 1130, y: 700, width: 300 }, rect)).toBeNull();
	});
});

describe("dockedMinimapRect", () => {
	afterEach(() => setDockedMinimapRect(null));

	it("publishes the rectangle with its size and clears it", () => {
		setDockedMinimapRect({ left: 1169, top: 633, right: 1440, bottom: 863 });
		expect(get(dockedMinimapRect)).toEqual({
			left: 1169,
			top: 633,
			right: 1440,
			bottom: 863,
			width: 271,
			height: 230,
		});
		setDockedMinimapRect(null);
		expect(get(dockedMinimapRect)).toBeNull();
	});

	it("does not notify for an unchanged rectangle", () => {
		const seen: unknown[] = [];
		const stop = dockedMinimapRect.subscribe((r) => seen.push(r));
		setDockedMinimapRect({ left: 1, top: 2, right: 3, bottom: 4 });
		setDockedMinimapRect({ left: 1, top: 2, right: 3, bottom: 4 });
		stop();
		expect(seen.length).toBe(2);
	});
});

describe("docked column width", () => {
	it("reads dockWidth from layer-panel-state, default 300 when absent or invalid", () => {
		expect(parseDockWidth(null)).toBe(DOCK_WIDTH_DEFAULT);
		expect(parseDockWidth(JSON.stringify({ position: { x: 1, y: 2 }, docked: true }))).toBe(300);
		expect(parseDockWidth(JSON.stringify({ dockWidth: 412.4 }))).toBe(412);
		expect(parseDockWidth(JSON.stringify({ dockWidth: 50 }))).toBe(DOCK_WIDTH_DEFAULT);
		expect(parseDockWidth(JSON.stringify({ dockWidth: "400" }))).toBe(DOCK_WIDTH_DEFAULT);
		expect(parseDockWidth("{bad")).toBe(DOCK_WIDTH_DEFAULT);
	});

	it("keeps a width inside the bounds", () => {
		expect(clampDockWidth(360, 1440, 1160)).toBe(360);
	});

	it("clamps to the minimum", () => {
		expect(clampDockWidth(100, 1440, 1160)).toBe(DOCK_WIDTH_MIN);
	});

	it("clamps to half the window", () => {
		expect(clampDockWidth(900, 1440, 1440)).toBe(720);
	});

	it("leaves the viewer its minimum width", () => {
		// viewer + column share 600 px: the column gets at most 600 - 240
		expect(clampDockWidth(500, 1440, 600)).toBe(600 - DOCK_VIEWER_MIN);
	});

	it("lets the minimum win when nothing fits, and ignores an unmeasured layout", () => {
		expect(clampDockWidth(500, 1440, 300)).toBe(DOCK_WIDTH_MIN);
		expect(clampDockWidth(500, 1440, 0)).toBe(500);
	});
});

describe("clampCornerSize", () => {
	const limits = { min: 100, max: 800 };
	it("keeps a size that fits", () => {
		expect(
			clampCornerSize({ width: 300, height: 200 }, { width: 1000, height: 800 }, 27, limits),
		).toEqual({
			width: 300,
			height: 200,
		});
	});

	it("keeps a margin to the viewer's left and top edges", () => {
		const s = clampCornerSize({ width: 790, height: 790 }, { width: 600, height: 500 }, 27, limits);
		expect(s.width).toBe(600 - CORNER_VIEWER_MARGIN - 1);
		expect(s.height).toBe(500 - CORNER_VIEWER_MARGIN - 27 - 1);
	});

	it("applies the min and max limits, min winning in a tiny viewer", () => {
		expect(clampCornerSize({ width: 20, height: 2000 }, null, 27, limits)).toEqual({
			width: 100,
			height: 800,
		});
		expect(
			clampCornerSize({ width: 300, height: 300 }, { width: 90, height: 90 }, 27, limits),
		).toEqual({
			width: 100,
			height: 100,
		});
	});
});
