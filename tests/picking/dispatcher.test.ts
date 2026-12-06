import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PickDispatcher } from "../../src/lib/picking/dispatcher";
import type { PickEngine } from "../../src/lib/picking/engine";
import type { PickEvent, PickHit } from "../../src/lib/picking/types";

const hitAt = (x: number): PickHit => ({
	path: x < 50 ? "/a" : "/b",
	level: 1,
	kind: "occurrence",
	cellId: 1,
	cellName: "C",
	rootCellId: 0,
	rootCellName: "TOP",
	worldBBox: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
});

function engine(): PickEngine {
	return {
		capability: "exact",
		rootCellNames: ["TOP"],
		screenToWorld: (x, y) => ({ x, y }),
		worldToScreen: (x, y) => ({ x, y }),
		pickAll: (x) => [[hitAt(x)]],
		pick: (x) => [hitAt(x)],
		occurrenceBBox: () => null,
		polygonRing: () => null,
		polygonInfo: () => null,
		flyTo: () => {},
	};
}

function pointer(type: string, init: Partial<PointerEventInit> & { pointerType?: string } = {}) {
	const ev = new MouseEvent(type, {
		bubbles: true,
		clientX: init.clientX ?? 10,
		clientY: init.clientY ?? 10,
		button: init.button ?? 0,
		buttons: init.buttons ?? 0,
		shiftKey: init.shiftKey,
		altKey: init.altKey,
	});
	Object.defineProperties(ev, {
		pointerId: { value: init.pointerId ?? 1 },
		pointerType: { value: init.pointerType ?? "mouse" },
		isPrimary: { value: init.isPrimary ?? true },
	});
	return ev;
}

describe("pick dispatcher", () => {
	let canvas: HTMLCanvasElement;
	let dispatcher: PickDispatcher;
	let suppressed = false;
	let clicks: PickEvent[];
	let hovers: PickEvent[];
	let rafCallbacks: FrameRequestCallback[];

	beforeEach(() => {
		canvas = document.createElement("canvas");
		document.body.appendChild(canvas);
		suppressed = false;
		clicks = [];
		hovers = [];
		rafCallbacks = [];
		vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
			rafCallbacks.push(cb);
			return rafCallbacks.length;
		});
		dispatcher = new PickDispatcher();
		dispatcher.attach({ canvas, getEngine: engine, isSuppressed: () => suppressed });
		dispatcher.subscribe((e) => clicks.push(e));
		dispatcher.subscribe((e) => hovers.push(e), { click: false, hover: true });
	});

	afterEach(() => {
		dispatcher.detach();
		canvas.remove();
		vi.unstubAllGlobals();
	});

	const flush = () => {
		const cbs = rafCallbacks.splice(0);
		for (const cb of cbs) cb(0);
	};

	it("click within slop publishes hits, candidates and modifiers", () => {
		canvas.dispatchEvent(pointer("pointerdown"));
		canvas.dispatchEvent(pointer("pointerup", { clientX: 12, shiftKey: true }));
		expect(clicks).toHaveLength(1);
		expect(clicks[0]?.hits[0]?.path).toBe("/a");
		expect(clicks[0]?.candidates).toHaveLength(1);
		expect(clicks[0]?.modifiers.shift).toBe(true);
		expect(hovers).toHaveLength(0);
	});

	it("a drag, middle button, Space pan or suppression is not a click", () => {
		canvas.dispatchEvent(pointer("pointerdown"));
		canvas.dispatchEvent(pointer("pointermove", { clientX: 30, buttons: 1 }));
		canvas.dispatchEvent(pointer("pointerup", { clientX: 30 }));
		canvas.dispatchEvent(pointer("pointerdown", { button: 1 }));
		canvas.dispatchEvent(pointer("pointerup", { button: 1 }));
		window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
		canvas.dispatchEvent(pointer("pointerdown"));
		canvas.dispatchEvent(pointer("pointerup"));
		window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" }));
		suppressed = true;
		canvas.dispatchEvent(pointer("pointerdown"));
		canvas.dispatchEvent(pointer("pointerup"));
		expect(clicks).toHaveLength(0);
	});

	it("touch tap works; a second finger cancels it", () => {
		canvas.dispatchEvent(pointer("pointerdown", { pointerType: "touch", pointerId: 5 }));
		canvas.dispatchEvent(pointer("pointerup", { pointerType: "touch", pointerId: 5, clientX: 17 }));
		expect(clicks).toHaveLength(1);
		expect(clicks[0]?.pointerType).toBe("touch");
		canvas.dispatchEvent(pointer("pointerdown", { pointerType: "touch", pointerId: 6 }));
		canvas.dispatchEvent(
			pointer("pointerdown", { pointerType: "touch", pointerId: 7, isPrimary: false }),
		);
		canvas.dispatchEvent(pointer("pointerup", { pointerType: "touch", pointerId: 7 }));
		canvas.dispatchEvent(pointer("pointerup", { pointerType: "touch", pointerId: 6 }));
		expect(clicks).toHaveLength(1);
	});

	it("hover is coalesced per frame and published only on change", () => {
		canvas.dispatchEvent(pointer("pointermove", { clientX: 10 }));
		canvas.dispatchEvent(pointer("pointermove", { clientX: 11 }));
		expect(rafCallbacks).toHaveLength(1);
		flush();
		expect(hovers.map((h) => h.hits[0]?.path)).toEqual(["/a"]);
		canvas.dispatchEvent(pointer("pointermove", { clientX: 12 }));
		flush();
		expect(hovers).toHaveLength(1);
		canvas.dispatchEvent(pointer("pointermove", { clientX: 80 }));
		flush();
		expect(hovers.map((h) => h.hits[0]?.path)).toEqual(["/a", "/b"]);
		canvas.dispatchEvent(pointer("pointerleave"));
		flush();
		expect(hovers.at(-1)?.hits).toEqual([]);
		// Touch moves never hover.
		canvas.dispatchEvent(pointer("pointermove", { pointerType: "touch" }));
		expect(rafCallbacks).toHaveLength(0);
	});

	it("unsubscribe and detach stop delivery", () => {
		const fn = vi.fn();
		const off = dispatcher.subscribe(fn);
		off();
		dispatcher.detach();
		canvas.dispatchEvent(pointer("pointerdown"));
		canvas.dispatchEvent(pointer("pointerup"));
		expect(fn).not.toHaveBeenCalled();
		expect(dispatcher.pickAt(1, 1)).toEqual({ hits: [], candidates: [] });
	});
});
