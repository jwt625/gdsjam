#!/usr/bin/env node
/**
 * Viewer benchmark (DevLog-008), WebGL2 renderer.
 *
 * Builds the app with the gated E2E test API (VITE_E2E=true) into the run directory, serves it
 * with `vite preview`, and drives it from Chromium through `window.__GDSJAM_TEST__` only. Layout
 * bytes are injected through a routed same-origin URL (no network access during measurement).
 * The DevLog-008 baseline of the removed legacy renderer was measured with this script at W0
 * (DevLog/benchmarks/devlog-008/).
 *
 * Usage:
 *   node scripts/devlog-008/bench_viewer.mjs --label webgl [--repeats 3] [--port 48101]
 *     [--layouts infinera,sg13g2,...] [--run-id <id>] [--env KEY=VALUE ...] [--skip-build]
 *     [--gpu hardware|swiftshader] [--fill-mode solid|pattern|outline]
 *
 * --fill-mode (DevLog-008-08): presses the O key (cycle solid -> pattern -> outline)
 * right after the layout loads, so every measurement after the first frame runs in that mode.
 *
 * Inputs: cached layouts in artifacts/devlog-008/cache/ (see LAYOUTS below).
 * Outputs (artifacts/devlog-008/<run-id>/): samples-<label>-<ts>.jsonl, summary-<label>-<ts>.json,
 *   bench-<label>-<ts>.log, <layout>-fit-<label>.png (first repeat).
 */
import { spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { chromium } from "@playwright/test";

const ROOT = resolve(new URL("../..", import.meta.url).pathname);
const CACHE = join(ROOT, "artifacts/devlog-008/cache");
const VITE = join(ROOT, "node_modules/.bin/vite");

/** id -> cached file. `scope`: top cell to render when the layout has several (null = Show all). */
const LAYOUTS = {
	infinera: { file: "infinera_pic_layout.gds" },
	sg13g2: { file: "sg13g2.gds" },
	"tt02-riscv": { file: "gregdavill_serv_top.gds.gz" },
	"pic-component-showcase": { file: "pic_component_showcase.gds" },
	"synthetic-aref-1000x100": { file: "synthetic_aref_1000x100.gds" },
};

const VIEWPORT = { width: 1440, height: 900 };
const DPR = 2;
const ZOOM_FRAMES = 40;
const PAN_FRAMES = 40;
const SETTLE_MS = 1500;
const RENDER_TIMEOUT_MS = 300_000;

function args() {
	const argv = process.argv.slice(2);
	const get = (name, fallback) => {
		const i = argv.indexOf(name);
		return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback;
	};
	const env = {};
	argv.forEach((value, i) => {
		if (value === "--env" && argv[i + 1]) {
			const [key, ...rest] = argv[i + 1].split("=");
			env[key] = rest.join("=");
		}
	});
	const timestamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "");
	return {
		label: get("--label", "unlabeled"),
		repeats: Number(get("--repeats", "3")),
		port: Number(get("--port", process.env.E2E_PORT ?? "48101")),
		layouts: get("--layouts", Object.keys(LAYOUTS).join(",")).split(","),
		runId: get("--run-id", `${timestamp.slice(0, 8)}-bench`),
		skipBuild: argv.includes("--skip-build"),
		gpu: get("--gpu", "hardware"),
		fillMode: get("--fill-mode", "solid"),
		env,
		timestamp,
	};
}

function portIsFree(port) {
	return new Promise((resolvePort) => {
		const server = createServer();
		server.once("error", () => resolvePort(false));
		server.once("listening", () => server.close(() => resolvePort(true)));
		server.listen(port, "127.0.0.1");
	});
}

function run(command, commandArgs, options, log) {
	return new Promise((resolveRun, reject) => {
		const child = spawn(command, commandArgs, { cwd: ROOT, ...options });
		child.stdout.on("data", (d) => log.write(d));
		child.stderr.on("data", (d) => log.write(d));
		child.on("exit", (code) =>
			code === 0 ? resolveRun() : reject(new Error(`${command} exited ${code}`)),
		);
	});
}

async function waitForHttp(url, timeoutMs) {
	const start = Date.now();
	while (Date.now() - start < timeoutMs) {
		try {
			const response = await fetch(url);
			if (response.ok) return;
		} catch {
			// not up yet
		}
		await new Promise((r) => setTimeout(r, 250));
	}
	throw new Error(`Server at ${url} did not start within ${timeoutMs} ms`);
}

