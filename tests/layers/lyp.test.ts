import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
	describeXmlError,
	isLypFileName,
	LYP_MAX_BYTES,
	LypParseError,
	lypParamFromSearch,
	parseLyp,
	parseLypColor,
	parseLypSource,
	utf8ByteLength,
} from "../../src/lib/layers/lyp";

const fixture = (name: string) =>
	readFileSync(resolve(process.cwd(), "tests/layers/lyp-fixtures", name), "utf8");
const infinera = () =>
	readFileSync(resolve(process.cwd(), "tests/fixtures/devlog-008/infinera_pic.lyp"), "utf8");

describe("parseLypSource", () => {
	it("reads L/D with and without cell-view qualifiers", () => {
		expect(parseLypSource("1/0@1")).toMatchObject({
			layer: 1,
			datatype: 0,
			cellView: 1,
			supported: true,
		});
		expect(parseLypSource("41/0")).toMatchObject({
			layer: 41,
			datatype: 0,
			cellView: null,
			supported: true,
		});
		expect(parseLypSource(" 3/6 @ * ")).toMatchObject({
			layer: 3,
			datatype: 6,
			cellView: "*",
			supported: true,
		});
	});
	it("reads wildcards", () => {
		expect(parseLypSource("*/7@1")).toMatchObject({ layer: null, datatype: 7, supported: true });
		expect(parseLypSource("5/*")).toMatchObject({ layer: 5, datatype: null, supported: true });
		expect(parseLypSource("*/*@*")).toMatchObject({ layer: null, datatype: null, supported: true });
		expect(parseLypSource("@1")).toMatchObject({
			layer: null,
			datatype: null,
			cellView: 1,
			supported: true,
		});
	});
	it("ignores a leading layer name", () => {
		expect(parseLypSource("METAL1 7/2@1")).toMatchObject({
			layer: 7,
			datatype: 2,
			supported: true,
		});
	});
	it("rejects forms it cannot match, with a reason", () => {
		for (const raw of ["", "METAL1", "10-12/0", "1/0@1 (r90)", "1/0@1 #1..2", "1/0 {TOP}"]) {
			const s = parseLypSource(raw);
			expect(s.supported, raw).toBe(false);
			expect(s.reason, raw).toBeTruthy();
		}
		expect(parseLypSource("1/0@2")).toMatchObject({ supported: false, cellView: 2 });
	});
});

describe("parseLypColor", () => {
	it("accepts #rrggbb and #aarrggbb", () => {
		expect(parseLypColor("#ff8000")).toBe(0xff8000);
		expect(parseLypColor("#80FF8000")).toBe(0xff8000);
		expect(parseLypColor("red")).toBeNull();
		expect(parseLypColor("#12345")).toBeNull();
	});
});

describe("parseLyp: file saved by KLayout 0.30.5", () => {
	const doc = parseLyp(fixture("klayout_saved.lyp"));

	it("flattens groups in file order and keeps the group path", () => {
		expect(doc.entries.map((e) => e.name)).toEqual([
			"WG",
			"Slab 150",
			"Deep etch",
			"M1",
			"M2",
			"M3",
			"Die outline",
			"Device recognition",
			"Datatype 7 wildcard",
			"Second layout layer",
		]);
		const m3 = doc.entries.find((e) => e.name === "M3");
		expect(m3?.group).toBe("Metals / Top metal");
		expect(doc.entries.find((e) => e.name === "M1")?.group).toBe("Metals");
		expect(doc.entries[0]?.group).toBeNull();
		expect(doc.diagnostics.groupCount).toBe(2);
	});

	it("reads colors, patterns, flags and width", () => {
		const slab = doc.entries[1];
		expect(slab).toMatchObject({
			fillColor: 0x80ff80,
			frameColor: 0x008000,
			pattern: "I9",
			transparent: true,
			width: 2,
			visible: true,
			valid: true,
		});
		const deep = doc.entries[2];
		expect(deep?.frameColor).toBeNull();
		expect(deep?.pattern).toBe("C0");
		expect(doc.entries.find((e) => e.name === "Die outline")?.visible).toBe(false);
		expect(doc.entries.find((e) => e.name === "Device recognition")?.valid).toBe(false);
		expect(doc.entries[0]?.width).toBeNull();
	});

	it("reads custom patterns: C<n> = order n+1, rows top first", () => {
		expect(doc.customPatterns.map((p) => [p.id, p.order, p.name, p.width, p.height])).toEqual([
			["C0", 1, "checker 4", 4, 4],
			["C1", 2, "bars", 2, 8],
		]);
		expect(doc.customPatterns[1]?.rows[4]).toBe("**");
		expect(doc.entries.find((e) => e.name === "M2")?.pattern).toBe("C1");
	});

	it("locates entries by line and counts KLayout fields it does not use", () => {
		expect(doc.entries[0]?.line).toBe(3);
		expect(doc.entries.find((e) => e.name === "M1")?.line).toBe(74);
		expect(doc.diagnostics.unknownCount).toBe(0);
		expect(doc.diagnostics.ignoredFields["fill-brightness"]).toBeGreaterThan(0);
		// the @2 entry is the only warning
		expect(doc.diagnostics.warnings).toHaveLength(1);
		expect(doc.diagnostics.warnings[0]?.message).toMatch(/@2/);
	});
});

