import { writable } from "svelte/store";
import { describe, expect, it, vi } from "vitest";
import {
	checkTopCell,
	type ExampleLike,
	exampleFileNames,
	findExampleForLayout,
	isLvsFileName,
	lvsParamFromSearch,
} from "../../src/lib/lvs/activation";
import { parseManifestBytes } from "../../src/lib/lvs/loader";
import { type LayoutStateLike, LvsSession } from "../../src/lib/lvs/session";
import { miniRaw, miniText } from "./helpers";

const EX: ExampleLike[] = [
	{
		id: "infinera-pic",
		name: "Infinera 1.6 Tb/s PIC (reconstruction)",
		url: "https://hf.example/infinera_pic_layout_20261205.gds",
		isCompressed: false,
		lvsUrl: "https://hf.example/mini.lvs.json",
		attribution: "credit line",
	},
	{
		id: "tt",
		name: "RISC-V SERV Core",
		url: "https://raw.example/gds/serv_top.gds.gz",
		isCompressed: true,
	},
];

describe("activation helpers", () => {
	it("derives the file names an example can carry", () => {
		expect(exampleFileNames(EX[0] as ExampleLike)).toEqual([
			"Infinera_1.6_Tb-s_PIC_(reconstruction).gds",
			"infinera_pic_layout_20261205.gds",
		]);
		expect(exampleFileNames(EX[1] as ExampleLike)).toEqual([
			"RISC-V_SERV_Core.gds",
			"serv_top.gds",
		]);
	});
	it("finds the source example by loading id, then by file name", () => {
		expect(findExampleForLayout(EX, { loadingExampleId: "tt", fileName: "x.gds" })?.id).toBe("tt");
		expect(
			findExampleForLayout(EX, { fileName: "Infinera_1.6_Tb-s_PIC_(reconstruction).gds" })?.id,
		).toBe("infinera-pic");
		expect(findExampleForLayout(EX, { fileName: "infinera_pic_layout_20261205.gds" })?.id).toBe(
			"infinera-pic",
		);
		expect(findExampleForLayout(EX, { fileName: "serv_top.gds.gz" })?.id).toBe("tt");
		expect(findExampleForLayout(EX, { fileName: "other.gds" })).toBeNull();
		expect(findExampleForLayout(EX, { fileName: null })).toBeNull();
	});
	it("checks the top cell against the selection", () => {
		const m = { design: { name: "", gdsFile: "", topCell: "top", units: "um" } };
		const has = (n: string) => n === "top" || n === "other";
		expect(checkTopCell(m, { mode: "single", cellName: "top" }, has).state).toBe("match");
		const mm = checkTopCell(m, { mode: "single", cellName: "other" }, has);
		expect(mm.state).toBe("mismatch");
		expect(mm.message).toBe(
			'The manifest top cell "top" does not match the selected top cell "other"',
		);
		expect(checkTopCell(m, { mode: "required" }, has).state).toBe("choose");
		expect(checkTopCell(m, { mode: "all" }, has, ["top"]).state).toBe("match");
		expect(checkTopCell(m, { mode: "all" }, has, ["top", "other"]).state).toBe("choose");
		expect(checkTopCell(m, { mode: "single", cellName: "x" }, () => false).state).toBe("missing");
	});
	it("recognizes manifest files and the lvs query parameter", () => {
		expect(isLvsFileName("a.lvs.json")).toBe(true);
		expect(isLvsFileName("A.LVS.JSON.gz")).toBe(true);
		expect(isLvsFileName("a.json")).toBe(false);
		expect(lvsParamFromSearch("?url=x&lvs=https%3A%2F%2Fh%2Fa.lvs.json")).toBe(
			"https://h/a.lvs.json",
		);
		expect(lvsParamFromSearch("?lvs=/local/a.lvs.json")).toBe("/local/a.lvs.json");
		expect(lvsParamFromSearch("?lvs=//evil/a")).toBeNull();
		expect(lvsParamFromSearch("?lvs=javascript:alert(1)")).toBeNull();
		expect(lvsParamFromSearch("?url=x")).toBeNull();
	});
});

// ---------------------------------------------------------------- session

/** jsdom's Blob has no arrayBuffer(); browsers' File and Blob do. */
function textBlob(text: string): Blob {
	const bytes = new TextEncoder().encode(text);
	return { size: bytes.byteLength, arrayBuffer: async () => bytes.buffer } as unknown as Blob;
}

