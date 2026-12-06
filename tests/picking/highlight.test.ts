import { describe, expect, it, vi } from "vitest";
import { HighlightCompositor } from "../../src/lib/picking/highlight";

describe("highlight compositor", () => {
	it("merges owners in order and pushes one setHighlight", () => {
		const c = new HighlightCompositor();
		const target = { setHighlight: vi.fn(), setSpotlight: vi.fn() };
		c.attach(target);
		c.set("selection", [{ paths: ["/a"], color: "#4a9eff" }], { spotlight: true });
		c.set("lvs", [{ paths: ["/b"], color: "#f59e0b", rootCellName: "TOP" }]);
		c.set("hover", [{ paths: ["/c"], color: "#ffffff" }]);
		const last = target.setHighlight.mock.calls.at(-1)?.[0];
		expect(last.map((s: { paths: string[] }) => s.paths[0])).toEqual(["/c", "/b", "/a"]);
		expect(last[1].rootCellName).toBe("TOP");
		expect(target.setSpotlight).toHaveBeenLastCalledWith(true);
		c.set("selection", null);
		expect(target.setSpotlight).toHaveBeenLastCalledWith(false);
		expect(c.merged().map((s) => s.paths[0])).toEqual(["/c", "/b"]);
	});

	it("detaching clears the old target and notifies listeners", () => {
		const c = new HighlightCompositor();
		const target = { setHighlight: vi.fn(), setSpotlight: vi.fn() };
		const listener = vi.fn();
		c.subscribe(listener);
		c.attach(target);
		c.set("selection", [{ paths: ["/a"], color: "#fff" }]);
		c.attach(null);
		expect(target.setHighlight).toHaveBeenLastCalledWith([]);
		expect(listener).toHaveBeenCalled();
		expect(c.merged()).toHaveLength(1);
	});
});
