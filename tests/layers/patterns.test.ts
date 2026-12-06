import { afterEach, describe, expect, it } from "vitest";
import {
	AUTO_PATTERN_CYCLE,
	autoPatternFor,
	autoPatternsForKeys,
	clearCustomPatterns,
	getPattern,
	listBuiltins,
	listPatterns,
	parsePatternRows,
	patternDensity,
	patternRegistryVersion,
	registerCustomPattern,
	renderPatternPreview,
	subscribePatterns,
} from "../../src/lib/layers/patterns";

function must(id: string) {
	const pattern = getPattern(id);
	if (!pattern) throw new Error(`missing pattern ${id}`);
	return pattern;
}

/** Pattern family from its plain-words name (for neighbour distinctness). */
function family(id: string): string {
	const name = getPattern(id)?.name ?? "";
	if (name.includes("left-hatched")) return "left";
	if (name.includes("right-hatched")) return "right";
	if (name.includes("cross")) return "cross";
	if (name.includes("dotted")) return "dots";
	if (name.startsWith("grid")) return "grid";
	if (name.includes("22.5 degree down")) return "22-down";
	if (name.includes("22.5 degree up")) return "22-up";
	if (name.includes("67.5 degree down")) return "67-down";
	if (name.includes("67.5 degree up")) return "67-up";
	if (name.startsWith("vertical")) return "vertical";
	if (name.startsWith("horizontal")) return "horizontal";
	if (name.includes("bubbles")) return "bubbles";
	return name;
}

afterEach(() => clearCustomPatterns());

describe("built-in patterns (KLayout I0..I46)", () => {
	it("has 47 built-ins with KLayout ids, names and sizes", () => {
		const builtins = listBuiltins();
		expect(builtins).toHaveLength(47);
		builtins.forEach((p, i) => {
			expect(p.id).toBe(`I${i}`);
			expect(p.builtin).toBe(true);
			expect(p.width).toBeGreaterThanOrEqual(1);
			expect(p.width).toBeLessThanOrEqual(32);
			expect(p.height).toBeGreaterThanOrEqual(1);
			expect(p.height).toBeLessThanOrEqual(32);
			expect(p.bits).toHaveLength(p.width * p.height);
		});
		expect(getPattern("I0")?.name).toBe("solid");
		expect(getPattern("I1")?.name).toBe("hollow");
		expect(getPattern("I4")?.name).toBe("left-hatched");
		expect(getPattern("I8")?.name).toBe("right-hatched");
		expect(getPattern("I46")?.name).toBe("grid sparse, thick");
		expect(getPattern("I47")).toBeUndefined();
	});

	it("solid is all set, hollow all clear; names resolve as aliases", () => {
		expect(patternDensity(must("I0"))).toBe(1);
		expect(patternDensity(must("I1"))).toBe(0);
		expect(getPattern("left-hatched")?.id).toBe("I4");
	});

	it("left-hatched runs top-left to bottom-right, right-hatched the other way (rows top to bottom)", () => {
		const left = must("I4");
		const right = must("I8");
		// Row y has its set bit at x = y (left) and x = (w - y) mod w (right).
		for (let y = 0; y < 4; y++) {
			expect(left.bits[y * 4 + y]).toBe(1);
			expect(right.bits[y * 4 + ((4 - y) % 4)]).toBe(1);
		}
	});

	it("every built-in is distinct", () => {
		const keys = listBuiltins().map((p) => `${p.width}x${p.height}:${p.bits.join("")}`);
		// I40 and I41 are both horizontal sparse lines but differ in thickness.
		expect(new Set(keys).size).toBe(keys.length);
	});
});

