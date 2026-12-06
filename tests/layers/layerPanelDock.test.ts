import { get } from "svelte/store";
import { afterEach, describe, expect, it } from "vitest";
import {
	DOCK_GLUE_PX,
	DOCK_SNAP_PX,
	dockAllowed,
	followRightEdge,
	followViewerRightInset,
	isSnapToDock,
	parseLayerPanelState,
	viewerRightInset,
} from "../../src/lib/layers/layerPanelDock";

describe("parseLayerPanelState", () => {
	it("defaults to floating with no saved state", () => {
		expect(parseLayerPanelState(null)).toEqual({
			position: { x: -1, y: -1 },
			collapsed: false,
			docked: false,
		});
	});

	it("loads states saved before docking existed as floating", () => {
		const s = parseLayerPanelState(
			JSON.stringify({ position: { x: 900, y: 150 }, collapsed: true }),
		);
		expect(s).toEqual({ position: { x: 900, y: 150 }, collapsed: true, docked: false });
	});

	it("reads the docked flag and keeps the floating position", () => {
		const s = parseLayerPanelState(
			JSON.stringify({ position: { x: 40, y: 60 }, collapsed: false, docked: true }),
		);
		expect(s.docked).toBe(true);
		expect(s.position).toEqual({ x: 40, y: 60 });
	});

	it("ignores malformed fields and unreadable JSON", () => {
		expect(parseLayerPanelState("{not json").docked).toBe(false);
		const s = parseLayerPanelState(
			JSON.stringify({ position: { x: "a", y: 2 }, collapsed: "yes", docked: "true" }),
		);
		expect(s).toEqual({ position: { x: -1, y: -1 }, collapsed: false, docked: false });
		expect(parseLayerPanelState("null").docked).toBe(false);
	});
});

describe("dockAllowed", () => {
	it("follows the 1024 px mobile breakpoint", () => {
		expect(dockAllowed(1023)).toBe(false);
		expect(dockAllowed(1024)).toBe(true);
		expect(dockAllowed(834)).toBe(false);
	});
});

describe("isSnapToDock", () => {
	const viewer = { left: 280, top: 60, right: 1440, bottom: 860 };
	it("snaps only near the right edge and inside the viewer vertically", () => {
		expect(isSnapToDock(1440 - DOCK_SNAP_PX, 400, viewer)).toBe(true);
		expect(isSnapToDock(1439, 400, viewer)).toBe(true);
		expect(isSnapToDock(1440 - DOCK_SNAP_PX - 1, 400, viewer)).toBe(false);
		expect(isSnapToDock(1430, 40, viewer)).toBe(false);
		expect(isSnapToDock(1430, 900, viewer)).toBe(false);
	});
});

describe("followRightEdge", () => {
	it("shifts a panel that overlaps the new column left by the column width", () => {
		// minimap 10 px from the window edge; the column takes 300 px
		expect(followRightEdge(1440 - 330, 320, 1440, 1140)).toBe(1440 - 330 - 300);
	});

	it("leaves panels clear of the column alone", () => {
		expect(followRightEdge(300, 280, 1440, 1140)).toBe(300);
	});

	it("is idempotent once the edge is fixed (reload while docked)", () => {
		const x = followRightEdge(1110, 320, 1440, 1140);
		expect(followRightEdge(x, 320, 1440, 1140)).toBe(x);
	});

	it("moves glued panels back when the edge moves right, others stay", () => {
		expect(followRightEdge(810, 320, 1140, 1440)).toBe(1110);
		expect(followRightEdge(1140 - DOCK_GLUE_PX - 320, 320, 1140, 1440)).toBe(
			1140 - DOCK_GLUE_PX - 20,
		);
		expect(followRightEdge(400, 320, 1140, 1440)).toBe(400);
	});

	it("round-trips dock then undock", () => {
		const docked = followRightEdge(1110, 320, 1440, 1140);
		expect(followRightEdge(docked, 320, 1140, 1440)).toBe(1110);
	});

	it("never pushes a panel past the window's left edge", () => {
		expect(followRightEdge(100, 1300, 1440, 1140)).toBe(0);
	});
});

describe("followViewerRightInset", () => {
	afterEach(() => viewerRightInset.set(0));

	it("moves a subscribed panel with the inset and back", () => {
		const width = window.innerWidth;
		let x = width - 330;
		const stop = followViewerRightInset(
			() => ({ x, width: 320 }),
			(next) => {
				x = next;
			},
		);
		viewerRightInset.set(300);
		expect(x).toBe(width - 630);
		viewerRightInset.set(300);
		expect(x).toBe(width - 630);
		viewerRightInset.set(0);
		expect(x).toBe(width - 330);
		stop();
		viewerRightInset.set(300);
		expect(x).toBe(width - 330);
		expect(get(viewerRightInset)).toBe(300);
	});
});
