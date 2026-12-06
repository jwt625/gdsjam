<script lang="ts">
import { onDestroy, onMount } from "svelte";
import type { ParticipantViewport } from "../../lib/collaboration/types";
import { createMinimapSource } from "../../lib/gl/minimapSource";
import { followViewerRightInset } from "../../lib/layers/layerPanelDock";
import { GDSDocumentMinimapSource } from "../../lib/overlays2d/MinimapSource";
import { MinimapRenderer } from "../../lib/renderer/MinimapRenderer";
import {
	selectedRendererKind,
	type ViewerRenderer,
} from "../../lib/viewer/initializeViewerRenderer";
import { layerStore } from "../../stores/layerStore";
import { getPanelZIndex, panelZIndexStore } from "../../stores/panelZIndexStore";
import type { BoundingBox, GDSDocument } from "../../types/gds";

interface Props {
	visible?: boolean;
	document: GDSDocument | null;
	viewportBounds: BoundingBox | null;
	participantViewports?: ParticipantViewport[];
	onNavigate?: (worldX: number, worldY: number, scale?: number) => void;
	/** WebGL2 mode: the main renderer whose prepared scene feeds the thumbnail. */
	viewerRenderer?: ViewerRenderer | null;
	/** WebGL2 mode: bumped after each completed document render (re-draws the thumbnail). */
	sceneVersion?: number;
}

const {
	visible = true,
	document,
	viewportBounds,
	participantViewports = [],
	onNavigate,
	viewerRenderer = null,
	sceneVersion = 0,
}: Props = $props();

const webglMode = selectedRendererKind() === "webgl";

// Z-index for this panel
const zIndex = getPanelZIndex("minimap");

// Panel state
let isCollapsed = $state(false);
let panelPosition = $state({ x: -1, y: -1 }); // -1 means use default (bottom-right)
let panelSize = $state({ width: 200, height: 150 }); // Default 30% will be calculated on mount
let isDragging = $state(false);
let isResizing = $state(false);
let dragStart = $state({ x: 0, y: 0 });
let resizeStart = $state({ width: 0, height: 0, x: 0, y: 0 });

// Canvas and renderer
let canvasElement: HTMLCanvasElement | null = $state(null);
let minimapRenderer: MinimapRenderer | null = $state(null);

// Constants
const MIN_SIZE = 100;
const MAX_SIZE = 800; // 2x larger limit
const STORAGE_KEY = "minimap-state";

// Load saved state from localStorage
function loadState() {
	try {
		const saved = localStorage.getItem(STORAGE_KEY);
		if (saved) {
			const state = JSON.parse(saved);
			if (state.position) panelPosition = state.position;
			if (state.size) panelSize = state.size;
			if (state.collapsed !== undefined) isCollapsed = state.collapsed;
		}
	} catch (e) {
		// Silently fail - state loading is not critical
	}
}

// Save state to localStorage
function saveState() {
	try {
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({
				position: panelPosition,
				size: panelSize,
				collapsed: isCollapsed,
			}),
		);
	} catch (e) {
		// Silently fail - state saving is not critical
	}
}

// Initialize default position (bottom-right, 30% of canvas)
function initDefaultPosition() {
	if (panelPosition.x === -1 || panelPosition.y === -1) {
		const viewportWidth = window.innerWidth;
		const viewportHeight = window.innerHeight;

		// 30% of smaller dimension
		const defaultSize = Math.min(viewportWidth, viewportHeight) * 0.3;
		panelSize = {
			width: Math.min(Math.max(defaultSize, MIN_SIZE), MAX_SIZE),
			height: Math.min(Math.max(defaultSize * 0.75, MIN_SIZE), MAX_SIZE),
		};

		// Position at bottom-right with 10px margin
		panelPosition = {
			x: viewportWidth - panelSize.width - 10,
			y: viewportHeight - panelSize.height - 60, // Account for header
		};
	}
}