describe("custom patterns", () => {
	it("parses star/dot rows and bit-string rows, trimming blanks", () => {
		const a = registerCustomPattern("C0", [" *... ", ".*..", "..*."]);
		expect(a).toMatchObject({ id: "C0", width: 4, height: 3, builtin: false });
		expect(Array.from(a.bits)).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
		const b = registerCustomPattern("C1", "101\n010\n");
		expect(Array.from(b.bits)).toEqual([1, 0, 1, 0, 1, 0]);
		expect(getPattern("C1")?.height).toBe(2);
		expect(listPatterns().map((p) => p.id)).toContain("C1");
	});

	it("accepts 32 x 32 and rejects larger, ragged, empty or invalid rows", () => {
		const row = "*.".repeat(16);
		expect(registerCustomPattern("C2", Array(32).fill(row)).width).toBe(32);
		expect(() => parsePatternRows(Array(33).fill(row))).toThrow(/rows/);
		expect(() => parsePatternRows([`${row}*`])).toThrow(/columns/);
		expect(() => parsePatternRows(["**", "*"])).toThrow(/differ/);
		expect(() => parsePatternRows([])).toThrow(/no rows/);
		expect(() => parsePatternRows(["*x*"])).toThrow(/Invalid/);
	});

	it("cannot replace a built-in; re-registering a custom id replaces it and notifies", () => {
		expect(() => registerCustomPattern("I3", ["*"])).toThrow(/built-in/);
		let calls = 0;
		const unsubscribe = subscribePatterns(() => calls++);
		const before = patternRegistryVersion();
		registerCustomPattern("C0", ["*."]);
		registerCustomPattern("C0", ["**", ".."]);
		unsubscribe();
		expect(calls).toBe(2);
		expect(patternRegistryVersion()).toBe(before + 2);
		expect(getPattern("C0")?.height).toBe(2);
		expect(listPatterns().filter((p) => p.id === "C0")).toHaveLength(1);
	});
});

describe("auto patterns", () => {
	it("is deterministic, cycles, and only uses registered non-solid, non-hollow patterns", () => {
		const n = AUTO_PATTERN_CYCLE.length;
		for (let i = 0; i < 3 * n; i++) {
			const id = autoPatternFor(i);
			expect(id).toBe(autoPatternFor(i + n));
			expect(getPattern(id)).toBeDefined();
			expect(id).not.toBe("I0");
			expect(id).not.toBe("I1");
		}
		expect(autoPatternFor(-1)).toBe(autoPatternFor(n - 1));
		expect(new Set(AUTO_PATTERN_CYCLE).size).toBe(n);
	});

	it("gives adjacent layers a different direction or kind (including the wrap-around)", () => {
		const n = AUTO_PATTERN_CYCLE.length;
		for (let i = 0; i < n; i++) {
			const a = autoPatternFor(i);
			const b = autoPatternFor(i + 1);
			expect(family(b)).not.toBe(family(a));
			// Two apart: still a different pattern.
			expect(autoPatternFor(i + 2)).not.toBe(a);
		}
		// The first rounds mix left and right hatches of two densities, then dots and cross-hatch.
		const first = AUTO_PATTERN_CYCLE.slice(0, 6).map(family);
		expect(first).toEqual(expect.arrayContaining(["left", "right", "dots", "cross"]));
		const leftDensities = AUTO_PATTERN_CYCLE.filter((id) => family(id) === "left").map((id) =>
			patternDensity(must(id)),
		);
		expect(new Set(leftDensities).size).toBeGreaterThan(1);
	});

	it("ranks layer keys numerically by layer, then datatype", () => {
		const map = autoPatternsForKeys(["10:0", "2:0", "2:5", "1:0", "2:0"]);
		expect([...map.keys()]).toEqual(["1:0", "2:0", "2:5", "10:0"]);
		expect(map.get("1:0")).toBe(autoPatternFor(0));
		expect(map.get("10:0")).toBe(autoPatternFor(3));
	});
});

describe("renderPatternPreview", () => {
	it("fills the background, then one set bit per unit in the color, then a frame", () => {
		const calls: string[] = [];
		const ctx = {
			fillStyle: "",
			strokeStyle: "",
			lineWidth: 1,
			save: () => calls.push("save"),
			restore: () => calls.push("restore"),
			fillRect: (x: number, y: number, w: number, h: number) =>
				calls.push(`fill ${String(ctx.fillStyle)} ${x},${y},${w},${h}`),
			strokeRect: () => calls.push(`stroke ${String(ctx.strokeStyle)}`),
		};
		renderPatternPreview(ctx as unknown as CanvasRenderingContext2D, "I4", 8, {
			color: "#ff0000",
			background: "#000000",
			frameColor: "#00ff00",
		});
		expect(calls[1]).toBe("fill #000000 0,0,8,8");
		const bits = calls.filter((c) => c.startsWith("fill #ff0000"));
		// I4 has one set bit per 4 pixels in each row: 8 x 8 / 4 = 16.
		expect(bits).toHaveLength(16);
		expect(bits).toContain("fill #ff0000 0,0,1,1");
		expect(bits).toContain("fill #ff0000 1,1,1,1");
		expect(calls).toContain("stroke #00ff00");
	});
});
