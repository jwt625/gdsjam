import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { get } from "svelte/store";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const broadcast = vi.fn();
vi.mock("../../src/stores/collaborationStore", async () => {
	const { writable } = await import("svelte/store");
	const state = writable({ isInSession: true, isHost: true, isLayerBroadcasting: true });
	return {
		collaborationStore: {
			subscribe: state.subscribe,
			getSessionManager: () => ({ broadcastLayerVisibility: broadcast }),
		},
	};
});

import { parseGDSII } from "../../src/lib/gds/GDSParser";
import { applyLayerVisibility } from "../../src/lib/layers/layerVisibility";
import { parseLyp } from "../../src/lib/layers/lyp";
import {
	applyParsedLayerProperties,
	bindStyleRenderer,
	resetLayerProperties,
} from "../../src/lib/layers/lypIntegration";
import {
	type PatternRegistryLike,
	type RendererLayerStyle,
	type StyleRendererLike,
	setPatternRegistryForTest,
	toRendererStyles,
} from "../../src/lib/layers/styleAdapter";
import { gdsStore } from "../../src/stores/gdsStore";
import { type FillMode, layerStore } from "../../src/stores/layerStore";
import type { GDSDocument } from "../../src/types/gds";

let doc: GDSDocument;
let keys: string[];

beforeAll(async () => {
	const bytes = await readFile(
		resolve(process.cwd(), "tests/fixtures/devlog-007/non_default_dbu.gds"),
	);
	const buffer = bytes.buffer.slice(
		bytes.byteOffset,
		bytes.byteOffset + bytes.byteLength,
	) as ArrayBuffer;
	doc = (await parseGDSII(buffer, "non_default_dbu.gds")).document;
	keys = [...doc.layers.keys()];
});

afterEach(() => {
	gdsStore.reset();
	layerStore.reset();
	setPatternRegistryForTest(undefined);
	broadcast.mockClear();
});

function lypFor(hiddenKey: string, namedKey: string): string {
	const src = (k: string) => k.replace(":", "/");
	return `<?xml version="1.0"?>
<layer-properties>
 <properties>
  <name>Group A</name><source>*/*@*</source>
  <group-members><fill-color>#ff0000</fill-color><dither-pattern>I4</dither-pattern><name>Named</name><source>${src(namedKey)}@1</source></group-members>
 </properties>
 <properties><visible>false</visible><name>Hidden</name><source>${src(hiddenKey)}@1</source></properties>
 <properties><name>Absent</name><source>999/0@1</source></properties>
 <custom-dither-pattern><pattern><line>*.</line><line>.*</line></pattern><order>1</order><name>c</name></custom-dither-pattern>
</layer-properties>`;
}

function fakeRegistry(): PatternRegistryLike & { registered: string[] } {
	const registered: string[] = [];
	return {
		registered,
		getPattern: (id) =>
			/^I\d+$/.test(id) || registered.includes(id)
				? { id, name: id, width: 4, height: 4 }
				: undefined,
		registerCustomPattern: (id) => {
			registered.push(id);
		},
		listBuiltins: () => [{ id: "I0", name: "solid" }],
		renderPatternPreview: () => {},
	};
}

function fakeRenderer() {
	let mode: FillMode = "solid";
	const listeners = new Set<() => void>();
	const calls: Record<string, RendererLayerStyle>[] = [];
	const r = {
		calls,
		setLayerStyles: (s: Record<string, RendererLayerStyle>) => {
			calls.push(s);
			for (const l of listeners) l();
		},
		setFillMode: (m: FillMode) => {
			mode = m;
			for (const l of listeners) l();
		},
		getFillMode: () => mode,
		toggleFill: () => {
			mode = mode === "solid" ? "pattern" : mode === "pattern" ? "outline" : "solid";
			for (const l of listeners) l();
		},
		isFillMode: () => mode !== "outline",
		subscribeStyle: (l: () => void) => {
			listeners.add(l);
			return () => listeners.delete(l);
		},
	};
	return r satisfies StyleRendererLike;
}

