<script lang="ts">
import { onDestroy, onMount, tick } from "svelte";
import type { ParticipantViewport } from "../../lib/collaboration/types";
import { createMinimapSource } from "../../lib/gl/minimapSource";
import {
	DOCK_WIDTH_DEFAULT,
	dockAllowed,
	dockColumnInset,
	followViewerRightInset,
} from "../../lib/layers/layerPanelDock";
import { MinimapRenderer } from "../../lib/renderer/MinimapRenderer";
import type { ViewerRenderer } from "../../lib/viewer/initializeViewerRenderer";
import {
	clampCornerSize,
	columnMinimapHeight,
	isSnapToCorner,
	layerDockColumn,
	MINIMAP_STATE_VERSION,
	minimapPlacement,
	parseMinimapState,
	setDockedMinimapRect,
	setMinimapRect,
} from "../../lib/viewer/minimapDock";
import { defaultMinimapPosition, viewerArea, viewerAreaNow } from "../../lib/viewer/panelLayout";
import {
	focusRailItem,
	isMinimapOnRail,
	keepActivationKeys,
	MINIMAP_RAIL_ICON,
	minimapOnRail,
	setRailItem,
} from "../../lib/viewer/rightRail";
import { layerStore } from "../../stores/layerStore";
import { getPanelZIndex, panelZIndexStore } from "../../stores/panelZIndexStore";
import type { BoundingBox, GDSDocument } from "../../types/gds";