const median = (values) => {
	const finite = values.filter((v) => typeof v === "number" && Number.isFinite(v));
	if (finite.length === 0) return null;
	const sorted = [...finite].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

function frameStats(intervals) {
	if (intervals.length === 0) return { frames: 0 };
	const sorted = [...intervals].sort((a, b) => a - b);
	const pick = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
	return {
		frames: intervals.length,
		medianMs: pick(0.5),
		p95Ms: pick(0.95),
		maxMs: sorted[sorted.length - 1],
		over50Ms: intervals.filter((v) => v > 50).length,
		totalMs: intervals.reduce((a, b) => a + b, 0),
	};
}

function loadLayoutBytes(id) {
	const spec = LAYOUTS[id];
	if (!spec) throw new Error(`Unknown layout ${id}`);
	const path = join(CACHE, spec.file);
	if (!existsSync(path)) throw new Error(`Missing cached layout ${path}`);
	const raw = readFileSync(path);
	// The app gunzips .gz URLs before parsing; inject the decompressed GDS so parse timing matches.
	const bytes = spec.file.endsWith(".gz") ? gunzipSync(raw) : raw;
	return { bytes, fileName: spec.file.replace(/\.gz$/, "") };
}

/** One full measurement of one layout in a fresh browser context. */
async function measure(browser, baseURL, id, takeScreenshot, outDir, label, fillMode = "solid") {
	const { bytes, fileName } = loadLayoutBytes(id);
	const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: DPR });
	const page = await context.newPage();
	const consoleErrors = [];
	page.on("console", (m) => {
		if (m.type() === "error") consoleErrors.push(m.text());
	});
	page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
	await page.addInitScript(() => localStorage.setItem("gdsjam_help_modal_seen", "true"));
	await page.route("**/__bench__/**", (route) =>
		route.fulfill({ status: 200, contentType: "application/octet-stream", body: bytes }),
	);
	await page.goto(`${baseURL}/`);
	await page.waitForFunction(() => window.__GDSJAM_TEST__?.version === 1, null, {
		timeout: 60_000,
	});
	const fillPresses = { solid: 0, pattern: 1, outline: 2 }[fillMode];
	if (fillPresses === undefined) throw new Error(`Unknown --fill-mode ${fillMode}`);

	const cdp = await context.newCDPSession(page);
	await cdp.send("HeapProfiler.enable");
	await cdp.send("HeapProfiler.collectGarbage");
	const heapBefore = await cdp.send("Runtime.getHeapUsage");

	const load = await page.evaluate(
		async ({ fileName, timeoutMs }) => {
			const api = window.__GDSJAM_TEST__;
			const buffer = await (await fetch(`/__bench__/${fileName}`)).arrayBuffer();
			const t0 = performance.now();
			await api.loadFixture(buffer, fileName);
			const tLoaded = performance.now();
			let scope = api.getRenderScope();
			let scopeChoice = null;
			if (scope.selection.mode === "required") {
				// Several top cells. Library metadata cells ($$$CONTEXT_INFO$$$ and similar) are
				// never rendered; if exactly one real top cell remains, select it as a user would.
				// Otherwise render the explicit "Show all" scope.
				const real = (api.getFileStatistics()?.topCellNames ?? []).filter(
					(name) => !name.startsWith("$$$") && !name.includes("CONTEXT_INFO"),
				);
				scopeChoice = real.length === 1 ? real[0] : "all";
				api.selectRenderScope(real.length === 1 ? real[0] : null);
			}
			const diagnostics = await api.waitForRenderIdle({ timeoutMs });
			await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
			const tFrame = performance.now();
			scope = api.getRenderScope();
			return {
				loadFixtureMs: tLoaded - t0,
				firstFrameMs: tFrame - t0,
				statistics: api.getFileStatistics(),
				diagnostics: { status: diagnostics.status, codes: diagnostics.issues.map((i) => i.code) },
				scope: scope.selection,
				scopeChoice,
				metrics: api.getRendererMetrics(),
				memory: performance.memory
					? {
							usedJSHeapSize: performance.memory.usedJSHeapSize,
							totalJSHeapSize: performance.memory.totalJSHeapSize,
						}
					: null,
			};
		},
		{ fileName, timeoutMs: RENDER_TIMEOUT_MS },
	);
	// The viewer's key handler exists once a layout is shown: switch the fill mode after load
	// (the first-frame time above is therefore always the solid mode).
	for (let i = 0; i < fillPresses; i++) await page.keyboard.press("o");
	if (fillPresses > 0) {
		await page.evaluate(
			(timeoutMs) => window.__GDSJAM_TEST__.waitForRenderIdle({ timeoutMs }),
			RENDER_TIMEOUT_MS,
		);
	}
	const bannerVisible = await page.getByTestId("render-diagnostics-warning").isVisible();
	const loadViewport = await page.evaluate(() => window.__GDSJAM_TEST__.getWorldViewport());
	let screenshot = null;
	if (takeScreenshot) {
		// Fit view as left by the initial load, before any scripted motion.
		screenshot = join(outDir, `${id}-fit-${label}.png`);
		await page.screenshot({ path: screenshot });
	}

	await cdp.send("HeapProfiler.collectGarbage");
	const heapAfter = await cdp.send("Runtime.getHeapUsage");
	// Cross-checks: page-scoped JS heap (CDP Performance domain) and precise performance.memory.
	await cdp.send("Performance.enable");
	const perfMetrics = Object.fromEntries(
		(await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]),
	);
	const preciseMemory = await page.evaluate(() =>
		performance.memory
			? {
					usedJSHeapSize: performance.memory.usedJSHeapSize,
					totalJSHeapSize: performance.memory.totalJSHeapSize,
				}
			: null,
	);

	// Fit, then animate a 4x zoom-in about the center and a one-viewport-width pan, one
	// viewport update per frame, while an independent rAF loop records every frame interval.
	const motion = await page.evaluate(
		async ({ zoomFrames, panFrames, settleMs, timeoutMs }) => {
			const api = window.__GDSJAM_TEST__;
			const frame = () => new Promise((r) => requestAnimationFrame(r));
			const recorder = () => {
				const stamps = [];
				let running = true;
				const tick = (t) => {
					stamps.push(t);
					if (running) requestAnimationFrame(tick);
				};
				requestAnimationFrame(tick);
				return () => {
					running = false;
					return stamps.slice(1).map((t, i) => t - stamps[i]);
				};
			};
			const lerp = (a, b, t) => a + (b - a) * t;
			const box = (b) => ({ minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY });

			let stop = recorder();
			const fit = await api.fitToView();
			await api.waitForRenderIdle({ timeoutMs });
			await frame();
			const fitIntervals = stop();
			const metricsFit = api.getRendererMetrics();

			const cx = (fit.minX + fit.maxX) / 2;
			const cy = (fit.minY + fit.maxY) / 2;
			const w = fit.maxX - fit.minX;
			const h = fit.maxY - fit.minY;
			stop = recorder();
			const zoomStart = performance.now();
			for (let i = 1; i <= zoomFrames; i++) {
				const s = 1 / lerp(1, 4, i / zoomFrames);
				await api.setWorldViewport({
					minX: cx - (w * s) / 2,
					maxX: cx + (w * s) / 2,
					minY: cy - (h * s) / 2,
					maxY: cy + (h * s) / 2,
				});
			}
			const zoomWallMs = performance.now() - zoomStart;
			const zoomIntervals = stop();
			const zoomed = box(api.getWorldViewport());
			const metricsZoom = api.getRendererMetrics();

			stop = recorder();
			const panStart = performance.now();
			const zw = zoomed.maxX - zoomed.minX;
			for (let i = 1; i <= panFrames; i++) {
				const dx = zw * (i / panFrames);
				await api.setWorldViewport({
					minX: zoomed.minX + dx,
					maxX: zoomed.maxX + dx,
					minY: zoomed.minY,
					maxY: zoomed.maxY,
				});
			}
			const panWallMs = performance.now() - panStart;
			const panIntervals = stop();

			stop = recorder();
			const settleStart = performance.now();
			await new Promise((r) => setTimeout(r, settleMs));
			const diagnostics = await api.waitForRenderIdle({ timeoutMs });
			await frame();
			const settleWallMs = performance.now() - settleStart;
			const settleIntervals = stop();
			const metricsPan = api.getRendererMetrics();
			return {
				fit: box(fit),
				zoomed,
				zoomRatio: w / (zoomed.maxX - zoomed.minX),
				fitIntervals,
				zoomIntervals,
				panIntervals,
				settleIntervals,
				zoomWallMs,
				panWallMs,
				settleWallMs,
				metricsFit,
				metricsZoom,
				metricsPan,
				finalStatus: diagnostics.status,
			};
		},
		{
			zoomFrames: ZOOM_FRAMES,
			panFrames: PAN_FRAMES,
			settleMs: SETTLE_MS,
			timeoutMs: RENDER_TIMEOUT_MS,
		},
	);

	// After the motion sequence: fit again, let any deferred re-render finish, and check whether
	// the viewport stayed at the fitted bounds (a deferred re-render must not restore a stale view).
	const refit = await page.evaluate(async (timeoutMs) => {
		const api = window.__GDSJAM_TEST__;
		const fitted = await api.fitToView();
		await new Promise((r) => setTimeout(r, 1000));
		await api.waitForRenderIdle({ timeoutMs });
		await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
		const after = api.getWorldViewport();
		const width = fitted.maxX - fitted.minX;
		return {
			fitted,
			after,
			drift:
				Math.max(
					Math.abs(after.minX - fitted.minX),
					Math.abs(after.maxX - fitted.maxX),
					Math.abs(after.minY - fitted.minY),
					Math.abs(after.maxY - fitted.maxY),
				) / width,
		};
	}, RENDER_TIMEOUT_MS);

	const gl = await page.evaluate(() => {
		const c = document.createElement("canvas").getContext("webgl2");
		const ext = c?.getExtension("WEBGL_debug_renderer_info");
		return ext ? c.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null;
	});
	await context.close();
	return {
		layout: id,
		fileName,
		fileBytes: bytes.length,
		...load,
		bannerVisible,
		loadViewport,
		refit,
		heapBeforeUsed: heapBefore.usedSize,
		heapAfterUsed: heapAfter.usedSize,
		heapAfterTotal: heapAfter.totalSize,
		heapDeltaUsed: heapAfter.usedSize - heapBefore.usedSize,
		heapUsageRaw: heapAfter,
		perfJSHeapUsedSize: perfMetrics.JSHeapUsedSize ?? null,
		perfJSHeapTotalSize: perfMetrics.JSHeapTotalSize ?? null,
		preciseMemoryAfterGC: preciseMemory,
		motion: {
			...motion,
			fitFrames: frameStats(motion.fitIntervals),
			zoomFrames: frameStats(motion.zoomIntervals),
			panFrames: frameStats(motion.panIntervals),
			settleFrames: frameStats(motion.settleIntervals),
		},
		consoleErrors,
		screenshot,
		webglRenderer: gl,
	};
}

