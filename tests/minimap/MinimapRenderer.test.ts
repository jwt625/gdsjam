import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MinimapSource } from "../../src/lib/overlays2d/MinimapSource";
import { MinimapRenderer } from "../../src/lib/renderer/MinimapRenderer";
import type { BoundingBox } from "../../src/types/gds";
import {
	callsOf,
	createRecordingContext,
	type RecordingContext,
} from "../overlays/recordingContext";

class FakeSource implements MinimapSource {
	draws: { world: BoundingBox; width: number; height: number }[] = [];
	drawInto(_ctx: CanvasRenderingContext2D, world: BoundingBox, width: number, height: number) {
		this.draws.push({ world, width, height });
		return { instances: 1, proxies: 0, ms: 0 };
	}
}

describe("MinimapRenderer (Canvas2D)", () => {
	let contexts: RecordingContext[];
	let canvas: HTMLCanvasElement;

	beforeEach(() => {
		contexts = [];
		vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
			const ctx = createRecordingContext();
			contexts.push(ctx);
			return ctx as unknown as CanvasRenderingContext2D;
		});
		vi.stubGlobal("devicePixelRatio", 1);
		canvas = document.createElement("canvas");
		document.body.appendChild(canvas);
		vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
			left: 0,
			top: 0,
			right: 220,
			bottom: 120,
			width: 220,
			height: 120,
			x: 0,
			y: 0,
			toJSON: () => ({}),
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		canvas.remove();
	});

	async function setup(bounds: BoundingBox = { minX: 0, minY: 0, maxX: 2000, maxY: 1000 }) {
		const renderer = new MinimapRenderer();
		await renderer.init(canvas);
		renderer.resize(220, 120);
		const source = new FakeSource();
		renderer.setSource(source, bounds);
		renderer.renderNow();
		return { renderer, source };
	}

	it("fits the layout with 10 px padding and caches the thumbnail", async () => {
		const { renderer, source } = await setup();
		expect(source.draws).toHaveLength(1);
		// scale = min(200/2000, 100/1000) = 0.1 -> canvas covers 2200 x 1200 DBU around the center.
		const world = source.draws[0]?.world as BoundingBox;
		expect(world.minX).toBeCloseTo(-100, 9);
		expect(world.maxX).toBeCloseTo(2100, 9);
		expect(world.minY).toBeCloseTo(-100, 9);
		expect(world.maxY).toBeCloseTo(1100, 9);

		renderer.updateViewportOutline({ minX: 500, minY: 250, maxX: 1500, maxY: 750 });
		renderer.updateParticipantViewports([]);
		renderer.renderNow();
		expect(source.draws).toHaveLength(1); // viewport changes only recomposite

		renderer.setLayerStyle(new Map([["1:0", false]]));
		renderer.renderNow();
		expect(source.draws).toHaveLength(2); // layer visibility redraws the thumbnail
		renderer.setLayerStyle(new Map([["1:0", false]]));
		renderer.renderNow();
		expect(source.draws).toHaveLength(2);

		renderer.resize(300, 120);
		expect(source.draws).toHaveLength(3); // size change redraws
		// One extra thumbnail render: the empty background before the source was set.
		expect(renderer.getStats().thumbnailRenders).toBe(4);
		renderer.destroy();
	});

	it("draws nothing while paused and catches up on resume", async () => {
		const { renderer, source } = await setup();
		const frames: FrameRequestCallback[] = [];
		vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => frames.push(cb));
		renderer.setPaused(true);
		renderer.setLayerStyle(new Map([["1:0", false]]));
		renderer.renderNow();
		expect(frames).toHaveLength(0);
		expect(source.draws).toHaveLength(1);
		renderer.setPaused(false);
		expect(frames).toHaveLength(1);
		frames[0]?.(0);
		expect(source.draws).toHaveLength(2);
		renderer.destroy();
	});

	it("draws the viewport outline at the mapped position", async () => {
		const { renderer } = await setup();
		renderer.updateViewportOutline({ minX: 500, minY: 250, maxX: 1500, maxY: 750 });
		renderer.renderNow();
		const main = contexts[0] as RecordingContext;
		const outline = callsOf(main, "strokeRect").at(-1);
		// x: 10 + 500 * 0.1 = 60 .. 160; y: 110 - 750 * 0.1 = 35 .. 85
		expect(outline?.args).toEqual([60, 35, 100, 50]);
		expect(outline?.lineWidth).toBe(3);
		renderer.destroy();
	});

	it("navigates to the clicked world point, or to a participant's exact view", async () => {
		const { renderer } = await setup();
		const navigate = vi.fn();
		renderer.setOnNavigate(navigate);

		canvas.dispatchEvent(new PointerEvent("pointerdown", { clientX: 110, clientY: 60 }));
		expect(navigate).toHaveBeenLastCalledWith(1000, 500);

		// Participant view: 800 x 400 px at scale 2 showing world x 100..500, y 100..300.
		renderer.updateParticipantViewports([
			{
				userId: "u1",
				displayName: "Ada",
				color: "#ff8800",
				isFollowed: true,
				viewport: { x: -200, y: 600, scale: 2, width: 800, height: 400, updatedAt: 0 },
			},
		]);
		renderer.renderNow();
		// World (300, 200) -> minimap (40, 90).
		canvas.dispatchEvent(new PointerEvent("pointerdown", { clientX: 40, clientY: 90 }));
		expect(navigate).toHaveBeenLastCalledWith(300, 200, 2);
		const labels = callsOf(contexts[0] as RecordingContext, "fillText");
		expect(labels.at(-1)?.args[0]).toBe("Ada");
		expect(labels.at(-1)?.font).toBe("bold 10px Arial, sans-serif");
		renderer.destroy();
	});
});
