import { describe, expect, it } from "vitest";
import type { Rect } from "../../src/lib/layers/layerPanelDock";
import {
	BOTTOM_ROW_PX,
	capPanelHeight,
	defaultMinimapPosition,
	defaultPanelX,
	FLOATING_TOP_OFFSET,
	floatingBottomLimit,
	floatingTop,
	MENU_BUTTON_ROW_PX,
	MIN_PANEL_HEIGHT,
	PANEL_GAP_PX,
	RESERVED_GAP,
	SLOT_MARGIN_PX,
} from "../../src/lib/viewer/panelLayout";

// 1440 x 900 window: header to y 127, side panel to x 313, footer from y 861.
const viewer: Rect = { left: 313, top: 127, right: 1440, bottom: 861 };

describe("floating defaults", () => {
	it("top below the FPS readout; bottom above the readout row and the menu button", () => {
		expect(floatingTop(viewer)).toBe(127 + FLOATING_TOP_OFFSET);
		expect(floatingBottomLimit(viewer, 900)).toBe(861 - BOTTOM_ROW_PX);
		// No footer (fullscreen): the menu button row decides.
		expect(floatingBottomLimit({ ...viewer, bottom: 900 }, 900)).toBe(900 - MENU_BUTTON_ROW_PX);
	});

	it("minimap: right edge 10 px from the window, bottom at the limit", () => {
		const p = defaultMinimapPosition({ width: 270, height: 236 }, viewer, 1440, 900);
		expect(p).toEqual({ x: 1440 - 270 - PANEL_GAP_PX, y: 861 - BOTTOM_ROW_PX - 236 });
	});
});

describe("capPanelHeight", () => {
	const panel = { x: 1130, y: 175, width: 300 };
	it("stops at the bottom limit with nothing below", () => {
		expect(capPanelHeight(panel, 789, [])).toBe(789 - 175);
		expect(capPanelHeight(panel, null, [])).toBeNull();
	});
	it("stops above a reserved rect sharing columns, ignores others", () => {
		const minimap: Rect = { left: 1160, top: 548, right: 1430, bottom: 784 };
		expect(capPanelHeight(panel, 789, [minimap])).toBe(548 - RESERVED_GAP - 175);
		const aside: Rect = { left: 500, top: 300, right: 800, bottom: 400 };
		expect(capPanelHeight(panel, 789, [aside, null])).toBe(789 - 175);
		// A rect starting above the panel top does not cap it.
		const above: Rect = { left: 1160, top: 100, right: 1430, bottom: 200 };
		expect(capPanelHeight(panel, 789, [above])).toBe(789 - 175);
	});
	it("keeps a minimum height", () => {
		const low: Rect = { left: 1160, top: 200, right: 1430, bottom: 300 };
		expect(capPanelHeight(panel, 789, [low])).toBe(MIN_PANEL_HEIGHT);
	});
});

describe("defaultPanelX", () => {
	const layer: Rect = { left: 1130, top: 175, right: 1430, bottom: 540 };
	it("rightmost free slot: at the viewer edge, else left of the occupied panel", () => {
		expect(defaultPanelX(316, 175, viewer, [])).toBe(1440 - PANEL_GAP_PX - 316);
		expect(defaultPanelX(316, 175, viewer, [layer])).toBe(1130 - PANEL_GAP_PX - 316);
		const perf: Rect = { left: 804, top: 175, right: 1120, bottom: 789 };
		expect(defaultPanelX(320, 175, viewer, [layer, perf])).toBe(804 - PANEL_GAP_PX - 320);
	});
	it("ignores rects below the top strip", () => {
		const button: Rect = { left: 1364, top: 824, right: 1420, bottom: 880 };
		expect(defaultPanelX(316, 175, viewer, [button])).toBe(1440 - PANEL_GAP_PX - 316);
	});
	it("narrow viewer: least overlap inside the viewer", () => {
		const narrow: Rect = { left: 313, top: 180, right: 834, bottom: 1155 };
		const perf: Rect = { left: 514, top: 228, right: 824, bottom: 850 };
		const x = defaultPanelX(320, 228, narrow, [perf]);
		expect(x).toBe(313 + SLOT_MARGIN_PX);
	});
});
