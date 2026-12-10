/**
 * LVS state in embeds (DevLog-008-23): an embedded page reads `lvsmode` / `lvssel` / `lvssvb`
 * once as the view's initial state and writes nothing back; `lvsSelect` requests reach the open
 * view or wait for the next one; user selections reach the listeners as `lvssel` values.
 */
import { get } from "svelte/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import { viewStateFromSearch } from "../../src/lib/lvs/urlState";

interface FakeGds {
	document: object | null;
	fileName: string | null;
	isLoading: boolean;
	isRendering: boolean;
	topCellSelection: { mode: "all" };
}

vi.mock("../../src/stores/gdsStore", async () => {
	const { writable: w } = await import("svelte/store");
	const store = w<FakeGds>({
		document: null,
		fileName: null,
		isLoading: false,
		isRendering: false,
		topCellSelection: { mode: "all" },
	});
	return { gdsStore: Object.assign(store, { setError: vi.fn() }) };
});

vi.mock("../../src/lib/examples/openInViewer", async () => {
	const { writable: w } = await import("svelte/store");
	return { exampleLoadingId: w<string | null>(null), openExampleInViewer: vi.fn(async () => true) };
});

vi.mock("../../src/lib/lvs/loader", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../src/lib/lvs/loader")>()),
	loadManifestFromUrl: vi.fn(() => new Promise(() => {})),
}));

const { gdsStore } = await import("../../src/stores/gdsStore");
const {
	installLvsIntegration,
	notifyLvsSelection,
	onLvsSelection,
	registerViewApplier,
	requestViewState,
	takePendingViewState,
	lvsSession,
} = await import("../../src/components/lvs/lvsIntegration");
const { sidePanel } = await import("../../src/components/sidepanel");

const fakeGds = gdsStore as unknown as import("svelte/store").Writable<FakeGds>;

function setUrl(search: string): void {
	history.replaceState(null, "", `/${search}`);
}

const LINK =
	"?embed=true&example=infinera-pic&lvsmode=category&lvssel=comp%3Atx1_gain&lvssvb=1%2C2%2C30%2C40";

let uninstall: (() => void) | null = null;
afterEach(() => {
	uninstall?.();
	uninstall = null;
	takePendingViewState();
	fakeGds.update((s) => ({ ...s, document: null, fileName: null }));
});

describe("viewStateFromSearch", () => {
	it("decodes mode, selection and schematic view", () => {
		expect(viewStateFromSearch(LINK)).toEqual({
			mode: "category",
			sel: { type: "comp", key: "tx1_gain" },
			svb: [1, 2, 30, 40],
		});
	});

	it("is null without LVS view parameters or with only invalid ones", () => {
		expect(viewStateFromSearch("?embed=true&url=a.gds")).toBeNull();
		expect(viewStateFromSearch("?lvsmode=bogus&lvssel=nocolon&lvssvb=1,2")).toBeNull();
	});
});

describe("embedded start-up link", () => {
	it("hands the linked state to the first view once and leaves the URL alone", () => {
		setUrl(LINK);
		uninstall = installLvsIntegration();
		fakeGds.update((s) => ({ ...s, document: { cells: new Map() }, fileName: "infinera.gds" }));
		expect(takePendingViewState()).toEqual({
			mode: "category",
			sel: { type: "comp", key: "tx1_gain" },
			svb: [1, 2, 30, 40],
		});
		expect(takePendingViewState()).toBeUndefined();
		expect(location.search).toBe(LINK);
	});

	it("a top-level page keeps the URL path (no pending state)", () => {
		setUrl(LINK.replace("embed=true&", ""));
		uninstall = installLvsIntegration();
		expect(takePendingViewState()).toBeUndefined();
	});
});

