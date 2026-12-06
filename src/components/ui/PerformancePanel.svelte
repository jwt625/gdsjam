<script lang="ts">
import { onDestroy, onMount, untrack } from "svelte";
import type {
	RenderDiagnosticNote,
	RenderDiagnostics,
} from "../../lib/diagnostics/renderDiagnostics";
import { followViewerRightInset } from "../../lib/layers/layerPanelDock";
import type { ViewerRenderer } from "../../lib/viewer/initializeViewerRenderer";
import { minimapRect } from "../../lib/viewer/minimapDock";
import {
	capPanelHeight,
	defaultPanelX,
	floatingBottomLimit,
	floatingTop,
	occupiedRects,
	viewerArea,
	viewerAreaNow,
} from "../../lib/viewer/panelLayout";
import { gdsStore } from "../../stores/gdsStore";
import { getPanelZIndex, panelZIndexStore } from "../../stores/panelZIndexStore";
import type { FileStatistics } from "../../types/gds";

interface Props {
	renderer: ViewerRenderer | null;
	visible: boolean;
	statistics: FileStatistics | null;
}

// biome-ignore lint/correctness/noUnusedVariables: statistics is used in template
const { renderer, visible, statistics }: Props = $props();

const zIndex = getPanelZIndex("performance");
const STORAGE_KEY = "performance-panel-state";

// Panel state
let isCollapsed = $state(false);
let panelPosition = $state({ x: -1, y: -1 });
let isDragging = $state(false);
let dragStart = $state({ x: 0, y: 0 });
let mouseDownTime = $state(0);
let mouseDownPos = $state({ x: 0, y: 0 });
const CLICK_THRESHOLD_MS = 200;
const DRAG_THRESHOLD_PX = 5;

function loadState() {
	try {
		const saved = localStorage.getItem(STORAGE_KEY);
		if (saved) {
			const state = JSON.parse(saved);
			if (state.position) panelPosition = state.position;
			if (state.collapsed !== undefined) isCollapsed = state.collapsed;
		}
	} catch (_e) {
		/* ignore */
	}
}

function saveState() {
	try {
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({ position: panelPosition, collapsed: isCollapsed }),
		);
	} catch (_e) {
		/* ignore */
	}
}

/** Panel box width (CSS `width`, border-box). */
const DEFAULT_WIDTH = 316;
let panelElement: HTMLDivElement | null = $state(null);

/**
 * No saved position: placed when first shown, below the FPS readout in the rightmost free slot
 * along the viewer top (left of the floating layer panel by default), DevLog-008-18. Not saved
 * until the user drags it.
 */
function initDefaultPosition() {
	if (panelPosition.x !== -1 && panelPosition.y !== -1) return;
	const area = viewerAreaNow();
	if (!area) return;
	const y = Math.round(floatingTop(area.rect));
	const width = Math.max(panelElement?.offsetWidth ?? 0, DEFAULT_WIDTH);
	const x = defaultPanelX(width, y, area.rect, occupiedRects(panelElement));
	panelPosition = { x, y };
	anchorRight = x + width;
}

/**
 * While at its default spot the panel keeps its right edge where it was placed: its width follows
 * the metrics text, which arrives after the first frame. A drag ends this.
 */
let anchorRight: number | null = null;
function keepAnchor() {
	if (anchorRight === null || !panelElement) return;
	const x = Math.round(anchorRight - panelElement.offsetWidth);
	if (x !== panelPosition.x) panelPosition = { ...panelPosition, x };
}

// Placement on show and hide. Position reads are untracked: a drag does not re-run this
// (DevLog-008-21).
$effect(() => {
	const shown = visible;
	void panelElement;
	untrack(() => {
		if (!shown) {
			// Hidden at its unsaved default spot: forget it, so the next show finds a slot in the
			// layout of that moment (the viewer may have moved, e.g. beside the LVS pane;
			// DevLog-008-20).
			if (anchorRight !== null) {
				anchorRight = null;
				panelPosition = { x: -1, y: -1 };
			}
			return;
		}
		initDefaultPosition();
	});
});

// Width changes keep the default spot's right edge. Own effect, so the observer lives as long as
// the panel element, not one drag move.
$effect(() => {
	if (!visible) return;
	const el = panelElement;
	if (!el || typeof ResizeObserver === "undefined") return;
	untrack(keepAnchor);
	const observer = new ResizeObserver(keepAnchor);
	observer.observe(el);
	return () => observer.disconnect();
});

