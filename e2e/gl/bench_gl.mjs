#!/usr/bin/env node
/**
 * WebGL2 renderer core benchmark (DevLog-008-02) on the dev-only harness.
 *
 * Mirrors scripts/devlog-008/bench_viewer.mjs where it can: 1440 x 900 CSS
 * px, DPR 2, ANGLE Metal flags, fresh context per sample, CDP heap after GC,
 * fit then 40 frames of centered zoom to 4x then 40 frames of a one-width pan
 * then a 1.5 s settle, an independent rAF interval recorder. Adds renderer
 * telemetry per frame (CPU frame, traversal, GPU timer query).
 *
 * Usage (dev server on E2E_PORT, default 48121):
 *   node e2e/gl/bench_gl.mjs --run-id <id> [--repeats 3] [--corpus <dir>]
 * Raw output: artifacts/devlog-008/<run-id>/ (timestamped file names).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	return i >= 0 ? args[i + 1] : fallback;
};
const port = Number(process.env.E2E_PORT ?? 48121);
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
const runId = arg("run-id", `w2-bench-${stamp}`);
const repeats = Number(arg("repeats", "3"));
const corpusDir = arg("corpus", "");
const outDir = join("artifacts", "devlog-008", runId);
mkdirSync(outDir, { recursive: true });
const logPath = join(outDir, `bench-gl-${stamp}.log`);
const samplesPath = join(outDir, `samples-gl-${stamp}.jsonl`);
const log = (line) => {
	console.log(line);
	writeFileSync(logPath, `${new Date().toISOString()} ${line}\n`, { flag: "a" });
};

const CORPUS = [
	"infinera_pic_layout.gds",
	"sg13g2.gds",
	"gregdavill_serv_top.gds.gz",
	"pic_component_showcase.gds",
	"synthetic_aref_1000x100.gds",
];
const cases = [
	{ kind: "scene", name: "aref-1000x100" },
	{ kind: "scene", name: "deep-8" },
	{ kind: "scene", name: "tiny-cells" },
	...(corpusDir ? CORPUS.map((name) => ({ kind: "file", name })) : []),
];

const browser = await chromium.launch({
	headless: true,
	args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
log(
	`run ${runId} browser ${browser.version()} repeats ${repeats} corpus ${corpusDir ? "yes" : "no"}`,
);

for (const testCase of cases) {
	for (let rep = 0; rep < repeats; rep++) {
		const context = await browser.newContext({
			viewport: { width: 1440, height: 900 },
			deviceScaleFactor: 2,
		});
		const page = await context.newPage();
		const errors = [];
		page.on("pageerror", (e) => errors.push(e.message));
		page.on("console", (m) => {
			if (m.type() === "error") errors.push(m.text());
		});
		if (testCase.kind === "file") {
			await page.route("**/__corpus/**", (route) => {
				const name = decodeURIComponent(basename(new URL(route.request().url()).pathname));
				route.fulfill({ body: readFileSync(join(corpusDir, name)) });
			});
		}
		const startScene = testCase.kind === "scene" ? testCase.name : "far-2e31";
		await page.goto(`http://127.0.0.1:${port}/gl-harness.html?scene=${startScene}&ui=0`);
		await page.waitForSelector("body[data-ready='1']", { timeout: 30_000 });
		const cdp = await context.newCDPSession(page);
		await cdp.send("HeapProfiler.enable");
		await cdp.send("HeapProfiler.collectGarbage");
		const heapBefore = (await cdp.send("Runtime.getHeapUsage")).usedSize;

		const load = await page.evaluate(async (tc) => {
			const h = window.__GL_HARNESS__;
			const raf = () => new Promise((r) => requestAnimationFrame(r));
			const t0 = performance.now();
			const info =
				tc.kind === "scene" ? h.loadScene(tc.name) : await h.loadGdsUrl(`/__corpus/${tc.name}`);
			await h.whenIdle();
			await raf();
			await raf();
			return { info, firstFrameMs: performance.now() - t0, fit: h.metrics(), glInfo: h.glInfo() };
		}, testCase);

		await cdp.send("HeapProfiler.collectGarbage");
		const heapUsageRaw = await cdp.send("Runtime.getHeapUsage");
		const heapAfter = heapUsageRaw.usedSize;

		const motion = await page.evaluate(async () => {
			const h = window.__GL_HARNESS__;
			const raf = () => new Promise((r) => requestAnimationFrame(r));
			const intervals = [];
			let recording = true;
			let last = performance.now();
			const recorder = (now) => {
				intervals.push(now - last);
				last = now;
				if (recording) requestAnimationFrame(recorder);
			};
			requestAnimationFrame(recorder);
			const frames = [];
			const sample = (phase) => {
				const t = h.telemetry();
				frames.push({
					phase,
					cpuMs: t.cpuFrameMs,
					traversalMs: t.traversal?.traversalMs ?? 0,
					gpuMs: t.gpuFrameMs,
					instances: t.traversal?.instances ?? 0,
					proxies: t.traversal?.proxies ?? 0,
					drawCalls: t.draw?.drawCalls ?? 0,
					capHits: t.traversal?.capHits ?? 0,
				});
			};
			h.fit();
			await h.whenIdle();
			const mark = { zoomStart: intervals.length };
			const w = window.innerWidth;
			const factor = 4 ** (1 / 40);
			for (let i = 0; i < 40; i++) {
				h.zoomAt(factor, w / 2, 450);
				await raf();
				sample("zoom");
			}
			mark.panStart = intervals.length;
			for (let i = 0; i < 40; i++) {
				h.panBy(-w / 40, 0);
				await raf();
				sample("pan");
			}
			mark.settleStart = intervals.length;
			const settleEnd = performance.now() + 1500;
			while (performance.now() < settleEnd) await raf();
			await h.whenIdle();
			recording = false;
			mark.end = intervals.length;
			return { intervals, mark, frames, after: h.metrics() };
		});
		// Static fit frame cost (forced re-render each frame).
		const fitStatic = await page.evaluate(async () => {
			const h = window.__GL_HARNESS__;
			h.fit();
			await h.whenIdle();
			return h.measure("static", 30);
		});
		const sampleRecord = {
			case: testCase,
			rep,
			heapBeforeUsed: heapBefore,
			heapAfterUsed: heapAfter,
			heapUsageRaw,
			...load,
			motion,
			fitStatic,
			errors,
		};
		writeFileSync(samplesPath, `${JSON.stringify(sampleRecord)}\n`, { flag: "a" });
		if (rep === 0) await page.screenshot({ path: join(outDir, `${testCase.name}-fit-webgl.png`) });
		const q = (xs, p) => {
			const s = [...xs].sort((a, b) => a - b);
			return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : Number.NaN;
		};
		const zoomInt = motion.intervals.slice(motion.mark.zoomStart, motion.mark.panStart);
		const panInt = motion.intervals.slice(motion.mark.panStart, motion.mark.settleStart);
		const trav = motion.frames.map((f) => f.traversalMs);
		log(
			`${testCase.name} rep ${rep}: first ${load.firstFrameMs.toFixed(0)} ms heap ${(heapAfter / 1e6).toFixed(1)} MB ` +
				`zoom p95 ${q(zoomInt, 0.95).toFixed(1)} pan p95 ${q(panInt, 0.95).toFixed(1)} ` +
				`trav p95 ${q(trav, 0.95).toFixed(2)} fit trav ${load.fit.traversalMs.toFixed(2)} ` +
				`inst ${load.fit.instances} prox ${load.fit.proxies} errors ${errors.length}`,
		);
		await context.close();
	}
}
await browser.close();
log(`samples ${samplesPath}`);
