import { get } from "svelte/store";
import { beforeEach, describe, expect, it } from "vitest";
import {
	activeSidePanelTab,
	clampSidePanelWidth,
	registerSidePanelTab,
	SIDE_PANEL_DEFAULT_WIDTH,
	SIDE_PANEL_MIN_WIDTH,
	SIDE_PANEL_STORAGE_KEY,
	type SidePanelTab,
	sidePanel,
	sidePanelTabs,
	unregisterSidePanelTab,
} from "../../src/components/sidepanel/sidePanelRegistry";

const component = (() => null) as unknown as SidePanelTab["component"];

function tab(id: string, order?: number): SidePanelTab {
	return { id, title: id, icon: "M0 0h1", order, component };
}

function clearTabs() {
	for (const t of get(sidePanelTabs)) unregisterSidePanelTab(t.id);
}

describe("side panel tab registry", () => {
	beforeEach(() => {
		clearTabs();
		localStorage.clear();
		sidePanel.reload();
	});

	it("sorts by order, then id, and replaces a tab with the same id", () => {
		registerSidePanelTab(tab("lvs", 40));
		registerSidePanelTab(tab("files", 10));
		registerSidePanelTab(tab("alpha"));
		registerSidePanelTab(tab("examples", 20));
		expect(get(sidePanelTabs).map((t) => t.id)).toEqual(["files", "examples", "lvs", "alpha"]);

		registerSidePanelTab({ ...tab("lvs", 5), title: "Schematic" });
		const tabs = get(sidePanelTabs);
		expect(tabs.map((t) => t.id)).toEqual(["lvs", "files", "examples", "alpha"]);
		expect(tabs[0]?.title).toBe("Schematic");
	});

	it("unregister removes only its own registration", () => {
		const first = registerSidePanelTab(tab("hierarchy", 30));
		const replacement = tab("hierarchy", 31);
		registerSidePanelTab(replacement);
		first();
		expect(get(sidePanelTabs)).toEqual([replacement]);
	});

	it("falls back to the first tab when the requested tab is not registered", () => {
		registerSidePanelTab(tab("files", 10));
		registerSidePanelTab(tab("examples", 20));
		sidePanel.open("lvs");
		expect(get(activeSidePanelTab)?.id).toBe("files");
		const unregister = registerSidePanelTab(tab("lvs", 40));
		expect(get(activeSidePanelTab)?.id).toBe("lvs");
		unregister();
		expect(get(activeSidePanelTab)?.id).toBe("files");
	});
});

describe("side panel state", () => {
	beforeEach(() => {
		localStorage.clear();
		sidePanel.reload();
	});

	it("toggle collapses the visible tab and opens any other tab", () => {
		sidePanel.open("files");
		sidePanel.toggle("files");
		expect(sidePanel.snapshot().collapsed).toBe(true);
		sidePanel.toggle("examples");
		expect(sidePanel.snapshot()).toMatchObject({ collapsed: false, activeTabId: "examples" });
		sidePanel.toggle("files");
		expect(sidePanel.snapshot()).toMatchObject({ collapsed: false, activeTabId: "files" });
	});

	it("toggle compares against the shown tab when the saved tab is not registered", () => {
		clearTabs();
		registerSidePanelTab(tab("files", 10));
		registerSidePanelTab(tab("examples", 20));
		// saved "lvs" while no LVS tab exists: the panel shows Files
		sidePanel.open("lvs");
		expect(get(activeSidePanelTab)?.id).toBe("files");
		sidePanel.toggle("files");
		expect(sidePanel.snapshot().collapsed).toBe(true);
		sidePanel.toggle("files");
		expect(sidePanel.snapshot()).toMatchObject({ collapsed: false, activeTabId: "files" });
		sidePanel.open("lvs");
		sidePanel.toggle("examples");
		expect(sidePanel.snapshot()).toMatchObject({ collapsed: false, activeTabId: "examples" });
	});

	it("persists collapsed, tab and clamped width in localStorage", () => {
		sidePanel.open("files");
		sidePanel.setWidth(320.4);
		sidePanel.collapse();
		const stored = JSON.parse(localStorage.getItem(SIDE_PANEL_STORAGE_KEY) ?? "{}");
		expect(stored).toEqual({ collapsed: true, activeTabId: "files", width: 320 });

		sidePanel.setWidth(10);
		expect(sidePanel.snapshot().width).toBe(SIDE_PANEL_MIN_WIDTH);

		sidePanel.reload();
		expect(sidePanel.snapshot()).toEqual({
			collapsed: true,
			activeTabId: "files",
			width: SIDE_PANEL_MIN_WIDTH,
		});
	});

	it("ignores malformed stored state", () => {
		localStorage.setItem(SIDE_PANEL_STORAGE_KEY, "{not json");
		sidePanel.reload();
		expect(sidePanel.snapshot().width).toBe(SIDE_PANEL_DEFAULT_WIDTH);
		localStorage.setItem(SIDE_PANEL_STORAGE_KEY, JSON.stringify({ width: "wide", collapsed: 1 }));
		sidePanel.reload();
		expect(sidePanel.snapshot().width).toBe(SIDE_PANEL_DEFAULT_WIDTH);
		expect(typeof sidePanel.snapshot().collapsed).toBe("boolean");
	});

	it("clamps width to [min, min(640, 60% of the window)]", () => {
		const maxForWindow = Math.min(640, Math.floor(window.innerWidth * 0.6));
		expect(clampSidePanelWidth(5000)).toBe(Math.max(SIDE_PANEL_MIN_WIDTH, maxForWindow));
		expect(clampSidePanelWidth(Number.NaN)).toBe(SIDE_PANEL_DEFAULT_WIDTH);
	});
});
