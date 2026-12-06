#!/usr/bin/env node
/**
 * Legacy parser vs typed-array geometry reader: parse ms, retained heap, bytes per vertex,
 * triangle count. Each (file, parser) pair runs in a fresh Node process with --expose-gc.
 *
 * Usage: node scripts/devlog-008/geometry-benchmark.mjs --run-id <id> --repeats 5 file1.gds[.gz] file2 ...
 * Raw JSONL and a log go to artifacts/devlog-008/<run-id>/ (git-ignored).
 */
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { argument, repositoryRoot, runId } from "./geometry-vite-loader.mjs";

const scriptPath = fileURLToPath(import.meta.url);

function readInput(file) {
	const raw = readFileSync(file);
	return new Uint8Array(file.endsWith(".gz") ? gunzipSync(raw) : raw);
}

function memory() {
	const usage = process.memoryUsage();
	return usage.heapUsed + usage.arrayBuffers;
}

function describe(mode, value) {
	if (mode === "legacy" || mode === "adapter") {
		let vertices = 0;
		let polygons = 0;
		let instances = 0;
		for (const cell of value.cells.values()) {
			polygons += cell.polygons.length;
			instances += cell.instances.length;
			for (const polygon of cell.polygons) vertices += polygon.points.length;
		}
		return { polygons, vertices, instances };
	}
	const s = value.statistics;
	let geometryTypedBytes = 0;
	for (const cell of value.cells) {
		for (const b of cell.batches) {
			for (const a of [
				b.positions,
				b.triangles,
				b.edges,
				b.polygonVertexStart,
				b.polygonTriangleStart,
				b.polygonBBox,
				b.polygonOrdinal,
				b.polygonKind,
				b.polygonFlags,
			]) {
				geometryTypedBytes += a.byteLength;
			}
		}
	}
	return {
		polygons: s.polygons,
		vertices: s.vertices,
		triangles: s.triangles,
		references: s.references,
		arrayElements: s.arrayElements,
		cells: s.cells,
		typedArrayBytes: s.typedArrayBytes,
		geometryTypedBytes,
		batches: value.cells.reduce((sum, cell) => sum + cell.batches.length, 0),
	};
}

async function child(mode, file, repeats, bundle) {
	// Plain Node on a pre-built bundle: no Vite server in the measured process.
	const { legacyParser, reader, adapter } = await import(pathToFileURL(bundle).href);
	{
		const bytes = readInput(file);
		const run = async () => {
			if (mode === "legacy")
				return (await legacyParser.parseGDSII(bytes.slice().buffer, basename(file))).document;
			if (mode === "geometry") return reader.readGDSGeometry(bytes);
			return adapter.toLegacyDocument(reader.readGDSGeometry(bytes));
		};
		const holder = { value: null };
		// Each step stores into `holder` and returns nothing, so no promise keeps a result alive.
		const step = async () => {
			holder.value = await run();
		};
		await step(); // warm-up (JIT), not timed
		holder.value = null;
		const times = [];
		for (let i = 0; i < repeats; i++) {
			holder.value = null;
			globalThis.gc();
			const start = performance.now();
			await step();
			times.push(performance.now() - start);
		}
		const result = {
			mode,
			file: basename(file),
			fileBytes: bytes.byteLength,
			repeats,
			times,
			parseMsMedian: [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)],
			...describe(mode, holder.value),
		};
		// Memory: baseline with no result alive, then exactly one fresh result alive.
		holder.value = null;
		await new Promise((resolve) => setTimeout(resolve, 10));
		globalThis.gc();
		globalThis.gc();
		const baseline = memory();
		await step();
		await new Promise((resolve) => setTimeout(resolve, 10));
		globalThis.gc();
		globalThis.gc();
		result.retainedBytes = memory() - baseline;
		result.retainedBytesPerVertex = result.vertices ? result.retainedBytes / result.vertices : null;
		if (mode === "geometry") {
			// Triangulated geometry all-in: memory released by dropping every layer batch
			// (typed geometry buffers plus batch objects and views); references, texts and cells remain.
			const before = memory();
			for (const cell of holder.value.cells) cell.batches = [];
			await new Promise((resolve) => setTimeout(resolve, 10));
			globalThis.gc();
			globalThis.gc();
			result.geometryRetainedBytes = before - memory();
			result.geometryRetainedBytesPerVertex = result.geometryRetainedBytes / result.vertices;
		}
		holder.value = null;
		process.stdout.write(`RESULT ${JSON.stringify(result)}\n`);
	}
}

