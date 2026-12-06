import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readGDSGeometry } from "../../src/lib/geometry/binaryReader";
import {
	C3LayoutProbe,
	createRendererProbe,
	describeCapabilities,
	GeometryLayoutProbe,
	isC3Renderer,
	type ProbeHost,
	padBox,
	pickByBBox,
	type WorldBox,
	withAlpha,
	worldBoxToScreen,
} from "../../src/lib/lvs/rendererProbe";
import type { LayoutPickHit } from "../../src/lib/lvs/types";
import { GDSWriter } from "../geometry/gdsWriter";

function synthetic() {
	const gds = new GDSWriter().beginLibrary();
	gds.beginCell("LEAF").rect(1, 0, 0, 0, 10, 10).endCell();
	gds.beginCell("BIG").rect(1, 0, 0, 0, 400, 300).endCell();
	gds
		.beginCell("MID")
		.sref("LEAF", 0, 0, { name: "mmi" })
		.aref("LEAF", 4, 2, [0, 100], [80, 100], [0, 140], { name: "dots" })
		.endCell();
	gds
		.beginCell("TOP")
		.sref("MID", 1000, 0, { name: "tx1" })
		.sref("BIG", 900, -50, { name: "route" })
		.endCell();
	const geometry = readGDSGeometry(gds.endLibrary().bytes());
	return { geometry, top: geometry.idByName.get("TOP") as number };
}

beforeAll(() => {
	if (typeof globalThis.requestAnimationFrame !== "function") {
		vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) =>
			setTimeout(() => cb(performance.now()), 0),
		);
		vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
	}
	// jsdom has no 2D canvas; the overlay only needs a context-less canvas in these tests
	vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

function pointer(type: string, x: number, y: number, extra: Record<string, unknown> = {}): Event {
	const ev = new MouseEvent(type, { clientX: x, clientY: y, button: 0, bubbles: true });
	for (const [k, v] of Object.entries({
		pointerId: 1,
		isPrimary: true,
		pointerType: "mouse",
		...extra,
	}))
		Object.defineProperty(ev, k, { value: v });
	return ev;
}

function makeHost(renderer: ProbeHost["renderer"], extra: Partial<ProbeHost> = {}): ProbeHost {
	const container = document.createElement("div");
	const canvas = document.createElement("canvas");
	container.appendChild(canvas);
	document.body.appendChild(container);
	return {
		renderer,
		canvas,
		overlayParent: container,
		geometry: null,
		topCellName: null,
		...extra,
	};
}

afterEach(() => {
	document.body.replaceChildren();
});

describe("geometry pick by bounding-box containment", () => {
	const { geometry, top } = synthetic();
	it("returns the smallest containing occurrence", () => {
		// inside /tx1/mmi (1000..1010, 0..10); /route (900..1300, -50..250) also contains it
		expect(pickByBBox(geometry, top, 1005, 5)).toEqual({ path: "/tx1/mmi", level: 2 });
	});
	it("addresses AREF elements", () => {
		// element [1,1] of dots: origin (0,100) + col 20 + row 20 -> (1020..1030, 120..130)
		expect(pickByBBox(geometry, top, 1025, 125)).toEqual({ path: "/tx1/dots[1,1]", level: 2 });
	});
	it("falls back to the larger container when only it contains the point", () => {
		expect(pickByBBox(geometry, top, 1200, 200)).toEqual({ path: "/route", level: 1 });
	});
	it("returns null outside the layout", () => {
		expect(pickByBBox(geometry, top, -5000, -5000)).toBeNull();
	});
	it("honors the tolerance", () => {
		// just right of mmi: the enclosing /tx1 (1000..1070) is the smallest container
		expect(pickByBBox(geometry, top, 1011, 5)?.path).toBe("/tx1");
		expect(pickByBBox(geometry, top, 1011, 5, 2)?.path).toBe("/tx1/mmi");
	});
});

