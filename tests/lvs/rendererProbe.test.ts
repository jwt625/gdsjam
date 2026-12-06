import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
	C3LayoutProbe,
	createRendererProbe,
	describeCapabilities,
	isC3Renderer,
	type ProbeHost,
	padBox,
	type WorldBox,
	withAlpha,
	worldBoxToScreen,
} from "../../src/lib/lvs/rendererProbe";
import type { LayoutPickHit } from "../../src/lib/lvs/types";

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
		topCellName: null,
		...extra,
	};
}

afterEach(() => {
	document.body.replaceChildren();
});

function probeFor(host: ProbeHost): C3LayoutProbe {
	const p = createRendererProbe(host);
	if (!p) throw new Error("expected a C3 probe");
	return p;
}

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
		const p = probeFor(makeHost(r));
		expect(p).toBeInstanceOf(C3LayoutProbe);
		expect(p.capabilities).toEqual({ highlight: "exact", pick: "exact" });
		expect(describeCapabilities(p.capabilities).label).toBe("exact highlight");
		p.destroy();
	});
	it("is not created for a renderer without the C3 API", () => {
		const viewOnly = { getViewportState: () => ({ x: 0, y: 0, scale: 1 }) };
		expect(createRendererProbe(makeHost(viewOnly as unknown as ProbeHost["renderer"]))).toBeNull();
		expect(describeCapabilities({ highlight: "none", pick: "none" }).label).toBe("no layout link");
	});
	it("emits a pick on click and none after a drag or while suppressed", () => {
		let suppressed = false;
		const r = c3();
		const host = makeHost(r, { isPickSuppressed: () => suppressed });
		const p = probeFor(host);
		const hits: (LayoutPickHit | null)[] = [];
		const off = p.onPick((h) => hits.push(h));
		host.canvas.dispatchEvent(pointer("pointerdown", 40, 40));
		host.canvas.dispatchEvent(pointer("pointerup", 41, 41));
		expect(hits).toEqual([{ path: "/tx1/mmi", level: 2 }]);
		host.canvas.dispatchEvent(pointer("pointerdown", 40, 40));
		host.canvas.dispatchEvent(pointer("pointerup", 80, 40));
		expect(hits).toHaveLength(1);
		suppressed = true;
		host.canvas.dispatchEvent(pointer("pointerdown", 40, 40));
		host.canvas.dispatchEvent(pointer("pointerup", 40, 40));
		expect(hits).toHaveLength(1);
		suppressed = false;
		r.pick.mockReturnValueOnce([]);
		host.canvas.dispatchEvent(pointer("pointerdown", 0, 0));
		host.canvas.dispatchEvent(pointer("pointerup", 0, 0));
		expect(hits).toEqual([{ path: "/tx1/mmi", level: 2 }, null]);
		off();
		p.destroy();
	});
	it("answers what a click at a client position would pick", () => {
		const r = c3();
		const host = makeHost(r);
		host.canvas.getBoundingClientRect = () =>
			({ left: 10, top: 20, width: 1000, height: 1000, x: 10, y: 20 }) as DOMRect;
		const p = probeFor(host);
		expect(p.pickClient(512.5, 517.5)).toEqual({ path: "/tx1/mmi", level: 2 });
		expect(r.pick).toHaveBeenLastCalledWith(502.5, 497.5, { tolerancePx: 3 });
		expect(p.pickClient(5, 517.5)).toBeNull();
		p.destroy();
	});
	it("keeps highlight sets and removes its overlay on destroy", () => {
		const host = makeHost(c3());
		const p = probeFor(host);
		expect(host.overlayParent.querySelector("[data-testid='lvs-probe-overlay']")).not.toBeNull();
		// the overlay sits directly above the layout canvas
		expect(host.canvas.nextElementSibling?.getAttribute("data-testid")).toBe("lvs-probe-overlay");
		p.highlight([{ paths: ["/a"], color: "#ffd740", style: "both" }]);
		expect(p.activeHighlight).toHaveLength(1);
		p.destroy();
		expect(host.overlayParent.querySelector("[data-testid='lvs-probe-overlay']")).toBeNull();
	});
	it("maps highlight styles and spotlight to the renderer", () => {
		const r = c3();
		const p = probeFor(makeHost(r));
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
		const p = probeFor(makeHost(r));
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
		const p = probeFor(host);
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
