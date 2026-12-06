/**
 * URL wiring of the LVS integration (DevLog-008-21): start-up `lvs` / `lyp` applied to an example
 * stay in the URL; an old LVS link does not replace a layout opened during its manifest check.
 */
import { get, type writable } from "svelte/store";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

interface FakeGds {
	document: object | null;
	fileName: string | null;
	isLoading: boolean;
	isRendering: boolean;
	topCellSelection: { mode: "all" };
}

const h = vi.hoisted(() => ({
	openExample: vi.fn(async (_example: unknown) => true),
	loadManifest: vi.fn(),
}));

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
	return { exampleLoadingId: w<string | null>(null), openExampleInViewer: h.openExample };
});

vi.mock("../../src/lib/lvs/loader", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../src/lib/lvs/loader")>()),
	loadManifestFromUrl: h.loadManifest,
}));

vi.mock("../../src/lib/lvs/lvsIndex", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../src/lib/lvs/lvsIndex")>()),
	buildIndex: () => ({}),
}));

vi.mock("../../src/lib/lvs/selection", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../src/lib/lvs/selection")>()),
	selExists: () => true,
}));

const { gdsStore } = await import("../../src/stores/gdsStore");
const { exampleLoadingId } = await import("../../src/lib/examples/openInViewer");
const { installLvsIntegration, lvsUrlSyncAllowed, openStartupLayout } = await import(
	"../../src/components/lvs/lvsIntegration"
);

const fakeGds = gdsStore as unknown as ReturnType<typeof writable<FakeGds>>;

function setUrl(search: string): void {
	history.replaceState(null, "", `/${search}`);
}

function loadDoc(fileName: string, exampleId: string | null): void {
	exampleLoadingId.set(exampleId);
	fakeGds.update((s) => ({ ...s, document: { cells: new Map() }, fileName, isLoading: false }));
	exampleLoadingId.set(null);
}

describe("layout source in the URL with start-up lvs and lyp", () => {
	let uninstall: (() => void) | null = null;
	afterAll(() => uninstall?.());

	it("keeps lvs and lyp for the example they were applied to, drops them for the next one", () => {
		h.loadManifest.mockReturnValue(new Promise(() => {}));
		setUrl("?example=infinera-pic&lvs=%2Fm%2Fother.lvs.json&lyp=%2Fl%2Fother.lyp");
		uninstall = installLvsIntegration();
		loadDoc("infinera.gds", "infinera-pic");
		let q = new URLSearchParams(location.search);
		expect(q.get("example")).toBe("infinera-pic");
		expect(q.get("lvs")).toBe("/m/other.lvs.json");
		expect(q.get("lyp")).toBe("/l/other.lyp");

		loadDoc("serv.gds", "tt");
		q = new URLSearchParams(location.search);
		expect(q.get("example")).toBe("tt");
		expect(q.has("lvs") || q.has("lyp")).toBe(false);
		expect(get(lvsUrlSyncAllowed())).toBe(true);
	});

	it("writes no source and allows no LVS URL state in a session", () => {
		setUrl("?room=r1");
		loadDoc("infinera.gds", "infinera-pic");
		expect(location.search).toBe("?room=r1");
		expect(get(lvsUrlSyncAllowed())).toBe(false);
	});
});

describe("old LVS link (selection without a source)", () => {
	beforeEach(() => {
		h.openExample.mockClear();
		fakeGds.update((s) => ({ ...s, document: null, fileName: null, isLoading: false }));
		setUrl("?lvssel=subcat%3Atx1_te%7Ccombiner");
	});

	it("opens the example when nothing was loaded during the manifest check", async () => {
		h.loadManifest.mockResolvedValue({ manifest: {}, issues: [], byteLength: 1 });
		await openStartupLayout(location.search);
		expect(h.openExample).toHaveBeenCalledTimes(1);
	});

	it("keeps a file opened or loading during the manifest check", async () => {
		let resolve: (v: unknown) => void = () => {};
		h.loadManifest.mockReturnValue(
			new Promise((r) => {
				resolve = r;
			}),
		);
		const pending = openStartupLayout(location.search);
		fakeGds.update((s) => ({ ...s, isLoading: true }));
		resolve({ manifest: {}, issues: [], byteLength: 1 });
		await pending;
		expect(h.openExample).not.toHaveBeenCalled();

		fakeGds.update((s) => ({ ...s, isLoading: false, document: { cells: new Map() } }));
		h.loadManifest.mockResolvedValue({ manifest: {}, issues: [], byteLength: 1 });
		await openStartupLayout(location.search);
		expect(h.openExample).not.toHaveBeenCalled();
	});
});