describe("GeometryLayoutProbe (renderers without pick/highlight)", () => {
	const { geometry } = synthetic();
	const view = { x: 0, y: 500, scale: 0.5 };
	const renderer = { getViewportState: () => view, setPublicViewportBounds: vi.fn() };

	it("is capability-flagged as box highlight", () => {
		const p = createRendererProbe(makeHost(renderer, { geometry, topCellName: "TOP" }));
		expect(p).toBeInstanceOf(GeometryLayoutProbe);
		expect(p.capabilities).toEqual({ highlight: "box", pick: "box" });
		expect(describeCapabilities(p.capabilities).label).toBe("box highlight");
		p.destroy();
	});
	it("reports no layout link without geometry or with an unknown top cell", () => {
		const a = createRendererProbe(makeHost(renderer));
		expect(a.capabilities).toEqual({ highlight: "none", pick: "none" });
		const b = createRendererProbe(makeHost(renderer, { geometry, topCellName: "NOPE" }));
		expect(b.capabilities.highlight).toBe("none");
		expect(b.pathExists("/tx1")).toBe(false);
		a.destroy();
		b.destroy();
	});
	it("resolves paths, maps boxes to client rects and flies to the padded union", () => {
		renderer.setPublicViewportBounds.mockClear();
		const p = createRendererProbe(makeHost(renderer, { geometry, topCellName: "TOP" }));
		expect(p.pathExists("/tx1/dots[3,1]")).toBe(true);
		expect(p.pathExists("/tx1/dots[4,0]")).toBe(false);
		expect(p.pathExists("/nope")).toBe(false);
		expect(p.getClientRect("/tx1/mmi")).toEqual({ x: 500, y: 495, width: 5, height: 5 });
		p.flyTo(["/tx1/mmi", "/tx1/dots@1"]);
		const b = renderer.setPublicViewportBounds.mock.calls[0]?.[0] as WorldBox;
		// union 1000..1070 x 0..130, padded 15% per side
		expect(b.minX).toBeCloseTo(989.5);
		expect(b.maxX).toBeCloseTo(1080.5);
		expect(b.minY).toBeCloseTo(-19.5);
		expect(b.maxY).toBeCloseTo(149.5);
		p.destroy();
	});
	it("emits a pick on click and none after a drag or while suppressed", () => {
		let suppressed = false;
		const host = makeHost(renderer, {
			geometry,
			topCellName: "TOP",
			isPickSuppressed: () => suppressed,
		});
		const p = createRendererProbe(host);
		const hits: (LayoutPickHit | null)[] = [];
		const off = p.onPick((h) => hits.push(h));
		// world (1005, 5) -> screen (502.5, 497.5)
		host.canvas.dispatchEvent(pointer("pointerdown", 502.5, 497.5));
		host.canvas.dispatchEvent(pointer("pointerup", 503, 498));
		expect(hits).toEqual([{ path: "/tx1/mmi", level: 2 }]);
		host.canvas.dispatchEvent(pointer("pointerdown", 502.5, 497.5));
		host.canvas.dispatchEvent(pointer("pointerup", 540, 497.5));
		expect(hits).toHaveLength(1);
		suppressed = true;
		host.canvas.dispatchEvent(pointer("pointerdown", 502.5, 497.5));
		host.canvas.dispatchEvent(pointer("pointerup", 502.5, 497.5));
		expect(hits).toHaveLength(1);
		suppressed = false;
		host.canvas.dispatchEvent(pointer("pointerdown", 0, 0));
		host.canvas.dispatchEvent(pointer("pointerup", 0, 0));
		expect(hits).toEqual([{ path: "/tx1/mmi", level: 2 }, null]);
		off();
		p.destroy();
	});
	it("answers what a click at a client position would pick", () => {
		const host = makeHost(renderer, { geometry, topCellName: "TOP" });
		host.canvas.getBoundingClientRect = () =>
			({ left: 10, top: 20, width: 1000, height: 1000, x: 10, y: 20 }) as DOMRect;
		const p = createRendererProbe(host);
		expect(p.pickClient(512.5, 517.5)).toEqual({ path: "/tx1/mmi", level: 2 });
		expect(p.pickClient(5, 517.5)).toBeNull();
		p.destroy();
	});

	it("keeps highlight sets and removes its overlay on destroy", () => {
		const host = makeHost(renderer, { geometry, topCellName: "TOP" });
		const p = createRendererProbe(host);
		expect(host.overlayParent.querySelector("[data-testid='lvs-probe-overlay']")).not.toBeNull();
		// the overlay sits directly above the layout canvas
		expect(host.canvas.nextElementSibling?.getAttribute("data-testid")).toBe("lvs-probe-overlay");
		p.highlight([{ paths: ["/tx1"], color: "#ffd740", style: "both" }]);
		expect(p.activeHighlight).toHaveLength(1);
		p.destroy();
		expect(host.overlayParent.querySelector("[data-testid='lvs-probe-overlay']")).toBeNull();
	});
});

