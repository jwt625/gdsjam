import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
	isGzip,
	LvsLoadError,
	loadManifestFromUrl,
	parseManifestBytes,
	parseManifestText,
} from "../../src/lib/lvs/loader";
import { validateManifest } from "../../src/lib/lvs/validate";
import { miniRaw, miniText } from "./helpers";

const enc = new TextEncoder();

function errorsOf(raw: unknown) {
	return validateManifest(raw).issues.filter((i) => i.severity === "error");
}
function warningsOf(raw: unknown) {
	return validateManifest(raw).issues.filter((i) => i.severity === "warning");
}

describe("LVS manifest validation", () => {
	it("accepts the mini fixture without issues", () => {
		const r = validateManifest(miniRaw());
		expect(r.issues).toEqual([]);
		expect(r.manifest?.components).toHaveLength(16);
		expect(r.manifest?.schematic?.items.length).toBeGreaterThan(20);
	});

	it("rejects a wrong schema string", () => {
		const raw = { ...miniRaw(), schema: "gdsjam.lvs/2" };
		expect(errorsOf(raw)).toEqual([
			{ severity: "error", at: "schema", message: 'expected "gdsjam.lvs/1", got "gdsjam.lvs/2"' },
		]);
	});

	it("rejects non-object roots", () => {
		expect(errorsOf([])[0]?.message).toMatch(/must be a JSON object, got array/);
	});

	it("reports precise locations for type errors", () => {
		const raw = miniRaw();
		const comps = raw.components as Record<string, unknown>[];
		(comps[2] as Record<string, unknown>).name = 42;
		((comps[3] as Record<string, unknown>).layout as Record<string, unknown>).match = "fuzzy";
		((comps[4] as Record<string, unknown>).layout as Record<string, unknown>).paths = [
			"tx/no_slash",
		];
		const errs = errorsOf(raw);
		expect(errs).toContainEqual({
			severity: "error",
			at: "components[2].name",
			message: "expected string, got number",
		});
		expect(errs.find((e) => e.at === "components[3].layout.match")?.message).toMatch(
			/expected one of exact\|alias\|geometry\|none, got "fuzzy"/,
		);
		expect(errs.find((e) => e.at === "components[4].layout.paths[0]")?.message).toMatch(
			/must start with "\/"/,
		);
	});

	it("rejects duplicate ids and bad colors", () => {
		const raw = miniRaw();
		const comps = raw.components as Record<string, unknown>[];
		comps.push({ ...(comps[0] as object) });
		(raw.categories as Record<string, Record<string, unknown>>).laser = { name: "x", color: "red" };
		const errs = errorsOf(raw);
		expect(
			errs.some(
				(e) =>
					e.at === "components[16].id" && /duplicate component id "laser_gain"/.test(e.message),
			),
		).toBe(true);
		expect(errs.some((e) => e.at === "categories.laser.color")).toBe(true);
	});

	it("rejects hierarchy cycles", () => {
		const raw = miniRaw();
		const h = raw.hierarchy as Record<string, unknown>[];
		(h[0] as Record<string, unknown>).parent = "tx";
		expect(errorsOf(raw).some((e) => /parent cycle/.test(e.message))).toBe(true);
	});

	it("rejects malformed path segments", () => {
		const raw = miniRaw();
		const comps = raw.components as Record<string, unknown>[];
		const bad = ["/a//b", "/a/", "/a/@x", "/a/b@", "/a/[1,2]", "/a/b[1]"];
		bad.forEach((p, i) => {
			((comps[i] as Record<string, unknown>).layout as Record<string, unknown>).paths = [p];
		});
		const errs = errorsOf(raw);
		for (let i = 0; i < bad.length; i++)
			expect(errs.some((e) => e.at === `components[${i}].layout.paths[0]`)).toBe(true);
	});

	it("rejects bad schematic arrays", () => {
		const raw = miniRaw();
		const sch = raw.schematic as Record<string, unknown>;
		sch.viewBox = [0, 0, -1, 10];
		(sch.groups as Record<string, unknown>[])[0] = { id: "die", bbox: [10, 10, 0, 0] };
		const errs = errorsOf(raw);
		expect(errs.map((e) => e.at)).toEqual(
			expect.arrayContaining(["schematic.viewBox[2]", "schematic.groups[0].bbox"]),
		);
	});

	it("keeps dangling references as warnings", () => {
		const raw = miniRaw();
		(raw.connections as Record<string, unknown>[]).push({ from: "laser_gain", to: "ghost" });
		((raw.components as Record<string, unknown>[])[0] as Record<string, unknown>).category = "nope";
		((raw.components as Record<string, unknown>[])[1] as Record<string, unknown>).subsystem =
			"nowhere";
		const r = validateManifest(raw);
		expect(r.manifest).not.toBeNull();
		const w = warningsOf(raw).map((i) => `${i.at}: ${i.message}`);
		expect(w).toEqual(
			expect.arrayContaining([
				'connections[12].to: unknown component "ghost"',
				'components[0].category: unknown category "nope"',
				'components[1].subsystem: unknown hierarchy node "nowhere"; component placed at the root',
			]),
		);
		expect(r.manifest?.components[1]?.subsystem).toBeNull();
	});

	it("warns on inconsistent match fields", () => {
		const raw = miniRaw();
		const c = (raw.components as Record<string, unknown>[])[0] as Record<string, unknown>;
		c.layout = { paths: [], match: "exact" };
		expect(
			warningsOf(raw).some((w) => w.at === "components[0].layout" && /no paths/.test(w.message)),
		).toBe(true);
	});

	it("normalizes optional sections", () => {
		const raw = miniRaw();
		delete raw.connections;
		delete raw.nets;
		delete raw.layoutOnly;
		delete raw.schematic;
		const r = validateManifest(raw);
		expect(r.manifest?.connections).toEqual([]);
		expect(r.manifest?.nets).toEqual([]);
		expect(r.manifest?.layoutOnly).toEqual([]);
		expect(r.manifest?.schematic).toBeNull();
	});
});