/** Expanded: bottom above the readout row, the menu button and the minimap below it. */
const maxHeight = $derived(
	isCollapsed || !$viewerArea || panelPosition.x === -1
		? null
		: capPanelHeight(
				{ x: panelPosition.x, y: panelPosition.y, width: DEFAULT_WIDTH },
				floatingBottomLimit($viewerArea.rect, $viewerArea.windowHeight),
				[$minimapRect],
			),
);

// Constrain panel position to be within viewport bounds
function constrainPosition() {
	if (panelPosition.x === -1 || panelPosition.y === -1) return;
	const viewportWidth = window.innerWidth;
	const viewportHeight = window.innerHeight;

	const panelWidth = DEFAULT_WIDTH;

	// Constrain position
	let newX = panelPosition.x;
	let newY = panelPosition.y;

	// Ensure at least part of the panel is visible
	const minVisiblePx = 50;

	if (newX + panelWidth < minVisiblePx) {
		newX = minVisiblePx - panelWidth;
	}
	if (newX > viewportWidth - minVisiblePx) {
		newX = viewportWidth - minVisiblePx;
	}
	if (newY < 0) {
		newY = 0;
	}
	if (newY > viewportHeight - minVisiblePx) {
		newY = viewportHeight - minVisiblePx;
	}

	if (newX !== panelPosition.x || newY !== panelPosition.y) {
		panelPosition = { x: newX, y: newY };
		saveState();
	}
}

// Handle window resize
function handleWindowResize() {
	constrainPosition();
}

// Drag handlers
function handlePointerStart(clientX: number, clientY: number) {
	mouseDownTime = Date.now();
	mouseDownPos = { x: clientX, y: clientY };
	dragStart = { x: clientX - panelPosition.x, y: clientY - panelPosition.y };
}

function handlePointerMove(clientX: number, clientY: number) {
	const dx = Math.abs(clientX - mouseDownPos.x);
	const dy = Math.abs(clientY - mouseDownPos.y);
	if (!isDragging && (dx > DRAG_THRESHOLD_PX || dy > DRAG_THRESHOLD_PX)) isDragging = true;
	if (isDragging) {
		anchorRight = null;
		panelPosition = { x: clientX - dragStart.x, y: clientY - dragStart.y };
	}
}

function handlePointerEnd(clientX: number, clientY: number) {
	const elapsed = Date.now() - mouseDownTime;
	const dx = Math.abs(clientX - mouseDownPos.x);
	const dy = Math.abs(clientY - mouseDownPos.y);
	if (elapsed < CLICK_THRESHOLD_MS && dx < DRAG_THRESHOLD_PX && dy < DRAG_THRESHOLD_PX) {
		isCollapsed = !isCollapsed;
	}
	isDragging = false;
	saveState();
}

function handleHeaderMouseDown(e: MouseEvent) {
	handlePointerStart(e.clientX, e.clientY);
	window.addEventListener("mousemove", handleMouseMove);
	window.addEventListener("mouseup", handleMouseUp);
}
function handleMouseMove(e: MouseEvent) {
	handlePointerMove(e.clientX, e.clientY);
}
function handleMouseUp(e: MouseEvent) {
	window.removeEventListener("mousemove", handleMouseMove);
	window.removeEventListener("mouseup", handleMouseUp);
	handlePointerEnd(e.clientX, e.clientY);
}

function handleHeaderTouchStart(e: TouchEvent) {
	if (e.touches.length !== 1) return;
	e.preventDefault();
	const touch = e.touches[0]!;
	handlePointerStart(touch.clientX, touch.clientY);
	window.addEventListener("touchmove", handleTouchMove, { passive: false });
	window.addEventListener("touchend", handleTouchEnd);
	window.addEventListener("touchcancel", handleTouchEnd);
}
function handleTouchMove(e: TouchEvent) {
	if (e.touches.length !== 1) return;
	e.preventDefault();
	handlePointerMove(e.touches[0]!.clientX, e.touches[0]!.clientY);
}
function handleTouchEnd(e: TouchEvent) {
	e.preventDefault();
	window.removeEventListener("touchmove", handleTouchMove);
	window.removeEventListener("touchend", handleTouchEnd);
	window.removeEventListener("touchcancel", handleTouchEnd);
	handlePointerEnd(e.changedTouches[0]!.clientX, e.changedTouches[0]!.clientY);
}

