/**
 * Dev-only harness for the WebGL2 renderer (DevLog-008-02). Served by the Vite
 * dev server at /gl-harness.html; not part of the production build (Vite only
 * builds index.html).
 *
 * URL parameters: scene=<name>, aa=0|1, proxy=<px>, ui=0 (hide the side panel).
 * Exposes `window.__GL_HARNESS__` for Playwright.
 */

import { parseGDSII } from "../lib/gds/GDSParser";
import { renderSourceFromGDSDocument } from "../lib/gl/fromGDSDocument";
import { layerKeyOf, type RenderSource } from "../lib/gl/renderSource";
import {
	buildSyntheticScene,
	flatScene,
	SYNTHETIC_SCENES,
	type SyntheticSceneName,
} from "../lib/gl/syntheticScenes";
import {
	type FillMode,
	type LayerStyle,
	type PickHit,
	WebGLRenderer,
} from "../lib/gl/WebGLRenderer";
import { getPattern, registerCustomPattern } from "../lib/layers/patterns";
import type { ViewportState } from "../lib/renderer/PixiRenderer";
import { rasterizeReference } from "../lib/testing/referenceRasterizer";
import type { BoundingBox } from "../types/gds";
import { flattenPolygonsInCrop } from "./glHarnessOracle";

const params = new URLSearchParams(location.search);
const canvas = document.getElementById("canvas") as HTMLCanvasElement;
const sceneSelect = document.getElementById("scene") as HTMLSelectElement;
const telemetryEl = document.getElementById("telemetry") as HTMLPreElement;
const pickEl = document.getElementById("pick") as HTMLPreElement;
const layersEl = document.getElementById("layers") as HTMLDivElement;
if (params.get("ui") === "0")
	(document.getElementById("side") as HTMLDivElement).style.display = "none";

const renderer = new WebGLRenderer({
	antialias: params.get("aa") !== "0",
	proxyPx: Number(params.get("proxy") ?? 3),
	chunkLargeCells: params.get("chunk") !== "0",
});
let source: RenderSource | null = null;
let spotlight = false;
let lastPick: PickHit[] = [];
const visibility: Record<string, boolean> = {};

function setSource(next: RenderSource, label: string): void {
	source = next;
	renderer.setRenderSource(next);
	for (const key of Object.keys(visibility)) delete visibility[key];
	layersEl.replaceChildren(
		...next.layers.map((layer) => {
			const key = layerKeyOf(layer);
			visibility[key] = true;
			const row = document.createElement("label");
			const box = document.createElement("input");
			box.type = "checkbox";
			box.checked = true;
			box.addEventListener("change", () => {
				visibility[key] = box.checked;
				window.dispatchEvent(
					new CustomEvent("layer-visibility-changed", {
						detail: { visibility: { ...visibility } },
					}),
				);
			});
			const swatch = document.createElement("span");
			swatch.className = "swatch";
			swatch.style.background = layer.color;
			row.append(box, swatch, document.createTextNode(key));
			return row;
		}),
	);
	document.title = `gl harness: ${label}`;
}

function loadScene(name: SyntheticSceneName) {
	const start = performance.now();
	// chunk=0: the flat scene without chunk origins and without render-time chunks (benchmark baseline).
	const next =
		name === "flat-30mm" && params.get("chunk") === "0"
			? flatScene(708, false)
			: buildSyntheticScene(name);
	const buildMs = performance.now() - start;
	setSource(next, name);
	sceneSelect.value = name;
	return summary(buildMs);
}

function summary(buildMs: number) {
	const s = source as RenderSource;
	let polygons = 0;
	let vertices = 0;
	let refs = 0;
	for (const cell of s.cells) {
		refs += cell.refs.count;
		for (const batch of cell.batches) {
			polygons += batch.polygonVertexStart.length - 1;
			vertices += batch.positions.length / 2;
		}
	}
	return {
		name: s.name,
		cells: s.cells.length,
		layers: s.layers.length,
		polygons,
		vertices,
		refs,
		buildMs,
	};
}

async function loadGdsBytes(bytes: ArrayBuffer, fileName: string) {
	let buffer = bytes;
	if (fileName.endsWith(".gz")) {
		const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
		buffer = await new Response(stream).arrayBuffer();
	}
	const t0 = performance.now();
	const { document: doc } = await parseGDSII(buffer, fileName.replace(/\.gz$/, ""));
	const t1 = performance.now();
	const next = renderSourceFromGDSDocument(doc);
	const t2 = performance.now();
	setSource(next, fileName);
	const result = { ...summary(t2 - t1), parseMs: t1 - t0, topCells: doc.topCells };
	return result;
}

