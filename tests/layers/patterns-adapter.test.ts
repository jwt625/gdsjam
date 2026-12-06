/**
 * Layer properties file -> renderer: KLayout stacking order and stipple offsets (DevLog-008-08).
 */
import { describe, expect, it } from "vitest";
import {
	fileStackingOrder,
	fileStippleOffsets,
	pushStyles,
	type RendererLayerStyle,
} from "../../src/lib/layers/styleAdapter";
import type { LayerStyle } from "../../src/stores/layerStore";

function style(fileOrder: number | null, group: string | null): LayerStyle {
	return {
		name: null,
		fillColor: 0x112233,
		frameColor: 0x112233,
		pattern: null,
		group,
		transparent: false,
		frameWidthPx: null,
		fromFile: fileOrder !== null,
		fileSource: null,
		fileOrder,
	};
}

// Layer list (depth-first node positions):
// 0 A {1 a0, 2 a1, 3 B {4 b0}}, 5 top, 6 C {7 c0 (not in layout), 8 c1}
const styles: Record<string, LayerStyle> = {
	"9:0": style(5, "C"), // c1 (leaf 5; c0 = leaf 4 is not in the layout)
	"1:0": style(0, "A"),
	"2:0": style(1, "A"),
	"3:0": style(2, "A / B"),
	"4:0": style(null, null), // not in the file
	"5:0": style(3, null),
};

describe("layer properties stacking and stipple offsets", () => {
	it("orders file layers bottom first and skips unlisted layers", () => {
		expect(fileStackingOrder(styles)).toEqual(["1:0", "2:0", "3:0", "5:0", "9:0"]);
	});

	it("offsets are depth-first node positions, group nodes included", () => {
		expect(Object.fromEntries(fileStippleOffsets(styles))).toEqual({
			"1:0": 1,
			"2:0": 2,
			"3:0": 4,
			"5:0": 5,
			"9:0": 8,
		});
	});

	it("pushes styles with offsets and the file order to a renderer that takes them", () => {
		let pushed: Record<string, RendererLayerStyle> = {};
		let order: readonly string[] | null | undefined;
		const renderer = {
			setLayerStyles: (s: Record<string, RendererLayerStyle>) => {
				pushed = s;
			},
			setLayerOrder: (keys: readonly string[] | null) => {
				order = keys;
			},
		};
		expect(pushStyles(renderer, styles)).toBe(true);
		expect(pushed["3:0"]?.stippleOffset).toBe(4);
		expect(pushed["4:0"]?.stippleOffset).toBeUndefined();
		expect(order).toEqual(["1:0", "2:0", "3:0", "5:0", "9:0"]);
		pushStyles(renderer, { "4:0": style(null, null) });
		expect(order).toBeNull();
	});
});
