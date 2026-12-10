/**
 * `gdsjam:rendered` timing (DevLog-008-23): once per layout, after it was rendering and is idle,
 * two frames later; not for a layout replaced in the meantime.
 */
import { writable } from "svelte/store";
import { describe, expect, it, vi } from "vitest";
import { onFirstRender, type RenderStateLike } from "../../src/lib/embed/renderedSignal";

function setup() {
	const store = writable<RenderStateLike>({
		document: null,
		fileName: null,
		isLoading: false,
		isRendering: false,
	});
	const frames: (() => void)[] = [];
	const flushFrames = () => {
		while (frames.length) frames.shift()?.();
	};
	const onRendered = vi.fn();
	const off = onFirstRender(store, onRendered, (cb) => frames.push(cb));
	return { store, frames, flushFrames, onRendered, off };
}

describe("onFirstRender", () => {
	it("fires once per layout after its render finished and two frames passed", () => {
		const { store, frames, flushFrames, onRendered, off } = setup();
		const a = {};
		store.set({ document: a, fileName: "a.gds", isLoading: true, isRendering: false });
		store.set({ document: a, fileName: "a.gds", isLoading: false, isRendering: false });
		expect(frames).toHaveLength(0); // parsed, not rendered yet
		store.set({ document: a, fileName: "a.gds", isLoading: false, isRendering: true });
		store.set({ document: a, fileName: "a.gds", isLoading: false, isRendering: false });
		expect(frames).toHaveLength(1);
		frames.shift()?.();
		expect(onRendered).not.toHaveBeenCalled();
		flushFrames();
		expect(onRendered).toHaveBeenCalledWith("a.gds");
		// a re-render of the same layout (top cell change) does not fire again
		store.set({ document: a, fileName: "a.gds", isLoading: false, isRendering: true });
		store.set({ document: a, fileName: "a.gds", isLoading: false, isRendering: false });
		flushFrames();
		expect(onRendered).toHaveBeenCalledTimes(1);
		// the next layout fires again
		const b = {};
		store.set({ document: b, fileName: "b.gds", isLoading: false, isRendering: true });
		store.set({ document: b, fileName: "b.gds", isLoading: false, isRendering: false });
		flushFrames();
		expect(onRendered).toHaveBeenLastCalledWith("b.gds");
		expect(onRendered).toHaveBeenCalledTimes(2);
		off();
	});

	it("skips a layout replaced before its frames passed", () => {
		const { store, flushFrames, onRendered, off } = setup();
		const a = {};
		store.set({ document: a, fileName: "a.gds", isLoading: false, isRendering: true });
		store.set({ document: a, fileName: "a.gds", isLoading: false, isRendering: false });
		store.set({ document: {}, fileName: "b.gds", isLoading: true, isRendering: false });
		flushFrames();
		expect(onRendered).not.toHaveBeenCalled();
		off();
	});
});