async function loadGdsUrl(url: string) {
	const response = await fetch(url);
	if (!response.ok) throw new Error(`fetch ${url}: ${response.status}`);
	return loadGdsBytes(await response.arrayBuffer(), url.split("/").pop() ?? "layout.gds");
}

function formatTelemetry(): string {
	const m = renderer.getPerformanceMetrics();
	const v = renderer.getViewportState();
	return [
		`fps        ${m.fps}`,
		`instances  ${m.instances}`,
		`proxies    ${m.proxies}`,
		`draw calls ${m.drawCalls}`,
		`triangles  ${m.trianglesDrawn}`,
		`traversal  ${m.traversalMs.toFixed(2)} ms`,
		`cpu frame  ${m.cpuFrameMs.toFixed(2)} ms`,
		`gpu frame  ${m.gpuFrameMs === null ? "N/A" : `${m.gpuFrameMs.toFixed(2)} ms`}`,
		`cap hits   ${m.capHits} (proxy ${m.effectiveProxyPx} px)`,
		`gpu mem    ${(m.gpuBytes / 1048576).toFixed(1)} MB`,
		`scale      ${v.scale.toExponential(3)} px/DBU`,
	].join("\n");
}

function formatPick(hits: PickHit[]): string {
	if (hits.length === 0) return "(none)";
	return hits
		.map((hit) => {
			const extra =
				hit.kind === "polygon" ? ` L${hit.layerId} #${hit.polygonIndex}` : ` ${hit.kind}`;
			return `${hit.level} ${hit.path || "(top)"} ${hit.cellName}${extra}`;
		})
		.join("\n");
}

function applyPickHighlight(): void {
	const leaf = lastPick[0];
	if (!leaf) {
		renderer.setHighlight([]);
		renderer.setSpotlight(false);
		return;
	}
	renderer.setHighlight([{ paths: [leaf.path], style: { color: "#ffd400" } }]);
	renderer.setSpotlight(spotlight);
}

// Pick on left click (without Space-drag panning).
let downAt: { x: number; y: number } | null = null;
canvas.addEventListener("mousedown", (event) => {
	if (event.button === 0) downAt = { x: event.clientX, y: event.clientY };
});
canvas.addEventListener("mouseup", (event) => {
	if (event.button !== 0 || !downAt) return;
	const moved = Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y);
	downAt = null;
	if (moved > 3) return;
	lastPick = renderer.pick(event.offsetX, event.offsetY);
	pickEl.textContent = formatPick(lastPick);
	applyPickHighlight();
});

for (const name of SYNTHETIC_SCENES) {
	const option = document.createElement("option");
	option.value = name;
	option.textContent = name;
	sceneSelect.append(option);
}
sceneSelect.addEventListener("change", () => loadScene(sceneSelect.value as SyntheticSceneName));
(document.getElementById("fit") as HTMLButtonElement).addEventListener("click", () =>
	renderer.fitToView(),
);
(document.getElementById("fill") as HTMLButtonElement).addEventListener("click", () =>
	renderer.toggleFill(),
);
(document.getElementById("spot") as HTMLButtonElement).addEventListener("click", () => {
	spotlight = !spotlight;
	applyPickHighlight();
});
(document.getElementById("proxy") as HTMLInputElement).addEventListener("change", (event) => {
	renderer.setProxyPx(Number((event.target as HTMLInputElement).value));
});
(document.getElementById("file") as HTMLInputElement).addEventListener("change", async (event) => {
	const file = (event.target as HTMLInputElement).files?.[0];
	if (file) await loadGdsBytes(await file.arrayBuffer(), file.name);
});
window.addEventListener("keydown", (event) => {
	if (event.code === "KeyF" && !(event.target instanceof HTMLInputElement)) renderer.fitToView();
});
setInterval(() => {
	telemetryEl.textContent = formatTelemetry();
}, 250);

// ---------------------------------------------------------------- Playwright API

function nextFrame(): Promise<number> {
	return new Promise((resolve) => requestAnimationFrame(resolve));
}

interface FrameSample {
	cpuMs: number;
	traversalMs: number;
	gpuMs: number | null;
	intervalMs: number;
	instances: number;
	proxies: number;
	drawCalls: number;
}