/** Bundle the parsers for Node with Vite's SSR build (resolves import.meta.env). */
async function buildBundle(directory) {
	const entry = resolve(directory, "bench-entry.ts");
	writeFileSync(
		entry,
		[
			'export * as legacyParser from "/src/lib/gds/GDSParser.ts";',
			'export * as reader from "/src/lib/geometry/binaryReader.ts";',
			'export * as adapter from "/src/lib/geometry/legacyAdapter.ts";',
			"",
		].join("\n"),
	);
	const { build } = await import("vite");
	await build({
		root: repositoryRoot,
		configFile: false,
		logLevel: "error",
		build: {
			ssr: entry,
			outDir: resolve(directory, "bundle"),
			emptyOutDir: true,
			minify: false,
			rollupOptions: { output: { format: "es", entryFileNames: "bench.mjs" } },
		},
		ssr: { noExternal: true },
	});
	return resolve(directory, "bundle/bench.mjs");
}

if (process.argv[2] === "--child") {
	await child(process.argv[3], process.argv[4], Number(process.argv[5]), process.argv[6]);
} else {
	const id = argument("--run-id", runId("geometry-benchmark"));
	const repeats = argument("--repeats", "5");
	const files = process.argv
		.slice(2)
		.filter((arg, i, all) => !arg.startsWith("--") && !all[i - 1]?.startsWith("--"));
	const directory = resolve(repositoryRoot, "artifacts/devlog-008", id);
	mkdirSync(directory, { recursive: true });
	const stamp = new Date().toISOString().replace(/[:.]/g, "").slice(0, 15);
	const jsonl = resolve(directory, `geometry-benchmark-${stamp}.jsonl`);
	const log = resolve(directory, `geometry-benchmark-${stamp}.log`);
	appendFileSync(log, `node ${process.version} ${process.platform} ${process.arch}\n`);
	const bundle = await buildBundle(directory);
	for (const file of files) {
		for (const mode of ["legacy", "geometry", "adapter"]) {
			const run = spawnSync(
				process.execPath,
				[
					"--expose-gc",
					"--max-old-space-size=8192",
					scriptPath,
					"--child",
					mode,
					file,
					repeats,
					bundle,
				],
				{
					encoding: "utf8",
					maxBuffer: 1 << 26,
				},
			);
			appendFileSync(
				log,
				`## ${mode} ${basename(file)} exit=${run.status}\n${run.stdout}\n${run.stderr}\n`,
			);
			const line = run.stdout.split("\n").find((l) => l.startsWith("RESULT "));
			if (!line) {
				console.error(`failed: ${mode} ${basename(file)}\n${run.stderr.slice(-2000)}`);
				continue;
			}
			appendFileSync(jsonl, `${line.slice(7)}\n`);
			const r = JSON.parse(line.slice(7));
			console.log(
				`${r.file.padEnd(32)} ${mode.padEnd(8)} parse ${r.parseMsMedian.toFixed(1).padStart(8)} ms  retained ${(r.retainedBytes / 2 ** 20).toFixed(2).padStart(8)} MiB  vertices ${String(r.vertices).padStart(8)}  B/vertex ${r.retainedBytesPerVertex?.toFixed(1)}${r.triangles !== undefined ? `  triangles ${r.triangles}  typed B/vertex ${(r.typedArrayBytes / r.vertices).toFixed(1)}  geometry typed B/vertex ${(r.geometryTypedBytes / r.vertices).toFixed(1)}  geometry all-in B/vertex ${r.geometryRetainedBytesPerVertex?.toFixed(1)}` : ""}`,
			);
		}
	}
	console.log(`raw: ${jsonl}`);
}
