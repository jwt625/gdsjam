#!/usr/bin/env node
/**
 * Generate the TypeScript-side golden instance-path list (DevLog-008 C1) from
 * the Infinera reconstruction GDS. The Python exporter (W5) produces the same
 * list independently; the orchestrator diffs the two.
 *
 * Usage: node scripts/devlog-008/geometry-golden-paths.mjs --gds <layout.gds> [--top infinera_pic] [--count 60]
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { argument, repositoryRoot, withModules } from "./geometry-vite-loader.mjs";

const gdsPath = argument("--gds");
if (!gdsPath) throw new Error("--gds <layout.gds> is required");
const topName = argument("--top", "infinera_pic");
const target = Number(argument("--count", "60"));
const output = resolve(
	repositoryRoot,
	argument("--out", "tests/fixtures/devlog-008/infinera_golden_paths.ts.json"),
);

const bytes = new Uint8Array(await readFile(gdsPath));
const localDate = () => {
	const now = new Date();
	return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
const sha256 = createHash("sha256").update(bytes).digest("hex");

await withModules(
	["/src/lib/geometry/binaryReader.ts", "/src/lib/geometry/instancePath.ts"],
	async ({ readGDSGeometry }, paths) => {
		const geometry = readGDSGeometry(bytes);
		const topCellId = geometry.idByName.get(topName);
		if (topCellId === undefined) throw new Error(`top cell ${topName} not found`);

		// Depth-first occurrence enumeration (SREF and whole AREF occurrences; array elements sampled below).
		const occurrences = [];
		const visit = (cellId, path, level) => {
			for (const child of paths.childrenOf(geometry, cellId, path)) {
				if (child.childCellId === 0xffffffff) continue;
				const resolved = paths.resolveInstancePath(geometry, topCellId, child.path);
				if (!resolved.ok) throw new Error(`${child.path}: ${resolved.error}`);
				const w = resolved.value.worldAffine;
				const mirrored = w[0] * w[3] - w[1] * w[2] < 0;
				const segment = child.segment;
				occurrences.push({
					path: child.path,
					level: level + 1,
					cellId: child.childCellId,
					isArray: child.isArray,
					cols: child.cols,
					rows: child.rows,
					mirrored,
					unnamed: segment.startsWith("@"),
					duplicateName: !segment.startsWith("@") && segment.includes("@"),
				});
				// Descend through element [0,0] of an array (a whole-array segment must be last).
				visit(child.childCellId, child.isArray ? `${child.path}[0,0]` : child.path, level + 1);
			}
		};
		visit(topCellId, "/", 0);

		const chosen = new Map();
		const pick = (path, category) => {
			if (chosen.size >= target || chosen.has(path)) return;
			chosen.set(path, category);
		};
		const spread = (list, count, category) => {
			if (list.length === 0) return;
			const step = list.length / count;
			for (let i = 0; i < count && i < list.length; i++)
				pick(list[Math.floor(i * step)].path, category);
		};

		pick("/", "top");
		for (const required of ["/lo1", "/tx1/mod_tm"]) {
			if (occurrences.some((o) => o.path === required)) pick(required, "required-mirrored");
		}
		spread(
			occurrences.filter((o) => o.level === 1 && !o.unnamed),
			10,
			"level-1-named",
		);
		spread(
			occurrences.filter((o) => o.mirrored),
			8,
			"mirrored",
		);
		spread(
			occurrences.filter((o) => o.unnamed && !o.isArray),
			6,
			"unnamed",
		);
		spread(
			occurrences.filter((o) => o.duplicateName),
			4,
			"duplicate-name",
		);
		const arrays = occurrences.filter((o) => o.isArray);
		spread(arrays, 4, "aref-whole");
		const bigArrays = [...arrays].sort(
			(a, b) => b.cols * b.rows - a.cols * a.rows || (a.path < b.path ? -1 : 1),
		);
		const arrayCells = new Set();
		const distinctBigArrays = bigArrays.filter(
			(a) => !arrayCells.has(a.cellId) && arrayCells.add(a.cellId),
		);
		for (const a of distinctBigArrays.slice(0, 2)) {
			pick(`${a.path}[0,0]`, "aref-element");
			pick(`${a.path}[${a.cols - 1},${a.rows - 1}]`, "aref-element");
			pick(`${a.path}[${Math.floor(a.cols / 2)},${Math.floor(a.rows / 2)}]`, "aref-element");
		}
		const maxLevel = Math.max(...occurrences.map((o) => o.level));
		spread(
			occurrences.filter((o) => o.level === maxLevel),
			4,
			"deepest",
		);
		spread(
			occurrences.filter((o) => o.level === maxLevel - 1),
			3,
			"deep",
		);
		for (let level = 2; level < maxLevel - 1 && chosen.size < target; level++) {
			spread(
				occurrences.filter((o) => o.level === level),
				3,
				`level-${level}`,
			);
		}
		// Fill the rest with the first occurrence of distinct cells, spread over the depth-first order.
		const seenCells = new Set(
			[...chosen.keys()].map((path) => {
				const r = paths.resolveInstancePath(geometry, topCellId, path);
				return r.ok ? r.value.cellId : -1;
			}),
		);
		const distinct = occurrences.filter((o) => !seenCells.has(o.cellId) && seenCells.add(o.cellId));
		spread(distinct, target - chosen.size, "distinct-cell");
		for (const o of distinct) pick(o.path, "distinct-cell");

		const entries = [];
		for (const [path, category] of chosen) {
			const resolved = paths.resolveInstancePath(geometry, topCellId, path);
			if (!resolved.ok) throw new Error(`${path}: ${resolved.error}`);
			const value = resolved.value;
			const bbox = paths.occurrenceBBox(geometry, value);
			const w = value.worldAffine;
			entries.push({
				path: value.path,
				level: value.level,
				cellName: geometry.cellNames[value.cellId],
				category,
				mirrored: w[0] * w[3] - w[1] * w[2] < 0,
				wholeArray: value.wholeArray,
				worldBBoxDBU: [...bbox],
			});
		}
		entries.sort((a, b) => a.level - b.level || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

		const levels = {};
		for (const o of occurrences) levels[o.level] = (levels[o.level] ?? 0) + 1;
		const document = {
			schema: "gdsjam.golden-paths/1",
			generator: "gdsjam scripts/devlog-008/geometry-golden-paths.mjs (TypeScript geometry store)",
			generatedAt: localDate(),
			source: { file: "outputs/layout.gds", bytes: bytes.byteLength, sha256 },
			topCell: topName,
			metersPerDBU: geometry.units.metersPerDBU,
			conventions: {
				segment:
					"unique instance name | name@ordinal (duplicated name) | @ordinal (unnamed); ordinal = 0-based SREF/AREF record index in the parent cell",
				instanceName: "PROPVALUE of PROPATTR 0 on SREF/AREF (kfactory PROPID.NAME)",
				encoding:
					"instance names are percent-encoded in segments: % / [ ] @ as %25 %2F %5B %5D %40; nothing else is escaped",
				arrayElement:
					"[col,row], 0-based; an AREF segment without suffix addresses the whole array",
				level0: "/",
				worldBBox:
					"occurrence subtree bbox in top-cell DBU: shapes and TEXT origins, child bboxes transformed by the composed world transform; [minX, minY, maxX, maxY]",
			},
			occurrenceCounts: { total: occurrences.length, byLevel: levels },
			paths: entries,
		};
		await mkdir(dirname(output), { recursive: true });
		await writeFile(output, `${JSON.stringify(document, null, "\t")}\n`);
		console.log(
			`wrote ${entries.length} paths to ${output}; occurrences ${occurrences.length}, max level ${maxLevel}`,
		);
		const categories = {};
		for (const e of entries) categories[e.category] = (categories[e.category] ?? 0) + 1;
		console.log(categories);
	},
);