// Constrain panel position to be within viewport bounds
function constrainPosition() {
	const viewportWidth = window.innerWidth;
	const viewportHeight = window.innerHeight;

	// Calculate effective panel size
	const effectiveWidth = isCollapsed ? 100 : panelSize.width;

	// Constrain position
	let newX = panelPosition.x;
	let newY = panelPosition.y;

	// Ensure at least part of the panel is visible
	const minVisiblePx = 50;

	if (newX + effectiveWidth < minVisiblePx) {
		newX = minVisiblePx - effectiveWidth;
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

// Drag handlers (mouse)
function handleHeaderMouseDown(e: MouseEvent) {
	e.preventDefault();
	startDrag(e.clientX, e.clientY);
}

// Drag handlers (touch)
function handleHeaderTouchStart(e: TouchEvent) {
	e.preventDefault();
	const touch = e.touches[0];
	if (touch) {
		startDrag(touch.clientX, touch.clientY);
	}
}

function startDrag(clientX: number, clientY: number) {
	isDragging = true;
	dragStart = { x: clientX - panelPosition.x, y: clientY - panelPosition.y };
	window.addEventListener("mousemove", handlePointerMove);
	window.addEventListener("mouseup", handlePointerUp);
	window.addEventListener("touchmove", handleTouchMove, { passive: false });
	window.addEventListener("touchend", handlePointerUp);
}

function handlePointerMove(e: MouseEvent) {
	if (isDragging) {
		panelPosition = {
			x: e.clientX - dragStart.x,
			y: e.clientY - dragStart.y,
		};
	} else if (isResizing) {
		const dx = e.clientX - resizeStart.x;
		const dy = e.clientY - resizeStart.y;
		panelSize = {
			width: Math.min(Math.max(resizeStart.width + dx, MIN_SIZE), MAX_SIZE),
			height: Math.min(Math.max(resizeStart.height + dy, MIN_SIZE), MAX_SIZE),
		};
	}
}

function handleTouchMove(e: TouchEvent) {
	e.preventDefault();
	const touch = e.touches[0];
	if (!touch) return;

	if (isDragging) {
		panelPosition = {
			x: touch.clientX - dragStart.x,
			y: touch.clientY - dragStart.y,
		};
	} else if (isResizing) {
		const dx = touch.clientX - resizeStart.x;
		const dy = touch.clientY - resizeStart.y;
		panelSize = {
			width: Math.min(Math.max(resizeStart.width + dx, MIN_SIZE), MAX_SIZE),
			height: Math.min(Math.max(resizeStart.height + dy, MIN_SIZE), MAX_SIZE),
		};
	}
}

function handlePointerUp() {
	isDragging = false;
	isResizing = false;
	window.removeEventListener("mousemove", handlePointerMove);
	window.removeEventListener("mouseup", handlePointerUp);
	window.removeEventListener("touchmove", handleTouchMove);
	window.removeEventListener("touchend", handlePointerUp);
	constrainPosition();
	saveState();
}

// Resize handle (mouse)
function handleResizeMouseDown(e: MouseEvent) {
	e.preventDefault();
	e.stopPropagation();
	startResize(e.clientX, e.clientY);
}

// Resize handle (touch)
function handleResizeTouchStart(e: TouchEvent) {
	e.preventDefault();
	e.stopPropagation();
	const touch = e.touches[0];
	if (touch) {
		startResize(touch.clientX, touch.clientY);
	}
}

function startResize(clientX: number, clientY: number) {
	isResizing = true;
	resizeStart = { width: panelSize.width, height: panelSize.height, x: clientX, y: clientY };
	window.addEventListener("mousemove", handlePointerMove);
	window.addEventListener("mouseup", handlePointerUp);
	window.addEventListener("touchmove", handleTouchMove, { passive: false });
	window.addEventListener("touchend", handlePointerUp);
}

// Toggle collapse
function toggleCollapse() {
	isCollapsed = !isCollapsed;
	saveState();
}

// Initialize renderer
async function initRenderer() {
	if (!canvasElement || minimapRenderer) return;

	const newRenderer = new MinimapRenderer();
	await newRenderer.init(canvasElement);
	newRenderer.setOnNavigate((worldX, worldY, scale) => {
		onNavigate?.(worldX, worldY, scale);
	});

	// Resize to match current panel size
	newRenderer.resize(panelSize.width, panelSize.height);

	// Assign to reactive state AFTER setup is complete; the effects below then feed it.
	minimapRenderer = newRenderer;
}

// Thumbnail source: rebuilt only when the document or the layer colors change.
// The renderer caches the thumbnail bitmap and redraws it only on source, layer-visibility or
// size changes; viewport and participant updates only recomposite.
let sourceDocument: GDSDocument | null = null;
let sourceColorsKey = "";
let sourceViewer: ViewerRenderer | null = null;
let sourceSceneVersion = -1;
$effect(() => {
	const renderer = minimapRenderer;
	const doc = document;
	const colors = $layerStore.colors;
	const viewer = viewerRenderer;
	const version = sceneVersion;
	if (!renderer) return;
	if (webglMode) {
		// WebGL2: draw from the main renderer's prepared scene (same traversal and render scope).
		if (doc === sourceDocument && viewer === sourceViewer && version === sourceSceneVersion) return;
		sourceDocument = doc;
		sourceViewer = viewer;
		sourceSceneVersion = version;
		const getScene = viewer?.getPreparedScene?.bind(viewer);
		const getRoots = viewer?.getRootCellIds?.bind(viewer);
		const source =
			doc && getScene && getRoots
				? createMinimapSource(
						() => getScene(),
						() => getRoots(),
						{ getStyle: () => viewer?.getLayerStyleArrays?.() ?? null },
					)
				: null;
		renderer.setSource(source, source && doc ? doc.boundingBox : null);
		return;
	}
	const colorsKey = JSON.stringify(colors);
	if (doc === sourceDocument && colorsKey === sourceColorsKey) return;
	sourceDocument = doc;
	sourceColorsKey = colorsKey;
	const source = doc
		? new GDSDocumentMinimapSource(doc, { layerColors: new Map(Object.entries(colors)) })
		: null;
	renderer.setSource(source, source?.getWorldBounds() ?? null);
});

// WebGL2: fill mode and layer styles (colors, patterns) redraw the thumbnail.
let rendererStyleVersion = $state(0);
$effect(() => {
	const viewer = viewerRenderer;
	if (!webglMode || !viewer?.subscribeStyle) return;
	return viewer.subscribeStyle(() => {
		rendererStyleVersion++;
	});
});

// Layer visibility (from the layer panel and collaboration sync)
$effect(() => {
	const visibility = $layerStore.visibility;
	const styleKey = String(rendererStyleVersion);
	minimapRenderer?.setLayerStyle(new Map(Object.entries(visibility)), styleKey);
});

// Update viewport outline (this is cheap, runs on every viewport change)
$effect(() => {
	// Read viewportBounds at top level to ensure it's tracked as dependency
	const bounds = viewportBounds;

	if (minimapRenderer && bounds) {
		minimapRenderer.updateViewportOutline(bounds);
	}
});

// Update participant viewports when they change
$effect(() => {
	// Read participantViewports at top level to track as dependency
	const viewports = participantViewports;
	if (minimapRenderer && viewports) {
		minimapRenderer.updateParticipantViewports(viewports);
	}
});

// Resize renderer when panel size changes
// Read panelSize at top level to ensure Svelte tracks it as a dependency
$effect(() => {
	const width = panelSize.width;
	const height = panelSize.height;
	const collapsed = isCollapsed;

	if (minimapRenderer && !collapsed) {
		minimapRenderer.resize(width, height);
	}
});

// Initialize canvas when element is bound
$effect(() => {
	if (canvasElement && !minimapRenderer) {
		initRenderer();
	}
});

// Move with the viewer's right edge when the layer panel docks there (DevLog-008-12).
let stopFollowDock: (() => void) | null = null;

onMount(() => {
	loadState();
	initDefaultPosition();
	window.addEventListener("resize", handleWindowResize);
	stopFollowDock = followViewerRightInset(
		() => ({ x: panelPosition.x, width: isCollapsed ? 100 : panelSize.width }),
		(x) => {
			panelPosition = { ...panelPosition, x };
			saveState();
		},
	);
});

onDestroy(() => {
	window.removeEventListener("resize", handleWindowResize);
	stopFollowDock?.();
	minimapRenderer?.destroy();
	minimapRenderer = null;
});
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	class="minimap-panel"
	class:collapsed={isCollapsed}
	style="left: {panelPosition.x}px; top: {panelPosition.y}px; z-index: {$zIndex}; display: {visible ? 'block' : 'none'};"
	onmousedown={() => panelZIndexStore.bringToFront("minimap")}
	ontouchstart={() => panelZIndexStore.bringToFront("minimap")}
>
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="panel-header"
			onmousedown={handleHeaderMouseDown}
			ontouchstart={handleHeaderTouchStart}
			role="button"
			tabindex="0"
		>
			<h3>Minimap</h3>
			<button class="collapse-btn" onclick={toggleCollapse}>
				{isCollapsed ? "▼" : "▲"}
			</button>
		</div>

		<div class="minimap-content" style="width: {panelSize.width}px; height: {panelSize.height}px; display: {isCollapsed ? 'none' : 'block'};">
			<!-- Backing-store size (CSS size x device pixel ratio) is set by MinimapRenderer -->
			<canvas bind:this={canvasElement} data-testid="minimap-canvas"></canvas>
		</div>
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="resize-handle"
			style="display: {isCollapsed ? 'none' : 'block'};"
			onmousedown={handleResizeMouseDown}
			ontouchstart={handleResizeTouchStart}
		></div>
	</div>

<style>
	.minimap-panel {
		position: fixed;
		background: rgba(0, 0, 0, 0.9);
		border-radius: 0;
		font-family: monospace;
		font-size: 12px;
		box-shadow: 0 4px 6px rgba(0, 0, 0, 0.3);
		user-select: none;
		color: #ccc;
	}

	.panel-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 6px 10px;
		cursor: move;
		border-bottom: 1px solid rgba(255, 255, 255, 0.1);
	}

	.panel-header h3 {
		margin: 0;
		font-size: 12px;
		font-weight: normal;
	}

	.collapse-btn {
		background: none;
		border: none;
		color: #ccc;
		cursor: pointer;
		padding: 0 4px;
		font-size: 10px;
	}

	.collapse-btn:hover {
		color: #fff;
	}

	.minimap-content {
		position: relative;
		overflow: hidden;
	}

	.minimap-content canvas {
		display: block;
		width: 100%;
		height: 100%;
		border-radius: 0;
	}

	.resize-handle {
		position: absolute;
		bottom: 0;
		right: 0;
		width: 16px;
		height: 16px;
		cursor: se-resize;
		background: linear-gradient(135deg, transparent 50%, rgba(255, 255, 255, 0.3) 50%);
		border-radius: 0;
	}

	.minimap-panel.collapsed {
		width: auto;
	}
</style>