function summarize(samples) {
	const byLayout = {};
	for (const s of samples) {
		byLayout[s.layout] ??= [];
		byLayout[s.layout].push(s);
	}
	return Object.entries(byLayout).map(([layout, list]) => {
		const m = (f) => median(list.map(f));
		const first = list[0];
		return {
			layout,
			repeats: list.length,
			fileBytes: first.fileBytes,
			cells: first.statistics?.totalCells ?? null,
			polygons: first.statistics?.totalPolygons ?? null,
			instances: first.statistics?.totalInstances ?? null,
			scope: first.scope,
			parseMs: m((s) => s.statistics?.parseTimeMs),
			loadFixtureMs: m((s) => s.loadFixtureMs),
			firstFrameMs: m((s) => s.firstFrameMs),
			heapAfterMB: m((s) => s.heapAfterUsed / 2 ** 20),
			heapDeltaMB: m((s) => s.heapDeltaUsed / 2 ** 20),
			zoomFrameMedianMs: m((s) => s.motion.zoomFrames.medianMs),
			zoomFrameP95Ms: m((s) => s.motion.zoomFrames.p95Ms),
			zoomFrameMaxMs: m((s) => s.motion.zoomFrames.maxMs),
			panFrameMedianMs: m((s) => s.motion.panFrames.medianMs),
			panFrameP95Ms: m((s) => s.motion.panFrames.p95Ms),
			panFrameMaxMs: m((s) => s.motion.panFrames.maxMs),
			settleFrameMaxMs: m((s) => s.motion.settleFrames.maxMs),
			zoomWallMs: m((s) => s.motion.zoomWallMs),
			panWallMs: m((s) => s.motion.panWallMs),
			zoomRatio: m((s) => s.motion.zoomRatio),
			status: [...new Set(list.map((s) => s.diagnostics.status))].join("|"),
			finalStatus: [...new Set(list.map((s) => s.motion.finalStatus))].join("|"),
			issueCodes: [...new Set(list.flatMap((s) => s.diagnostics.codes))],
			bannerVisible: [...new Set(list.map((s) => s.bannerVisible))].join("|"),
			refitDriftMax: Math.max(...list.map((s) => s.refit.drift)),
			metricsFit: first.motion.metricsFit,
			metricsZoom: first.motion.metricsZoom,
			metricsPan: first.motion.metricsPan,
			consoleErrors: list.reduce((n, s) => n + s.consoleErrors.length, 0),
			webglRenderer: first.webglRenderer,
		};
	});
}