describe("layer properties applied to a loaded layout", () => {
	it("sets names, hides default-hidden layers through the visibility event and broadcast", () => {
		expect(keys.length).toBeGreaterThanOrEqual(2);
		const [named, hidden] = keys as [string, string];
		setPatternRegistryForTest(null); // as before the pattern registry existed
		gdsStore.setDocument(doc, "non_default_dbu.gds");
		const events: Record<string, boolean>[] = [];
		const onVis = (e: Event) => events.push((e as CustomEvent).detail.visibility);
		window.addEventListener("layer-visibility-changed", onVis);
		try {
			const summary = applyParsedLayerProperties(doc, parseLyp(lypFor(hidden, named)), {
				kind: "file",
				label: "t.lyp",
			});
			expect(summary.matchedLayerCount).toBe(2);
			expect(summary.unused.map((u) => u.name)).toEqual(["Absent"]);
			const s = get(layerStore);
			expect(s.styles[named]).toMatchObject({
				name: "Named",
				fillColor: 0xff0000,
				pattern: "I4",
				group: "Group A",
			});
			expect(s.styles[hidden]?.name).toBe("Hidden");
			expect(s.visibility[hidden]).toBe(false);
			expect(doc.layers.get(hidden)?.visible).toBe(false);
			expect(events.at(-1)?.[hidden]).toBe(false);
			expect(events.at(-1)?.[named]).toBe(true);
			expect(broadcast).toHaveBeenLastCalledWith(events.at(-1));
			// no registry: the mode stays solid
			expect(s.fillMode).toBe("solid");

			// a panel toggle goes the same way
			applyLayerVisibility({ [named]: false });
			expect(events.at(-1)?.[named]).toBe(false);
			expect(broadcast).toHaveBeenCalledTimes(2);

			resetLayerProperties();
			const r = get(layerStore);
			expect(r.styles[named]?.name).toBeNull();
			expect(r.properties).toBeNull();
			expect(Object.values(r.visibility).every(Boolean)).toBe(true);
			expect(events.at(-1)?.[hidden]).toBe(true);
		} finally {
			window.removeEventListener("layer-visibility-changed", onVis);
		}
	});

	it("initialises the layer store itself when the file arrives before the viewer did", () => {
		const [named, hidden] = keys as [string, string];
		gdsStore.setDocument(doc, "non_default_dbu.gds");
		expect(layerStore.isInitializedFor(doc.layers)).toBe(false);
		applyParsedLayerProperties(doc, parseLyp(lypFor(hidden, named)), {
			kind: "file",
			label: "t.lyp",
		});
		expect(layerStore.isInitializedFor(doc.layers)).toBe(true);
		// the viewer's later setLayers with the same map keeps the file styles
		layerStore.setLayers(doc.layers);
		expect(get(layerStore).styles[named]?.name).toBe("Named");
		expect(get(layerStore).visibility[hidden]).toBe(false);
	});
});

describe("renderer and registry adapter", () => {
	it("registers custom patterns, switches to pattern mode and pushes styles", () => {
		const reg = fakeRegistry();
		setPatternRegistryForTest(reg);
		const r = fakeRenderer();
		const [named, hidden] = keys as [string, string];
		gdsStore.setDocument(doc, "non_default_dbu.gds");
		layerStore.setLayers(doc.layers);
		const unbind = bindStyleRenderer(r);
		try {
			applyParsedLayerProperties(doc, parseLyp(lypFor(hidden, named)), {
				kind: "file",
				label: "t.lyp",
			});
			expect(reg.registered).toEqual(["C0"]);
			expect(get(layerStore).fillMode).toBe("pattern");
			expect(r.getFillMode()).toBe("pattern");
			const last = r.calls.at(-1);
			expect(last?.[named]).toEqual({
				fillColor: "#ff0000",
				frameColor: "#ff0000",
				transparent: false,
				pattern: "I4",
				// KLayout stipple offset: node 1 (after the "Group A" node)
				stippleOffset: 1,
			});
			expect(last?.[hidden]?.pattern).toBeUndefined();
			expect(last?.[hidden]?.stippleOffset).toBe(2);
			expect(Object.values(last ?? {}).every((s) => !("visible" in s))).toBe(true);

			// the renderer's own toggle (O key) comes back to the store
			r.toggleFill();
			expect(get(layerStore).fillMode).toBe("outline");
			// and a pattern pick from the panel goes out
			layerStore.setLayerPattern(hidden, "I0");
			expect(r.calls.at(-1)?.[hidden]?.pattern).toBe("I0");
			expect(r.getFillMode()).toBe("outline");
		} finally {
			unbind();
		}
	});

	it("without the style API: solid/outline use the legacy toggle and pattern is not chosen", () => {
		setPatternRegistryForTest(fakeRegistry());
		let fill = true;
		const legacy: StyleRendererLike = {
			toggleFill: () => {
				fill = !fill;
			},
			isFillMode: () => fill,
		};
		gdsStore.setDocument(doc, "non_default_dbu.gds");
		layerStore.setLayers(doc.layers);
		const unbind = bindStyleRenderer(legacy);
		try {
			const [named, hidden] = keys as [string, string];
			applyParsedLayerProperties(doc, parseLyp(lypFor(hidden, named)), {
				kind: "file",
				label: "t.lyp",
			});
			expect(get(layerStore).fillMode).toBe("solid");
			expect(get(layerStore).styles[named]?.name).toBe("Named");
			layerStore.setFillMode("outline");
			expect(fill).toBe(false);
			layerStore.setFillMode("solid");
			expect(fill).toBe(true);
		} finally {
			unbind();
		}
	});

	it("drops pattern ids the registry does not know", () => {
		setPatternRegistryForTest(fakeRegistry());
		const out = toRendererStyles({
			"1:0": {
				name: null,
				fillColor: 0x10,
				frameColor: 0x20,
				pattern: "C9",
				group: null,
				transparent: true,
				frameWidthPx: 3,
				fromFile: true,
				fileSource: null,
				fileOrder: 0,
			},
		});
		expect(out["1:0"]).toEqual({
			fillColor: "#000010",
			frameColor: "#000020",
			transparent: true,
			frameWidthPx: 3,
			stippleOffset: 0,
		});
	});
});
