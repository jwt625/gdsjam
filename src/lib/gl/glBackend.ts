/**
 * WebGL2 backend for the instanced renderer (DevLog-008-02).
 *
 * - Lazy per-(cell, layer) upload on first visibility, GPU memory accounting,
 *   LRU eviction above a budget.
 * - One drawElementsInstanced per (cell, layer) for fills; one
 *   drawArraysInstanced per (cell, layer) for outlines (vertex pulling from an
 *   RGBA32F edge texture); one instanced quad draw per layer for proxies.
 * - Premultiplied alpha, blendFunc(ONE, ONE_MINUS_SRC_ALPHA).
 * - Context loss drops GPU objects; they are re-created lazily on restore.
 */

import {
	type FillPattern,
	listPatterns,
	MAX_PATTERN_SIZE,
	patternRegistryVersion,
	SOLID_PATTERN_ID,
} from "../layers/patterns";
import type { LayerStyleArrays } from "./layerStyle";
import { type PreparedScene, parseHexColor } from "./prepareScene";
import type { RenderBatch } from "./renderSource";
import {
	COLOR_FS,
	FILL_VS,
	OUTLINE_VS,
	PATTERN_FS,
	PROXY_FRAME_VS,
	PROXY_VS,
	SCREEN_VS,
} from "./shaders";
import { type Camera, type FrameBuilder, INSTANCE_STRIDE, PROXY_STRIDE } from "./traversal";

export interface DrawTarget {
	framebuffer: WebGLFramebuffer | null;
	/** Device pixels. */
	width: number;
	height: number;
	/** CSS pixels (camera units). */
	cssWidth: number;
	cssHeight: number;
	dpr: number;
}

export interface DrawStyle {
	fill: boolean;
	fillAlpha: number;
	outlineAlpha: number;
	outlineWidthCss: number;
	proxyAlpha: number;
	background: [number, number, number];
	/** Clear alpha: 1 = opaque background; 0 = transparent (an overlay underlay paints it). */
	backgroundAlpha: number;
	/**
	 * Pattern mode (with `fill`): per-layer pattern fill, then the frame
	 * (DevLog-008-08). Needs `layerStyles`.
	 */
	pattern?: boolean;
	/** Alpha of set pattern bits in pattern mode (default 1: opaque, as KLayout). */
	patternAlpha?: number;
	/** Per-layer fill/frame colors, patterns and frame widths; null = scene layer colors. */
	layerStyles?: LayerStyleArrays | null;
}

export interface HighlightDraw {
	frame: FrameBuilder;
	camera: Camera;
	color: string;
	fillAlpha: number;
	outlineWidthCss: number;
}

export interface DrawStats {
	drawCalls: number;
	fillDraws: number;
	outlineDraws: number;
	proxyDraws: number;
	instancesDrawn: number;
	trianglesDrawn: number;
	uploadedBatches: number;
	uploadedBytes: number;
	/** Resident cell geometry (VAO buffers, edge textures), bytes. */
	gpuBytes: number;
	/** Per-frame instance and proxy stream buffers (allocated capacity), bytes. */
	streamBytes: number;
	residentBatches: number;
	submitMs: number;
}

interface EdgeChunk {
	texture: WebGLTexture;
	width: number;
	count: number;
}

interface GpuBatch {
	vao: WebGLVertexArrayObject;
	positionBuffer: WebGLBuffer;
	indexBuffer: WebGLBuffer;
	indexCount: number;
	indexType: number;
	edges: EdgeChunk[];
	/** Edges of zero-area polygons (2-point paths), drawn as lines in fill mode. */
	lines: EdgeChunk[];
	bytes: number;
	lastUsedFrame: number;
	cellId: number;
	batchIndex: number;
}

interface Programs {
	fill: WebGLProgram;
	outline: WebGLProgram;
	proxy: WebGLProgram;
	screen: WebGLProgram;
	patternFill: WebGLProgram;
	patternProxy: WebGLProgram;
	proxyFrame: WebGLProgram;
}

interface PatternSlot {
	layer: number;
	width: number;
	height: number;
}

type UniformMap = Map<string, WebGLUniformLocation | null>;

const EDGE_TEX_WIDTH = 2048;
const PROXY_BYTES = PROXY_STRIDE * 4;

export const DEFAULT_STYLE: DrawStyle = {
	fill: true,
	fillAlpha: 0.7,
	outlineAlpha: 1,
	outlineWidthCss: 1,
	proxyAlpha: 0.7,
	background: [0x1a / 255, 0x1a / 255, 0x1a / 255],
	backgroundAlpha: 1,
	pattern: false,
	patternAlpha: 1,
	layerStyles: null,
};

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
	const shader = gl.createShader(type);
	if (!shader) throw new Error("createShader failed");
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
		const log = gl.getShaderInfoLog(shader);
		gl.deleteShader(shader);
		throw new Error(`Shader compile failed: ${log}`);
	}
	return shader;
}

