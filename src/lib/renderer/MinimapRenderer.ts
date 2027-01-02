/**
 * MinimapRenderer - Canvas2D overview of the layout.
 *
 * - The layout thumbnail comes from a MinimapSource (in the app, the WebGL2 renderer's prepared
 *   scene through `createMinimapSource`) and is cached in an offscreen bitmap. It is redrawn only when
 *   the source, the layer visibility/style key, the size or the device pixel ratio change.
 * - Viewport and participant changes only recomposite: cached bitmap, participant viewports,
 *   own viewport outline.
 * - Click-to-navigate: a click inside a participant viewport navigates to that participant's exact
 *   view (center and scale); elsewhere it centers the main view on the clicked world point.
 *
 * Coordinates: world DBU, Y-up. The thumbnail fit keeps 10 CSS px padding and centers the layout.
 */

import type { BoundingBox, GDSDocument } from "../../types/gds";
import type { ParticipantViewport } from "../collaboration/types";
import {
	GDSDocumentMinimapSource,
	type MinimapDrawStats,
	type MinimapSource,
} from "../overlays2d/MinimapSource";
import { cssColor } from "../overlays2d/overlayMath";

/** Screen-space bounds for a participant viewport (used for click detection) */
interface ParticipantViewportScreenBounds {
	userId: string;
	left: number;
	top: number;
	width: number;
	height: number;
	// For navigation: exact view center and scale
	worldCenterX: number;
	worldCenterY: number;
	scale: number;
}

export interface MinimapRenderStats {
	/** Cell occurrences drawn with their own geometry in the last thumbnail. */
	instanceCount: number;
	proxyCount: number;
	/** Kept for compatibility; the Canvas2D minimap never skips cells (it draws proxies). */
	cellsSkipped: number;
	lastRenderTimeMs: number;
	thumbnailRenders: number;
}

/** Same container convention as the main view: screenX = offsetX + x * scale, screenY = offsetY - y * scale. */
interface MinimapFit {
	scale: number;
	offsetX: number;
	offsetY: number;
}

const BACKGROUND = "#1a1a1a";
const PADDING_PX = 10;

export class MinimapRenderer {
	private canvas: HTMLCanvasElement | null = null;
	private context: CanvasRenderingContext2D | null = null;
	private thumbnail: HTMLCanvasElement | null = null;
	private isInitialized = false;

	private widthPx = 0;
	private heightPx = 0;
	private dpr = 1;

	private source: MinimapSource | null = null;
	private documentBounds: BoundingBox | null = null;
	private fit: MinimapFit | null = null;
	private layerVisibility: ReadonlyMap<string, boolean> = new Map();
	private styleKey = "";
	private thumbnailKey: string | null = null;
	private sourceVersion = 0;

	private lastViewportBounds: BoundingBox | null = null;
	private participantViewports: ParticipantViewport[] = [];
	private participantViewportBounds: ParticipantViewportScreenBounds[] = [];
	private frameHandle: number | null = null;
	private paused = false;

	private stats: MinimapRenderStats = {
		instanceCount: 0,
		proxyCount: 0,
		cellsSkipped: 0,
		lastRenderTimeMs: 0,
		thumbnailRenders: 0,
	};

	private onNavigateCallback: ((worldX: number, worldY: number, scale?: number) => void) | null =
		null;
	private readonly pointerDownHandler: (event: PointerEvent) => void;

	constructor() {
		this.pointerDownHandler = (event: PointerEvent) => this.handlePointerDown(event);
	}

	/** Attach to a canvas element. Async only for API compatibility with earlier callers. */
	async init(canvas: HTMLCanvasElement): Promise<void> {
		if (this.isInitialized) return;
		this.canvas = canvas;
		this.context = canvas.getContext("2d");
		this.thumbnail = document.createElement("canvas");
		canvas.addEventListener("pointerdown", this.pointerDownHandler);
		this.isInitialized = true;
	}