// biome-ignore lint/correctness/noUnusedVariables: metrics is used in template
let metrics = $state<ReturnType<ViewerRenderer["getPerformanceMetrics"]>>({
	fps: 0,
	visiblePolygons: 0,
	totalPolygons: 0,
	zoomLevel: 1.0,
	viewportBounds: {
		minX: 0,
		minY: 0,
		maxX: 0,
		maxY: 0,
		width: 0,
		height: 0,
	},
	renderer: "webgl2",
	instances: 0,
	proxies: 0,
	drawCalls: 0,
	trianglesDrawn: 0,
	traversalMs: 0,
	cpuFrameMs: 0,
	gpuFrameMs: null,
	capHits: 0,
	effectiveProxyPx: 0,
	gpuBytes: 0,
	gpuStreamBytes: 0,
	residentBatches: 0,
});

// Update metrics periodically instead of reactively
const METRICS_UPDATE_INTERVAL_MS = 500;
let updateInterval: number | null = null;

// Move with the viewer's right edge when the layer panel docks there (DevLog-008-12).
let stopFollowDock: (() => void) | null = null;

onMount(() => {
	loadState();
	window.addEventListener("resize", handleWindowResize);
	stopFollowDock = followViewerRightInset(
		() =>
			panelPosition.x === -1
				? null
				: { x: panelPosition.x, width: panelElement?.offsetWidth || DEFAULT_WIDTH },
		(x) => {
			if (anchorRight !== null) {
				// Still the default spot: move the anchor, keep it unsaved.
				anchorRight += x - panelPosition.x;
				panelPosition = { ...panelPosition, x };
				return;
			}
			panelPosition = { ...panelPosition, x };
			saveState();
		},
		// Only a panel moved out of the column's way moves back with its edge (not one placed
		// beside the floating layer panel, which returns there on undock).
		{ glueOnlyAfterShift: true },
	);
	updateInterval = window.setInterval(() => {
		if (renderer && visible) {
			metrics = renderer.getPerformanceMetrics();
		}
	}, METRICS_UPDATE_INTERVAL_MS);
});

onDestroy(() => {
	window.removeEventListener("resize", handleWindowResize);
	stopFollowDock?.();
	if (updateInterval !== null) {
		clearInterval(updateInterval);
	}
});

// Format numbers with commas
// biome-ignore lint/correctness/noUnusedVariables: formatNumber is used in template
function formatNumber(num: number): string {
	return num.toLocaleString();
}

