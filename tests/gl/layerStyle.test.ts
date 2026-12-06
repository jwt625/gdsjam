import { afterEach, describe, expect, it } from "vitest";
import { colorToRGB, resolveLayerStyles, rgbToHex } from "../../src/lib/gl/layerStyle";
import { createMinimapSource } from "../../src/lib/gl/minimapSource";
import { prepareScene } from "../../src/lib/gl/prepareScene";
import { multiLayerScene } from "../../src/lib/gl/syntheticScenes";
import { WebGLRenderer } from "../../src/lib/gl/WebGLRenderer";
import {
	autoPatternFor,
	clearCustomPatterns,
	registerCustomPattern,
} from "../../src/lib/layers/patterns";

afterEach(() => clearCustomPatterns());

describe("layer style resolution", () => {
	it("parses colors as hex strings and numbers", () => {
		expect(colorToRGB("#ff8000")).toEqual([1, 128 / 255, 0]);
		expect(colorToRGB("#f80")).toEqual([1, 136 / 255, 0]);
		expect(colorToRGB(0x0080ff)).toEqual([0, 128 / 255, 1]);
		expect(colorToRGB("red")).toBeNull();
		expect(colorToRGB(undefined)).toBeNull();
		expect(rgbToHex([1, 128 / 255, 0])).toBe("#ff8000");
	});

	it("defaults to the layer color and auto patterns; explicit styles override", () => {
		const scene = prepareScene(multiLayerScene());
		const defaults = resolveLayerStyles(scene, new Map(), "pattern", 1);
		for (let l = 0; l < 8; l++) {
			expect(defaults.patterns[l]).toBe(autoPatternFor(l));
			expect(Array.from(defaults.fillRGB.subarray(3 * l, 3 * l + 3))).toEqual(
				Array.from(scene.layerRGB.subarray(3 * l, 3 * l + 3)),
			);
			expect(Array.from(defaults.frameRGB.subarray(3 * l, 3 * l + 3))).toEqual(
				Array.from(defaults.fillRGB.subarray(3 * l, 3 * l + 3)),
			);
			expect(defaults.frameWidthCss[l]).toBe(1);
		}
		registerCustomPattern("C3", ["*.", ".."]);
		const styles = new Map([
			["1:0", { fillColor: "#ff0000", frameColor: 0x00ff00, pattern: "C3", frameWidthPx: 2 }],
			["2:0", { pattern: "I1" }],
			["3:0", { pattern: "C99" }],
		]);
		const r = resolveLayerStyles(scene, styles, "pattern", 2);
		const id = (key: string) =>
			scene.source.layers.findIndex((l) => `${l.layer}:${l.datatype}` === key);
		expect(r.patterns[id("1:0")]).toBe("C3");
		expect(rgbToHex(r.fillRGB, 3 * id("1:0"))).toBe("#ff0000");
		expect(rgbToHex(r.frameRGB, 3 * id("1:0"))).toBe("#00ff00");
		expect(r.frameWidthCss[id("1:0")]).toBe(2);
		expect(r.patternFill[id("2:0")]).toBe(0);
		// An unknown pattern id falls back to the auto pattern.
		expect(r.patterns[id("3:0")]).toBe(autoPatternFor(2));
	});
});

describe("WebGLRenderer style API (no GL context)", () => {
	it("toggleFill cycles solid, pattern, outline; isFillMode keeps its legacy meaning", () => {
		const renderer = new WebGLRenderer({ enableInput: false });
		const seen: string[] = [];
		let notified = 0;
		renderer.subscribeStyle(() => notified++);
		for (let i = 0; i < 4; i++) {
			seen.push(`${renderer.getFillMode()}:${renderer.isFillMode()}`);
			renderer.toggleFill();
		}
		expect(seen).toEqual(["solid:true", "pattern:true", "outline:false", "solid:true"]);
		expect(notified).toBe(4);
		expect(() => renderer.setFillMode("dots" as never)).toThrow(/Unknown fill mode/);
	});

	it("setLayerStyles resolves per loaded layer and applies visibility", () => {
		const renderer = new WebGLRenderer({ enableInput: false });
		renderer.setRenderSource(multiLayerScene(), undefined, { fit: false });
		renderer.setLayerStyles({ "4:0": { pattern: "I12", fillColor: "#123456", visible: false } });
		const effective = renderer.getEffectiveLayerStyles();
		expect(effective.size).toBe(8);
		expect(effective.get("4:0")).toMatchObject({
			pattern: "I12",
			fillColor: "#123456",
			frameColor: "#123456",
			auto: false,
		});
		expect(effective.get("1:0")?.auto).toBe(true);
		expect(renderer.getLayerStyles().get("4:0")?.visible).toBe(false);
		// Hidden layer: no longer in the visibility mask used for drawing and picking.
		const mask = (renderer as unknown as { visibleMask: Uint32Array }).visibleMask;
		const layerId = renderer
			.getRenderSource()
			?.layers.findIndex((l) => l.layer === 4 && l.datatype === 0) as number;
		expect((mask[0] as number) & (1 << layerId)).toBe(0);
	});
});

describe("minimap source in pattern mode", () => {
	it("fills under the identity transform and strokes frames in the frame color", () => {
		const scene = prepareScene(multiLayerScene());
		const styles = resolveLayerStyles(
			scene,
			new Map([["1:0", { frameColor: "#00ff00" }]]),
			"pattern",
			1,
		);
		const log: string[] = [];
		let transform = "identity";
		const ctx = {
			globalAlpha: 1,
			fillStyle: "" as unknown,
			strokeStyle: "" as unknown,
			lineWidth: 1,
			save() {},
			restore() {},
			beginPath() {},
			moveTo() {},
			lineTo() {},
			closePath() {},
			createPattern: () => null,
			setTransform(a: number, b: number, c: number, d: number, e: number, f: number) {
				transform =
					a === 1 && b === 0 && c === 0 && d === 1 && e === 0 && f === 0 ? "identity" : "instance";
			},
			fill() {
				log.push(`fill ${transform}`);
			},
			stroke() {
				log.push(`stroke ${transform} ${String(ctx.strokeStyle)}`);
			},
		};
		const source = createMinimapSource(
			() => scene,
			() => scene.source.topCellIds,
			{ getStyle: () => styles },
		);
		source.drawInto(
			ctx as unknown as CanvasRenderingContext2D,
			{ minX: -10_000, minY: -40_000, maxX: 470_000, maxY: 230_000 },
			480,
			270,
		);
		expect(log.length).toBeGreaterThan(0);
		expect(log.every((line) => line.includes("identity"))).toBe(true);
		expect(log).toContain("stroke identity #00ff00");
		expect(log.filter((line) => line.startsWith("stroke")).length).toBeGreaterThanOrEqual(8);
	});
});
