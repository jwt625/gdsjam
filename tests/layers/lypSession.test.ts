import { writable } from "svelte/store";
import { describe, expect, it, vi } from "vitest";
import type { LypDocument } from "../../src/lib/layers/lyp";
import { LypSession, type LypSourceInfo } from "../../src/lib/layers/lypSession";

const LYP = `<?xml version="1.0"?><layer-properties><properties><name>WG</name><source>1/0@1</source></properties></layer-properties>`;
type Doc = { layers: Map<string, unknown>; tag: string } | null;

function doc(tag: string): NonNullable<Doc> {
	return { layers: new Map([["1:0", {}]]), tag };
}

function deferred<T>() {
	let resolve!: (v: T) => void;
	const promise = new Promise<T>((r) => {
		resolve = r;
	});
	return { promise, resolve };
}

function ok(text: string, headers: Record<string, string> = {}): Response {
	return new Response(text, { status: 200, headers });
}

function setup(opts: { initialLypUrl?: string | null; fetchImpl?: typeof fetch } = {}) {
	const layout = writable<{ document: Doc; fileName: string | null }>({
		document: null,
		fileName: null,
	});
	const loading = writable<string | null>(null);
	const applied: { tag: string; names: (string | null)[]; source: LypSourceInfo }[] = [];
	const errors: string[] = [];
	const session = new LypSession<Doc>({
		layout,
		exampleLoadingId: loading,
		examples: [
			{
				id: "with",
				name: "With file",
				url: "https://x.org/with.gds",
				isCompressed: false,
				lypUrl: "https://x.org/with.lyp",
			},
			{ id: "without", name: "No file", url: "https://x.org/without.gds", isCompressed: false },
		],
		reportError: (m) => errors.push(m),
		apply: (d, parsed: LypDocument, source) =>
			applied.push({
				tag: (d as NonNullable<Doc>).tag,
				names: parsed.entries.map((e) => e.name),
				source,
			}),
		initialLypUrl: opts.initialLypUrl ?? null,
		fetchImpl: opts.fetchImpl ?? (async () => ok(LYP)),
	});
	return { layout, loading, applied, errors, session };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("LypSession", () => {
	it("applies an example's lypUrl after its layout loads (by loading id or file name)", async () => {
		const fetchImpl = vi.fn(async () => ok(LYP));
		const t = setup({ fetchImpl });
		t.loading.set("with");
		t.layout.set({ document: doc("a"), fileName: "whatever.gds" });
		await flush();
		expect(fetchImpl).toHaveBeenCalledWith("https://x.org/with.lyp", expect.anything());
		expect(t.applied).toEqual([
			{
				tag: "a",
				names: ["WG"],
				source: { kind: "example", label: "With file", url: "https://x.org/with.lyp" },
			},
		]);
		expect(t.session.snapshot().status).toBe("ready");

		t.loading.set(null);
		t.layout.set({ document: doc("b"), fileName: "with.gds" }); // file name match (peer, ?url=)
		await flush();
		expect(t.applied.map((a) => a.tag)).toEqual(["a", "b"]);

		t.layout.set({ document: doc("c"), fileName: "without.gds" });
		await flush();
		expect(t.applied).toHaveLength(2);
		expect(t.session.snapshot().status).toBe("idle");
	});

	it("uses ?lyp= for the first layout only, ahead of the example", async () => {
		const fetchImpl = vi.fn(async () => ok(LYP));
		const t = setup({ initialLypUrl: "/fixtures/a.lyp", fetchImpl });
		t.layout.set({ document: doc("a"), fileName: "with.gds" });
		await flush();
		t.layout.set({ document: doc("b"), fileName: "with.gds" });
		await flush();
		expect(fetchImpl.mock.calls.map((c) => c[0])).toEqual([
			"/fixtures/a.lyp",
			"https://x.org/with.lyp",
		]);
		expect(t.applied.map((a) => [a.tag, a.source.kind])).toEqual([
			["a", "url"],
			["b", "example"],
		]);
	});

	it("a newer layout cancels a stale load", async () => {
		const pending = deferred<Response>();
		let signal: AbortSignal | undefined;
		const fetchImpl = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
			signal = init?.signal ?? undefined;
			return pending.promise;
		}) as unknown as typeof fetch;
		const t = setup({ fetchImpl });
		t.layout.set({ document: doc("a"), fileName: "with.gds" });
		await flush();
		t.layout.set({ document: doc("b"), fileName: "unrelated.gds" });
		expect(signal?.aborted).toBe(true);
		pending.resolve(ok(LYP));
		await flush();
		expect(t.applied).toEqual([]);
		expect(t.errors).toEqual([]);
		expect(t.session.snapshot().status).toBe("idle");
	});

	it("a file load replaces an in-flight URL load; clear() cancels", async () => {
		const pending = deferred<Response>();
		const t = setup({ fetchImpl: (async () => pending.promise) as unknown as typeof fetch });
		t.layout.set({ document: doc("a"), fileName: "with.gds" });
		await flush();
		expect(await t.session.loadFromFile(new Blob([LYP]), "mine.lyp")).toBe(true);
		pending.resolve(ok(LYP));
		await flush();
		expect(t.applied.map((a) => a.source.label)).toEqual(["mine.lyp"]);

		const pending2 = deferred<Response>();
		const t2 = setup({ fetchImpl: (async () => pending2.promise) as unknown as typeof fetch });
		t2.layout.set({ document: doc("a"), fileName: "with.gds" });
		await flush();
		t2.session.clear();
		pending2.resolve(ok(LYP));
		await flush();
		expect(t2.applied).toEqual([]);
	});

	it("reports HTTP, size and parse errors with the source label", async () => {
		const t = setup({
			fetchImpl: (async () =>
				new Response("", { status: 404, statusText: "Not Found" })) as typeof fetch,
		});
		t.layout.set({ document: doc("a"), fileName: "with.gds" });
		await flush();
		expect(t.errors).toEqual(["Layer properties from With file: HTTP 404 Not Found"]);
		expect(t.session.snapshot()).toMatchObject({ status: "error", error: "HTTP 404 Not Found" });

		const big = setup({
			fetchImpl: (async () => ok(LYP, { "content-length": "99999999" })) as typeof fetch,
		});
		big.layout.set({ document: doc("a"), fileName: "with.gds" });
		await flush();
		expect(big.errors[0]).toMatch(/above the 2,097,152 byte limit/);

		expect(await t.session.loadFromFile(new Blob(["<nope"]), "bad.lyp")).toBe(false);
		expect(t.errors[1]).toMatch(/^Layer properties from bad.lyp: not a valid XML file/);
	});

	it("needs a layout before a file applies", async () => {
		const t = setup();
		expect(await t.session.loadFromFile(new Blob([LYP]), "a.lyp")).toBe(false);
		expect(t.errors).toEqual(["Open a layout before applying layer properties"]);
	});
});