	setOnNavigate(callback: ((worldX: number, worldY: number, scale?: number) => void) | null): void {
		this.onNavigateCallback = callback;
	}

	/**
	 * Set the thumbnail source and the world extent (DBU) to fit; null clears the minimap. The
	 * thumbnail is redrawn once.
	 */
	setSource(source: MinimapSource | null, worldBounds: BoundingBox | null): void {
		const valid =
			worldBounds !== null &&
			worldBounds.maxX > worldBounds.minX &&
			worldBounds.maxY > worldBounds.minY;
		this.source = valid ? source : null;
		this.documentBounds = valid && worldBounds ? { ...worldBounds } : null;
		this.sourceVersion++;
		this.updateFit();
		this.scheduleDraw();
	}

	/** Layer visibility plus a style key (for example the layer colors); redraws only on change. */
	setLayerStyle(layerVisibility: ReadonlyMap<string, boolean>, styleKey = ""): void {
		this.layerVisibility = new Map(layerVisibility);
		this.styleKey = styleKey;
		this.scheduleDraw();
	}

	/** Convenience: draw a GDSDocument with the given layer visibility and colors, synchronously. */
	async render(
		document: GDSDocument,
		layerVisibility: Map<string, boolean>,
		layerColors: Map<string, number>,
	): Promise<void> {
		const source = new GDSDocumentMinimapSource(document, { layerColors });
		this.setSource(source, source.getWorldBounds());
		this.setLayerStyle(layerVisibility, JSON.stringify([...layerColors]));
		this.renderNow();
	}

	updateViewportOutline(viewportBounds: BoundingBox): void {
		this.lastViewportBounds = { ...viewportBounds };
		this.scheduleDraw();
	}

	updateParticipantViewports(viewports: ParticipantViewport[]): void {
		this.participantViewports = viewports;
		this.scheduleDraw();
	}

	getStats(): MinimapRenderStats {
		return { ...this.stats };
	}

	/** Resize to a CSS size; the backing store follows the device pixel ratio. */
	resize(width: number, height: number): void {
		if (!this.canvas) return;
		const dpr = window.devicePixelRatio || 1;
		if (width === this.widthPx && height === this.heightPx && dpr === this.dpr) return;
		this.widthPx = width;
		this.heightPx = height;
		this.dpr = dpr;
		this.canvas.width = Math.max(1, Math.round(width * dpr));
		this.canvas.height = Math.max(1, Math.round(height * dpr));
		this.updateFit();
		// Resizing clears the canvas; repaint in the same task to avoid a blank frame.
		this.renderNow();
	}

	/** Draw synchronously (thumbnail if stale, then the composite). */
	renderNow(): void {
		if (this.frameHandle !== null) {
			cancelAnimationFrame(this.frameHandle);
			this.frameHandle = null;
		}
		this.draw();
	}

	destroy(): void {
		if (this.frameHandle !== null) cancelAnimationFrame(this.frameHandle);
		this.frameHandle = null;
		this.canvas?.removeEventListener("pointerdown", this.pointerDownHandler);
		this.canvas = null;
		this.context = null;
		this.thumbnail = null;
		this.source = null;
		this.documentBounds = null;
		this.fit = null;
		this.participantViewportBounds = [];
		this.participantViewports = [];
		this.lastViewportBounds = null;
		this.isInitialized = false;
	}

	private updateFit(): void {
		if (!this.documentBounds || this.widthPx <= 0 || this.heightPx <= 0) {
			this.fit = null;
			return;
		}
		const bounds = this.documentBounds;
		const scale = Math.min(
			(this.widthPx - PADDING_PX * 2) / (bounds.maxX - bounds.minX),
			(this.heightPx - PADDING_PX * 2) / (bounds.maxY - bounds.minY),
		);
		if (!(scale > 0) || !Number.isFinite(scale)) {
			this.fit = null;
			return;
		}
		const centerX = (bounds.minX + bounds.maxX) / 2;
		const centerY = (bounds.minY + bounds.maxY) / 2;
		this.fit = {
			scale,
			offsetX: this.widthPx / 2 - centerX * scale,
			offsetY: this.heightPx / 2 + centerY * scale,
		};
	}

