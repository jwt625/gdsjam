#!/usr/bin/env node
/** Print store statistics, issue counts, top cells and shape kind/flag histograms for GDS files. */
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { withModules } from "./geometry-vite-loader.mjs";

const files = process.argv.slice(2);
await withModules(["/src/lib/geometry/binaryReader.ts"], async ({ readGDSGeometry }) => {
	for (const file of files) {
		const geometry = readGDSGeometry(new Uint8Array(await readFile(file)));
		const kinds = {};
		for (const cell of geometry.cells) {
			for (const batch of cell.batches) {
				for (let p = 0; p < batch.polygonCount; p++) {
					const key = `kind${batch.polygonKind[p]}/flags${batch.polygonFlags[p]}`;
					kinds[key] = (kinds[key] ?? 0) + 1;
				}
			}
		}
		console.log(
			JSON.stringify(
				{
					file: basename(file),
					statistics: geometry.statistics,
					issues: geometry.issues.counts,
					issueSamples: geometry.issues.details.slice(0, 3),
					kinds,
					topCells: geometry.topCellIds.map((id) => geometry.cellNames[id]),
					layers: geometry.layers.length,
					diagnostics: {
						malformed: geometry.diagnostics.malformed.count,
						unsupported: geometry.diagnostics.unsupportedElements,
						unresolved: geometry.diagnostics.unresolvedReferences.count,
						cycles: geometry.diagnostics.referenceCycles.count,
					},
					units: geometry.units,
					boundingBox: [...geometry.boundingBox],
				},
				null,
				1,
			),
		);
	}
});