describe("parseLyp: Infinera file (W11)", () => {
	const doc = parseLyp(infinera());
	it("has 26 named entries in 4 groups with 6 hidden layers", () => {
		expect(doc.entries).toHaveLength(26);
		expect(new Set(doc.entries.map((e) => e.group))).toEqual(
			new Set(["Optical", "Active and doping", "Metal and via", "Die and markers"]),
		);
		const hidden = doc.entries
			.filter((e) => !(e.visible && e.valid))
			.map((e) => `${e.source.layer}/${e.source.datatype}`)
			.sort();
		expect(hidden).toEqual(["83/0", "84/0", "85/0", "87/0", "88/0", "90/0"]);
		expect(doc.entries.every((e) => e.name && e.source.supported)).toBe(true);
		expect(doc.entries.find((e) => e.source.layer === 64)?.width).toBe(2);
		expect(doc.diagnostics.warnings).toEqual([]);
		expect(doc.diagnostics.unknownCount).toBe(0);
	});
});

describe("parseLyp: field validation", () => {
	const doc = parseLyp(fixture("malformed-fields.lyp"));
	it("keeps the entry, unsets bad fields and reports each with its line", () => {
		const bad = doc.entries[0];
		expect(bad).toMatchObject({
			name: "Bad fields",
			fillColor: null,
			frameColor: null,
			pattern: null,
			visible: true,
			width: null,
		});
		const lines3 = doc.diagnostics.warnings.filter((w) => w.line === 3).map((w) => w.message);
		expect(lines3).toHaveLength(5);
		expect(lines3.join("\n")).toMatch(/fill-color.*red/);
		expect(lines3.join("\n")).toMatch(/visible.*maybe/);
	});
	it("counts unknown fields", () => {
		expect(doc.diagnostics.unknownFields).toEqual({ colour: 1, frobnicate: 1 });
		expect(doc.diagnostics.unknownCount).toBe(2);
	});
	it("skips malformed custom patterns and unsets references to missing ones", () => {
		expect(doc.customPatterns).toEqual([]);
		expect(doc.entries[1]?.pattern).toBeNull();
		const msgs = doc.diagnostics.warnings.map((w) => `${w.line}: ${w.message}`).join("\n");
		expect(msgs).toMatch(/^19: custom pattern 1/m);
		expect(msgs).toMatch(/^26: custom pattern 2/m);
		expect(msgs).toMatch(/^13: <dither-pattern> C7/m);
	});
});

describe("parseLyp: file-level errors", () => {
	it("rejects malformed XML", () => {
		expect(() => parseLyp(fixture("not-xml.lyp"))).toThrow(LypParseError);
		expect(() => parseLyp(fixture("not-xml.lyp"))).toThrow(/not a valid XML file/);
	});
	it("rejects other XML roots and empty input", () => {
		expect(() => parseLyp("<svg/>")).toThrow(/root element is <svg>/);
		expect(() => parseLyp("   ")).toThrow(/empty/);
	});
	it("enforces the size cap", () => {
		const text = fixture("klayout_saved.lyp");
		expect(() => parseLyp(text, { maxBytes: 100 })).toThrow(/above the 100 byte limit/);
		expect(LYP_MAX_BYTES).toBe(2 * 1024 * 1024);
		expect(utf8ByteLength("aé中\u{1f600}")).toBe(1 + 2 + 3 + 4);
	});
	it("uses the first tab of a tabbed file", () => {
		const doc = parseLyp(fixture("tabs.lyp"));
		expect(doc.entries.map((e) => e.name)).toEqual(["Tab one layer"]);
		expect(doc.diagnostics.extraTabs).toBe(1);
		expect(doc.diagnostics.warnings[0]?.message).toMatch(/first of 2 layer tabs/);
	});
	it("inherits group colors and hides members of a hidden group", () => {
		const doc = parseLyp(`<?xml version="1.0"?>
<layer-properties>
 <properties>
  <fill-color>#abcdef</fill-color>
  <dither-pattern>I3</dither-pattern>
  <visible>false</visible>
  <name>G</name>
  <source>*/*@*</source>
  <group-members><name>a</name><source>1/0</source></group-members>
  <group-members><fill-color>#000001</fill-color><name>b</name><source>2/0</source></group-members>
 </properties>
</layer-properties>`);
		expect(doc.entries.map((e) => [e.name, e.fillColor, e.pattern, e.visible])).toEqual([
			["a", 0xabcdef, "I3", false],
			["b", 0x000001, "I3", false],
		]);
	});
});

describe("helpers", () => {
	it("recognises .lyp names and the lyp query parameter", () => {
		expect(isLypFileName("a.LYP")).toBe(true);
		expect(isLypFileName("a.lyp.gz")).toBe(false);
		expect(lypParamFromSearch("?lyp=https%3A%2F%2Fx.org%2Fa.lyp")).toBe("https://x.org/a.lyp");
		expect(lypParamFromSearch("?lyp=/fixtures/a.lyp")).toBe("/fixtures/a.lyp");
		expect(lypParamFromSearch("?lyp=//evil.org/a.lyp")).toBeNull();
		expect(lypParamFromSearch("?lyp=javascript:alert(1)")).toBeNull();
		expect(lypParamFromSearch("")).toBeNull();
	});
});

describe("describeXmlError", () => {
	it("shortens browser parser messages to line, column and reason", () => {
		expect(
			describeXmlError(
				"This page contains the following errors:error on line 1 at column 31: Premature end of data in tag properties line 1\nBelow is a rendering of the page up to the first error.",
			),
		).toEqual({ line: 1, detail: "column 31: Premature end of data in tag properties line 1" });
		expect(
			describeXmlError(
				"XML Parsing Error: no root element found\nLocation: blob:x\nLine Number 4, Column 2:",
			),
		).toEqual({ line: 4, detail: "column 2: no root element found" });
	});
});
