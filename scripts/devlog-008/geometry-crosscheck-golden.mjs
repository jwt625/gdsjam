#!/usr/bin/env node
/**
 * Cross-check the TS instance-path resolver against the Python exporter's
 * golden list and LVS manifest paths (opt-in; inputs are read in place).
 *
 * Usage: node scripts/devlog-008/geometry-crosscheck-golden.mjs --gds <layout.gds>
 *          [--golden <golden_paths.json>] [--manifest <name.lvs.json>] [--tolerance 2] [--out <report.json>]
 */
import { readFile, writeFile } from "node:fs/promises";
import { argument, withModules } from "./geometry-vite-loader.mjs";

const gdsPath = argument("--gds");
const goldenPath = argument("--golden");
const manifestPath = argument("--manifest");
const tolerance = Number(argument("--tolerance", "2"));
const out = argument("--out");
if (!gdsPath) throw new Error("--gds is required");

const bytes = new Uint8Array(await readFile(gdsPath));
await withModules(
	["/src/lib/geometry/binaryReader.ts", "/src/lib/geometry/instancePath.ts"],
	async ({ readGDSGeometry }, paths) => {
		const geometry = readGDSGeometry(bytes);
		const report = { tolerance, golden: null, manifest: null };
		const topOf = (name) => {
			const id = geometry.idByName.get(name);
			if (id === undefined) throw new Error(`top cell ${name} not found`);
			return id;
		};
		if (goldenPath) {
			const golden = JSON.parse(await readFile(goldenPath, "utf8"));
			const top = topOf(golden.topCell);
			const mismatches = [];
			let maxDelta = 0;
			for (const entry of golden.paths) {
				const r = paths.resolveInstancePath(geometry, top, entry.path);
				if (!r.ok) {
					mismatches.push({ path: entry.path, error: r.error });
					continue;
				}
				const cellName = geometry.cellNames[r.value.cellId];
				const bbox = [...paths.occurrenceBBox(geometry, r.value)];
				const delta = Math.max(...bbox.map((v, i) => Math.abs(v - entry.bbox[i])));
				maxDelta = Math.max(maxDelta, delta);
				const problems = [];
				if (cellName !== entry.cell) problems.push(`cell ${cellName} != ${entry.cell}`);
				if (r.value.level !== entry.level)
					problems.push(`level ${r.value.level} != ${entry.level}`);
				if (r.value.path !== entry.path)
					problems.push(`canonical ${r.value.path} != ${entry.path}`);
				if (!(delta <= tolerance))
					problems.push(`bbox delta ${delta} (ts ${bbox} vs py ${entry.bbox})`);
				if (problems.length) mismatches.push({ path: entry.path, problems });
			}
			report.golden = { checked: golden.paths.length, mismatches, maxBBoxDelta: maxDelta };
		}
		if (manifestPath) {
			const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
			const top = topOf(manifest.design.topCell);
			const failures = [];
			let checked = 0;
			for (const component of manifest.components) {
				for (const path of component.layout?.paths ?? []) {
					checked++;
					const r = paths.resolveInstancePath(geometry, top, path);
					if (!r.ok) failures.push({ component: component.id, path, error: r.error });
					else if (r.value.path !== path)
						failures.push({
							component: component.id,
							path,
							error: `canonical form is ${r.value.path}`,
						});
				}
			}
			report.manifest = { checked, failures };
		}
		const text = JSON.stringify(report, null, 1);
		if (out) await writeFile(out, `${text}\n`);
		console.log(text.length > 6000 ? `${text.slice(0, 6000)}\n...` : text);
	},
);
