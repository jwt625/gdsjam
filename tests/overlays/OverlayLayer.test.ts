import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OverlayLayer } from "../../src/lib/overlays2d/OverlayLayer";
import { callsOf, createRecordingContext, type RecordingContext } from "./recordingContext";

describe("OverlayLayer", () => {
	let contexts: RecordingContext[];
	let host: HTMLDivElement;
	let layoutCanvas: HTMLCanvasElement;

	beforeEach(() => {
		contexts = [];
		vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
			const ctx = createRecordingContext();
			contexts.push(ctx);
			return ctx as unknown as CanvasRenderingContext2D;
		});
		host = document.createElement("div");
		layoutCanvas = document.createElement("canvas");
		host.appendChild(layoutCanvas);
		document.body.appendChild(host);
	});

	afterEach(() => {
		vi.restoreAllMocks();
		host.remove();
	});

	it("mounts an underlay before and an overlay after the layout canvas", () => {
		const layer = new OverlayLayer(layoutCanvas);
		expect([...host.children]).toEqual([layer.underlayCanvas, layoutCanvas, layer.overlayCanvas]);
		expect(layer.overlayCanvas.style.pointerEvents).toBe("none");
		expect(layer.underlayCanvas.style.pointerEvents).toBe("none");
		expect(layoutCanvas.style.position).toBe("relative");
		layer.destroy();
		expect([...host.children]).toEqual([layoutCanvas]);
	});

	it("derives grid, scale bar, coordinates and FPS from the viewport only", () => {
		const layer = new OverlayLayer(layoutCanvas, { fpsUpdateIntervalMs: 500 });
		layer.resize(1000, 500);
		layer.setUnits({ database: 1e-9, user: 1e-6 });
		layer.setViewport({ x: 0, y: 500, scale: 0.025 }); // 40,000 DBU = 40 µm wide
		layer.setCursor(500, 250);
		layer.tick(performance.now() + 1000);
		layer.renderNow();
		const snapshot = layer.getSnapshot();
		expect(snapshot.gridSpacingDBU).toBe(1000);
		expect(snapshot.scaleBarLabel).toBe("10 µm");
		expect(snapshot.scaleBarWidthPx).toBeCloseTo(250, 9);
		expect(snapshot.coordinatesText).toBe("X: 20.000 µm, Y: 10.000 µm");
		const bounds = layer.getViewportBounds();
		expect(bounds.minX).toBeCloseTo(0, 9);
		expect(bounds.minY).toBeCloseTo(0, 9);
		expect(bounds.maxX).toBeCloseTo(40_000, 9);
		expect(bounds.maxY).toBeCloseTo(20_000, 9);
		expect(layer.overlayCanvas.dataset.scaleBar).toBe("10 µm");
		expect(layer.overlayCanvas.dataset.gridSpacingDbu).toBe("1000");
		expect(layer.getCurrentFPS()).toBeGreaterThan(0);
		layer.destroy();
	});

	it("redraws the grid underlay only for viewport, size or grid changes", () => {
		const layer = new OverlayLayer(layoutCanvas);
		layer.resize(200, 100);
		layer.renderNow();
		const [underlay, overlay] = contexts;
		if (!underlay || !overlay) throw new Error("contexts missing");
		const underlayFills = () => callsOf(underlay, "fillRect").length;
		const before = underlayFills();

		layer.setCursor(10, 10);
		layer.tick(performance.now() + 1000);
		layer.renderNow();
		expect(underlayFills()).toBe(before);
		expect(callsOf(overlay, "clearRect").length).toBeGreaterThan(1);

		layer.toggleGrid();
		layer.renderNow();
		expect(layer.isGridVisible()).toBe(false);
		expect(underlayFills()).toBe(before + 1);
		expect(layer.getSnapshot().gridSpacingDBU).toBeNull();
		layer.destroy();
	});

	it("scales the backing store by the device pixel ratio", () => {
		vi.stubGlobal("devicePixelRatio", 2);
		const layer = new OverlayLayer(layoutCanvas);
		layer.resize(300, 150);
		expect(layer.overlayCanvas.width).toBe(600);
		expect(layer.underlayCanvas.height).toBe(300);
		layer.renderNow();
		const overlay = contexts[1];
		expect(overlay && callsOf(overlay, "setTransform")[0]?.args).toEqual([2, 0, 0, 2, 0, 0]);
		layer.destroy();
		vi.unstubAllGlobals();
	});
});
