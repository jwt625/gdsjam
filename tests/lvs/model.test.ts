import { describe, expect, it } from "vitest";
import { parseManifestText } from "../../src/lib/lvs/loader";
import { buildIndex } from "../../src/lib/lvs/lvsIndex";
import {
	isPathPrefix,
	normalizePath,
	pathAncestors,
	pathError,
	pathLevel,
} from "../../src/lib/lvs/paths";
import { buildReport } from "../../src/lib/lvs/report";
import {
	breadcrumb,
	flyToPaths,
	highlightSets,
	LvsSelectionModel,
	members,
	parseSelKey,
	pathsOutsideBlock,
	schematicGroupFor,
	selectionPaths,
	selForComponent,
	selForPath,
	selKey,
} from "../../src/lib/lvs/selection";
import { decodeUrlState, encodeUrlState } from "../../src/lib/lvs/urlState";
import { miniIndex, miniRaw } from "./helpers";

const ids = (cs: { id: string }[]) => cs.map((c) => c.id);

describe("instance paths", () => {
	it("normalizes and measures levels", () => {
		expect(normalizePath("tx/mzm/")).toBe("/tx/mzm");
		expect(normalizePath("")).toBe("/");
		expect(pathLevel("/")).toBe(0);
		expect(pathLevel("/tx/mzm/mmi_in")).toBe(3);
	});
	it("validates syntax", () => {
		expect(pathError("/fill/dots@0[12,3]")).toBeNull();
		expect(pathError("/a/@2/b")).toBeNull();
		expect(pathError("a/b")).toMatch(/must start/);
		expect(pathError("/a/b[1,]")).toMatch(/malformed segment "b\[1,\]"/);
		expect(pathError("/a/x%2Fy@3")).toBeNull();
		expect(pathError("/a/b@")).toMatch(/malformed segment/);
	});
	it("lists ancestors nearest first, array-aware", () => {
		expect(pathAncestors("/fill/dots@0[12,3]")).toEqual([
			"/fill/dots@0[12,3]",
			"/fill/dots@0",
			"/fill",
			"/",
		]);
		expect(pathAncestors("/a/b@0[1,2]/c")).toEqual([
			"/a/b@0[1,2]/c",
			"/a/b@0[1,2]",
			"/a/b@0",
			"/a",
			"/",
		]);
		expect(isPathPrefix("/tx", "/tx/mzm")).toBe(true);
		expect(isPathPrefix("/tx/mz", "/tx/mzm")).toBe(false);
	});
});

describe("LVS index", () => {
	const { index } = miniIndex();
	it("indexes components, parts and hierarchy", () => {
		expect(index.compById.size).toBe(16);
		expect(ids(index.partsOf.get("mzm") ?? [])).toEqual([
			"mzm_split",
			"mzm_arm_a",
			"mzm_arm_b",
			"mzm_comb",
		]);
		expect(ids(index.hierRoots as { id: string }[])).toEqual(["die"]);
		expect(ids(index.hierChildren.get("tx") ?? [])).toEqual(["tx_laser", "tx_mod"]);
		expect(ids(index.compsUnplaced)).toEqual(["align_mark"]);
		expect(ids(index.compsUnderHier("tx_mod"))).toEqual([
			"mzm",
			"mzm_split",
			"mzm_arm_a",
			"mzm_arm_b",
			"mzm_comb",
			"tx_mpd",
			"tx_port",
		]);
		expect(index.compsUnderHier("die")).toHaveLength(15);
		expect(index.itemsByComp.get("mzm_arm_a")).toHaveLength(1);
		expect(index.groupBBox.get("tx_mod")).toEqual([120, 50, 390, 215]);
		expect(index.connectionsOut.get("rx_split")).toHaveLength(3);
	});
	it("resolves exact paths", () => {
		expect(index.resolvePath("/tx/mzm/mmi_in")).toEqual({
			hierIds: [],
			matchedPath: "/tx/mzm/mmi_in",
			componentIds: ["mzm_split"],
			layoutOnly: null,
			exact: true,
		});
	});
	it("maps deeper picks to the nearest ancestor component", () => {
		const r = index.resolvePath("/tx/mzm/arm_a/seg@2");
		expect(r?.componentIds).toEqual(["mzm_arm_a"]);
		expect(r?.exact).toBe(false);
		// arm_b is not claimed (schematic-only), so the pick maps to the enclosing MZM
		expect(index.resolvePath("/tx/mzm/arm_b")?.componentIds).toEqual(["mzm"]);
		// array element: own path first
		expect(index.resolvePath("/rx/pd_array@0[1,0]")?.componentIds).toEqual(["rx_pd2"]);
	});
	it("returns layout-only entries and null for unclaimed paths", () => {
		expect(index.resolvePath("/metal_tx/seg@3")?.layoutOnly?.kind).toBe("routing");
		expect(index.resolvePath("/rx/term@7")).toBeNull();
		expect(index.resolvePath("/nothing")).toBeNull();
	});
	it("inherits colors from the hierarchy", () => {
		expect(index.hierColor("tx_mod")).toBe("#e040fb");
		expect(index.hierColor(null)).toBe("#8a929e");
	});
});

