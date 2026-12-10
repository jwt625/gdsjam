/**
 * postMessage bridge for iframe embeds (DevLog-008-23): the original `loadFile` / `getState`
 * messages keep their shape; `loadFile` side files, `openExample`, `lvsSelect` and the outgoing
 * `lvsSelection` are validated here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	EmbedAPI,
	type EmbedAPIInitOptions,
	parseLvsSelectMessage,
} from "../../src/lib/embed/EmbedAPI";

const STATE = { fileName: "a.gds", isLoading: false, progress: 100, message: "", error: null };

let api: EmbedAPI;
let opts: { [K in keyof EmbedAPIInitOptions]-?: ReturnType<typeof vi.fn> };
let posted: unknown[];

/** Deliver a message as the parent page would and let the async handler run. */
async function send(data: unknown): Promise<void> {
	window.dispatchEvent(new MessageEvent("message", { data }));
	await new Promise((r) => setTimeout(r, 0));
}

function errors(): string[] {
	return posted
		.filter(
			(m): m is { type: string; message: string } =>
				(m as { type: string }).type === "gdsjam:error",
		)
		.map((m) => m.message);
}

beforeEach(() => {
	posted = [];
	// jsdom: window.parent is window; capture instead of re-dispatching to ourselves
	vi.spyOn(window, "postMessage").mockImplementation((msg: unknown) => {
		posted.push(msg);
	});
	opts = {
		loadUrl: vi.fn(async () => {}),
		getState: vi.fn(() => STATE),
		openExample: vi.fn(async () => {}),
		lvsSelect: vi.fn(),
	};
	api = new EmbedAPI();
	api.init(opts as unknown as EmbedAPIInitOptions);
});

afterEach(() => {
	api.destroy();
	vi.restoreAllMocks();
});

describe("existing messages", () => {
	it("loadFile with only a url calls the loader with the url alone", async () => {
		await send({ type: "gdsjam:loadFile", url: "https://x.test/a.gds" });
		expect(opts.loadUrl).toHaveBeenCalledTimes(1);
		expect(opts.loadUrl.mock.calls[0]).toEqual(["https://x.test/a.gds"]);
	});

	it("loadFile without a url reports an error", async () => {
		await send({ type: "gdsjam:loadFile" });
		expect(opts.loadUrl).not.toHaveBeenCalled();
		expect(errors()).toEqual(["Invalid loadFile request: missing url"]);
	});

	it("getState answers with the viewer state", async () => {
		await send({ type: "gdsjam:getState" });
		expect(posted).toEqual([{ type: "gdsjam:state", state: STATE }]);
	});

	it("ignores foreign messages", async () => {
		await send("hello");
		await send({ foo: 1 });
		await send({ type: "other:thing" });
		expect(posted).toEqual([]);
		expect(opts.loadUrl).not.toHaveBeenCalled();
	});
});

describe("loadFile side files", () => {
	it("passes lvsUrl and lypUrl", async () => {
		await send({
			type: "gdsjam:loadFile",
			url: "https://x.test/a.gds",
			lvsUrl: "https://x.test/a.lvs.json",
			lypUrl: "https://x.test/a.lyp",
		});
		expect(opts.loadUrl.mock.calls[0]).toEqual([
			"https://x.test/a.gds",
			{ lvsUrl: "https://x.test/a.lvs.json", lypUrl: "https://x.test/a.lyp" },
		]);
	});

	it("passes only the side file given", async () => {
		await send({ type: "gdsjam:loadFile", url: "u.gds", lvsUrl: "m.lvs.json" });
		expect(opts.loadUrl.mock.calls[0]).toEqual(["u.gds", { lvsUrl: "m.lvs.json" }]);
	});

	it("rejects empty or non-string side files", async () => {
		await send({ type: "gdsjam:loadFile", url: "u.gds", lvsUrl: "" });
		await send({ type: "gdsjam:loadFile", url: "u.gds", lypUrl: 3 });
		expect(opts.loadUrl).not.toHaveBeenCalled();
		expect(errors()).toHaveLength(2);
	});
});

describe("openExample", () => {
	it("opens the example by id", async () => {
		await send({ type: "gdsjam:openExample", id: "infinera-pic" });
		expect(opts.openExample).toHaveBeenCalledWith("infinera-pic");
	});

	it("reports a missing id", async () => {
		await send({ type: "gdsjam:openExample" });
		expect(opts.openExample).not.toHaveBeenCalled();
		expect(errors()).toEqual(["Invalid openExample request: missing id"]);
	});
});

describe("lvsSelect", () => {
	it("passes a parsed selection and mode", async () => {
		await send({ type: "gdsjam:lvsSelect", sel: "comp:tx1_gain", mode: "category" });
		expect(opts.lvsSelect).toHaveBeenCalledWith({
			sel: { type: "comp", key: "tx1_gain" },
			mode: "category",
		});
	});

	it("null clears the selection", async () => {
		await send({ type: "gdsjam:lvsSelect", sel: null });
		expect(opts.lvsSelect).toHaveBeenCalledWith({ sel: null });
	});

	it("reports invalid requests", async () => {
		await send({ type: "gdsjam:lvsSelect", sel: "tx1_gain" });
		await send({ type: "gdsjam:lvsSelect", mode: "everything" });
		await send({ type: "gdsjam:lvsSelect" });
		expect(opts.lvsSelect).not.toHaveBeenCalled();
		expect(errors()).toHaveLength(3);
	});
});

describe("outgoing", () => {
	it("rendered carries the file name", () => {
		api.notifyRendered("a.gds");
		expect(posted).toEqual([{ type: "gdsjam:rendered", fileName: "a.gds" }]);
	});

	it("lvsSelection carries the lvssel value and mode", () => {
		api.notifyLvsSelection("subcat:tx1_te|combiner", "subsystem");
		api.notifyLvsSelection(null, "component");
		expect(posted).toEqual([
			{ type: "gdsjam:lvsSelection", sel: "subcat:tx1_te|combiner", mode: "subsystem" },
			{ type: "gdsjam:lvsSelection", sel: null, mode: "component" },
		]);
	});
});

describe("parseLvsSelectMessage", () => {
	it("accepts every selection kind", () => {
		expect(parseLvsSelectMessage({ sel: "cat:dbr" })).toEqual({ sel: { type: "cat", key: "dbr" } });
		expect(parseLvsSelectMessage({ sel: "hier:tx1_te" })).toEqual({
			sel: { type: "hier", key: "tx1_te" },
		});
		expect(parseLvsSelectMessage({ sel: "subcat:tx1_te|combiner", mode: "subsystem" })).toEqual({
			sel: { type: "subcat", key: "tx1_te|combiner" },
			mode: "subsystem",
		});
		expect(parseLvsSelectMessage({ sel: "" })).toEqual({ sel: null });
		expect(parseLvsSelectMessage({ mode: "component" })).toEqual({ mode: "component" });
	});

	it("rejects malformed values", () => {
		expect(typeof parseLvsSelectMessage({ sel: "subcat:no_pipe" })).toBe("string");
		expect(typeof parseLvsSelectMessage({ sel: 5 })).toBe("string");
		expect(typeof parseLvsSelectMessage({ mode: 1 })).toBe("string");
		expect(typeof parseLvsSelectMessage({})).toBe("string");
	});
});