describe("lvsSelect requests", () => {
	it("go to the open view", () => {
		const apply = vi.fn();
		const off = registerViewApplier(apply);
		requestViewState({ sel: { type: "hier", key: "tx1_te" }, mode: "subsystem" });
		expect(apply).toHaveBeenCalledWith({ sel: { type: "hier", key: "tx1_te" }, mode: "subsystem" });
		expect(takePendingViewState()).toBeUndefined();
		off();
	});

	it("wait for the next view when none is open (latest values win)", () => {
		uninstall = installLvsIntegration();
		requestViewState({ mode: "category" });
		requestViewState({ sel: { type: "comp", key: "a" } });
		requestViewState({ sel: { type: "comp", key: "b" } });
		expect(takePendingViewState()).toEqual({ mode: "category", sel: { type: "comp", key: "b" } });
	});

	it("a selection sent before the view opens wins over the link's nested view and its view box", () => {
		setUrl("?embed=true&example=awg&lvsview=row05&lvssvb=1%2C2%2C3%2C4");
		uninstall = installLvsIntegration();
		requestViewState({ sel: { type: "comp", key: "spiral_k040" } });
		expect(takePendingViewState()).toEqual({ sel: { type: "comp", key: "spiral_k040" } });
		// without a nested view in the link, the view box stays as before
		setUrl("?embed=true&example=awg&lvssvb=1%2C2%2C3%2C4");
		uninstall();
		uninstall = installLvsIntegration();
		requestViewState({ sel: { type: "comp", key: "a" } });
		expect(takePendingViewState()).toEqual({
			sel: { type: "comp", key: "a" },
			svb: [1, 2, 3, 4],
		});
	});

	it("an unregistered view no longer receives them", () => {
		const apply = vi.fn();
		registerViewApplier(apply)();
		requestViewState({ sel: null });
		expect(apply).not.toHaveBeenCalled();
		expect(takePendingViewState()).toEqual({ sel: null });
	});
});

describe("user selections", () => {
	it("reach listeners as lvssel values with the mode", () => {
		const seen: unknown[] = [];
		const off = onLvsSelection((e) => seen.push(e));
		notifyLvsSelection({ type: "subcat", key: "tx1_te|combiner" }, "subsystem");
		notifyLvsSelection(null, "component");
		off();
		notifyLvsSelection({ type: "comp", key: "x" }, "component");
		expect(seen).toEqual([
			{ sel: "subcat:tx1_te|combiner", mode: "subsystem" },
			{ sel: null, mode: "component" },
		]);
	});
});

describe("LVS tab by default in embeds", () => {
	let panel: HTMLElement | null = null;
	afterEach(() => {
		panel?.remove();
		panel = null;
	});

	function showSidePanelOn(tabId: string): void {
		panel = document.createElement("aside");
		panel.dataset.testid = "side-panel";
		document.body.appendChild(panel);
		sidePanel.open(tabId);
	}

	function loadLayout(withManifest: boolean): void {
		if (withManifest) lvsSession().useForNextLayout("https://files.example.test/chip.lvs.json");
		fakeGds.update((s) => ({ ...s, document: { cells: new Map() }, fileName: "chip.gds" }));
	}

	it("opens the LVS tab when a manifest loads for the layout", () => {
		setUrl("?embed=true&sidepanel=1");
		uninstall = installLvsIntegration();
		showSidePanelOn("examples");
		loadLayout(true);
		expect(get(lvsSession()).status).toBe("loading");
		expect(get(sidePanel).activeTabId).toBe("lvs");
	});

	it("keeps the current tab without a manifest", () => {
		setUrl("?embed=true&sidepanel=1");
		uninstall = installLvsIntegration();
		showSidePanelOn("examples");
		loadLayout(false);
		expect(get(sidePanel).activeTabId).toBe("examples");
	});

	it("keeps the current tab on a top-level page", () => {
		setUrl("?url=chip.gds");
		uninstall = installLvsIntegration();
		showSidePanelOn("examples");
		loadLayout(true);
		expect(get(lvsSession()).status).toBe("loading");
		expect(get(sidePanel).activeTabId).toBe("examples");
	});
});