function link(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
	const program = gl.createProgram();
	if (!program) throw new Error("createProgram failed");
	const v = compile(gl, gl.VERTEX_SHADER, vs);
	const f = compile(gl, gl.FRAGMENT_SHADER, fs);
	gl.attachShader(program, v);
	gl.attachShader(program, f);
	gl.linkProgram(program);
	gl.deleteShader(v);
	gl.deleteShader(f);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
		throw new Error(`Program link failed: ${gl.getProgramInfoLog(program)}`);
	}
	return program;
}

export class GLBackend {
	readonly gl: WebGL2RenderingContext;
	private programs!: Programs;
	private uniforms = new Map<WebGLProgram, UniformMap>();
	private outlineVao!: WebGLVertexArrayObject;
	private proxyRunByLayer = new Int32Array(0);
	private proxyVao!: WebGLVertexArrayObject;
	private instanceBuffers: WebGLBuffer[] = [];
	private instanceCapacity: number[] = [];
	private proxyBuffer!: WebGLBuffer;
	private proxyCapacity = 0;
	private scene: PreparedScene | null = null;
	/** cellId -> batch index -> GPU batch. */
	private cache = new Map<number, (GpuBatch | undefined)[]>();
	private gpuBytes = 0;
	private frameIndex = 0;
	private lost = false;
	private timerExt: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null = null;
	private pendingQueries: WebGLQuery[] = [];
	/** Most recent resolved GPU frame time in ms (null when unsupported or pending). */
	lastGpuMs: number | null = null;
	gpuMemoryBudgetBytes = 1536 * 1024 * 1024;
	private maxTextureSize = 4096;
	private layerBuckets: number[][] = [];
	private patternTexture: WebGLTexture | null = null;
	private patternSlots = new Map<string, PatternSlot>();
	private patternVersion = -1;

	constructor(gl: WebGL2RenderingContext) {
		this.gl = gl;
		this.createResources();
	}

	get isContextLost(): boolean {
		return this.lost || this.gl.isContextLost();
	}

	/** Call from the canvas `webglcontextlost` handler. */
	onContextLost(): void {
		this.lost = true;
		this.cache.clear();
		this.gpuBytes = 0;
		this.pendingQueries = [];
		this.instanceBuffers = [];
		this.instanceCapacity = [];
		this.proxyCapacity = 0;
		this.uniforms.clear();
		this.patternTexture = null;
		this.patternVersion = -1;
	}

	/** Call from the canvas `webglcontextrestored` handler. */
	onContextRestored(): void {
		this.lost = false;
		this.createResources();
	}

	private createResources(): void {
		const gl = this.gl;
		this.programs = {
			fill: link(gl, FILL_VS, COLOR_FS),
			outline: link(gl, OUTLINE_VS, COLOR_FS),
			proxy: link(gl, PROXY_VS, COLOR_FS),
			screen: link(gl, SCREEN_VS, COLOR_FS),
			patternFill: link(gl, FILL_VS, PATTERN_FS),
			patternProxy: link(gl, PROXY_VS, PATTERN_FS),
			proxyFrame: link(gl, PROXY_FRAME_VS, COLOR_FS),
		};
		this.patternTexture = null;
		this.patternVersion = -1;
		this.uniforms.clear();
		this.outlineVao = gl.createVertexArray() as WebGLVertexArrayObject;
		gl.bindVertexArray(this.outlineVao);
		for (const location of [1, 2, 3]) {
			gl.enableVertexAttribArray(location);
			gl.vertexAttribDivisor(location, 1);
		}
		this.proxyVao = gl.createVertexArray() as WebGLVertexArrayObject;
		gl.bindVertexArray(this.proxyVao);
		this.proxyBuffer = gl.createBuffer() as WebGLBuffer;
		this.proxyCapacity = 0;
		gl.bindBuffer(gl.ARRAY_BUFFER, this.proxyBuffer);
		for (const location of [1, 2]) {
			gl.enableVertexAttribArray(location);
			gl.vertexAttribPointer(location, 4, gl.FLOAT, false, PROXY_BYTES, (location - 1) * 16);
			gl.vertexAttribDivisor(location, 1);
		}
		gl.bindVertexArray(null);
		this.instanceBuffers = [];
		this.instanceCapacity = [];
		this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
		const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as {
			TIME_ELAPSED_EXT: number;
			GPU_DISJOINT_EXT: number;
		} | null;
		this.timerExt = ext;
	}