interface Props {
	visible?: boolean;
	document: GDSDocument | null;
	viewportBounds: BoundingBox | null;
	participantViewports?: ParticipantViewport[];
	onNavigate?: (worldX: number, worldY: number, scale?: number) => void;
	/** The main renderer whose prepared scene feeds the thumbnail. */
	viewerRenderer?: ViewerRenderer | null;
	/** Bumped after each completed document render (re-draws the thumbnail). */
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

// Z-index for this panel
const zIndex = getPanelZIndex("minimap");

// Panel state. Floating: collapses to its header strip. Docked: minimizes to the right rail.
let isCollapsed = $state(false);
let isMinimized = $state(false);
let panelPosition = $state({ x: -1, y: -1 }); // -1 means use default (bottom-right)
let panelSize = $state({ width: 200, height: 150 }); // Default 30% will be calculated on mount
let isDragging = $state(false);
let isResizing = $state(false);
let dragStart = $state({ x: 0, y: 0 });
let resizeStart = $state({ width: 0, height: 0, x: 0, y: 0 });

// Docking (DevLog-008-15): saved preference; shown docked only where docking is offered.
// Docked by default, also when storage is unreadable (DevLog-008-25).
let isDocked = $state(true);
let canDock = $state(typeof window !== "undefined" && dockAllowed(window.innerWidth));
const placement = $derived(minimapPlacement(isDocked, canDock, $layerDockColumn));
const docked = $derived(placement !== "floating");
/** Header strip only: a floating minimap's collapse (the docked one minimizes to the rail instead). */
const stripOnly = $derived(!docked && isCollapsed);
/** Docked, shown and minimized: an icon at the bottom of App's right rail (DevLog-008-22). */
const onRail = $derived(isMinimapOnRail(docked, visible, isMinimized));
/** Floating position when the current drag started (kept when the drag docks the minimap). */
let dragOrigin = { x: 0, y: 0 };
let lastPointer = { x: 0, y: 0 };
/** Docked placement preview while a drag would snap docked (window coordinates). */
let snapPreview = $state<{ left: number; top: number; width: number; height: number } | null>(null);

// Elements, canvas and renderer
let panelElement: HTMLDivElement | null = $state(null);
let headerElement: HTMLDivElement | null = $state(null);
let contentElement: HTMLDivElement | null = $state(null);
let canvasElement: HTMLCanvasElement | null = $state(null);
let minimapRenderer: MinimapRenderer | null = $state(null);

// Constants
const MIN_SIZE = 100;
const MAX_SIZE = 800; // 2x larger limit
const STORAGE_KEY = "minimap-state";
/** Above the floating panels (z-index 100 and up), below menus and modals (z-index 998 and up). */
const DOCKED_Z_INDEX = 120;

/** Canvas height when docked in the column: column width x layout aspect, clamped. */
const columnHeight = $derived(
	// The column's own width (the right rail beside it is not part of it)
	columnMinimapHeight($dockColumnInset || DOCK_WIDTH_DEFAULT, document?.boundingBox ?? null),
);
/** Corner resize (top-left handle): +1 grows up and left. */
let resizeSign = 1;

// Load saved state from localStorage
function loadState() {
	try {
		const state = parseMinimapState(localStorage.getItem(STORAGE_KEY));
		panelPosition = state.position;
		if (state.size) panelSize = state.size;
		isCollapsed = state.collapsed;
		isMinimized = state.minimized;
		// No saved state, or one saved before docking was the default: docked (bottom of the layer
		// column, else the viewer's corner) where docking is offered (DevLog-008-18, -25).
		isDocked = state.docked;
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
				version: MINIMAP_STATE_VERSION,
				position: panelPosition,
				size: panelSize,
				collapsed: isCollapsed,
				docked: isDocked,
				minimized: isMinimized,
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

		// Bottom-right, 10 px from the window's right edge, bottom above the coordinate readout row
		// and the menu button (DevLog-008-18). Header strip and borders: measured, else 33 px.
		const area = viewerAreaNow();
		const chrome =
			(headerElement?.offsetHeight ?? 0) > 0 ? (headerElement?.offsetHeight ?? 0) + 6 : 33;
		const viewer = area?.rect ?? {
			left: 0,
			top: 0,
			right: viewportWidth,
			bottom: viewportHeight,
		};
		panelPosition = defaultMinimapPosition(
			{ width: panelSize.width, height: panelSize.height + chrome },
			viewer,
			viewportWidth,
			viewportHeight,
		);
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
	canDock = dockAllowed(window.innerWidth);
	constrainPosition();
	publishReservedRect();
}

// ---------------------------------------------------------------- docking

function setDocked(next: boolean) {
	if (next && !canDock) return;
	isDocked = next;
	snapPreview = null;
	if (!next) constrainPosition();
	saveState();
}

function stopHeaderPointer(e: Event) {
	e.stopPropagation();
}

/**
 * The docked placement a drag released at (clientX, clientY) would snap to (window coordinates),
 * or null. Snap points: the viewer's bottom-right corner and, with the layer column open, the
 * column's bottom-right corner.
 */
function snapTarget(
	clientX: number,
	clientY: number,
): { left: number; top: number; width: number; height: number } | null {
	if (!canDock) return null;
	const doc = window.document;
	const viewer = doc.querySelector(".viewer-wrapper")?.getBoundingClientRect();
	if (!viewer) return null;
	const nearViewer = isSnapToCorner(clientX, clientY, { x: viewer.right, y: viewer.bottom });
	const headerHeight = headerElement?.offsetHeight ?? 27;
	if ($layerDockColumn === "column") {
		const slot = doc.querySelector("[data-layer-dock-slot]")?.getBoundingClientRect();
		if (!slot) return null;
		if (!nearViewer && !isSnapToCorner(clientX, clientY, { x: slot.right, y: slot.bottom }))
			return null;
		// Docked, the minimap is never a header strip
		const height = headerHeight + columnHeight;
		return { left: slot.left, top: slot.bottom - height, width: slot.width, height };
	}
	if (!nearViewer) return null;
	const size = clampToViewer(panelSize);
	const width = size.width + 1;
	const height = headerHeight + size.height + 1;
	return { left: viewer.right - width, top: viewer.bottom - height, width, height };
}

/**
 * Column placement: moves the panel's root element into App's dock slot (below the docked layer
 * panel) and back to its own place otherwise. The root is the component's only node, so Svelte
 * removes it correctly wherever it sits.
 */
function dockInto(node: HTMLElement, inColumn: boolean) {
	const home = node.parentNode;
	const homeNext = node.nextSibling;
	const apply = (want: boolean) => {
		const slot = window.document.querySelector<HTMLElement>("[data-layer-dock-slot]");
		if (want && slot) {
			if (node.parentNode !== slot) slot.appendChild(node);
			return;
		}
		if (home && node.parentNode !== home) {
			home.insertBefore(node, homeNext && homeNext.parentNode === home ? homeNext : null);
		}
	};
	apply(inColumn);
	return { update: apply };
}

/**
 * Publish the corner-docked rectangle (menu button, floating panels) and the in-viewer rectangle
 * in any placement but the column (floating panels keep above it, DevLog-008-18).
 */
function publishReservedRect() {
	if (placement === "column" || !visible || onRail || !panelElement) {
		setDockedMinimapRect(null);
		setMinimapRect(null);
		return;
	}
	const r = panelElement.getBoundingClientRect();
	const rect =
		r.width > 0 && r.height > 0
			? { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
			: null;
	setDockedMinimapRect(placement === "corner" ? rect : null);
	setMinimapRect(rect);
}

// Re-publish on placement and visibility changes (both read in publishReservedRect) and on
// floating moves and resizes, which change the rect without a size change of the observed boxes.
$effect(() => {
	void panelElement;
	void panelPosition;
	void panelSize;
	void isCollapsed;
	void onRail;
	publishReservedRect();
});

// The right rail: the minimized docked minimap is its bottom icon; click restores it in place.
$effect(() => {
	minimapOnRail.set(onRail);
	setRailItem(
		"minimap",
		onRail
			? {
					id: "minimap",
					slot: "bottom",
					title: "Show minimap",
					ariaLabel: "Show minimap",
					icon: MINIMAP_RAIL_ICON,
					active: false,
					testId: "minimap-rail-restore",
					onActivate: () => setMinimized(false),
				}
			: null,
	);
});

// The observer covers size changes of the panel (collapse) and of the viewer container it sits in
// (side panel, LVS split, layer column). Own effect, so a drag move does not rebuild it
// (DevLog-008-21).
$effect(() => {
	const panel = panelElement;
	if (!panel || placement === "column" || typeof ResizeObserver === "undefined") return;
	const observer = new ResizeObserver(() => publishReservedRect());
	observer.observe(panel);
	if (panel.parentElement) observer.observe(panel.parentElement);
	return () => observer.disconnect();
});

// ---------------------------------------------------------------- drag and resize

// Drag handlers (mouse); the docked minimap does not move
function handleHeaderMouseDown(e: MouseEvent) {
	if (docked) return;
	e.preventDefault();
	startDrag(e.clientX, e.clientY);
}

// Drag handlers (touch)
function handleHeaderTouchStart(e: TouchEvent) {
	if (docked) return;
	e.preventDefault();
	const touch = e.touches[0];
	if (touch) {
		startDrag(touch.clientX, touch.clientY);
	}
}

function startDrag(clientX: number, clientY: number) {
	isDragging = true;
	dragStart = { x: clientX - panelPosition.x, y: clientY - panelPosition.y };
	dragOrigin = { ...panelPosition };
	lastPointer = { x: clientX, y: clientY };
	window.addEventListener("mousemove", handlePointerMove);
	window.addEventListener("mouseup", handlePointerUp);
	window.addEventListener("touchmove", handleTouchMove, { passive: false });
	window.addEventListener("touchend", handlePointerUp);
}

function handlePointerMove(e: MouseEvent) {
	movePointer(e.clientX, e.clientY);
}

function handleTouchMove(e: TouchEvent) {
	e.preventDefault();
	const touch = e.touches[0];
	if (touch) movePointer(touch.clientX, touch.clientY);
}

function movePointer(clientX: number, clientY: number) {
	lastPointer = { x: clientX, y: clientY };
	if (isDragging) {
		panelPosition = {
			x: clientX - dragStart.x,
			y: clientY - dragStart.y,
		};
		snapPreview = snapTarget(clientX, clientY);
	} else if (isResizing) {
		const dx = (clientX - resizeStart.x) * resizeSign;
		const dy = (clientY - resizeStart.y) * resizeSign;
		const next = {
			width: Math.min(Math.max(resizeStart.width + dx, MIN_SIZE), MAX_SIZE),
			height: Math.min(Math.max(resizeStart.height + dy, MIN_SIZE), MAX_SIZE),
		};
		panelSize = placement === "corner" ? clampToViewer(next) : next;
	}
}

function handlePointerUp(e: MouseEvent | TouchEvent) {
	const touch = "changedTouches" in e ? e.changedTouches[0] : undefined;
	const point = touch
		? { x: touch.clientX, y: touch.clientY }
		: "clientX" in e
			? { x: e.clientX, y: e.clientY }
			: lastPointer;
	if (isDragging && snapTarget(point.x, point.y)) {
		// docked by the drag: the floating position stays where the drag started
		panelPosition = dragOrigin;
		isDocked = true;
	}
	snapPreview = null;
	isDragging = false;
	isResizing = false;
	window.removeEventListener("mousemove", handlePointerMove);
	window.removeEventListener("mouseup", handlePointerUp);
	window.removeEventListener("touchmove", handleTouchMove);
	window.removeEventListener("touchend", handlePointerUp);
	constrainPosition();
	saveState();
}

/** Corner-docked size limits: the minimap stays inside the viewer area. */
function clampToViewer(size: { width: number; height: number }) {
	const viewer = window.document.querySelector(".viewer-wrapper")?.getBoundingClientRect();
	const header = headerElement?.offsetHeight ?? 27;
	return clampCornerSize(
		size,
		viewer ? { width: viewer.width, height: viewer.height } : null,
		header,
		{
			min: MIN_SIZE,
			max: MAX_SIZE,
		},
	);
}

// Resize handle (mouse); the corner-docked minimap's handle is on its top-left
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
	resizeSign = placement === "corner" ? -1 : 1;
	isResizing = true;
	// From the shown size (the corner can show less than the saved size in a narrow viewer)
	resizeStart = { width: shownSize.width, height: shownSize.height, x: clientX, y: clientY };
	window.addEventListener("mousemove", handlePointerMove);
	window.addEventListener("mouseup", handlePointerUp);
	window.addEventListener("touchmove", handleTouchMove, { passive: false });
	window.addEventListener("touchend", handlePointerUp);
}

// Toggle collapse (floating: header strip)
function toggleCollapse() {
	isCollapsed = !isCollapsed;
	saveState();
}

// Docked: minimize to the right rail, or restore from it. Focus follows (the pressed button
// disappears): to the rail icon, or back to the minimize button.
async function setMinimized(next: boolean) {
	isMinimized = next;
	saveState();
	if (next) focusRailItem("minimap");
	else {
		await tick();
		panelElement?.querySelector<HTMLElement>("[data-testid='minimap-minimize']")?.focus();
	}
}

// Initialize renderer
async function initRenderer() {
	if (!canvasElement || minimapRenderer) return;

	const newRenderer = new MinimapRenderer();
	await newRenderer.init(canvasElement);
	newRenderer.setOnNavigate((worldX, worldY, scale) => {
		onNavigate?.(worldX, worldY, scale);
	});

	// Resize to the canvas box (the panel size while it is not laid out)
	const box = contentElement?.getBoundingClientRect();
	if (box && box.width > 0 && box.height > 0) newRenderer.resize(box.width, box.height);
	else newRenderer.resize(panelSize.width, panelSize.height);

	// Assign to reactive state AFTER setup is complete; the effects below then feed it.
	minimapRenderer = newRenderer;
}

// Thumbnail source: rebuilt only when the document, the viewer or its scene changes.
// The renderer caches the thumbnail bitmap and redraws it only on source, layer-visibility or
// size changes; viewport and participant updates only recomposite.
let sourceDocument: GDSDocument | null = null;
let sourceViewer: ViewerRenderer | null = null;
let sourceSceneVersion = -1;
$effect(() => {
	const renderer = minimapRenderer;
	const doc = document;
	const viewer = viewerRenderer;
	const version = sceneVersion;
	if (!renderer) return;
	// Draw from the main renderer's prepared scene (same traversal and render scope).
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
});

// Fill mode and layer styles (colors, patterns) redraw the thumbnail.
let rendererStyleVersion = $state(0);
$effect(() => {
	const viewer = viewerRenderer;
	if (!viewer?.subscribeStyle) return;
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

// Keep the canvas backing store at the canvas box size in every placement (floating resize,
// docking, column width changes). A collapsed or hidden minimap has no box and is not drawn.
$effect(() => {
	const renderer = minimapRenderer;
	const content = contentElement;
	if (!renderer || !content || typeof ResizeObserver === "undefined") return;
	const sync = () => {
		// Fractional CSS size (a 202.5 px box at DPR 2 is 405 device px, not 406)
		const r = content.getBoundingClientRect();
		const shown = r.width > 0 && r.height > 0;
		renderer.setPaused(!shown);
		if (shown) renderer.resize(r.width, r.height);
	};
	sync();
	const observer = new ResizeObserver(sync);
	observer.observe(content);
	return () => observer.disconnect();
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
		// While docked, the saved floating position stays as it is (undock returns there).
		() => (docked ? null : { x: panelPosition.x, width: isCollapsed ? 100 : panelSize.width }),
		(x) => {
			panelPosition = { ...panelPosition, x };
			saveState();
		},
	);
});

onDestroy(() => {
	window.removeEventListener("resize", handleWindowResize);
	window.removeEventListener("mousemove", handlePointerMove);
	window.removeEventListener("mouseup", handlePointerUp);
	window.removeEventListener("touchmove", handleTouchMove);
	window.removeEventListener("touchend", handlePointerUp);
	stopFollowDock?.();
	minimapOnRail.set(false);
	setRailItem("minimap", null);
	setDockedMinimapRect(null);
	setMinimapRect(null);
	minimapRenderer?.destroy();
	minimapRenderer = null;
});

/**
 * Shown canvas size: in the corner it stays inside the current viewer (e.g. the 240 px viewer
 * beside the widest LVS pane, DevLog-008-20) without changing the saved size.
 */
const shownSize = $derived.by(() => {
	if (placement !== "corner" || !$viewerArea) return panelSize;
	const r = $viewerArea.rect;
	return clampCornerSize(
		panelSize,
		{ width: r.right - r.left, height: r.bottom - r.top },
		headerElement?.offsetHeight ?? 27,
		{ min: MIN_SIZE, max: MAX_SIZE },
	);
});

const panelStyle = $derived.by(() => {
	const display = `display: ${visible && !onRail ? "block" : "none"};`;
	if (placement === "column") return display;
	// Corner: 1 px left border outside the floating canvas width (canvas size unchanged)
	if (placement === "corner")
		return `width: ${shownSize.width + 1}px; z-index: ${DOCKED_Z_INDEX}; ${display}`;
	return `left: ${panelPosition.x}px; top: ${panelPosition.y}px; z-index: ${$zIndex}; ${display}`;
});
const contentStyle = $derived(
	placement === "column"
		? `height: ${columnHeight}px;`
		: `width: ${shownSize.width}px; height: ${shownSize.height}px; display: ${stripOnly ? "none" : "block"};`,
);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	bind:this={panelElement}
	class="minimap-panel"
	class:collapsed={stripOnly}
	class:docked-corner={placement === "corner"}
	class:docked-column={placement === "column"}
	style={panelStyle}
	onmousedown={() => panelZIndexStore.bringToFront("minimap")}
	ontouchstart={() => panelZIndexStore.bringToFront("minimap")}
	use:dockInto={placement === "column"}
	data-testid="minimap-panel"
	data-placement={placement}
	data-minimized={onRail}
>
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			bind:this={headerElement}
			class="panel-header"
			onmousedown={handleHeaderMouseDown}
			ontouchstart={handleHeaderTouchStart}
			role="button"
			tabindex="0"
		>
			<h3>Minimap</h3>
			<div class="header-controls">
				{#if canDock}
					<button
						type="button"
						class="dock-button"
						aria-pressed={docked}
						aria-label={docked ? "Undock the minimap" : "Dock the minimap to the bottom right"}
						title={docked ? "Undock: float the minimap at its last position" : "Dock to the bottom right of the viewer (or drag the minimap to the bottom-right corner)"}
						onmousedown={stopHeaderPointer}
						ontouchstart={stopHeaderPointer}
						onclick={() => setDocked(!docked)}
						data-testid="minimap-dock-toggle"
					>
						<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">
							{#if docked}
								<rect x="1.5" y="2.5" width="13" height="11"></rect>
								<rect x="5.5" y="5.5" width="6" height="5" fill="currentColor" stroke="none"></rect>
							{:else}
								<rect x="1.5" y="2.5" width="13" height="11"></rect>
								<rect x="8.5" y="8.5" width="6" height="5" fill="currentColor" stroke="none"></rect>
							{/if}
						</svg>
					</button>
				{/if}
				{#if docked}
					<button
						type="button"
						class="dock-button"
						aria-label="Minimize the minimap to the right rail"
						title="Minimize to the right rail"
						onmousedown={stopHeaderPointer}
						ontouchstart={stopHeaderPointer}
						onclick={() => setMinimized(true)}
						onkeydown={keepActivationKeys}
						data-testid="minimap-minimize"
					>
						<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">
							<path d="M3 12.5h10" stroke-linecap="square"></path>
						</svg>
					</button>
				{:else}
					<button
						type="button"
						class="collapse-btn"
						onmousedown={stopHeaderPointer}
						onclick={toggleCollapse}
						aria-label={isCollapsed ? "Expand the minimap" : "Collapse the minimap"}
						data-testid="minimap-collapse"
					>
						{isCollapsed ? "▼" : "▲"}
					</button>
				{/if}
			</div>
		</div>

		<div class="minimap-content" bind:this={contentElement} style={contentStyle}>
			<!-- Backing-store size (CSS size x device pixel ratio) is set by MinimapRenderer -->
			<canvas bind:this={canvasElement} data-testid="minimap-canvas"></canvas>
		</div>
		{#if placement !== "column"}
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="resize-handle"
				class:top-left={placement === "corner"}
				style="display: {stripOnly ? 'none' : 'block'};"
				data-testid="minimap-resize"
				onmousedown={handleResizeMouseDown}
				ontouchstart={handleResizeTouchStart}
			></div>
		{/if}
		{#if snapPreview}
			<div
				class="dock-preview"
				style="left: {snapPreview.left}px; top: {snapPreview.top}px; width: {snapPreview.width}px; height: {snapPreview.height}px;"
				data-testid="minimap-dock-preview"
			></div>
		{/if}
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

	.minimap-panel.collapsed {
		width: auto;
	}

	/* Docked in the viewer's bottom-right corner: flush, no margin, border on top and left */
	.minimap-panel.docked-corner {
		position: absolute;
		right: 0;
		bottom: 0;
		box-sizing: border-box;
		border-top: 1px solid #333;
		border-left: 1px solid #333;
		box-shadow: none;
	}

	/* Docked at the bottom of the right dock column, below the docked layer panel */
	.minimap-panel.docked-column {
		position: relative;
		order: 1;
		flex: none;
		width: 100%;
		box-sizing: border-box;
		border-top: 1px solid #333;
		border-left: 1px solid #333;
		box-shadow: none;
	}

	.panel-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 6px 10px;
		cursor: move;
		border-bottom: 1px solid rgba(255, 255, 255, 0.1);
	}

	.docked-corner .panel-header,
	.docked-column .panel-header {
		cursor: default;
	}

	/* Room for the top-left resize grip */
	.docked-corner .panel-header {
		padding-left: 22px;
	}

	.panel-header h3 {
		margin: 0;
		font-size: 12px;
		font-weight: normal;
	}

	.header-controls {
		display: flex;
		align-items: center;
		gap: 6px;
	}

	.dock-button {
		width: 20px;
		height: 20px;
		padding: 2px;
		display: flex;
		align-items: center;
		justify-content: center;
		background: none;
		border: 1px solid transparent;
		border-radius: 0;
		color: #888;
		cursor: pointer;
		flex-shrink: 0;
	}
	.dock-button svg { width: 14px; height: 14px; }
	.dock-button:hover { color: #ddd; border-color: #555; }
	.dock-button[aria-pressed="true"] { color: #4a9eff; }
	.dock-button:focus-visible { outline: 1px solid #4a9eff; outline-offset: 0; }

	.dock-preview {
		position: fixed;
		box-sizing: border-box;
		background: rgba(74, 158, 255, 0.15);
		border: 1px solid #4a9eff;
		pointer-events: none;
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

	/* Absolute: the canvas's backing-store size must not feed the panel's intrinsic width (the
	   docked column's width comes from the layer panel only) */
	.minimap-content canvas {
		position: absolute;
		inset: 0;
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

	/* Corner-docked: the grip sits top-left (the panel grows up and left) */
	.resize-handle.top-left {
		top: 0;
		left: 0;
		bottom: auto;
		right: auto;
		cursor: nw-resize;
		background: linear-gradient(315deg, transparent 50%, rgba(255, 255, 255, 0.3) 50%);
		z-index: 1;
	}
</style>