describe("selection model", () => {
	const { index } = miniIndex();
	it("maps components to selections by mode", () => {
		expect(selForComponent(index, "mzm_arm_a", "component")).toEqual({
			type: "comp",
			key: "mzm_arm_a",
		});
		expect(selForComponent(index, "mzm_arm_a", "category")).toEqual({ type: "cat", key: "mod" });
		// parts inherit the subsystem of their top-level component
		expect(selForComponent(index, "mzm_arm_a", "subsystem")).toEqual({
			type: "hier",
			key: "tx_mod",
		});
		expect(selForComponent(index, "align_mark", "subsystem")).toEqual({
			type: "comp",
			key: "align_mark",
		});
	});
	it("computes members", () => {
		expect(ids(members(index, { type: "comp", key: "mzm" }))).toEqual([
			"mzm",
			"mzm_split",
			"mzm_arm_a",
			"mzm_arm_b",
			"mzm_comb",
		]);
		expect(ids(members(index, { type: "cat", key: "pd" }))).toEqual(["tx_mpd", "rx_pd1", "rx_pd2"]);
		expect(ids(members(index, { type: "subcat", key: "rx|pd" }))).toEqual(["rx_pd1", "rx_pd2"]);
		expect(members(index, null)).toEqual([]);
	});
	it("builds highlight sets per color, skipping unmatched members", () => {
		const sets = highlightSets(index, { type: "comp", key: "mzm" });
		expect(sets).toEqual([
			{ color: "#e040fb", paths: ["/tx/mzm", "/tx/mzm/arm_a"], style: "both" },
			{ color: "#448aff", paths: ["/tx/mzm/mmi_in", "/tx/mzm/mmi_out"], style: "both" },
		]);
		const die = highlightSets(index, { type: "hier", key: "die" });
		expect(die.map((s) => s.color).sort()).toEqual(["#69f0ae", "#e040fb", "#ff5252"]);
	});
	it("builds breadcrumbs die > subsystem > component > part", () => {
		expect(
			breadcrumb(index, { type: "comp", key: "mzm_arm_a" }).map((c) => `${c.kind}:${c.label}`),
		).toEqual([
			"die:Mini PIC",
			"subsystem:TX unit",
			"subsystem:TX modulator",
			"component:MZM",
			"part:arm A",
		]);
		expect(breadcrumb(index, { type: "subcat", key: "rx|pd" }).map((c) => c.label)).toEqual([
			"Mini PIC",
			"RX unit",
			"Photodetector",
		]);
		expect(breadcrumb(index, null).map((c) => c.label)).toEqual(["Mini PIC"]);
	});
	it("frames selections by their schematic level", () => {
		expect(schematicGroupFor(index, { type: "comp", key: "mzm" })).toBe("mzm");
		expect(schematicGroupFor(index, { type: "comp", key: "mzm_arm_a" })).toBe("mzm");
		expect(schematicGroupFor(index, { type: "comp", key: "laser_gain" })).toBe("tx_laser");
		expect(schematicGroupFor(index, { type: "comp", key: "align_mark" })).toBeNull();
		expect(schematicGroupFor(index, { type: "hier", key: "rx" })).toBe("rx");
		expect(schematicGroupFor(index, { type: "cat", key: "pd" })).toBeNull();
	});
	it("tracks hover vs pin and notifies", () => {
		const m = new LvsSelectionModel(index);
		let n = 0;
		const un = m.subscribe(() => n++);
		expect(n).toBe(1);
		m.setPin({ type: "comp", key: "mzm" });
		m.setHover({ type: "cat", key: "pd" });
		expect(m.active).toEqual({ type: "cat", key: "pd" });
		m.setHover(null);
		expect(m.active).toEqual({ type: "comp", key: "mzm" });
		m.setPin({ type: "comp", key: "mzm" }, true);
		expect(m.pin).toBeNull();
		m.setMode("category");
		expect(m.selForPath("/tx/mzm/arm_a/seg@2")).toEqual({ type: "cat", key: "mod" });
		expect(m.selForPath("/metal_tx")).toBeNull();
		const before = n;
		m.setHover(null);
		expect(n).toBe(before);
		un();
	});
	it("ignores initial pins that do not exist", () => {
		expect(new LvsSelectionModel(index, { pin: { type: "comp", key: "ghost" } }).pin).toBeNull();
	});
	it("round-trips selection keys", () => {
		expect(parseSelKey(selKey({ type: "subcat", key: "rx|pd" }))).toEqual({
			type: "subcat",
			key: "rx|pd",
		});
		expect(parseSelKey("bogus:x")).toBeNull();
		expect(parseSelKey("subcat:nopipe")).toBeNull();
	});
});