	private worldToMinimap(fit: MinimapFit, x: number, y: number): { x: number; y: number } {
		return { x: fit.offsetX + x * fit.scale, y: fit.offsetY - y * fit.scale };
	}

	/** Nothing is drawn while paused (the minimap is not shown); what changed is drawn on resume. */
	setPaused(paused: boolean): void {
		if (paused === this.paused) return;
		this.paused = paused;
		if (!paused) this.scheduleDraw();
	}

	private scheduleDraw(): void {
		if (this.paused || !this.isInitialized || this.frameHandle !== null) return;
		this.frameHandle = requestAnimationFrame(() => {
			this.frameHandle = null;
			this.draw();
		});
	}

	private ensureThumbnail(thumbnail: HTMLCanvasElement): void {
		const visibility = JSON.stringify(
			[...this.layerVisibility.entries()].sort(([a], [b]) => a.localeCompare(b)),
		);
		const key = `${this.sourceVersion}|${this.widthPx}x${this.heightPx}@${this.dpr}|${this.styleKey}|${visibility}`;
		if (key === this.thumbnailKey) return;
		this.thumbnailKey = key;

		const start = performance.now();
		thumbnail.width = Math.max(1, Math.round(this.widthPx * this.dpr));
		thumbnail.height = Math.max(1, Math.round(this.heightPx * this.dpr));
		const ctx = thumbnail.getContext("2d");
		if (!ctx) return;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.fillStyle = BACKGROUND;
		ctx.fillRect(0, 0, thumbnail.width, thumbnail.height);

		let drawStats: MinimapDrawStats = { instances: 0, proxies: 0, ms: 0 };
		const fit = this.fit;
		if (this.source && fit) {
			// World box covering the whole canvas under the fit.
			const worldBBox: BoundingBox = {
				minX: -fit.offsetX / fit.scale,
				maxX: (this.widthPx - fit.offsetX) / fit.scale,
				minY: (fit.offsetY - this.heightPx) / fit.scale,
				maxY: fit.offsetY / fit.scale,
			};
			drawStats = this.source.drawInto(
				ctx,
				worldBBox,
				thumbnail.width,
				thumbnail.height,
				this.layerVisibility,
			);
		}
		this.stats = {
			instanceCount: drawStats.instances,
			proxyCount: drawStats.proxies,
			cellsSkipped: 0,
			lastRenderTimeMs: performance.now() - start,
			thumbnailRenders: this.stats.thumbnailRenders + 1,
		};
		if (this.canvas) {
			const data = this.canvas.dataset;
			data.minimapInstances = String(drawStats.instances);
			data.minimapProxies = String(drawStats.proxies);
			data.minimapRenders = String(this.stats.thumbnailRenders);
			data.minimapRenderMs = this.stats.lastRenderTimeMs.toFixed(1);
		}
	}

	private draw(): void {
		if (this.paused || !this.context || !this.thumbnail || this.widthPx <= 0 || this.heightPx <= 0)
			return;
		const ctx = this.context;
		const thumbnail = this.thumbnail;
		this.ensureThumbnail(thumbnail);
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.globalAlpha = 1;
		ctx.drawImage(thumbnail, 0, 0);
		ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
		this.drawParticipantViewports(ctx);
		this.drawViewportOutline(ctx);
	}

	private drawViewportOutline(ctx: CanvasRenderingContext2D): void {
		if (!this.lastViewportBounds || !this.fit) return;
		const bounds = this.lastViewportBounds;
		const fit = this.fit;
		const p1 = this.worldToMinimap(fit, bounds.minX, bounds.minY);
		const p2 = this.worldToMinimap(fit, bounds.maxX, bounds.maxY);
		ctx.strokeStyle = cssColor(0xcccccc);
		ctx.lineWidth = 3;
		ctx.strokeRect(
			Math.min(p1.x, p2.x),
			Math.min(p1.y, p2.y),
			Math.abs(p2.x - p1.x),
			Math.abs(p2.y - p1.y),
		);
	}