describe("C3LayoutProbe (renderers with pick and highlight)", () => {
	function c3() {
		return {
			getViewportState: () => ({ x: 10, y: 20, scale: 2 }),
			pick: vi.fn((): LayoutPickHit[] => [
				{ path: "/tx1/mmi", level: 2 },
				{ path: "/tx1", level: 1 },
			]),
			setHighlight: vi.fn(() => ({ unresolved: [] })),
			getOccurrenceBBox: vi.fn((p: string): WorldBox | null =>
				p === "/a"
					? { minX: 0, minY: 0, maxX: 10, maxY: 10 }
					: p === "/b"
						? { minX: 20, minY: 0, maxX: 30, maxY: 5 }
						: null,
			),
			flyTo: vi.fn(),
			setSpotlight: vi.fn(),
		};
	}
	it("is detected and flagged exact", () => {
		const r = c3();
		expect(isC3Renderer(r)).toBe(true);
		expect(isC3Renderer({ getViewportState: () => ({ x: 0, y: 0, scale: 1 }) })).toBe(false);
		const p = createRendererProbe(makeHost(r));
		expect(p).toBeInstanceOf(C3LayoutProbe);
		expect(p.capabilities).toEqual({ highlight: "exact", pick: "exact" });
		p.destroy();
	});
	it("maps highlight styles and spotlight to the renderer", () => {
		const r = c3();
		const p = createRendererProbe(makeHost(r));
		p.highlight([
			{ paths: ["/a"], color: "#ff0000", style: "both" },
			{ paths: ["/b"], color: "#00ff00", style: "outline" },
			{ paths: ["/c"], color: "#0000ff", style: "fill" },
		]);
		expect(r.setHighlight).toHaveBeenLastCalledWith([
			{ paths: ["/a"], style: { color: "#ff0000", fillAlpha: 0.45, outlineWidthPx: 2 } },
			{ paths: ["/b"], style: { color: "#00ff00", fillAlpha: 0, outlineWidthPx: 2 } },
			{ paths: ["/c"], style: { color: "#0000ff", fillAlpha: 0.45, outlineWidthPx: 0 } },
		]);
		p.setSpotlight(true);
		expect(r.setSpotlight).toHaveBeenLastCalledWith(true);
		p.clear();
		expect(r.setHighlight).toHaveBeenLastCalledWith([]);
		// spotlight without a highlight dims nothing
		expect(r.setSpotlight).toHaveBeenLastCalledWith(false);
		p.destroy();
	});
	it("flies to the union bbox and checks paths through getOccurrenceBBox", () => {
		const r = c3();
		const p = createRendererProbe(makeHost(r));
		p.flyTo(["/a", "/b", "/missing"]);
		expect(r.flyTo).toHaveBeenCalledWith(
			{ minX: 0, minY: 0, maxX: 30, maxY: 10 },
			{ animate: true, durationMs: 300, padding: 0.15 },
		);
		p.flyTo(["/missing"]);
		expect(r.flyTo).toHaveBeenCalledTimes(1);
		expect(p.pathExists("/a")).toBe(true);
		expect(p.pathExists("/missing")).toBe(false);
		// screen: x = 10 + 2 wx, y = 20 - 2 wy
		expect(p.getClientRect("/a")).toEqual({ x: 10, y: 0, width: 20, height: 20 });
		p.destroy();
	});
	it("picks the leaf hit on click", () => {
		const r = c3();
		const host = makeHost(r);
		const p = createRendererProbe(host);
		const hits: (LayoutPickHit | null)[] = [];
		p.onPick((h) => hits.push(h));
		host.canvas.dispatchEvent(pointer("pointerdown", 40, 40));
		host.canvas.dispatchEvent(pointer("pointerup", 40, 40));
		expect(r.pick).toHaveBeenCalledWith(40, 40, { tolerancePx: 3 });
		expect(hits).toEqual([{ path: "/tx1/mmi", level: 2 }]);
		// non-primary buttons never pick
		host.canvas.dispatchEvent(pointer("pointerdown", 40, 40, { button: 1 }));
		host.canvas.dispatchEvent(pointer("pointerup", 40, 40));
		expect(hits).toHaveLength(1);
		p.destroy();
		expect(r.setHighlight).toHaveBeenLastCalledWith([]);
	});
});

describe("helpers", () => {
	it("converts colors with alpha", () => {
		expect(withAlpha("#ff8000", 0.5)).toBe("rgba(255,128,0,0.5)");
		expect(withAlpha("#f80", 1)).toBe("rgba(255,136,0,1)");
		expect(withAlpha("red", 0.5)).toBe("red");
	});
	it("pads boxes and maps them to screen space (Y up)", () => {
		expect(padBox({ minX: 0, minY: 0, maxX: 10, maxY: 20 }, 0.5)).toEqual({
			minX: -5,
			minY: -10,
			maxX: 15,
			maxY: 30,
		});
		expect(
			worldBoxToScreen({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, { x: 5, y: 100, scale: 2 }),
		).toEqual({
			x: 5,
			y: 80,
			width: 20,
			height: 20,
		});
	});
});