describe("correspondence report", () => {
	it("counts matched, schematic-only and layout-only", () => {
		const { index } = miniIndex();
		const r = buildReport(index);
		expect(r.totalComponents).toBe(16);
		expect(ids(r.schematicOnly)).toEqual(["mzm_arm_b", "rx_term"]);
		expect(r.matched).toHaveLength(14);
		expect(r.byMatch).toEqual({ exact: 11, alias: 2, geometry: 1, none: 2 });
		expect(r.layoutOnly.map((l) => l.kind)).toEqual(["routing", "fill", "frame"]);
		expect(r.connections).toEqual({ total: 12, bothMatched: 9, oneMatched: 3, noneMatched: 0 });
		expect(r.verified).toBe(false);
		expect(r.bySubsystem.map((s) => [s.id, s.depth, s.hasChildren])).toEqual([
			["tx", 0, true],
			["tx_laser", 1, false],
			["tx_mod", 1, false],
			["rx", 0, false],
			["", 0, false],
		]);
		const rx = r.bySubsystem.find((s) => s.id === "rx");
		expect(rx).toMatchObject({ total: 5, matched: 4 });
		const tx = r.bySubsystem.find((s) => s.id === "tx");
		expect(tx).toMatchObject({ total: 10, matched: 9 });
		expect(r.bySubsystem.at(-1)).toMatchObject({
			id: "",
			name: "No subsystem",
			total: 1,
			matched: 1,
		});
	});
	it("verifies claimed paths against a layout checker", () => {
		const { index } = miniIndex();
		const present = new Set(["/tx/mzm", "/tx/mzm/mmi_in"]);
		const r = buildReport(index, { pathExists: (p) => present.has(p) });
		expect(r.verified).toBe(true);
		expect(r.missingPaths).toHaveLength(12);
		expect(r.bySubsystem.find((s) => s.id === "tx_mod")?.missing).toBe(4);
	});
	it("lists paths claimed by several components", () => {
		const raw = miniRaw();
		const comps = raw.components as { layout: { paths: string[] } }[];
		(comps[1] as { layout: { paths: string[] } }).layout.paths = ["/tx/laser/gain"];
		const r = buildReport(buildIndex(parseManifestText(JSON.stringify(raw)).manifest));
		expect(r.sharedPaths).toEqual([
			{ path: "/tx/laser/gain", compIds: ["laser_gain", "laser_dbr_n"] },
		]);
	});
});

describe("URL state", () => {
	it("round-trips and preserves other parameters", () => {
		const q = encodeUrlState(
			{ mode: "subsystem", sel: { type: "hier", key: "tx" }, svb: [1.234, 2, 300, 150] },
			"url=x.gds",
		);
		expect(q).toBe("url=x.gds&lvsmode=subsystem&lvssel=hier%3Atx&lvssvb=1.23%2C2%2C300%2C150");
		expect(decodeUrlState(q)).toEqual({
			mode: "subsystem",
			sel: { type: "hier", key: "tx" },
			svb: [1.23, 2, 300, 150],
		});
	});
	it("drops defaults and invalid values", () => {
		expect(
			encodeUrlState(
				{ mode: "component", sel: null, svb: null },
				"lvsmode=category&lvssel=comp:a&lvssvb=0,0,1,1",
			),
		).toBe("");
		expect(decodeUrlState("lvsmode=bogus&lvssel=zzz&lvssvb=0,0,-1,1")).toEqual({});
	});
});