	private drawParticipantViewports(ctx: CanvasRenderingContext2D): void {
		this.participantViewportBounds = [];
		const fit = this.fit;
		if (!fit) return;
		for (const participant of this.participantViewports) {
			const vp = participant.viewport;
			// Main-view convention: the world top-left corner is (-x / scale, y / scale).
			const worldMinX = -vp.x / vp.scale;
			const worldMaxY = vp.y / vp.scale;
			const worldMaxX = worldMinX + vp.width / vp.scale;
			const worldMinY = worldMaxY - vp.height / vp.scale;
			const p1 = this.worldToMinimap(fit, worldMinX, worldMinY);
			const p2 = this.worldToMinimap(fit, worldMaxX, worldMaxY);
			const left = Math.min(p1.x, p2.x);
			const top = Math.min(p1.y, p2.y);
			const width = Math.abs(p2.x - p1.x);
			const height = Math.abs(p2.y - p1.y);
			if (width < 4 || height < 4) continue;

			this.participantViewportBounds.push({
				userId: participant.userId,
				left,
				top,
				width,
				height,
				worldCenterX: (worldMinX + worldMaxX) / 2,
				worldCenterY: (worldMinY + worldMaxY) / 2,
				scale: vp.scale,
			});

			const color = participant.color.startsWith("#")
				? Number.parseInt(participant.color.slice(1), 16)
				: 0x888888;
			if (participant.isFollowed) {
				ctx.strokeStyle = cssColor(color, 0.3);
				ctx.lineWidth = 4;
				ctx.strokeRect(left - 2, top - 2, width + 4, height + 4);
			}
			ctx.strokeStyle = cssColor(color, 0.9);
			ctx.lineWidth = 2;
			ctx.strokeRect(left, top, width, height);
			ctx.fillStyle = cssColor(color, 0.1);
			ctx.fillRect(left, top, width, height);

			// Name label on a translucent background at the top-left corner.
			ctx.font = `${participant.isFollowed ? "bold " : ""}10px Arial, sans-serif`;
			// Text box: glyph ascent + descent measured on "|ÉqÅM" (same metric as the overlays).
			const fontMetrics = ctx.measureText("|ÉqÅM");
			const ascent = fontMetrics.actualBoundingBoxAscent;
			const descent = fontMetrics.actualBoundingBoxDescent;
			const textWidth = ctx.measureText(participant.displayName).width;
			ctx.fillStyle = cssColor(0x1a1a1a, 0.7);
			ctx.fillRect(left, top, textWidth + 4, ascent + descent + 2);
			ctx.fillStyle = cssColor(color);
			ctx.textAlign = "left";
			ctx.textBaseline = "alphabetic";
			ctx.fillText(participant.displayName, left + 2, top + 2 + ascent);
		}
	}

	private handlePointerDown(event: PointerEvent): void {
		const fit = this.fit;
		if (!this.canvas || !fit) return;
		const rect = this.canvas.getBoundingClientRect();
		const screenX = event.clientX - rect.left;
		const screenY = event.clientY - rect.top;

		// Participant viewports first, topmost (last drawn) first.
		for (let i = this.participantViewportBounds.length - 1; i >= 0; i--) {
			const bounds = this.participantViewportBounds[i];
			if (!bounds) continue;
			if (
				screenX >= bounds.left &&
				screenX <= bounds.left + bounds.width &&
				screenY >= bounds.top &&
				screenY <= bounds.top + bounds.height
			) {
				this.onNavigateCallback?.(bounds.worldCenterX, bounds.worldCenterY, bounds.scale);
				return;
			}
		}
		this.onNavigateCallback?.(
			(screenX - fit.offsetX) / fit.scale,
			-(screenY - fit.offsetY) / fit.scale,
		);
	}
}
