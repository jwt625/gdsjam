import { describe, expect, it } from "vitest";
import {
	clampFabRect,
	clampRectInto,
	defaultFabOffset,
	exceedsDragThreshold,
	FAB_DRAG_THRESHOLD_PX,
	FAB_MARGIN_PX,
	FAB_SIZE_PX,
	fabBounds,
	menuPlacement,
	offsetToRect,
	parseFabOffset,
	type Rect,
	rectToOffset,
	resolveFabRect,
	serializeFabOffset,
} from "../../src/lib/viewer/fabPosition";

// 1440 x 900 window: header to y 127, side panel to x 313, footer from y 861.
const WIN_H = 900;
const viewer: Rect = { left: 313, top: 127, right: 1440, bottom: 861 };

describe("parseFabOffset / serializeFabOffset", () => {
	it("absent or malformed means the default spot", () => {
		expect(parseFabOffset(null)).toBeNull();
		expect(parseFabOffset("")).toBeNull();
		expect(parseFabOffset("{")).toBeNull();
		expect(parseFabOffset("null")).toBeNull();
		expect(parseFabOffset("[1,2]")).toBeNull();
		expect(parseFabOffset('{"right":"a","bottom":3}')).toBeNull();
		expect(parseFabOffset('{"right":1}')).toBeNull();
	});

	it("round-trips (rounded to whole px)", () => {
		const raw = serializeFabOffset({ right: 120.4, bottom: 300.6 });
		expect(parseFabOffset(raw)).toEqual({ right: 120, bottom: 301 });
	});
});

describe("default spot", () => {
	it("matches the old CSS: 20 px from the viewer's right edge and the window's bottom", () => {
		const off = defaultFabOffset(viewer, WIN_H);
		const r = offsetToRect(off, viewer);
		expect(r).toEqual({ left: 1364, top: 824, right: 1420, bottom: 880 });
	});

	it("follows a docked layer column (viewer right edge moves left)", () => {
		const docked = { ...viewer, right: 1440 - 300 };
		const r = offsetToRect(defaultFabOffset(docked, WIN_H), docked);
		expect(r.right).toBe(1440 - 300 - 20);
	});

	it("offset and rect convert both ways", () => {
		const r = { left: 500, top: 200, right: 556, bottom: 256 };
		expect(offsetToRect(rectToOffset(r, viewer), viewer)).toEqual(r);
	});
});

describe("bounds and clamping", () => {
	const def = offsetToRect(defaultFabOffset(viewer, WIN_H), viewer);
	const bounds = fabBounds(viewer, def);

	it("viewer shrunk by the margin, extended down to the default spot", () => {
		expect(bounds).toEqual({
			left: viewer.left + FAB_MARGIN_PX,
			top: viewer.top + FAB_MARGIN_PX,
			right: viewer.right - FAB_MARGIN_PX,
			bottom: def.bottom,
		});
	});

	it("clamps a rect dragged past the top-left corner", () => {
		const r = clampRectInto({ left: 0, top: 0, right: 56, bottom: 56 }, bounds);
		expect(r).toEqual({ left: 321, top: 135, right: 377, bottom: 191 });
	});

	it("keeps the size and prefers the bottom-right when the bounds are too small", () => {
		const tiny = { left: 0, top: 0, right: 40, bottom: 40 };
		const r = clampRectInto({ left: -100, top: -100, right: -44, bottom: -44 }, tiny);
		expect(r).toEqual({ left: -16, top: -16, right: 40, bottom: 40 });
	});

	it("leaves a rect inside the bounds untouched", () => {
		const r = { left: 700, top: 400, right: 756, bottom: 456 };
		expect(clampFabRect(r, bounds)).toEqual(r);
	});

	it("resolveFabRect: null offset is the default spot; a far offset is clamped", () => {
		expect(resolveFabRect(null, viewer, WIN_H)).toEqual(def);
		const far = resolveFabRect({ right: 5000, bottom: 5000 }, viewer, WIN_H);
		expect(far.left).toBe(viewer.left + FAB_MARGIN_PX);
		expect(far.top).toBe(viewer.top + FAB_MARGIN_PX);
		expect(far.right - far.left).toBe(FAB_SIZE_PX);
	});

	it("re-clamps a saved offset into a smaller viewer", () => {
		const saved = { right: 900, bottom: 600 };
		const small: Rect = { left: 0, top: 100, right: 800, bottom: 500 };
		const r = resolveFabRect(saved, small, 540);
		expect(r.left).toBe(FAB_MARGIN_PX);
		expect(r.top).toBe(100 + FAB_MARGIN_PX);
	});
});