async function main() {
	const opts = args();
	const outDir = join(ROOT, "artifacts/devlog-008", opts.runId);
	mkdirSync(outDir, { recursive: true });
	const ts = opts.timestamp;
	const log = createWriteStream(join(outDir, `bench-${opts.label}-${ts}.log`));
	const say = (line) => {
		console.log(line);
		log.write(`${line}\n`);
	};
	if (!(await portIsFree(opts.port))) throw new Error(`Port ${opts.port} is in use`);

	const distDir = join(outDir, `dist-${opts.label}`);
	const buildEnv = { ...process.env, VITE_E2E: "true", ...opts.env };
	if (!opts.skipBuild) {
		say(`build -> ${distDir} env=${JSON.stringify({ VITE_E2E: "true", ...opts.env })}`);
		await run(VITE, ["build", "--outDir", distDir, "--emptyOutDir"], { env: buildEnv }, log);
	}
	const server = spawn(
		VITE,
		[
			"preview",
			"--outDir",
			distDir,
			"--host",
			"127.0.0.1",
			"--port",
			String(opts.port),
			"--strictPort",
		],
		{ cwd: ROOT, env: buildEnv, detached: false },
	);
	server.stdout.on("data", (d) => log.write(d));
	server.stderr.on("data", (d) => log.write(d));
	const baseURL = `http://127.0.0.1:${opts.port}`;
	const samplesPath = join(outDir, `samples-${opts.label}-${ts}.jsonl`);
	const samples = [];
	let browser;
	let browserVersion = null;
	try {
		await waitForHttp(baseURL, 60_000);
		// Hardware GPU through ANGLE/Metal on macOS; the Playwright default is SwiftShader (CPU).
		browser = await chromium.launch(
			opts.gpu === "hardware"
				? {
						args: [
							"--use-angle=metal",
							"--enable-gpu",
							"--ignore-gpu-blocklist",
							"--enable-precise-memory-info",
						],
					}
				: { args: ["--enable-precise-memory-info"] },
		);
		browserVersion = browser.version();
		say(`chromium ${browser.version()} dpr=${DPR} viewport=${VIEWPORT.width}x${VIEWPORT.height}`);
		for (const id of opts.layouts) {
			for (let r = 0; r < opts.repeats; r++) {
				const started = Date.now();
				const sample = await measure(
					browser,
					baseURL,
					id,
					r === 0,
					outDir,
					opts.label,
					opts.fillMode,
				);
				sample.repeat = r;
				sample.label = opts.label;
				samples.push(sample);
				writeFileSync(samplesPath, `${samples.map((s) => JSON.stringify(s)).join("\n")}\n`);
				say(
					`${id} #${r}: parse=${sample.statistics?.parseTimeMs?.toFixed(0)}ms first-frame=${sample.firstFrameMs.toFixed(0)}ms ` +
						`heap=${(sample.heapAfterUsed / 2 ** 20).toFixed(1)}MB zoom p50/p95=${sample.motion.zoomFrames.medianMs?.toFixed(1)}/${sample.motion.zoomFrames.p95Ms?.toFixed(1)}ms ` +
						`pan p50/p95=${sample.motion.panFrames.medianMs?.toFixed(1)}/${sample.motion.panFrames.p95Ms?.toFixed(1)}ms ` +
						`status=${sample.diagnostics.status} banner=${sample.bannerVisible} errors=${sample.consoleErrors.length} (${Date.now() - started} ms wall)`,
				);
			}
		}
	} finally {
		await browser?.close();
		server.kill("SIGTERM");
	}
	const summary = {
		label: opts.label,
		runId: opts.runId,
		timestamp: ts,
		chromium: browserVersion,
		webglRenderer: samples[0]?.webglRenderer ?? null,
		parameters: {
			viewport: VIEWPORT,
			deviceScaleFactor: DPR,
			repeats: opts.repeats,
			gpu: opts.gpu,
			fillMode: opts.fillMode,
			zoomFrames: ZOOM_FRAMES,
			panFrames: PAN_FRAMES,
			settleMs: SETTLE_MS,
			env: opts.env,
		},
		layouts: summarize(samples),
		samplesFile: samplesPath.replace(`${ROOT}/`, ""),
	};
	const summaryPath = join(outDir, `summary-${opts.label}-${ts}.json`);
	writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
	say(`summary -> ${summaryPath.replace(`${ROOT}/`, "")}`);
	log.end();
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