	private uniform(program: WebGLProgram, name: string): WebGLUniformLocation | null {
		let map = this.uniforms.get(program);
		if (!map) {
			map = new Map();
			this.uniforms.set(program, map);
		}
		if (!map.has(name)) map.set(name, this.gl.getUniformLocation(program, name));
		return map.get(name) ?? null;
	}

	/** (Re)build the pattern array texture when the registry changed. */
	private ensurePatternTexture(): void {
		const version = patternRegistryVersion();
		if (this.patternTexture && this.patternVersion === version) return;
		const gl = this.gl;
		if (this.patternTexture) gl.deleteTexture(this.patternTexture);
		const patterns: FillPattern[] = listPatterns();
		const size = MAX_PATTERN_SIZE;
		const data = new Uint8Array(size * size * patterns.length);
		this.patternSlots.clear();
		patterns.forEach((pattern, layer) => {
			const base = layer * size * size;
			for (let y = 0; y < pattern.height; y++) {
				for (let x = 0; x < pattern.width; x++) {
					data[base + y * size + x] = pattern.bits[y * pattern.width + x] ? 255 : 0;
				}
			}
			this.patternSlots.set(pattern.id, { layer, width: pattern.width, height: pattern.height });
		});
		const texture = gl.createTexture() as WebGLTexture;
		gl.activeTexture(gl.TEXTURE1);
		gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
		gl.texImage3D(
			gl.TEXTURE_2D_ARRAY,
			0,
			gl.R8,
			size,
			size,
			patterns.length,
			0,
			gl.RED,
			gl.UNSIGNED_BYTE,
			data,
		);
		gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
		gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
		gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
		gl.activeTexture(gl.TEXTURE0);
		this.patternTexture = texture;
		this.patternVersion = version;
	}

	/** Pattern-program uniforms for one layer; false when the pattern is unknown. */
	private setPatternUniforms(
		program: WebGLProgram,
		patternId: string,
		target: DrawTarget,
		offset: number,
	): boolean {
		const slot = this.patternSlots.get(patternId);
		if (!slot) return false;
		const gl = this.gl;
		gl.uniform1i(this.uniform(program, "u_patterns"), 1);
		gl.uniform1i(this.uniform(program, "u_patternLayer"), slot.layer);
		gl.uniform2i(this.uniform(program, "u_patternSize"), slot.width, slot.height);
		gl.uniform1i(
			this.uniform(program, "u_patternOffset"),
			((offset % slot.height) + slot.height) % slot.height,
		);
		gl.uniform1f(this.uniform(program, "u_dpr"), target.dpr);
		return true;
	}

	setScene(scene: PreparedScene | null): void {
		this.releaseAll();
		this.scene = scene;
		this.layerBuckets = [];
	}

	get residentBytes(): number {
		return this.gpuBytes;
	}

	private releaseBatch(batch: GpuBatch): void {
		const gl = this.gl;
		if (!this.isContextLost) {
			gl.deleteVertexArray(batch.vao);
			gl.deleteBuffer(batch.positionBuffer);
			gl.deleteBuffer(batch.indexBuffer);
			for (const chunk of [...batch.edges, ...batch.lines]) gl.deleteTexture(chunk.texture);
		}
		this.gpuBytes -= batch.bytes;
	}

	releaseAll(): void {
		for (const list of this.cache.values()) {
			for (const batch of list) if (batch) this.releaseBatch(batch);
		}
		this.cache.clear();
		this.gpuBytes = 0;
	}