/** Drive `frames` frames applying `step` before each; collect per-frame samples. */
async function measure(frames: number, step: (index: number) => void): Promise<FrameSample[]> {
	const samples: FrameSample[] = [];
	await renderer.whenRenderIdle();
	let last = await nextFrame();
	for (let i = 0; i < frames; i++) {
		step(i);
		const now = await nextFrame();
		const t = renderer.getFrameTelemetry();
		samples.push({
			cpuMs: t.cpuFrameMs,
			traversalMs: t.traversal?.traversalMs ?? 0,
			gpuMs: t.gpuFrameMs,
			intervalMs: now - last,
			instances: t.traversal?.instances ?? 0,
			proxies: t.traversal?.proxies ?? 0,
			drawCalls: t.draw?.drawCalls ?? 0,
		});
		last = now;
	}
	return samples;
}

/**
 * Vulkan's minimum sub-pixel precision is 4 bits (1/16 px); SwiftShader uses
 * it, Metal/D3D use 8. A pixel center closer than this to a polygon edge can
 * legitimately rasterize either way, so it is a boundary tie, not a gap.
 */
const SUBPIXEL_TIE_PX = 1 / 16;

/** Pixel i's center lies within SUBPIXEL_TIE_PX of an edge of an oracle polygon. */
function centerOnEdge(
	polygons: readonly { points: readonly { x: number; y: number }[] }[],
	crop: BoundingBox,
	width: number,
	height: number,
	i: number,
): boolean {
	const column = i % width;
	const row = Math.floor(i / width);
	const pixel = (crop.maxX - crop.minX) / width;
	const px = crop.minX + (column + 0.5) * pixel;
	const py = crop.maxY - (row + 0.5) * ((crop.maxY - crop.minY) / height);
	const tolerance = SUBPIXEL_TIE_PX * pixel;
	for (const polygon of polygons) {
		const n = polygon.points.length;
		for (let k = 0; k < n; k++) {
			const a = polygon.points[k] as { x: number; y: number };
			const b = polygon.points[(k + 1) % n] as { x: number; y: number };
			const dx = b.x - a.x;
			const dy = b.y - a.y;
			const len2 = dx * dx + dy * dy;
			const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len2)) : 0;
			const ex = a.x + t * dx - px;
			const ey = a.y + t * dy - py;
			if (ex * ex + ey * ey <= tolerance * tolerance) return true;
		}
	}
	return false;
}

function noGapCheck(crop: BoundingBox, width: number, height: number, samples = 0) {
	if (!source) throw new Error("no scene");
	const layers = source.layers;
	const oracle = flattenPolygonsInCrop(source, renderer.getRootCellIds(), crop, (id) => {
		return visibility[layerKeyOf(layers[id] as never)] ?? true;
	});
	const reference = rasterizeReference({
		worldBounds: crop,
		width,
		height,
		polygons: oracle.polygons,
	});
	const pixels = renderer.readbackRegion(crop, width, height, { samples });
	const bg = [0x1a, 0x1a, 0x1a];
	let referenceCovered = 0;
	let glCovered = 0;
	let missing = 0;
	let extra = 0;
	const missingPixels: number[] = [];
	let boundaryTies = 0;
	for (let i = 0; i < width * height; i++) {
		const r = pixels[4 * i] as number;
		const g = pixels[4 * i + 1] as number;
		const b = pixels[4 * i + 2] as number;
		const covered =
			Math.abs(r - (bg[0] as number)) +
				Math.abs(g - (bg[1] as number)) +
				Math.abs(b - (bg[2] as number)) >
			6;
		const ref = reference.combinedMask[i] === 1;
		if (covered) glCovered++;
		if (ref) referenceCovered++;
		if (ref && !covered) {
			// A sample exactly on an edge is resolved by GL's tie rule, not a gap.
			if (centerOnEdge(oracle.polygons, crop, width, height, i)) {
				boundaryTies++;
			} else {
				missing++;
				if (missingPixels.length < 32) missingPixels.push(i);
			}
		}
		if (covered && !ref) extra++;
	}
	return {
		width,
		height,
		polygons: oracle.polygons.length,
		nonIntegerSkipped: oracle.nonIntegerSkipped,
		referenceCovered,
		glCovered,
		missing,
		extra,
		missingPixels,
		boundaryTies,
	};
}