describe("hierarchy layout blocks (additive extension)", () => {
	const raw = miniRaw();
	const hier = raw.hierarchy as Record<string, unknown>[];
	(hier.find((h) => h.id === "tx_mod") as Record<string, unknown>).layout = {
		paths: ["/tx"],
		match: "alias",
		note: "subsystem cell",
	};
	const index = buildIndex(parseManifestText(JSON.stringify(raw)).manifest);
	it("validates and indexes block paths", () => {
		expect(index.hierById.get("tx_mod")?.layout?.paths).toEqual(["/tx"]);
		expect(index.pathToHier.get("/tx")).toEqual(["tx_mod"]);
	});
	it("highlights the block instead of members", () => {
		expect(highlightSets(index, { type: "hier", key: "tx_mod" })).toEqual([
			{ paths: ["/tx"], color: "#e040fb", style: "both" },
		]);
		expect(selectionPaths(index, { type: "hier", key: "tx_mod" })).toEqual(["/tx"]);
	});
	it("adds member paths outside the block (C4 amendment)", () => {
		const r2 = miniRaw();
		const node = (r2.hierarchy as Record<string, unknown>[]).find((h) => h.id === "tx_mod");
		expect(node).toBeDefined();
		if (node) node.layout = { paths: ["/tx/mzm"], match: "alias" };
		const i2 = buildIndex(parseManifestText(JSON.stringify(r2)).manifest);
		const sel = { type: "hier", key: "tx_mod" } as const;
		// mzm and its parts lie inside /tx/mzm; the monitor PD and the port lie outside
		expect(pathsOutsideBlock(i2, sel).sort()).toEqual(["/tx/mpd@4", "/tx/port_te"]);
		expect(selectionPaths(i2, sel).sort()).toEqual(["/tx/mpd@4", "/tx/mzm", "/tx/port_te"]);
		const sets = highlightSets(i2, sel);
		expect(sets.flatMap((s) => s.paths).sort()).toEqual(["/tx/mpd@4", "/tx/mzm", "/tx/port_te"]);
		expect(sets.every((s) => s.color === "#e040fb")).toBe(true);
		expect(pathsOutsideBlock(i2, { type: "comp", key: "mzm" })).toEqual([]);
		// fly-to frames the block only; outside members stay highlighted
		expect(flyToPaths(i2, sel)).toEqual(["/tx/mzm"]);
		expect(flyToPaths(i2, { type: "comp", key: "mzm_arm_a" })).toEqual(["/tx/mzm/arm_a"]);
	});
	it("maps unclaimed picks inside the block to the subsystem", () => {
		expect(index.resolvePath("/tx/laser/unclaimed@9")?.componentIds).toEqual([]);
		expect(selForPath(index, "/tx/laser/unclaimed@9", "component")).toEqual({
			type: "hier",
			key: "tx_mod",
		});
		// components still win at deeper levels
		expect(selForPath(index, "/tx/mzm/arm_a/seg@2", "component")).toEqual({
			type: "comp",
			key: "mzm_arm_a",
		});
	});
	it("rejects a malformed block", () => {
		const bad = miniRaw();
		(bad.hierarchy as Record<string, unknown>[])[1] = {
			...((bad.hierarchy as Record<string, unknown>[])[1] as object),
			layout: { paths: ["nope"], match: "exact" },
		};
		expect(() => parseManifestText(JSON.stringify(bad))).toThrow(
			/hierarchy\[1\]\.layout\.paths\[0\]/,
		);
	});
	it("assigns palette colors to subsystems without a color", () => {
		const r2 = miniRaw();
		for (const h of r2.hierarchy as Record<string, unknown>[]) delete h.color;
		const i2 = buildIndex(parseManifestText(JSON.stringify(r2)).manifest);
		expect(i2.hierColor("tx")).not.toBe(i2.hierColor("rx"));
		expect(i2.hierColor("die")).toBe("#8a929e");
	});
});
