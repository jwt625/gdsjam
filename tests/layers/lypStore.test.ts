import { get } from "svelte/store";
import { beforeEach, describe, expect, it } from "vitest";
import { parseLyp } from "../../src/lib/layers/lyp";
import { resolveLyp } from "../../src/lib/layers/lypApply";
import { type AppliedLayerProperties, layerStore, layerStyleOf } from "../../src/stores/layerStore";
import type { Layer } from "../../src/types/gds";

function layers(): Map<string, Layer> {
	return new Map<string, Layer>([
		["1:0", { layer: 1, datatype: 0, color: "#102030", visible: true }],
		["2:0", { layer: 2, datatype: 0, color: "#405060", visible: true }],
		["3:0", { layer: 3, datatype: 0, color: "#708090", visible: false }],
	]);
}

const LYP = `<?xml version="1.0"?>
<layer-properties>
 <properties>
  <name>Core</name>
  <source>*/*</source>
  <group-members><fill-color>#ff0000</fill-color><frame-color>#00ff00</frame-color><dither-pattern>I5</dither-pattern><width>2</width><name>WG</name><source>1/0@1</source></group-members>
 </properties>
 <properties><visible>false</visible><name>Hidden</name><source>2/0@1</source></properties>
 <properties><name>Absent</name><source>99/0@1</source></properties>
</layer-properties>`;

function summary(): AppliedLayerProperties {
	return {
		label: "test.lyp",
		kind: "file",
		entryCount: 3,
		matchedLayerCount: 2,
		unused: [],
		groups: ["Core"],
		warnings: [],
		unknownFieldCount: 0,
		overlapCount: 0,
		customPatterns: [],
		appliedAt: "2026-12-05T00:00:00.000Z",
	};
}

describe("layerStore style model", () => {
	beforeEach(() => layerStore.reset());

	it("initialises auto styles from the document colors (existing fields unchanged)", () => {
		const m = layers();
		layerStore.setLayers(m);
		const s = get(layerStore);
		expect(s.colors).toEqual({ "1:0": 0x102030, "2:0": 0x405060, "3:0": 0x708090 });
		expect(s.visibility).toEqual({ "1:0": true, "2:0": true, "3:0": false });
		expect(s.styles["1:0"]).toMatchObject({
			name: null,
			fillColor: 0x102030,
			frameColor: 0x102030,
			pattern: null,
			fromFile: false,
		});
		expect(s.fillMode).toBe("solid");
		expect(layerStore.isInitializedFor(m)).toBe(true);
	});

	it("applies resolved file styles; uncovered layers keep their auto style", () => {
		const m = layers();
		layerStore.setLayers(m);
		const res = resolveLyp(parseLyp(LYP), m.values());
		layerStore.applyLayerProperties(res.byKey, summary(), "pattern");
		const s = get(layerStore);
		expect(s.styles["1:0"]).toMatchObject({
			name: "WG",
			fillColor: 0xff0000,
			frameColor: 0x00ff00,
			pattern: "I5",
			group: "Core",
			frameWidthPx: 2,
			fromFile: true,
			fileSource: "1/0@1",
		});
		expect(s.styles["2:0"]).toMatchObject({
			name: "Hidden",
			fillColor: 0x405060,
			frameColor: 0x405060,
		});
		expect(s.styles["3:0"]).toMatchObject({ name: null, fromFile: false, fillColor: 0x708090 });
		expect(s.colors["1:0"]).toBe(0xff0000);
		expect(s.fillMode).toBe("pattern");
		expect(s.properties?.label).toBe("test.lyp");
		// visibility is not touched by applyLayerProperties (it has its own path)
		expect(s.visibility["2:0"]).toBe(true);
		expect(layerStyleOf(s, "3:0")?.visible).toBe(false);
	});

	it("keeps styles for the same document map and resets them for a new one", () => {
		const m = layers();
		layerStore.setLayers(m);
		layerStore.applyLayerProperties(
			resolveLyp(parseLyp(LYP), m.values()).byKey,
			summary(),
			"pattern",
		);
		layerStore.setLayers(m); // top-cell change re-initialises with the same map
		expect(get(layerStore).styles["1:0"]?.name).toBe("WG");
		expect(get(layerStore).fillMode).toBe("pattern");
		layerStore.setLayers(layers()); // new document
		expect(get(layerStore).styles["1:0"]?.name).toBeNull();
		expect(get(layerStore).properties).toBeNull();
		expect(get(layerStore).fillMode).toBe("solid");
	});

	it("keeps outline mode across documents", () => {
		layerStore.setLayers(layers());
		layerStore.setFillMode("outline");
		layerStore.setLayers(layers());
		expect(get(layerStore).fillMode).toBe("outline");
	});

	it("resetStyles returns to auto colors, no names, solid", () => {
		const m = layers();
		layerStore.setLayers(m);
		layerStore.applyLayerProperties(
			resolveLyp(parseLyp(LYP), m.values()).byKey,
			summary(),
			"pattern",
		);
		const v0 = get(layerStore).styleVersion;
		layerStore.resetStyles();
		const s = get(layerStore);
		expect(s.styles["1:0"]).toMatchObject({
			name: null,
			fillColor: 0x102030,
			pattern: null,
			fromFile: false,
		});
		expect(s.colors["1:0"]).toBe(0x102030);
		expect(s.properties).toBeNull();
		expect(s.fillMode).toBe("solid");
		expect(s.styleVersion).toBeGreaterThan(v0);
	});

	it("per-layer pattern and color setters bump the style version", () => {
		layerStore.setLayers(layers());
		const v0 = get(layerStore).styleVersion;
		layerStore.setLayerPattern("2:0", "I12");
		layerStore.setLayerColor("2:0", 0xabcdef);
		const s = get(layerStore);
		expect(s.styles["2:0"]).toMatchObject({ pattern: "I12", fillColor: 0xabcdef });
		expect(s.colors["2:0"]).toBe(0xabcdef);
		expect(s.styleVersion).toBe(v0 + 2);
		layerStore.setLayerPattern("nope", "I1");
		expect(get(layerStore).styleVersion).toBe(v0 + 2);
	});

	it("setVisibilityMap merges", () => {
		layerStore.setLayers(layers());
		layerStore.setVisibilityMap({ "1:0": false });
		expect(get(layerStore).visibility).toEqual({ "1:0": false, "2:0": true, "3:0": false });
	});
});
