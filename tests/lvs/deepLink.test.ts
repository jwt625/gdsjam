import { describe, expect, it } from "vitest";
import {
	hasLvsViewParams,
	legacyLinkExample,
	searchForLayoutSource,
	startupLayout,
} from "../../src/lib/lvs/deepLink";

describe("layout source in the URL", () => {
	it("names an example and drops url, lvs and lyp; keeps the LVS view state", () => {
		const q = searchForLayoutSource(
			"?url=https%3A%2F%2Fa%2Fx.gds&lvs=https%3A%2F%2Fa%2Fx.lvs.json&lyp=y&lvssel=hier%3Aa",
			{ kind: "example", id: "infinera-pic" },
		);
		const p = new URLSearchParams(q ?? "");
		expect(p.get("example")).toBe("infinera-pic");
		expect(p.has("url") || p.has("lvs") || p.has("lyp")).toBe(false);
		expect(p.get("lvssel")).toBe("hier:a");
	});
	it("keeps lvs and lyp that were applied to the example (the link reproduces the view)", () => {
		const search = "?example=infinera-pic&lvs=%2Fm%2Fother.lvs.json&lyp=%2Fl%2Fother.lyp";
		// both applied: nothing to change
		expect(
			searchForLayoutSource(search, { kind: "example", id: "infinera-pic", lvs: true, lyp: true }),
		).toBeNull();
		// only the manifest applied: lyp dropped, lvs kept, LVS view state kept
		const p = new URLSearchParams(
			searchForLayoutSource(`${search}&lvssel=hier%3Aa&url=u`, {
				kind: "example",
				id: "infinera-pic",
				lvs: true,
			}) ?? "",
		);
		expect(p.get("lvs")).toBe("/m/other.lvs.json");
		expect(p.has("lyp") || p.has("url")).toBe(false);
		expect(p.get("lvssel")).toBe("hier:a");
		// a later example (not applied): both dropped
		const later = new URLSearchParams(
			searchForLayoutSource(search, { kind: "example", id: "other", lvs: false, lyp: false }) ?? "",
		);
		expect(later.get("example")).toBe("other");
		expect(later.has("lvs") || later.has("lyp")).toBe(false);
	});
	it("returns null when the URL already names the source", () => {
		expect(
			searchForLayoutSource("?example=a&lvsmode=category", { kind: "example", id: "a" }),
		).toBeNull();
		expect(
			searchForLayoutSource("?url=https://a/x.gds&lvs=https://a/m.lvs.json", {
				kind: "url",
				url: "https://a/x.gds",
			}),
		).toBeNull();
	});
	it("keeps lvs and lyp with a URL source and drops a stale example", () => {
		const p = new URLSearchParams(
			searchForLayoutSource("?example=old&lvs=m&lyp=l", { kind: "url", url: "https://a/x.gds" }) ??
				"",
		);
		expect(p.get("url")).toBe("https://a/x.gds");
		expect(p.get("lvs")).toBe("m");
		expect(p.get("lyp")).toBe("l");
		expect(p.has("example")).toBe(false);
	});
	it("drops every source and LVS view parameter for a local file, keeps the rest", () => {
		const q = searchForLayoutSource(
			"?example=a&url=u&lvs=m&lyp=l&lvsmode=category&lvssel=comp%3Ax&lvssvb=0,0,1,1&room=r",
			{ kind: "local" },
		);
		expect(q).toBe("room=r");
		expect(searchForLayoutSource("?embed=true", { kind: "local" })).toBeNull();
	});
});

describe("start-up links", () => {
	it("detects LVS view parameters", () => {
		expect(hasLvsViewParams("?lvssvb=1,2,3,4")).toBe(true);
		expect(hasLvsViewParams("?lvsmode=category")).toBe(true);
		expect(hasLvsViewParams("?example=a")).toBe(false);
	});
	it("room and url take precedence over example", () => {
		expect(startupLayout("?room=r&example=a")).toEqual({ kind: "none" });
		expect(startupLayout("?url=u&example=a")).toEqual({ kind: "none" });
		expect(startupLayout("?example=a&lvssel=comp%3Ax")).toEqual({ kind: "example", id: "a" });
	});
	it("an LVS selection without a source is an old link; bad selections are ignored", () => {
		expect(
			startupLayout("?lvssvb=379.5%2C-85.76%2C290%2C381.51&lvssel=subcat%3Atx1_te%7Ccombiner"),
		).toEqual({ kind: "legacy", sel: { type: "subcat", key: "tx1_te|combiner" } });
		expect(startupLayout("?lvssel=bogus")).toEqual({ kind: "none" });
		expect(startupLayout("?lvssvb=1,2,3,4")).toEqual({ kind: "none" });
		expect(startupLayout("")).toEqual({ kind: "none" });
	});
	it("an old link resolves only when exactly one example has a manifest", () => {
		expect(legacyLinkExample([{ id: "a" }, { id: "b", lvsUrl: "m" }])?.id).toBe("b");
		expect(legacyLinkExample([{ id: "a" }])).toBeNull();
		expect(
			legacyLinkExample([
				{ id: "a", lvsUrl: "m" },
				{ id: "b", lvsUrl: "n" },
			]),
		).toBeNull();
	});
	it("an old link resolves to the pinned example when several have a manifest", () => {
		const several = [
			{ id: "a", lvsUrl: "m" },
			{ id: "b", lvsUrl: "n" },
		];
		expect(legacyLinkExample(several, "b")?.id).toBe("b");
		expect(legacyLinkExample(several, "missing")).toBeNull();
		expect(legacyLinkExample([{ id: "a" }, { id: "b", lvsUrl: "m" }], "a")?.id).toBe("b");
	});
});
