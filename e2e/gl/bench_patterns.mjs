#!/usr/bin/env node
/**
 * GPU cost of the fill-pattern mode vs solid (DevLog-008-08) on the dev-only
 * harness, with the GPU timer query (EXT_disjoint_timer_query_webgl2).
 *
 * Same browser setup as bench_gl.mjs: 1440 x 900 CSS px, DPR 2, ANGLE Metal.
 * Per layout, one page; per view (fit, 4x zoom at the center, pan), the modes
 * are measured interleaved (solid, pattern, outline, twice) over N frames each
 * to cancel drift. Every frame is a full re-render (static: requestRender).
 *
 * Usage (dev server on E2E_PORT, default 48191):
 *   node e2e/gl/bench_patterns.mjs --corpus <dir> [--run-id <id>] [--frames 120]
 * Raw output: artifacts/devlog-008/<run-id>/patterns-bench-<timestamp>.json
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	return i >= 0 ? args[i + 1] : fallback;
};
const port = Number(process.env.E2E_PORT ?? 48191);
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
const runId = arg("run-id", `w9-patterns-bench-${stamp}`);
const frames = Number(arg("frames", "120"));
const corpusDir = arg("corpus", "artifacts/devlog-008/cache");
const outDir = join("artifacts", "devlog-008", runId);
mkdirSync(outDir, { recursive: true });
const layouts = (arg("layouts", "infinera_pic_layout.gds,sg13g2.gds") ?? "").split(",");

const stats = (values) => {
	const v = values.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
	if (v.length === 0) return null;
	const q = (p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
	return { n: v.length, median: q(0.5), p95: q(0.95), max: v[v.length - 1] };
};

const browser = await chromium.launch({
	channel: "chromium",
	args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const results = [];
for (const file of layouts) {
	const page = await browser.newPage({
		viewport: { width: 1440, height: 900 },
		deviceScaleFactor: 2,
	});
	await page.route("**/__corpus/**", (route) => {
		const name = decodeURIComponent(basename(new URL(route.request().url()).pathname));
		route.fulfill({ body: readFileSync(join(corpusDir, name)) });
	});
	await page.goto(`http://127.0.0.1:${port}/gl-harness.html?scene=deep-8&ui=0`);
	await page.waitForSelector("body[data-ready='1']");
	await page.evaluate((f) => window.__GL_HARNESS__.loadGdsUrl(`/__corpus/${f}`), file);
	const glInfo = await page.evaluate(() => window.__GL_HARNESS__.glInfo());
	for (const view of ["fit", "zoom", "pan"]) {
		const perMode = { solid: [], pattern: [], outline: [] };
		for (const mode of ["solid", "pattern", "outline", "solid", "pattern", "outline"]) {
			const samples = await page.evaluate(
				async ({ view, mode, frames }) => {
					const h = window.__GL_HARNESS__;
					h.fit();
					if (view !== "fit") {
						const b = h.getViewportBounds();
						const cx = (b.minX + b.maxX) / 2;
						const cy = (b.minY + b.maxY) / 2;
						const w = (b.maxX - b.minX) / 8;
						const hh = (b.maxY - b.minY) / 8;
						h.setViewportBounds({ minX: cx - w, minY: cy - hh, maxX: cx + w, maxY: cy + hh });
					}
					h.setFillMode(mode);
					await h.whenIdle();
					// Warm-up (uploads, timer queries in flight).
					await h.measure("static", 20);
					return h.measure(view === "pan" ? "pan" : "static", frames);
				},
				{ view, mode, frames },
			);
			perMode[mode].push(...samples);
		}
		for (const mode of ["solid", "pattern", "outline"]) {
			const s = perMode[mode];
			results.push({
				layout: file,
				view,
				mode,
				gpuMs: stats(s.map((x) => x.gpuMs)),
				cpuMs: stats(s.map((x) => x.cpuMs)),
				intervalMs: stats(s.map((x) => x.intervalMs)),
				drawCalls: stats(s.map((x) => x.drawCalls)),
				instances: stats(s.map((x) => x.instances)),
				proxies: stats(s.map((x) => x.proxies)),
			});
		}
	}
	results.push({ layout: file, glInfo });
	await page.close();
}
await browser.close();
const out = join(outDir, `patterns-bench-${stamp}.json`);
writeFileSync(out, JSON.stringify({ frames, dpr: 2, viewport: [1440, 900], results }, null, 2));
for (const r of results) {
	if (!r.mode) continue;
	const f = (s) => (s ? `${s.median.toFixed(2)}/${s.p95.toFixed(2)}` : "n/a");
	console.log(
		`${r.layout.padEnd(26)} ${r.view.padEnd(5)} ${r.mode.padEnd(8)} gpu med/p95 ${f(r.gpuMs)} ms  cpu ${f(r.cpuMs)} ms  draws ${r.drawCalls?.median ?? "n/a"}`,
	);
}
console.log(`wrote ${out}`);