describe("LVS manifest loader", () => {
	it("parses plain bytes", async () => {
		const r = await parseManifestBytes(enc.encode(miniText()));
		expect(r.compressed).toBe(false);
		expect(r.manifest.design.topCell).toBe("mini_pic");
	});

	it("detects and decodes gzip by magic bytes", async () => {
		const gz = new Uint8Array(gzipSync(Buffer.from(miniText())));
		expect(isGzip(gz)).toBe(true);
		const r = await parseManifestBytes(gz);
		expect(r.compressed).toBe(true);
		expect(r.manifest.components).toHaveLength(16);
	});

	it("enforces the size cap after decompression", async () => {
		const big = new Uint8Array(gzipSync(Buffer.alloc(200_000, 32)));
		expect(big.byteLength).toBeLessThan(10_000);
		await expect(parseManifestBytes(big, { maxBytes: 100_000 })).rejects.toThrow(
			/size limit of 100000 bytes/,
		);
	});

	it("enforces the size cap on raw bytes", async () => {
		await expect(parseManifestBytes(enc.encode(miniText()), { maxBytes: 100 })).rejects.toThrow(
			LvsLoadError,
		);
	});

	it("reports corrupt gzip", async () => {
		const gz = new Uint8Array(gzipSync(Buffer.from(miniText())));
		const cut = gz.slice(0, 40);
		await expect(parseManifestBytes(cut)).rejects.toThrow(/gzip data is corrupt|not valid/);
	});

	it("reports invalid JSON and invalid UTF-8", async () => {
		expect(() => parseManifestText("{nope")).toThrow(/not valid JSON/);
		await expect(parseManifestBytes(new Uint8Array([0x7b, 0xff, 0xfe]))).rejects.toThrow(/UTF-8/);
	});

	it("includes validation errors in the thrown message", () => {
		const raw = miniRaw();
		raw.components = "x";
		try {
			parseManifestText(JSON.stringify(raw));
			expect.unreachable();
		} catch (e) {
			expect(e).toBeInstanceOf(LvsLoadError);
			expect((e as Error).message).toMatch(/error: components: expected array, got string/);
		}
	});

	it("fetches from a URL and checks HTTP status and Content-Length", async () => {
		const ok = async () => new Response(miniText(), { status: 200 });
		const r = await loadManifestFromUrl("x.lvs.json", { fetchImpl: ok as typeof fetch });
		expect(r.manifest.design.name).toBe("Mini PIC (synthetic)");
		const nf = async () => new Response("", { status: 404, statusText: "Not Found" });
		await expect(loadManifestFromUrl("x", { fetchImpl: nf as typeof fetch })).rejects.toThrow(
			/HTTP 404/,
		);
		const huge = async () =>
			new Response("{}", { status: 200, headers: { "content-length": "999999999" } });
		await expect(loadManifestFromUrl("x", { fetchImpl: huge as typeof fetch })).rejects.toThrow(
			/Content-Length/,
		);
	});
});