const api = {
	scenes: [...SYNTHETIC_SCENES],
	loadScene,
	loadGdsUrl,
	fit: () => renderer.fitToView(),
	getViewport: (): ViewportState => renderer.getViewportState(),
	setViewport: (state: ViewportState) => renderer.setViewportState(state),
	getViewportBounds: () => renderer.getPublicViewportBounds(),
	setViewportBounds: (bounds: BoundingBox) => renderer.setPublicViewportBounds(bounds),
	zoomAt: (factor: number, x: number, y: number) => {
		const state = renderer.getViewportState();
		const wx = (x - state.x) / state.scale;
		const wy = (state.y - y) / state.scale;
		const scale = state.scale * factor;
		renderer.setViewportState({ x: x - wx * scale, y: y + wy * scale, scale });
	},
	panBy: (dx: number, dy: number) => {
		const state = renderer.getViewportState();
		renderer.setViewportState({ x: state.x + dx, y: state.y + dy, scale: state.scale });
	},
	renderNow: () => renderer.renderNow(),
	whenIdle: () => renderer.whenRenderIdle(),
	isIdle: () => renderer.isRenderIdle(),
	metrics: () => renderer.getPerformanceMetrics(),
	telemetry: () => renderer.getFrameTelemetry(),
	glInfo: () => renderer.getGLInfo(),
	pick: (x: number, y: number) => renderer.pick(x, y),
	occurrenceBBox: (path: string) => renderer.getOccurrenceBBox(path),
	highlight: (paths: string[], color = "#ffd400", spot = false) => {
		const result = renderer.setHighlight([{ paths, style: { color } }]);
		renderer.setSpotlight(spot);
		return result;
	},
	flyTo: (bbox: BoundingBox, animate = false) => renderer.flyTo(bbox, { animate }),
	toggleFill: () => renderer.toggleFill(),
	// Fill patterns (DevLog-008-08).
	setFillMode: (mode: FillMode) => renderer.setFillMode(mode),
	getFillMode: () => renderer.getFillMode(),
	setLayerStyles: (styles: Record<string, LayerStyle>) => renderer.setLayerStyles(styles),
	setLayerOrder: (keys: string[] | null) => renderer.setLayerOrder(keys),
	effectiveLayerStyles: () => Object.fromEntries(renderer.getEffectiveLayerStyles()),
	patternBits: (id: string) => {
		const pattern = getPattern(id);
		return pattern
			? { width: pattern.width, height: pattern.height, bits: Array.from(pattern.bits) }
			: null;
	},
	registerCustomPattern: (id: string, rows: string[]) => {
		registerCustomPattern(id, rows);
	},
	readbackStyled: (
		crop: BoundingBox,
		width: number,
		height: number,
		mode: FillMode,
		samples = 0,
	) => {
		const previous = renderer.getFillMode();
		renderer.setFillMode(mode);
		const pixels = Array.from(renderer.readbackRegion(crop, width, height, { samples }));
		renderer.setFillMode(previous);
		return pixels;
	},
	setProxyPx: (px: number) => renderer.setProxyPx(px),
	setLayerVisible: (key: string, visible: boolean) => {
		visibility[key] = visible;
		window.dispatchEvent(
			new CustomEvent("layer-visibility-changed", { detail: { visibility: { ...visibility } } }),
		);
	},
	noGapCheck,
	readback: (crop: BoundingBox, width: number, height: number, samples = 0) =>
		Array.from(renderer.readbackRegion(crop, width, height, { samples })),
	measure: async (mode: "static" | "pan" | "zoom", frames = 60) => {
		const w = renderer.getScreenDimensions();
		if (mode === "static") return measure(frames, () => renderer.requestRender());
		if (mode === "pan")
			return measure(frames, (i) => api.panBy(i % 40 < 20 ? 23 : -23, 7 * Math.sin(i / 5)));
		return measure(frames, (i) =>
			api.zoomAt(i % 20 < 10 ? 1.1 : 1 / 1.1, w.width * 0.37, w.height * 0.61),
		);
	},
	loseContext: async () => {
		const handle = renderer.loseContextForTest();
		if (!handle) return { supported: false };
		handle.lose();
		await nextFrame();
		await nextFrame();
		const lost = renderer.isContextLost();
		handle.restore();
		for (let i = 0; i < 10 && renderer.isContextLost(); i++) await nextFrame();
		await renderer.whenRenderIdle();
		return { supported: true, lost, restored: !renderer.isContextLost() };
	},
};

declare global {
	interface Window {
		__GL_HARNESS__?: typeof api;
	}
}

await renderer.init(canvas);
loadScene((params.get("scene") as SyntheticSceneName) ?? "deep-8");
window.__GL_HARNESS__ = api;
document.body.dataset.ready = "1";