describe("rects to avoid", () => {
	const def = offsetToRect(defaultFabOffset(viewer, WIN_H), viewer);
	const bounds = fabBounds(viewer, def);
	// a minimap docked at the bottom-right of the viewer
	const minimap: Rect = { left: 1160, top: 637, right: 1430, bottom: 851 };

	it("moves the default spot out of a docked minimap by the smallest step", () => {
		const r = clampFabRect(def, bounds, [minimap]);
		// minimap grown by the margin: 1152..1438 x 629..859. Up: 824 -> 573 (251 px); left:
		// 1364 -> 1096 (268 px); down and right leave the bounds.
		expect(r).toEqual({ left: 1364, top: 573, right: 1420, bottom: 629 });
	});

	it("does not move a rect that is clear of the avoid list", () => {
		const r = { left: 700, top: 400, right: 756, bottom: 456 };
		expect(clampFabRect(r, bounds, [minimap])).toEqual(r);
	});

	it("respects other rects and the bounds when choosing the move", () => {
		// a column above the minimap (a docked panel, say) blocks the move up: left is next
		const column: Rect = { left: 1300, top: 300, right: 1440, bottom: 637 };
		const r = clampFabRect(def, bounds, [minimap, column]);
		expect(r).toEqual({ left: 1096, top: 824, right: 1152, bottom: 880 });
	});

	it("gives up (keeps the bounded rect) when nothing is clear", () => {
		const all: Rect = { left: 0, top: 0, right: 2000, bottom: 2000 };
		expect(clampFabRect(def, bounds, [all])).toEqual(def);
	});
});

describe("drag threshold", () => {
	it("under the threshold is a click", () => {
		expect(exceedsDragThreshold(0, 0)).toBe(false);
		expect(exceedsDragThreshold(3, 3)).toBe(false);
		expect(exceedsDragThreshold(FAB_DRAG_THRESHOLD_PX, 0)).toBe(true);
		expect(exceedsDragThreshold(-4, -4)).toBe(true);
	});
});

describe("menuPlacement", () => {
	const win: Rect = { left: 0, top: 0, right: 1440, bottom: 900 };
	const menu = { width: 180, height: 460 };

	it("default spot: above, right-aligned (as before)", () => {
		const p = menuPlacement({ left: 1364, top: 824, right: 1420, bottom: 880 }, menu, win);
		expect(p.above).toBe(true);
		expect(p.alignRight).toBe(true);
		expect(p.maxHeight).toBe(824 - 14 - 8);
	});

	it("near the top edge: below", () => {
		const p = menuPlacement({ left: 1000, top: 135, right: 1056, bottom: 191 }, menu, win);
		expect(p.above).toBe(false);
		expect(p.maxHeight).toBe(900 - 8 - (191 + 14));
	});

	it("near the left edge: left-aligned", () => {
		const p = menuPlacement(
			{ left: 321, top: 700, right: 377, bottom: 756 },
			{ ...menu, width: 400 },
			win,
		);
		expect(p.alignRight).toBe(false);
		const q = menuPlacement({ left: 40, top: 700, right: 96, bottom: 756 }, menu, win);
		expect(q.alignRight).toBe(false);
	});

	it("too tall for either side: the side with more room, with a max height", () => {
		const p = menuPlacement(
			{ left: 700, top: 300, right: 756, bottom: 356 },
			{ width: 180, height: 800 },
			win,
		);
		expect(p.above).toBe(false);
		expect(p.maxHeight).toBe(900 - 8 - (356 + 14));
	});
});

describe("corner-docked minimap (DevLog-008-18)", () => {
	it("the default spot moves left of the minimap, staying in the bottom row", () => {
		// Minimap flush in the viewer corner, 271 x 236 (moving up or left costs about the same).
		const minimap: Rect = { left: 1169, top: 625, right: 1440, bottom: 861 };
		const def = resolveFabRect(null, viewer, WIN_H);
		const r = resolveFabRect(null, viewer, WIN_H, [minimap]);
		expect(r.bottom).toBe(def.bottom);
		expect(r.right).toBe(minimap.left - FAB_MARGIN_PX);
	});

	it("a button dragged just into the minimap's top edge moves up, not across", () => {
		const minimap: Rect = { left: 1169, top: 625, right: 1440, bottom: 861 };
		const saved = rectToOffset(
			{ left: 1300, top: 580, right: 1300 + FAB_SIZE_PX, bottom: 580 + FAB_SIZE_PX },
			viewer,
		);
		const r = resolveFabRect(saved, viewer, WIN_H, [minimap]);
		expect(r.left).toBe(1300);
		expect(r.bottom).toBe(minimap.top - FAB_MARGIN_PX);
	});
});