// Renderer metric by key, 0 when not a finite number
// biome-ignore lint/correctness/noUnusedVariables: metricNumber is used in template
function metricNumber(key: string): number {
	const value = (metrics as Record<string, unknown>)[key];
	return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

// Format zoom level with adaptive decimal places
// biome-ignore lint/correctness/noUnusedVariables: formatZoom is used in template
function formatZoom(zoom: number): string {
	// Use more decimal places for very small zoom values
	if (zoom < 0.01) {
		return `${zoom.toFixed(4)}x`;
	}
	if (zoom < 0.1) {
		return `${zoom.toFixed(3)}x`;
	}
	return `${zoom.toFixed(2)}x`;
}

// Format file size
// biome-ignore lint/correctness/noUnusedVariables: formatFileSize is used in template
function formatFileSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
	return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

// Format time
// biome-ignore lint/correctness/noUnusedVariables: formatTime is used in template
function formatTime(ms: number): string {
	if (ms < 1000) return `${ms.toFixed(0)} ms`;
	return `${(ms / 1000).toFixed(2)} s`;
}

// Render completeness and informational notes (zero-area polygons) for the Diagnostics section
// biome-ignore lint/correctness/noUnusedVariables: renderStatusLabel is used in template
function renderStatusLabel(diagnostics: RenderDiagnostics): string {
	switch (diagnostics.status) {
		case "complete":
			return "Complete";
		case "pending":
			return "Rendering";
		case "failed":
			return "Failed";
		default:
			return `Incomplete (${diagnostics.issues.length} warning${diagnostics.issues.length === 1 ? "" : "s"})`;
	}
}

const NOTE_LABELS: Record<RenderDiagnosticNote["code"], { label: string; explanation: string }> = {
	"degenerate-polygon": {
		label: "Degenerate Polygons Skipped",
		explanation:
			"BOUNDARY or BOX records with fewer than three unique points. They have zero area and draw nothing, so no visible geometry is missing.",
	},
	"zero-area-polygon": {
		label: "Zero-Area Polygons",
		explanation:
			"BOUNDARY or BOX records whose points all lie on one line. They have zero area and are kept.",
	},
};

// biome-ignore lint/correctness/noUnusedVariables: noteTooltip is used in template
function noteTooltip(note: RenderDiagnosticNote): string {
	const where = ($gdsStore.document?.diagnostics.degenerate.details ?? [])
		.filter((detail) => detail.code === note.code)
		.slice(0, 5)
		.map((detail) => `${detail.cellName ?? "(no cell)"}, record ${detail.recordIndex ?? "N/A"}`);
	const more = note.count > where.length ? `\n...and ${note.count - where.length} more` : "";
	return `${note.message}.\n${NOTE_LABELS[note.code].explanation}${where.length > 0 ? `\n\n${where.join("\n")}${more}` : ""}`;
}

// Format dimensions
// biome-ignore lint/correctness/noUnusedVariables: formatDimension is used in template
function formatDimension(um: number): string {
	if (um < 1000) return `${um.toFixed(1)} µm`;
	if (um < 1000000) return `${(um / 1000).toFixed(2)} mm`;
	return `${(um / 1000000).toFixed(2)} m`;
}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
{#if visible}
	<div
		class="performance-panel"
		class:collapsed={isCollapsed}
		class:dragging={isDragging}
		bind:this={panelElement}
		style="left: {panelPosition.x}px; top: {panelPosition.y}px; z-index: {$zIndex};{maxHeight === null ? '' : ` max-height: ${maxHeight}px;`}"
		onmousedown={() => panelZIndexStore.bringToFront("performance")}
	>
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="panel-header"
			onmousedown={handleHeaderMouseDown}
			ontouchstart={handleHeaderTouchStart}
			role="button"
			tabindex="0"
			aria-expanded={!isCollapsed}
		>
			<h3>Performance & File Info</h3>
			<svg class="chevron-icon" class:rotated={isCollapsed} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
				<polyline points="6 9 12 15 18 9"></polyline>
			</svg>
		</div>

		{#if !isCollapsed}
		<!-- Performance Metrics Section -->
		<div class="section-title">Performance</div>
		<div class="metrics-grid">
			<div class="metric">
				<span class="label">FPS:</span>
				<span class="value" class:warning={metrics.fps < 30} class:good={metrics.fps >= 30}>
					{metrics.fps}
				</span>
			</div>

			<div class="metric">
				<span class="label">Visible Polygons:</span>
				<span class="value">{formatNumber(metrics.visiblePolygons)}</span>
			</div>

			<div class="metric">
				<span class="label">Total Polygons:</span>
				<span class="value">{formatNumber(metrics.totalPolygons)}</span>
			</div>

			<div class="metric">
				<span class="label">Instances / Proxies:</span>
				<span class="value">{formatNumber(metricNumber("instances"))} / {formatNumber(metricNumber("proxies"))}</span>
			</div>

			<div class="metric">
				<span class="label">Draw Calls:</span>
				<span class="value">{formatNumber(metricNumber("drawCalls"))}</span>
			</div>

			<div class="metric">
				<span class="label">CPU / GPU Frame:</span>
				<span class="value">{metricNumber("cpuFrameMs").toFixed(1)} / {metrics.gpuFrameMs === null ? "N/A" : `${metricNumber("gpuFrameMs").toFixed(1)}`} ms</span>
			</div>

			<div class="metric">
				<span class="label">GPU Memory:</span>
				<span class="value">{formatFileSize(metricNumber("gpuBytes") + metricNumber("gpuStreamBytes"))}</span>
			</div>

			<div class="metric">
				<span class="label">Zoom Level:</span>
				<span class="value">{formatZoom(metrics.zoomLevel)}</span>
			</div>

			<div class="metric viewport-info">
				<span class="label">Viewport Size:</span>
				<span class="value viewport-bounds">
					{formatNumber(Math.round(metrics.viewportBounds.width))} × {formatNumber(
						Math.round(metrics.viewportBounds.height),
					)} db units
				</span>
			</div>

			<div class="metric viewport-coords">
				<span class="label">Viewport Min:</span>
				<span class="value viewport-bounds">
					({formatNumber(Math.round(metrics.viewportBounds.minX))}, {formatNumber(
						Math.round(metrics.viewportBounds.minY),
					)})
				</span>
			</div>

			<div class="metric viewport-coords">
				<span class="label">Viewport Max:</span>
				<span class="value viewport-bounds">
					({formatNumber(Math.round(metrics.viewportBounds.maxX))}, {formatNumber(
						Math.round(metrics.viewportBounds.maxY),
					)})
				</span>
			</div>
		</div>

		<!-- File Statistics Section -->
		{#if statistics}
			<div class="section-title">File Statistics</div>
			<div class="metrics-grid">
				<div class="metric">
					<span class="label">File:</span>
					<span class="value filename" title={statistics.fileName}>{statistics.fileName}</span>
				</div>

				<div class="metric">
					<span class="label">Size:</span>
					<span class="value">{formatFileSize(statistics.fileSizeBytes)}</span>
				</div>

				<div class="metric">
					<span class="label">Parse Time:</span>
					<span class="value">{formatTime(statistics.parseTimeMs)}</span>
				</div>

				<div class="metric">
					<span class="label">Total Cells:</span>
					<span class="value">{formatNumber(statistics.totalCells)}</span>
				</div>

				<div class="metric">
					<span class="label">Top Cells:</span>
					<span class="value">{formatNumber(statistics.topCellCount)}</span>
				</div>

				<div class="metric">
					<span class="label">Total Polygons:</span>
					<span class="value">{formatNumber(statistics.totalPolygons)}</span>
				</div>

				<div class="metric">
					<span class="label">Total Instances:</span>
					<span class="value">{formatNumber(statistics.totalInstances)}</span>
				</div>

				<div class="metric">
					<span class="label">Layers:</span>
					<span class="value">{formatNumber(statistics.layerStats.size)}</span>
				</div>

				<div class="metric">
					<span class="label">Layout Size:</span>
					<span class="value">
						{formatDimension(statistics.layoutWidth)} × {formatDimension(statistics.layoutHeight)}
					</span>
				</div>
			</div>
		{/if}

		{#if $gdsStore.renderDiagnostics.status !== "pending"}
			<div class="section-title">Diagnostics</div>
			<div class="metrics-grid" data-testid="performance-diagnostics">
				<div class="metric" title={$gdsStore.renderDiagnostics.issues.map((issue) => issue.message).join("\n")}>
					<span class="label">Render:</span>
					<span
						class="value"
						class:good={$gdsStore.renderDiagnostics.status === "complete"}
						class:warning={$gdsStore.renderDiagnostics.status !== "complete"}
						data-testid="performance-render-status"
					>
						{renderStatusLabel($gdsStore.renderDiagnostics)}
					</span>
				</div>
				{#each $gdsStore.renderDiagnostics.notes as note (note.code)}
					<div class="metric" title={noteTooltip(note)} data-testid="performance-diagnostic-note" data-code={note.code}>
						<span class="label">{NOTE_LABELS[note.code].label}:</span>
						<span class="value">{formatNumber(note.count)}</span>
					</div>
				{/each}
			</div>
		{/if}
		{/if}
	</div>
{/if}

<style>
	.performance-panel {
		position: fixed;
		background: rgba(0, 0, 0, 0.85);
		border: 1px solid #444;
		border-radius: 0;
		padding: 12px;
		font-family: monospace;
		font-size: 11px;
		color: #fff;
		/* Fixed width: the default slot (DevLog-008-18) must not depend on when the metrics text
		   arrives, and the panel does not jitter as values change. */
		width: 316px;
		box-sizing: border-box;
		max-height: calc(100vh - 50px);
		overflow-y: auto;
		-webkit-overflow-scrolling: touch;
		overscroll-behavior: contain;
		backdrop-filter: blur(4px);
		user-select: none;
	}

	.performance-panel.collapsed { max-height: 50px; overflow: hidden; }
	.performance-panel.dragging { cursor: grabbing; opacity: 0.9; }

	/* Mobile responsive adjustments */
	@media (max-width: 1023px) {
		.performance-panel {
			max-height: calc(100vh - 100px);
			max-width: calc(100vw - 20px);
			font-size: 10px;
		}
	}

	.panel-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 10px;
		padding-bottom: 8px;
		border-bottom: 1px solid #444;
		cursor: grab;
	}

	.performance-panel.dragging .panel-header { cursor: grabbing; }
	.panel-header:hover { background: rgba(255, 255, 255, 0.05); }

	h3 {
		margin: 0;
		font-size: 12px;
		font-weight: bold;
		color: #4a9eff;
	}

	.chevron-icon {
		width: 16px;
		height: 16px;
		color: #888;
		transition: transform 0.2s ease-out;
		flex-shrink: 0;
	}
	.chevron-icon.rotated { transform: rotate(-90deg); }

	.metrics-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 6px;
	}

	.metric {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
	}

	.label {
		color: #aaa;
		flex-shrink: 0;
	}

	.value {
		color: #fff;
		font-weight: bold;
		text-align: right;
		min-width: 0;
	}

	.value.good {
		color: #4ade80;
	}

	.value.warning {
		color: #fbbf24;
	}

	.section-title {
		margin-top: 12px;
		margin-bottom: 6px;
		padding-top: 8px;
		border-top: 1px solid #444;
		font-size: 11px;
		font-weight: bold;
		color: #888;
		text-transform: uppercase;
	}

	.filename {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		max-width: 180px;
	}
</style>

