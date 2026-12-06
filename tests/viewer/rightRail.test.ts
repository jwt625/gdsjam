import { get } from "svelte/store";
import { afterEach, describe, expect, it } from "vitest";
import {
	isMinimapOnRail,
	LAYERS_RAIL_ICON,
	layerRailMode,
	MINIMAP_RAIL_ICON,
	type RailItem,
	rightRailItems,
	setRailItem,
	sortRailItems,
} from "../../src/lib/viewer/rightRail";

function item(id: RailItem["id"], slot: RailItem["slot"]): RailItem {
	return {
		id,
		slot,
		title: id,
		ariaLabel: id,
		icon: id === "layers" ? LAYERS_RAIL_ICON : MINIMAP_RAIL_ICON,
		active: false,
		testId: id,
		onActivate: () => {},
	};
}

describe("layerRailMode", () => {
	it("collapsed column: the Layers icon on the rail, whatever the minimap does", () => {
		expect(layerRailMode("rail", false)).toBe("collapsed");
		expect(layerRailMode("rail", true)).toBe("collapsed");
	});

	it("expanded column: an active Layers icon only while the minimap is on the rail", () => {
		expect(layerRailMode("column", false)).toBe("none");
		expect(layerRailMode("column", true)).toBe("active");
	});

	it("floating or hidden layer panel: no Layers icon", () => {
		expect(layerRailMode("none", false)).toBe("none");
		expect(layerRailMode("none", true)).toBe("none");
	});
});

describe("isMinimapOnRail", () => {
	it("only a docked, shown, minimized minimap", () => {
		expect(isMinimapOnRail(true, true, true)).toBe(true);
		expect(isMinimapOnRail(false, true, true)).toBe(false);
		expect(isMinimapOnRail(true, false, true)).toBe(false);
		expect(isMinimapOnRail(true, true, false)).toBe(false);
	});
});

describe("rail items", () => {
	afterEach(() => {
		setRailItem("layers", null);
		setRailItem("minimap", null);
	});

	it("sorts top items before bottom items", () => {
		const sorted = sortRailItems([item("minimap", "bottom"), item("layers", "top")]);
		expect(sorted.map((i) => i.id)).toEqual(["layers", "minimap"]);
	});

	it("is empty (no rail) until a panel registers, and one rail holds both icons", () => {
		expect(get(rightRailItems)).toEqual([]);
		setRailItem("minimap", item("minimap", "bottom"));
		expect(get(rightRailItems).map((i) => i.id)).toEqual(["minimap"]);
		setRailItem("layers", item("layers", "top"));
		expect(get(rightRailItems).map((i) => i.id)).toEqual(["layers", "minimap"]);
		setRailItem("minimap", null);
		expect(get(rightRailItems).map((i) => i.id)).toEqual(["layers"]);
		setRailItem("layers", null);
		expect(get(rightRailItems)).toEqual([]);
	});

	it("replaces an item registered again under the same id", () => {
		setRailItem("layers", item("layers", "top"));
		setRailItem("layers", { ...item("layers", "top"), active: true });
		const items = get(rightRailItems);
		expect(items).toHaveLength(1);
		expect(items[0]?.active).toBe(true);
	});
});
