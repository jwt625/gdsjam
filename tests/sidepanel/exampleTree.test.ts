import { describe, expect, it } from "vitest";
import {
	buildExampleTree,
	type ExampleFolderNode,
	exampleMatches,
	flattenExampleTree,
	formatExampleSize,
} from "../../src/components/sidepanel/examples/exampleTree";
import { EXAMPLES } from "../../src/lib/examples/examples";
import type { Example } from "../../src/lib/examples/types";

function example(id: string, folder?: string, extra: Partial<Example> = {}): Example {
	return {
		id,
		name: id,
		description: "",
		category: "demo",
		source: "other",
		attribution: "",
		sourceUrl: "https://example.com",
		license: "MIT",
		url: `https://example.com/${id}.gds`,
		fileSizeMB: 0.1,
		isCompressed: false,
		folder,
		...extra,
	};
}

describe("buildExampleTree", () => {
	const list = [
		example("a", "photonics/gdsfactory"),
		example("b", "digital/tinytapeout"),
		example("c", "photonics/reconstructions", { name: "Infinera PIC" }),
		example("d", "photonics"),
		example("e"),
	];

	it("nests folders in first-appearance order, folders before examples, with counts", () => {
		const root = buildExampleTree(list);
		const names = root.children.map((n) => (n.kind === "folder" ? `${n.name}/` : n.example.id));
		expect(names).toEqual(["photonics/", "digital/", "e"]);
		const photonics = root.children[0] as ExampleFolderNode;
		expect(photonics.count).toBe(3);
		expect(
			photonics.children.map((n) => (n.kind === "folder" ? `${n.name}/` : n.example.id)),
		).toEqual(["gdsfactory/", "reconstructions/", "d"]);
		expect(root.count).toBe(5);
	});

	it("filters by query and drops empty folders", () => {
		const root = buildExampleTree(list, "infinera");
		expect(root.count).toBe(1);
		const rows = flattenExampleTree(root, new Set());
		expect(rows.map((r) => (r.node.kind === "folder" ? r.node.path : r.node.example.id))).toEqual([
			"photonics",
			"photonics/reconstructions",
			"c",
		]);
		expect(rows.map((r) => r.depth)).toEqual([0, 1, 2]);
	});

	it("hides children of collapsed folders", () => {
		const rows = flattenExampleTree(buildExampleTree(list), new Set(["photonics"]));
		expect(rows.map((r) => (r.node.kind === "folder" ? r.node.path : r.node.example.id))).toEqual([
			"photonics",
			"digital",
			"digital/tinytapeout",
			"b",
			"e",
		]);
	});

	it("matches every term across name, description, attribution, folder and license", () => {
		const ex = example("x", "digital/ihp", { attribution: "Symbiotic EDA", license: "GPL-3.0" });
		expect(exampleMatches(ex, "ihp symbiotic")).toBe(true);
		expect(exampleMatches(ex, "gpl")).toBe(true);
		expect(exampleMatches(ex, "ihp photonics")).toBe(false);
		expect(exampleMatches(ex, "   ")).toBe(true);
	});

	it("formats sizes", () => {
		expect(formatExampleSize(0.115)).toBe("115 KB");
		expect(formatExampleSize(2.04)).toBe("2.04 MB");
	});
});

describe("example metadata", () => {
	it("gives every example a unique id and a folder", () => {
		expect(new Set(EXAMPLES.map((e) => e.id)).size).toBe(EXAMPLES.length);
		for (const e of EXAMPLES) {
			expect(e.folder, e.id).toMatch(/^[a-z0-9-]+(\/[a-z0-9-]+)*$/);
		}
	});

	it("uses https URLs, and lvsUrl only where a manifest exists", () => {
		for (const e of EXAMPLES) {
			expect(e.url.startsWith("https://"), e.id).toBe(true);
			if (e.lvsUrl) expect(e.lvsUrl, e.id).toMatch(/^https:\/\/.+\.lvs\.json$/);
		}
		expect(EXAMPLES.filter((e) => e.lvsUrl).map((e) => e.id)).toEqual([
			"akazawa2026-ingaasp-si-mesh",
			"ashtiani2022-si-photonic-dnn",
			"catalalahoz2026-bto-fppga",
			"catalalahoz2026a-si-nonuniform-mesh",
			"chen2011a-sin-awg-40ch-rx",
			"chen2012a-si-8x8-switch",
			"chen2015a-si-bidir-awg-pdm-demux",
			"ding2017-inp-4x4-mzi-soa-switch",
			"doerr2009-si-coherent-rx",
			"doerr2011b-si-mcf-diversity-rx",
			"doerr2015-si-dqpsk-rx",
			"fandino2016-inp-mwp-filter",
			"fu2023-sin-thin-clos-awgr-32x32",
			"gehl2017-si-awg-1ghz",
			"geravand2025-si-mrm-iq-tx",
			"guo2017a-si-16x16-dr-mzi-switch",
			"harris2017-si-26-mode-processor",
			"hu2025a-mems-benes-switch",
			"hulme2015-si-iii-v-beam-scanner",
			"ikeda2020-si-wss-16ch",
			"infinera-pic",
			"jayatilleka2019-si-16x16-ring-switch",
			"liu2023-tfln-wdm-tx",
			"lu2015d-si-4x4-benes-switch",
			"dasmahapatra2014-si-8x7-crosspoint",
			"yu2025c-si-sin-8x8x2-crossbar",
			"doerr2011d-inp-dp-coherent-rx",
			"bundalo2022-si-4ch-transceiver",
			"geravand2025a-si-oband-mrm-iq-tx",
			"lee2022-inp-dual-laser-thz",
			"rhee2020-si-64ch-opa",
			"wang2017e-si-delay-line",
			"wang2023m-si-mwp-filter",
			"ma2015-si-pi-wdm-rx",
			"murakowski2024-si-awg",
			"poet-100g-cwdm4-tx",
			"poet-1p6t-2xfr4-rx",
			"poet-1p6t-2xfr4-tx",
			"poet-1p6t-dr8-tx",
			"poet-1p6t-dr8-rx",
			"poet-400g-fr4-tx",
			"poet-800g-2xfr4-rx",
			"ribeiro2020-si-1x16-splitter-tree",
			"rizzo2023-kerr-dwdm-rx",
			"rizzo2023-kerr-dwdm-tx",
			"rombouts2024-inp-bs-switch",
			"rombouts2025-inp-8x8-bs-switch",
			"stabile2016-inp-4x4-ring-switch",
			"tanizawa2015-si-32x32-piloss-switch",
			"xu2026e-si-vector-opa",
			"yao2026a-sin-4ch-7bit-delay-line",
			"ye2023a-sin-si-64ch-opa",
			"yu2013-si-awgr-8x8-switch",
		]);
	});

	it("describes the Infinera reconstruction", () => {
		const infinera = EXAMPLES.find((e) => e.id === "infinera-pic");
		expect(infinera).toMatchObject({
			category: "photonics",
			folder: "photonics/reconstructions",
			source: "other",
			license: "derived reconstruction, educational use",
			url: "https://huggingface.co/datasets/jwt625/gdsii/resolve/main/infinera_pic_layout_20261205.gds",
			lvsUrl:
				"https://huggingface.co/datasets/jwt625/gdsii/resolve/main/infinera_pic_layout_20261205.lvs.json",
			fileSizeMB: 2.15,
			isCompressed: false,
		});
		expect(infinera?.attribution).toContain("evilmonkeyz");
		expect(infinera?.attribution).toContain("outside5sigma.com");
	});
});