type Doc = NonNullable<LayoutStateLike["document"]>;
const doc = (cells: string[]): Doc => ({ cells: new Set(cells), topCells: cells.slice(0, 1) });

function setup(opts: { initialLvsUrl?: string | null; text?: string } = {}) {
	const layout = writable<LayoutStateLike>({
		document: null,
		fileName: null,
		topCellSelection: { mode: "required" },
	});
	const loadingId = writable<string | null>(null);
	const errors: string[] = [];
	const resolvers: ((r: Response) => void)[] = [];
	const fetchImpl = vi.fn(
		(_url: string) =>
			new Promise<Response>((resolve) => {
				resolvers.push(resolve);
			}),
	) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
	const session = new LvsSession({
		layout,
		exampleLoadingId: loadingId,
		examples: EX,
		reportError: (m) => errors.push(m),
		initialLvsUrl: opts.initialLvsUrl ?? null,
		fetchImpl,
	});
	const respond = async (text = opts.text ?? miniText(), i = resolvers.length - 1) => {
		resolvers[i]?.(new Response(text, { status: 200 }));
		await vi.waitFor(() => expect(session.snapshot().status).not.toBe("loading"));
	};
	return { layout, loadingId, errors, fetchImpl, session, respond };
}

describe("LVS session", () => {
	it("loads the example manifest after the example's layout loads", async () => {
		const t = setup();
		t.loadingId.set("infinera-pic");
		t.layout.set({
			document: doc(["mini_pic"]),
			fileName: "Infinera_1.6_Tb-s_PIC_(reconstruction).gds",
			topCellSelection: { mode: "single", cellName: "mini_pic" },
		});
		expect(t.fetchImpl).toHaveBeenCalledWith("https://hf.example/mini.lvs.json", expect.anything());
		expect(t.session.snapshot().status).toBe("loading");
		await t.respond();
		const s = t.session.snapshot();
		expect(s.status).toBe("ready");
		expect(s.source).toMatchObject({ kind: "example", attribution: "credit line" });
		expect(s.topCell?.state).toBe("match");
		expect(s.index?.manifest.components.length).toBe(16);
		expect(t.errors).toEqual([]);
		expect(t.session.openView()).toBe(true);
		expect(t.session.snapshot().viewOpen).toBe(true);
	});

	it("uses a preloaded manifest once instead of fetching it", async () => {
		const t = setup();
		const loaded = await parseManifestBytes(new TextEncoder().encode(miniText()));
		t.session.preload("https://hf.example/mini.lvs.json", loaded);
		t.loadingId.set("infinera-pic");
		t.layout.set({
			document: doc(["mini_pic"]),
			fileName: "Infinera_1.6_Tb-s_PIC_(reconstruction).gds",
			topCellSelection: { mode: "single", cellName: "mini_pic" },
		});
		await vi.waitFor(() => expect(t.session.snapshot().status).toBe("ready"));
		expect(t.fetchImpl).not.toHaveBeenCalled();
		expect(t.session.snapshot().manifest).toBe(loaded.manifest);
		// a second layout fetches again
		t.layout.set({
			document: doc(["mini_pic"]),
			fileName: "Infinera_1.6_Tb-s_PIC_(reconstruction).gds",
			topCellSelection: { mode: "single", cellName: "mini_pic" },
		});
		expect(t.fetchImpl).toHaveBeenCalledTimes(1);
	});

	it("activates for collaboration and URL loads by file name", async () => {
		const t = setup();
		t.layout.set({
			document: doc(["mini_pic"]),
			fileName: "infinera_pic_layout_20261205.gds",
			topCellSelection: { mode: "single", cellName: "mini_pic" },
		});
		expect(t.fetchImpl).toHaveBeenCalledTimes(1);
		await t.respond();
		expect(t.session.snapshot().status).toBe("ready");
	});

	it("does nothing for layouts without a manifest", () => {
		const t = setup();
		t.layout.set({
			document: doc(["x"]),
			fileName: "unrelated.gds",
			topCellSelection: { mode: "single", cellName: "x" },
		});
		expect(t.fetchImpl).not.toHaveBeenCalled();
		expect(t.session.snapshot().status).toBe("idle");
		expect(t.session.openView()).toBe(false);
	});

	it("applies ?lvs= to the first layout only", async () => {
		const t = setup({ initialLvsUrl: "https://h/override.lvs.json" });
		t.layout.set({
			document: doc(["mini_pic"]),
			fileName: "infinera_pic_layout_20261205.gds",
			topCellSelection: { mode: "single", cellName: "mini_pic" },
		});
		expect(t.fetchImpl).toHaveBeenLastCalledWith("https://h/override.lvs.json", expect.anything());
		await t.respond();
		expect(t.session.snapshot().source?.kind).toBe("url");
		t.layout.set({
			document: doc(["mini_pic"]),
			fileName: "infinera_pic_layout_20261205.gds",
			topCellSelection: { mode: "single", cellName: "mini_pic" },
		});
		expect(t.fetchImpl).toHaveBeenLastCalledWith(
			"https://hf.example/mini.lvs.json",
			expect.anything(),
		);
	});

	it("reports a top-cell mismatch and refuses to open the view", async () => {
		const t = setup();
		t.layout.set({
			document: doc(["other", "mini_pic"]),
			fileName: "infinera_pic_layout_20261205.gds",
			topCellSelection: { mode: "single", cellName: "other" },
		});
		await t.respond();
		expect(t.session.snapshot().topCell?.state).toBe("mismatch");
		expect(t.errors).toEqual([
			'LVS manifest from Infinera 1.6 Tb/s PIC (reconstruction): The manifest top cell "mini_pic" does not match the selected top cell "other"',
		]);
		expect(t.session.openView()).toBe(false);
	});

	it("re-checks the top cell on selection changes and closes the view on a mismatch", async () => {
		const t = setup();
		const d = doc(["mini_pic", "other"]);
		t.layout.set({
			document: d,
			fileName: "infinera_pic_layout_20261205.gds",
			topCellSelection: { mode: "required" },
		});
		await t.respond();
		expect(t.session.snapshot().topCell?.state).toBe("choose");
		expect(t.errors).toEqual([]);
		t.layout.set({
			document: d,
			fileName: "infinera_pic_layout_20261205.gds",
			topCellSelection: { mode: "single", cellName: "mini_pic" },
		});
		expect(t.session.snapshot().topCell?.state).toBe("match");
		expect(t.session.openView()).toBe(true);
		t.layout.set({
			document: d,
			fileName: "infinera_pic_layout_20261205.gds",
			topCellSelection: { mode: "single", cellName: "other" },
		});
		expect(t.session.snapshot().viewOpen).toBe(false);
		expect(t.errors).toHaveLength(1);
	});

	it("resets on a new layout and discards a manifest that arrives late", async () => {
		const t = setup();
		t.layout.set({
			document: doc(["mini_pic"]),
			fileName: "infinera_pic_layout_20261205.gds",
			topCellSelection: { mode: "single", cellName: "mini_pic" },
		});
		t.layout.set({
			document: doc(["x"]),
			fileName: "unrelated.gds",
			topCellSelection: { mode: "single", cellName: "x" },
		});
		expect(t.session.snapshot().status).toBe("idle");
		await t.respond(miniText(), 0).catch(() => {});
		expect(t.session.snapshot().status).toBe("idle");
		expect(t.session.snapshot().index).toBeNull();
	});

	it("applies a dropped manifest file and reports located validation errors", async () => {
		const t = setup();
		expect(await t.session.loadFromFile(textBlob(miniText()), "a.lvs.json")).toBe(false);
		expect(t.errors[0]).toBe("Open a layout before applying an LVS manifest");
		t.layout.set({
			document: doc(["mini_pic"]),
			fileName: "unrelated.gds",
			topCellSelection: { mode: "single", cellName: "mini_pic" },
		});
		const ok = await t.session.loadFromFile(textBlob(miniText()), "a.lvs.json");
		expect(t.errors).toEqual(["Open a layout before applying an LVS manifest"]);
		expect(ok).toBe(true);
		expect(t.session.snapshot().source).toEqual({ kind: "file", label: "a.lvs.json" });
		const bad = miniRaw();
		(bad.components as Record<string, unknown>[])[0] = { id: 3 };
		expect(await t.session.loadFromFile(textBlob(JSON.stringify(bad)), "bad.lvs.json")).toBe(false);
		const last = t.errors.at(-1) ?? "";
		expect(last).toMatch(/^LVS manifest from bad\.lvs\.json: /);
		expect(last).toMatch(/components\[0\]/);
		expect(last).not.toContain("\n");
		expect(t.session.snapshot().status).toBe("error");
	});
});