	private createEdgeChunks(
		positions: Float32Array,
		edges: Uint32Array | number[],
		edgeCount: number,
	): { chunks: EdgeChunk[]; bytes: number } {
		const gl = this.gl;
		const chunks: EdgeChunk[] = [];
		let bytes = 0;
		if (edgeCount === 0) return { chunks, bytes };
		const width = Math.min(EDGE_TEX_WIDTH, this.maxTextureSize);
		const maxPerChunk = width * this.maxTextureSize;
		for (let first = 0; first < edgeCount; first += maxPerChunk) {
			const count = Math.min(maxPerChunk, edgeCount - first);
			const w = Math.min(width, count);
			const h = Math.ceil(count / w);
			const data = new Float32Array(w * h * 4);
			for (let e = 0; e < count; e++) {
				const i0 = edges[2 * (first + e)] as number;
				const i1 = edges[2 * (first + e) + 1] as number;
				data[4 * e] = positions[2 * i0] as number;
				data[4 * e + 1] = positions[2 * i0 + 1] as number;
				data[4 * e + 2] = positions[2 * i1] as number;
				data[4 * e + 3] = positions[2 * i1 + 1] as number;
			}
			const texture = gl.createTexture() as WebGLTexture;
			gl.bindTexture(gl.TEXTURE_2D, texture);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
			gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, data);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			chunks.push({ texture, width: w, count });
			bytes += data.byteLength;
		}
		return { chunks, bytes };
	}

	private upload(
		cellId: number,
		batchIndex: number,
		batch: RenderBatch,
		stats: DrawStats,
	): GpuBatch {
		const gl = this.gl;
		const vao = gl.createVertexArray() as WebGLVertexArrayObject;
		gl.bindVertexArray(vao);
		const positionBuffer = gl.createBuffer() as WebGLBuffer;
		gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
		gl.bufferData(gl.ARRAY_BUFFER, batch.positions, gl.STATIC_DRAW);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
		for (const location of [1, 2, 3]) {
			gl.enableVertexAttribArray(location);
			gl.vertexAttribDivisor(location, 1);
		}
		const indexBuffer = gl.createBuffer() as WebGLBuffer;
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
		const vertexCount = batch.positions.length / 2;
		let indexType: number = gl.UNSIGNED_INT;
		let indexBytes = batch.triangles.byteLength;
		if (vertexCount <= 65535) {
			const small = Uint16Array.from(batch.triangles);
			gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, small, gl.STATIC_DRAW);
			indexType = gl.UNSIGNED_SHORT;
			indexBytes = small.byteLength;
		} else {
			gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, batch.triangles, gl.STATIC_DRAW);
		}
		gl.bindVertexArray(null);

		const edges = this.createEdgeChunks(batch.positions, batch.edges, batch.edges.length / 2);
		// Zero-area polygons (2-point paths) as line segments for fill mode.
		const lineEdges: number[] = [];
		const polygons = Math.max(0, batch.polygonVertexStart.length - 1);
		for (let p = 0; p < polygons; p++) {
			if (
				(batch.polygonTriangleStart[p + 1] as number) > (batch.polygonTriangleStart[p] as number)
			) {
				continue;
			}
			const vs = batch.polygonVertexStart[p] as number;
			const ve = batch.polygonVertexStart[p + 1] as number;
			const n = ve - vs;
			if (n < 2) continue;
			const segments = n >= 3 ? n : n - 1;
			for (let k = 0; k < segments; k++) lineEdges.push(vs + k, vs + ((k + 1) % n));
		}
		const lines = this.createEdgeChunks(batch.positions, lineEdges, lineEdges.length / 2);
		const bytes = batch.positions.byteLength + indexBytes + edges.bytes + lines.bytes;
		this.gpuBytes += bytes;
		stats.uploadedBatches++;
		stats.uploadedBytes += bytes;
		return {
			vao,
			positionBuffer,
			indexBuffer,
			indexCount: batch.triangles.length,
			indexType,
			edges: edges.chunks,
			lines: lines.chunks,
			bytes,
			lastUsedFrame: this.frameIndex,
			cellId,
			batchIndex,
		};
	}

	private gpuBatch(cellId: number, batchIndex: number, stats: DrawStats): GpuBatch {
		let list = this.cache.get(cellId);
		if (!list) {
			list = [];
			this.cache.set(cellId, list);
		}
		let entry = list[batchIndex];
		if (!entry) {
			// cellId is a draw-unit id (PreparedScene.unitBatches).
			const batches = this.scene?.unitBatches[cellId] as RenderBatch[];
			entry = this.upload(cellId, batchIndex, batches[batchIndex] as RenderBatch, stats);
			list[batchIndex] = entry;
		}
		entry.lastUsedFrame = this.frameIndex;
		return entry;
	}

	private uploadInstances(slot: number, data: Float32Array, floats: number): WebGLBuffer {
		const gl = this.gl;
		let buffer = this.instanceBuffers[slot];
		if (!buffer) {
			buffer = gl.createBuffer() as WebGLBuffer;
			this.instanceBuffers[slot] = buffer;
			this.instanceCapacity[slot] = 0;
		}
		gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
		const bytes = floats * 4;
		if ((this.instanceCapacity[slot] as number) < bytes) {
			const capacity = Math.max(bytes, 1024, (this.instanceCapacity[slot] as number) * 2);
			gl.bufferData(gl.ARRAY_BUFFER, capacity, gl.DYNAMIC_DRAW);
			this.instanceCapacity[slot] = capacity;
		}
		if (floats > 0) gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, floats);
		return buffer;
	}

	private pointInstances(buffer: WebGLBuffer, firstInstance: number): void {
		const gl = this.gl;
		const stride = INSTANCE_STRIDE * 4;
		const base = firstInstance * stride;
		gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
		gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, base);
		gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, base + 16);
		gl.vertexAttribPointer(3, 2, gl.FLOAT, false, stride, base + 24);
	}

	private setCommonUniforms(program: WebGLProgram, camera: Camera, target: DrawTarget): void {
		const gl = this.gl;
		gl.useProgram(program);
		gl.uniform1f(this.uniform(program, "u_scale"), camera.scale);
		gl.uniform2f(this.uniform(program, "u_cssToClip"), 2 / target.cssWidth, 2 / target.cssHeight);
	}

	/** Pattern-mode frames snap to the CSS pixel grid (as in KLayout); off elsewhere. */
	private setSnap(program: WebGLProgram, target: DrawTarget, on: boolean): void {
		this.gl.uniform2f(
			this.uniform(program, "u_snap"),
			on ? target.cssWidth / 2 : 0,
			on ? target.cssHeight / 2 : 0,
		);
	}

	private setColor(
		program: WebGLProgram,
		rgb: ArrayLike<number>,
		offset: number,
		alpha: number,
	): void {
		const r = rgb[offset] as number;
		const g = rgb[offset + 1] as number;
		const b = rgb[offset + 2] as number;
		this.gl.uniform4f(this.uniform(program, "u_color"), r * alpha, g * alpha, b * alpha, alpha);
	}

	private drawEdgeChunks(chunks: EdgeChunk[], instanceCount: number, stats: DrawStats): void {
		const gl = this.gl;
		const program = this.programs.outline;
		for (const chunk of chunks) {
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, chunk.texture);
			gl.uniform1i(this.uniform(program, "u_texWidth"), chunk.width);
			gl.drawArraysInstanced(gl.TRIANGLES, 0, chunk.count * 6, instanceCount);
			stats.drawCalls++;
			stats.outlineDraws++;
		}
	}

	/**
	 * Draw one frame. `visible` is the layer bitset used by the traversal.
	 */
	draw(
		target: DrawTarget,
		frame: FrameBuilder,
		camera: Camera,
		style: DrawStyle,
		visible: Uint32Array,
		highlights: readonly HighlightDraw[] = [],
		spotlight = false,
	): DrawStats {
		const start = performance.now();
		const stats: DrawStats = {
			drawCalls: 0,
			fillDraws: 0,
			outlineDraws: 0,
			proxyDraws: 0,
			instancesDrawn: 0,
			trianglesDrawn: 0,
			uploadedBatches: 0,
			uploadedBytes: 0,
			gpuBytes: this.gpuBytes,
			streamBytes: 0,
			residentBatches: 0,
			submitMs: 0,
		};
		const gl = this.gl;
		if (this.isContextLost) return stats;
		this.frameIndex++;
		this.resolveTimerQueries();
		let query: WebGLQuery | null = null;
		if (this.timerExt && this.pendingQueries.length < 4 && target.framebuffer === null) {
			query = gl.createQuery();
			if (query) gl.beginQuery(this.timerExt.TIME_ELAPSED_EXT, query);
		}

		gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
		gl.viewport(0, 0, target.width, target.height);
		gl.disable(gl.DEPTH_TEST);
		gl.disable(gl.CULL_FACE);
		gl.enable(gl.BLEND);
		gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
		const [br, bg, bb] = style.background;
		const ba = style.backgroundAlpha;
		gl.clearColor(br * ba, bg * ba, bb * ba, ba);
		gl.clear(gl.COLOR_BUFFER_BIT);

		const scene = this.scene;
		if (scene) {
			this.drawLayers(target, scene, frame, camera, style, visible, 0, null, stats);
			if (spotlight && highlights.length > 0) {
				gl.useProgram(this.programs.screen);
				gl.uniform4f(this.uniform(this.programs.screen, "u_color"), 0, 0, 0, 0.62);
				gl.bindVertexArray(null);
				gl.drawArrays(gl.TRIANGLES, 0, 3);
				stats.drawCalls++;
			}
			highlights.forEach((highlight, index) => {
				const rgb = parseHexColor(highlight.color);
				this.drawLayers(
					target,
					scene,
					highlight.frame,
					highlight.camera,
					{
						...style,
						fill: true,
						pattern: false,
						fillAlpha: highlight.fillAlpha,
						proxyAlpha: Math.max(highlight.fillAlpha, 0.5),
						outlineWidthCss: highlight.outlineWidthCss,
					},
					visible,
					index + 1,
					rgb,
					stats,
				);
			});
		}
		gl.bindVertexArray(null);
		if (query && this.timerExt) {
			gl.endQuery(this.timerExt.TIME_ELAPSED_EXT);
			this.pendingQueries.push(query);
		}
		this.evictIfNeeded();
		stats.gpuBytes = this.gpuBytes;
		stats.streamBytes = this.proxyCapacity;
		for (const capacity of this.instanceCapacity) stats.streamBytes += capacity ?? 0;
		for (const list of this.cache.values()) for (const b of list) if (b) stats.residentBatches++;
		stats.submitMs = performance.now() - start;
		return stats;
	}

	/**
	 * Draw a frame's instances and proxies. `override` = highlight color (fills
	 * and outlines of every layer in that color).
	 */
	private drawLayers(
		target: DrawTarget,
		scene: PreparedScene,
		frame: FrameBuilder,
		camera: Camera,
		style: DrawStyle,
		visible: Uint32Array,
		slot: number,
		override: [number, number, number] | null,
		stats: DrawStats,
	): void {
		const gl = this.gl;
		const instanceBuffer = this.uploadInstances(
			slot,
			frame.instanceData,
			this.instanceFloats(frame),
		);
		// Bucket (run, batch) pairs by layer.
		const layerCount = scene.layerCount;
		while (this.layerBuckets.length < layerCount) this.layerBuckets.push([]);
		for (let l = 0; l < layerCount; l++) (this.layerBuckets[l] as number[]).length = 0;
		const unitBatches = scene.unitBatches;
		for (let run = 0; run < frame.runCount; run++) {
			const unitId = frame.cellRuns[3 * run] as number;
			const batches = unitBatches[unitId] as RenderBatch[];
			for (let b = 0; b < batches.length; b++) {
				const layerId = (batches[b] as RenderBatch).layerId;
				if (((visible[layerId >>> 5] as number) & (1 << (layerId & 31))) === 0) continue;
				(this.layerBuckets[layerId] as number[]).push(run, b);
			}
		}
		// Proxies: one upload for all layers.
		const proxyFloats = this.proxyFloats(frame);
		if (proxyFloats > 0) {
			gl.bindBuffer(gl.ARRAY_BUFFER, this.proxyBuffer);
			const bytes = proxyFloats * 4;
			if (this.proxyCapacity < bytes) {
				this.proxyCapacity = Math.max(bytes, this.proxyCapacity * 2, 1024);
				gl.bufferData(gl.ARRAY_BUFFER, this.proxyCapacity, gl.DYNAMIC_DRAW);
			}
			gl.bufferSubData(gl.ARRAY_BUFFER, 0, frame.proxyData, 0, proxyFloats);
		}
		if (this.proxyRunByLayer.length < layerCount) this.proxyRunByLayer = new Int32Array(layerCount);
		const proxyRunByLayer = this.proxyRunByLayer;
		proxyRunByLayer.fill(-1, 0, layerCount);
		for (let r = 0; r < frame.proxyRunCount; r++)
			proxyRunByLayer[frame.proxyRuns[3 * r] as number] = r;

		const fillProgram = this.programs.fill;
		const outlineProgram = this.programs.outline;
		const proxyProgram = this.programs.proxy;
		const styles = override ? null : (style.layerStyles ?? null);
		const fillRGB = styles?.fillRGB ?? scene.layerRGB;
		const frameRGB = styles?.frameRGB ?? fillRGB;
		const patternMode =
			style.fill && style.pattern === true && override === null && styles !== null;
		if (patternMode) this.ensurePatternTexture();
		const patternAlpha = style.patternAlpha ?? 1;

		const drawOrder = style.layerStyles?.drawOrder ?? scene.layerDrawOrder;
		for (let k = 0; k < drawOrder.length; k++) {
			const layerId = drawOrder[k] as number;
			if (((visible[layerId >>> 5] as number) & (1 << (layerId & 31))) === 0) continue;
			const bucket = this.layerBuckets[layerId] as number[];
			const color = override ?? fillRGB;
			const colorOffset = override ? 0 : 3 * layerId;
			// Pattern mode: solid I0 uses the solid program (at the pattern alpha, opaque
			// as in KLayout), hollow skips the fill.
			let fillPatternId: string | null = null;
			let drawFill = style.fill;
			if (patternMode && styles) {
				drawFill = styles.patternFill[layerId] === 1;
				const id = styles.patterns[layerId] as string;
				if (id !== SOLID_PATTERN_ID && this.patternSlots.has(id)) fillPatternId = id;
			}
			if (bucket.length > 0 && drawFill) {
				const program = fillPatternId ? this.programs.patternFill : fillProgram;
				this.setCommonUniforms(program, camera, target);
				this.setColor(program, color, colorOffset, patternMode ? patternAlpha : style.fillAlpha);
				if (fillPatternId) {
					gl.activeTexture(gl.TEXTURE1);
					gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.patternTexture);
					gl.activeTexture(gl.TEXTURE0);
					this.setPatternUniforms(
						program,
						fillPatternId,
						target,
						styles?.patternOffset[layerId] ?? 0,
					);
				}
				for (let i = 0; i < bucket.length; i += 2) {
					const run = bucket[i] as number;
					const cellId = frame.cellRuns[3 * run] as number;
					const first = frame.cellRuns[3 * run + 1] as number;
					const count = frame.cellRuns[3 * run + 2] as number;
					const gpu = this.gpuBatch(cellId, bucket[i + 1] as number, stats);
					if (gpu.indexCount === 0) continue;
					gl.bindVertexArray(gpu.vao);
					this.pointInstances(instanceBuffer, first);
					gl.drawElementsInstanced(gl.TRIANGLES, gpu.indexCount, gpu.indexType, 0, count);
					stats.drawCalls++;
					stats.fillDraws++;
					stats.instancesDrawn += count;
					stats.trianglesDrawn += (gpu.indexCount / 3) * count;
				}
			}
			// Edges: outline mode, highlight edges and the pattern-mode frame draw
			// every edge; solid fill mode draws only 2-point paths as lines.
			const drawOutlines = !style.fill || override !== null || patternMode;
			if (bucket.length > 0) {
				let edgeColor: ArrayLike<number> = color;
				let edgeAlpha = style.outlineAlpha;
				let edgeWidth = style.outlineWidthCss;
				if (override) edgeAlpha = 1;
				else if (patternMode && styles) {
					edgeColor = frameRGB;
					edgeAlpha = 1;
					edgeWidth = styles.frameWidthCss[layerId] as number;
				} else if (!style.fill) edgeColor = frameRGB;
				this.setCommonUniforms(outlineProgram, camera, target);
				this.setSnap(outlineProgram, target, patternMode && override === null);
				this.setColor(outlineProgram, edgeColor, colorOffset, edgeAlpha);
				gl.uniform1f(this.uniform(outlineProgram, "u_halfWidth"), edgeWidth / 2);
				gl.uniform1i(this.uniform(outlineProgram, "u_edges"), 0);
				gl.bindVertexArray(this.outlineVao);
				for (let i = 0; i < bucket.length; i += 2) {
					const run = bucket[i] as number;
					const cellId = frame.cellRuns[3 * run] as number;
					const first = frame.cellRuns[3 * run + 1] as number;
					const count = frame.cellRuns[3 * run + 2] as number;
					const gpu = this.gpuBatch(cellId, bucket[i + 1] as number, stats);
					const chunks = drawOutlines ? gpu.edges : gpu.lines;
					if (chunks.length === 0) continue;
					// gpuBatch may have uploaded (binding its own VAO): rebind.
					gl.bindVertexArray(this.outlineVao);
					this.pointInstances(instanceBuffer, first);
					this.drawEdgeChunks(chunks, count, stats);
				}
			}
			const proxyRun = proxyRunByLayer[layerId] as number;
			if (proxyRun >= 0) {
				const first = frame.proxyRuns[3 * proxyRun + 1] as number;
				const count = frame.proxyRuns[3 * proxyRun + 2] as number;
				const offset = first * PROXY_BYTES;
				// Proxies are filled in every mode (outline mode too), except hollow in pattern mode.
				if (!patternMode || drawFill) {
					const program = fillPatternId ? this.programs.patternProxy : proxyProgram;
					this.setCommonUniforms(program, camera, target);
					this.setColor(program, color, colorOffset, patternMode ? patternAlpha : style.proxyAlpha);
					if (fillPatternId) {
						gl.activeTexture(gl.TEXTURE1);
						gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.patternTexture);
						gl.activeTexture(gl.TEXTURE0);
						this.setPatternUniforms(
							program,
							fillPatternId,
							target,
							styles?.patternOffset[layerId] ?? 0,
						);
					}
					gl.bindVertexArray(this.proxyVao);
					gl.bindBuffer(gl.ARRAY_BUFFER, this.proxyBuffer);
					gl.vertexAttribPointer(1, 4, gl.FLOAT, false, PROXY_BYTES, offset);
					gl.vertexAttribPointer(2, 4, gl.FLOAT, false, PROXY_BYTES, offset + 16);
					gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
					stats.drawCalls++;
					stats.proxyDraws++;
				}
				if (patternMode && styles) {
					// Proxy frame in the frame color, so sparse patterns never hide a proxy.
					const program = this.programs.proxyFrame;
					this.setCommonUniforms(program, camera, target);
					this.setSnap(program, target, true);
					this.setColor(program, frameRGB, colorOffset, 1);
					gl.uniform1f(
						this.uniform(program, "u_halfWidth"),
						(styles.frameWidthCss[layerId] as number) / 2,
					);
					gl.bindVertexArray(this.proxyVao);
					gl.bindBuffer(gl.ARRAY_BUFFER, this.proxyBuffer);
					gl.vertexAttribPointer(1, 4, gl.FLOAT, false, PROXY_BYTES, offset);
					gl.vertexAttribPointer(2, 4, gl.FLOAT, false, PROXY_BYTES, offset + 16);
					gl.drawArraysInstanced(gl.TRIANGLES, 0, 24, count);
					stats.drawCalls++;
					stats.proxyDraws++;
				}
			}
		}
	}

	private instanceFloats(frame: FrameBuilder): number {
		let total = 0;
		for (let run = 0; run < frame.runCount; run++) total += frame.cellRuns[3 * run + 2] as number;
		return total * INSTANCE_STRIDE;
	}

	private proxyFloats(frame: FrameBuilder): number {
		let total = 0;
		for (let r = 0; r < frame.proxyRunCount; r++) total += frame.proxyRuns[3 * r + 2] as number;
		return total * PROXY_STRIDE;
	}

	private evictIfNeeded(): void {
		if (this.gpuBytes <= this.gpuMemoryBudgetBytes) return;
		const candidates: GpuBatch[] = [];
		for (const list of this.cache.values()) {
			for (const batch of list)
				if (batch && batch.lastUsedFrame < this.frameIndex) candidates.push(batch);
		}
		candidates.sort((a, b) => a.lastUsedFrame - b.lastUsedFrame);
		for (const batch of candidates) {
			if (this.gpuBytes <= this.gpuMemoryBudgetBytes * 0.8) break;
			this.releaseBatch(batch);
			const list = this.cache.get(batch.cellId);
			if (list) list[batch.batchIndex] = undefined;
		}
	}

	private resolveTimerQueries(): void {
		const ext = this.timerExt;
		if (!ext) return;
		const gl = this.gl;
		while (this.pendingQueries.length > 0) {
			const query = this.pendingQueries[0] as WebGLQuery;
			if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
			const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
			const ns = gl.getQueryParameter(query, gl.QUERY_RESULT) as number;
			if (!disjoint) this.lastGpuMs = ns / 1e6;
			gl.deleteQuery(query);
			this.pendingQueries.shift();
		}
	}

	get timerQuerySupported(): boolean {
		return this.timerExt !== null;
	}

	/**
	 * Render into an offscreen RGBA8 target and read it back (rows top to
	 * bottom). `samples` = 0 for exact pixel-center coverage, 4 for MSAA.
	 */
	renderToPixels(
		width: number,
		height: number,
		samples: number,
		drawInto: (target: DrawTarget) => void,
	): Uint8Array {
		const gl = this.gl;
		const color = gl.createRenderbuffer();
		const fbo = gl.createFramebuffer();
		gl.bindRenderbuffer(gl.RENDERBUFFER, color);
		gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
		let resolveFbo: WebGLFramebuffer | null = null;
		let resolveRb: WebGLRenderbuffer | null = null;
		if (samples > 0) {
			gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, width, height);
		} else {
			gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, height);
		}
		gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
		drawInto({ framebuffer: fbo, width, height, cssWidth: width, cssHeight: height, dpr: 1 });
		let readFbo = fbo;
		if (samples > 0) {
			resolveRb = gl.createRenderbuffer();
			resolveFbo = gl.createFramebuffer();
			gl.bindRenderbuffer(gl.RENDERBUFFER, resolveRb);
			gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, height);
			gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, resolveFbo);
			gl.framebufferRenderbuffer(
				gl.DRAW_FRAMEBUFFER,
				gl.COLOR_ATTACHMENT0,
				gl.RENDERBUFFER,
				resolveRb,
			);
			gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fbo);
			gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
			readFbo = resolveFbo as WebGLFramebuffer;
		}
		gl.bindFramebuffer(gl.FRAMEBUFFER, readFbo);
		const pixels = new Uint8Array(width * height * 4);
		gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.deleteFramebuffer(fbo);
		gl.deleteRenderbuffer(color);
		if (resolveFbo) gl.deleteFramebuffer(resolveFbo);
		if (resolveRb) gl.deleteRenderbuffer(resolveRb);
		// Flip to top-to-bottom rows.
		const flipped = new Uint8Array(pixels.length);
		const rowBytes = width * 4;
		for (let row = 0; row < height; row++) {
			flipped.set(
				pixels.subarray((height - 1 - row) * rowBytes, (height - row) * rowBytes),
				row * rowBytes,
			);
		}
		return flipped;
	}

	dispose(): void {
		this.releaseAll();
		const gl = this.gl;
		if (this.isContextLost) return;
		for (const buffer of this.instanceBuffers) gl.deleteBuffer(buffer);
		gl.deleteBuffer(this.proxyBuffer);
		gl.deleteVertexArray(this.outlineVao);
		gl.deleteVertexArray(this.proxyVao);
		if (this.patternTexture) gl.deleteTexture(this.patternTexture);
		for (const program of Object.values(this.programs)) gl.deleteProgram(program);
	}
}
