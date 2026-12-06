<script module lang="ts">
import { installLypIntegration } from "../../lib/layers/lypIntegration";

// Layer properties load paths (?lyp=, Files tab, drag-drop) are active from app start-up.
installLypIntegration();
</script>

<script lang="ts">
import { onDestroy, onMount, tick } from "svelte";
import {
	autoCollapse,
	clampDockWidth,
	DOCK_RAIL_WIDTH,
	DOCK_WIDTH_DEFAULT,
	DOCK_WIDTH_STEP,
	DOCK_WIDTH_STEP_LARGE,
	dockAllowed,
	dockColumnInset,
	dockColumnSpace,
	followViewerRightInset,
	isSnapToDock,
	parseDockWidth,
	parseLayerPanelState,
} from "../../lib/layers/layerPanelDock";
import { applyLayerVisibility } from "../../lib/layers/layerVisibility";
import {
	applyLypFile,
	bindStyleRenderer,
	resetLayerProperties,
} from "../../lib/layers/lypIntegration";
import {
	autoPatterns,
	patternRegistry,
	patternsSupported,
	type StyleRendererLike,
} from "../../lib/layers/styleAdapter";
import { layerDockColumn, minimapRect } from "../../lib/viewer/minimapDock";
import {
	capPanelHeight,
	floatingBottomLimit,
	floatingTop,
	viewerArea,
	viewerAreaNow,
} from "../../lib/viewer/panelLayout";
import {
	LAYERS_RAIL_ICON,
	layerRailMode,
	minimapOnRail,
	setRailItem,
} from "../../lib/viewer/rightRail";
import { collaborationStore } from "../../stores/collaborationStore";
import { type FillMode, type LayerStyle, layerStore } from "../../stores/layerStore";
import { getPanelZIndex, panelZIndexStore } from "../../stores/panelZIndexStore";
import type { FileStatistics } from "../../types/gds";

interface Props {
	statistics: FileStatistics | null;
	visible?: boolean;
	/** Viewer renderer; style calls are used only when it has them. */
	renderer?: StyleRendererLike | null;
}

const { statistics, visible = true, renderer = null }: Props = $props();

const zIndex = getPanelZIndex("layers");
const STORAGE_KEY = "layer-panel-state";
const PANEL_WIDTH = 300;

// Panel state
let isCollapsed = $state(false);
/** The docked column was folded to its rail for lack of room, not by the user (DevLog-008-18). */
let autoCollapsed = $state(false);
/** Floating position; kept while docked so undocking returns there. */
let panelPosition = $state({ x: -1, y: -1 });
/** Saved preference; the panel is shown docked only where docking is offered (wide windows). */
let isDocked = $state(false);
let canDock = $state(typeof window !== "undefined" && dockAllowed(window.innerWidth));
const docked = $derived(isDocked && canDock);
/** Dock preview while a drag would snap docked (viewer's right edge, client coordinates). */
let snapPreview = $state<{ left: number; top: number; height: number } | null>(null);
let dragOrigin = { x: 0, y: 0 };
let isDragging = $state(false);
let dragStart = $state({ x: 0, y: 0 });
let mouseDownTime = $state(0);
let mouseDownPos = $state({ x: 0, y: 0 });
const CLICK_THRESHOLD_MS = 200;
const DRAG_THRESHOLD_PX = 5;

function loadState() {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		const state = parseLayerPanelState(raw);
		panelPosition = state.position;
		isCollapsed = state.collapsed;
		// No saved state: docked at the right edge (shown docked only where docking is offered).
		isDocked = raw === null ? true : state.docked;
		dockWidthPref = parseDockWidth(localStorage.getItem(STORAGE_KEY));
	} catch (_e) {
		/* ignore */
	}
}

function saveState() {
	try {
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({
				position: panelPosition,
				// An automatic fold (no room beside the viewer) is not the user's choice: not saved.
				collapsed: isCollapsed && !autoCollapsed,
				docked: isDocked,
				dockWidth: dockWidthPref,
			}),
		);
	} catch (_e) {
		/* ignore */
	}
}

function initDefaultPosition() {
	if (panelPosition.x === -1 || panelPosition.y === -1) {
		// Top right, below the FPS and memory readout (DevLog-008-18).
		const viewer = viewerAreaNow()?.rect;
		panelPosition = {
			x: window.innerWidth - (PANEL_WIDTH + 10),
			y: viewer ? Math.round(floatingTop(viewer)) : 150,
		};
	}
}

// Constrain panel position to be within viewport bounds
function constrainPosition() {
	const viewportWidth = window.innerWidth;
	const viewportHeight = window.innerHeight;

	// Constrain position
	let newX = panelPosition.x;
	let newY = panelPosition.y;

	// Ensure at least part of the panel is visible
	const minVisiblePx = 50;

	if (newX + PANEL_WIDTH < minVisiblePx) {
		newX = minVisiblePx - PANEL_WIDTH;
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
	layoutVersion++;
}

// ---------------------------------------------------------------- docked column width

/** Saved preference (only a drag, a key step or a double-click writes it). */
let dockWidthPref = $state(DOCK_WIDTH_DEFAULT);
/** Live width while the splitter is dragged. */
let dockDragWidth = $state<number | null>(null);
let dockDragStart: { x: number; width: number } | null = null;
/** Bumped on window resize: the displayed width is re-clamped, the preference kept. */
let layoutVersion = $state(0);

/** Width of the right rail beside the expanded column while the minimap is on it (DevLog-008-22). */
const railReserve = $derived($minimapOnRail ? DOCK_RAIL_WIDTH : 0);

function clampDock(px: number): number {
	const viewerLeft = viewerRect()?.left ?? 0;
	return clampDockWidth(px, window.innerWidth, window.innerWidth - viewerLeft - railReserve);
}

const dockWidth = $derived.by(() => {
	void layoutVersion;
	// Re-clamped when the panes beside it change (LVS pane opens, closes or resizes) or the right
	// rail comes or goes.
	void $viewerArea;
	void railReserve;
	return typeof window === "undefined"
		? dockWidthPref
		: clampDock(dockDragWidth ?? dockWidthPref);
});

function setDockWidth(px: number) {
	dockWidthPref = clampDock(px);
	saveState();
}

/** Double-click: back to the default preference, unclamped (the shown width stays clamped). */
function resetDockWidth() {
	dockWidthPref = DOCK_WIDTH_DEFAULT;
	saveState();
}

function handleSplitterDown(e: PointerEvent) {
	if (e.button !== 0) return;
	e.preventDefault();
	e.stopPropagation();
	(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	dockDragStart = { x: e.clientX, width: dockWidth };
	dockDragWidth = dockWidth;
}
function handleSplitterMove(e: PointerEvent) {
	if (!dockDragStart) return;
	e.preventDefault();
	e.stopPropagation();
	// The splitter is on the column's left edge: moving it left widens the column.
	dockDragWidth = clampDock(dockDragStart.width - (e.clientX - dockDragStart.x));
}
function handleSplitterUp(e: PointerEvent) {
	if (!dockDragStart) return;
	e.stopPropagation();
	const el = e.currentTarget as HTMLElement;
	if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
	const next = dockDragWidth ?? dockWidth;
	dockDragStart = null;
	dockDragWidth = null;
	setDockWidth(next);
}
function handleSplitterKey(e: KeyboardEvent) {
	const step = e.shiftKey ? DOCK_WIDTH_STEP_LARGE : DOCK_WIDTH_STEP;
	if (e.key === "ArrowLeft") setDockWidth(dockWidth + step);
	else if (e.key === "ArrowRight") setDockWidth(dockWidth - step);
	else return;
	e.preventDefault();
	e.stopPropagation();
}

// ---------------------------------------------------------------- docking

function viewerRect(): DOMRect | null {
	return document.querySelector(".viewer-wrapper")?.getBoundingClientRect() ?? null;
}

function setDocked(next: boolean) {
	if (next && !canDock) return;
	isDocked = next;
	snapPreview = null;
	if (!next && autoCollapsed) {
		// The fold was for the column only: the floating panel opens expanded.
		isCollapsed = false;
		autoCollapsed = false;
	}
	if (!next) constrainPosition();
	saveState();
}

function stopHeaderPointer(e: Event) {
	e.stopPropagation();
}

/**
 * Moves the panel's root element into App's dock slot while docked and back to its own place
 * when floating. The `{#if}` block around the panel has this element as its only node, so Svelte
 * removes it correctly wherever it sits. While docked, its width is published as the column's part
 * of the viewer's right inset so right-anchored floating panels move with the viewer's edge.
 */
function dockInto(node: HTMLElement, dock: boolean) {
	const home = node.parentNode;
	const homeNext = node.nextSibling;
	let observer: ResizeObserver | null = null;
	const apply = (want: boolean) => {
		const slot = document.querySelector<HTMLElement>("[data-layer-dock-slot]");
		if (want && slot) {
			if (node.parentNode !== slot) slot.appendChild(node);
			if (!observer && typeof ResizeObserver !== "undefined") {
				observer = new ResizeObserver(() => dockColumnInset.set(node.offsetWidth));
				observer.observe(node);
			}
			dockColumnInset.set(node.offsetWidth);
			return;
		}
		observer?.disconnect();
		observer = null;
		if (home && node.parentNode !== home) {
			home.insertBefore(node, homeNext && homeNext.parentNode === home ? homeNext : null);
		}
		dockColumnInset.set(0);
	};
	apply(dock);
	return {
		update: apply,
		destroy() {
			observer?.disconnect();
			observer = null;
			if (dock || node.parentNode !== home) dockColumnInset.set(0);
		},
	};
}

/** A `.lyp` dropped on the docked column (outside the viewer area) is applied like a viewer drop. */
function handleDockDragOver(e: DragEvent) {
	if (docked && e.dataTransfer?.types.includes("Files")) e.preventDefault();
}
async function handleDockDrop(e: DragEvent) {
	if (!docked || !e.dataTransfer) return;
	e.preventDefault();
	const file = Array.from(e.dataTransfer.files).find((f) => f.name.toLowerCase().endsWith(".lyp"));
	if (file) await applyLypFile(file, file.name);
}

// Drag handlers (the docked column does not move; a click on its header still collapses it)
function handlePointerStart(clientX: number, clientY: number) {
	mouseDownTime = Date.now();
	mouseDownPos = { x: clientX, y: clientY };
	dragStart = { x: clientX - panelPosition.x, y: clientY - panelPosition.y };
	dragOrigin = { ...panelPosition };
}

function snapTarget(clientX: number, clientY: number): DOMRect | null {
	if (!canDock) return null;
	const rect = viewerRect();
	return rect && isSnapToDock(clientX, clientY, rect) ? rect : null;
}

function handlePointerMove(clientX: number, clientY: number) {
	if (docked) return;
	const dx = Math.abs(clientX - mouseDownPos.x);
	const dy = Math.abs(clientY - mouseDownPos.y);
	if (!isDragging && (dx > DRAG_THRESHOLD_PX || dy > DRAG_THRESHOLD_PX)) isDragging = true;
	if (!isDragging) return;
	panelPosition = { x: clientX - dragStart.x, y: clientY - dragStart.y };
	const rect = snapTarget(clientX, clientY);
	snapPreview = rect
		? { left: rect.right - Math.min(PANEL_WIDTH, rect.width), top: rect.top, height: rect.height }
		: null;
}

function handlePointerEnd(clientX: number, clientY: number) {
	const elapsed = Date.now() - mouseDownTime;
	const dx = Math.abs(clientX - mouseDownPos.x);
	const dy = Math.abs(clientY - mouseDownPos.y);
	if (elapsed < CLICK_THRESHOLD_MS && dx < DRAG_THRESHOLD_PX && dy < DRAG_THRESHOLD_PX) {
		isCollapsed = !isCollapsed;
		autoCollapsed = false;
	} else if (isDragging && !docked && snapTarget(clientX, clientY)) {
		// docked by the drag: the floating position stays where the drag started
		panelPosition = dragOrigin;
		isDocked = true;
	}
	isDragging = false;
	snapPreview = null;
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

/** Floating: move with the viewer's right edge as the right rail comes and goes (DevLog-008-22). */
let stopFollowEdge: (() => void) | null = null;

onMount(() => {
	loadState();
	initDefaultPosition();
	window.addEventListener("resize", handleWindowResize);
	stopFollowEdge = followViewerRightInset(
		// While docked, the saved floating position stays as it is (undock returns there).
		() => (docked ? null : { x: panelPosition.x, width: PANEL_WIDTH }),
		(x) => {
			panelPosition = { ...panelPosition, x };
			saveState();
		},
	);
});

onDestroy(() => {
	window.removeEventListener("resize", handleWindowResize);
	stopFollowEdge?.();
	clearTimeout(searchTimer);
	layerDockColumn.set("none");
	setRailItem("layers", null);
});

const dockColumn = $derived(
	visible && statistics && docked ? (isCollapsed ? "rail" : "column") : "none",
);

// The minimap docks below the expanded docked panel (DevLog-008-15); with the rail or no column
// it docks in the viewer's corner instead.
$effect(() => {
	layerDockColumn.set(dockColumn);
});

async function expandDockColumn() {
	const fromRail = !!document.activeElement?.closest("[data-testid='right-rail']");
	isCollapsed = false;
	autoCollapsed = false;
	saveState();
	// The pressed rail icon may be gone: keyboard focus moves to the column's header.
	await tick();
	if (fromRail && !document.activeElement?.closest("[data-testid='right-rail']"))
		document.querySelector<HTMLElement>("[data-testid='layer-panel'] .panel-header")?.focus();
}

function collapseDockColumn() {
	isCollapsed = true;
	autoCollapsed = false;
	saveState();
}

/**
 * The right rail (DevLog-008-22): the collapsed column is the Layers icon at the rail's top; while
 * the rail is shown for the minimap, the expanded column's icon is active and collapses it.
 */
$effect(() => {
	const mode = layerRailMode(dockColumn, $minimapOnRail);
	const count = allRows.length;
	setRailItem(
		"layers",
		mode === "none"
			? null
			: mode === "collapsed"
				? {
						id: "layers",
						slot: "top",
						title: `Layers (${count})`,
						ariaLabel: `Show layers (${count})`,
						icon: LAYERS_RAIL_ICON,
						active: false,
						testId: "layer-dock-expand",
						onActivate: expandDockColumn,
					}
				: {
						id: "layers",
						slot: "top",
						title: `Hide layers (${count})`,
						ariaLabel: `Layers (${count})`,
						icon: LAYERS_RAIL_ICON,
						active: true,
						testId: "layer-dock-collapse",
						onActivate: collapseDockColumn,
					},
	);
});

/**
 * Floating and expanded: keep the bottom above the coordinate readout row, the menu button and the
 * minimap (floating or docked in the viewer's corner) when it shares columns (DevLog-008-18).
 */
const floatingMaxHeight = $derived(
	docked || isCollapsed || !$viewerArea
		? null
		: capPanelHeight(
				{ x: panelPosition.x, y: panelPosition.y, width: PANEL_WIDTH },
				floatingBottomLimit($viewerArea.rect, $viewerArea.windowHeight),
				[$minimapRect],
			),
);

/**
 * Docked and expanded: when the panes left of the viewer (LVS pane, side panel) or a narrow window
 * leave the column less than its minimum width beside the viewer's 240 px, fold it to the rail;
 * expand it again when the space returns, but only if the fold was automatic (DevLog-008-18).
 */
$effect(() => {
	const area = $viewerArea;
	if (!area || !docked || !visible || !statistics) return;
	// The rail beside the expanded column (minimap minimized) takes its width too (DevLog-008-22).
	const space = dockColumnSpace(area.windowWidth, area.rect.left, railReserve);
	const next = autoCollapse({ collapsed: isCollapsed, auto: autoCollapsed }, space);
	if (next.collapsed === isCollapsed && next.auto === autoCollapsed) return;
	isCollapsed = next.collapsed;
	autoCollapsed = next.auto;
});

$effect(() => bindStyleRenderer(renderer));

const storeState = $derived($layerStore);
const layerVisibility = $derived(storeState.visibility);
const styles = $derived(storeState.styles);
const properties = $derived(storeState.properties);
const fillMode = $derived(storeState.fillMode);
const isInSession = $derived($collaborationStore.isInSession);
const isHost = $derived($collaborationStore.isHost);
const isLayerBroadcasting = $derived($collaborationStore.isLayerBroadcasting);
const isLayerFollowing = $derived($collaborationStore.isLayerFollowing);
const registry = patternRegistry();
const canPattern = $derived(patternsSupported(renderer));

// Compute if all layers are visible (for consolidated button)
const allLayersVisible = $derived(() => {
	for (const row of allRows) {
		if (!(layerVisibility[row.key] ?? true)) return false;
	}
	return true;
});

// ---------------------------------------------------------------- search

let searchInput = $state("");
let searchQuery = $state("");
let searchTimer: ReturnType<typeof setTimeout> | undefined;
function onSearchInput(value: string) {
	searchInput = value;
	clearTimeout(searchTimer);
	searchTimer = setTimeout(() => {
		searchQuery = value.trim().toLowerCase();
	}, 300);
}
function onSearchKey(e: KeyboardEvent) {
	e.stopPropagation();
	if (e.key === "Enter") {
		clearTimeout(searchTimer);
		searchQuery = searchInput.trim().toLowerCase();
	} else if (e.key === "Escape") {
		clearTimeout(searchTimer);
		searchInput = "";
		searchQuery = "";
	}
}

interface Row {
	key: string;
	layer: number;
	datatype: number;
	polygonCount: number;
	style: LayerStyle | undefined;
}

function matches(row: Row, q: string): boolean {
	if (!q) return true;
	const ld = `${row.layer}/${row.datatype}`;
	const lc = `${row.layer}:${row.datatype}`;
	return (
		ld.startsWith(q) ||
		lc.startsWith(q) ||
		(row.style?.name?.toLowerCase().includes(q) ?? false) ||
		(row.style?.group?.toLowerCase().includes(q) ?? false)
	);
}

// ---------------------------------------------------------------- sections

interface Section {
	id: string;
	title: string | null;
	rows: Row[];
}

const allRows = $derived.by((): Row[] => {
	if (!statistics) return [];
	const rows: Row[] = Array.from(statistics.layerStats.entries()).map(([key, st]) => ({
		key,
		layer: st.layer,
		datatype: st.datatype,
		polygonCount: st.polygonCount,
		style: styles[key],
	}));
	// layers without polygons (text only) are in the document but not in the statistics
	for (const key of Object.keys(styles)) {
		if (statistics.layerStats.has(key)) continue;
		const [layer, datatype] = key.split(":").map(Number);
		if (!Number.isFinite(layer) || !Number.isFinite(datatype)) continue;
		rows.push({ key, layer: layer as number, datatype: datatype as number, polygonCount: 0, style: styles[key] });
	}
	return rows;
});

const byLayerNumber = (a: Row, b: Row) => a.layer - b.layer || a.datatype - b.datatype;

const sections = $derived.by((): Section[] => {
	const rows = allRows.filter((r) => matches(r, searchQuery));
	if (!properties) return [{ id: "all", title: null, rows: [...rows].sort(byLayerNumber) }];
	const fromFile = rows
		.filter((r) => r.style?.fromFile)
		.sort((a, b) => (a.style?.fileOrder ?? 0) - (b.style?.fileOrder ?? 0));
	const out: Section[] = [];
	const byGroup = new Map<string, Section>();
	for (const r of fromFile) {
		const g = r.style?.group ?? "";
		let sec = byGroup.get(g);
		if (!sec) {
			sec = { id: `group:${g}`, title: g || null, rows: [] };
			byGroup.set(g, sec);
			out.push(sec);
		}
		sec.rows.push(r);
	}
	const other = rows.filter((r) => !r.style?.fromFile).sort(byLayerNumber);
	if (other.length > 0) out.push({ id: "other", title: "Other layers", rows: other });
	return out;
});

const unusedEntries = $derived.by(() => {
	if (!properties) return [];
	const q = searchQuery;
	return properties.unused.filter(
		(u) =>
			!q ||
			u.source.toLowerCase().startsWith(q) ||
			(u.name?.toLowerCase().includes(q) ?? false),
	);
});

let collapsedSections = $state<Set<string>>(new Set());
function toggleSection(id: string) {
	const next = new Set(collapsedSections);
	if (next.has(id)) next.delete(id);
	else next.add(id);
	collapsedSections = next;
}

function sectionAllVisible(sec: Section): boolean {
	return sec.rows.every((r) => layerVisibility[r.key] ?? true);
}

function toggleSectionVisibility(sec: Section) {
	const target = !sectionAllVisible(sec);
	const changes: { [key: string]: boolean } = {};
	for (const r of sec.rows) changes[r.key] = target;
	applyLayerVisibility(changes);
}

// ---------------------------------------------------------------- visibility

function toggleLayer(key: string) {
	applyLayerVisibility({ [key]: !(layerVisibility[key] ?? true) });
}

function toggleAll() {
	const showAll = !allLayersVisible();
	const changes: { [key: string]: boolean } = {};
	for (const row of allRows) changes[row.key] = showAll;
	applyLayerVisibility(changes);
}

function handleBroadcastToggle() {
	collaborationStore.toggleLayerBroadcast();
}

function handleFollowToggle() {
	collaborationStore.toggleLayerFollowing();
}

// ---------------------------------------------------------------- styles and patterns

const autoPatternMap = $derived(autoPatterns(Object.keys(styles)));

function hex(n: number): string {
	return `#${(n & 0xffffff).toString(16).padStart(6, "0")}`;
}

function patternOf(key: string, style: LayerStyle | undefined): string | null {
	return style?.pattern ?? autoPatternMap.get(key) ?? null;
}

function patternName(id: string | null): string {
	if (!id) return "none";
	const p = registry?.getPattern(id);
	return p ? `${p.name} (${id})` : id;
}

function rowTitle(row: Row): string {
	const s = row.style;
	const lines: string[] = [];
	if (s?.name) lines.push(s.name);
	lines.push(`Layer ${row.layer}/${row.datatype}`);
	if (s?.group) lines.push(`Group: ${s.group}`);
	if (s) {
		lines.push(
			s.frameColor !== s.fillColor
				? `Fill ${hex(s.fillColor)}, frame ${hex(s.frameColor)}`
				: `Color ${hex(s.fillColor)}`,
		);
		if (registry)
			lines.push(`Pattern: ${patternName(patternOf(row.key, s))}${s.pattern ? "" : ", automatic"}`);
		if (s.frameWidthPx) lines.push(`Frame width: ${s.frameWidthPx} px`);
		if (s.fromFile && s.fileSource) lines.push(`From layer properties entry ${s.fileSource}`);
	}
	lines.push(`${row.polygonCount.toLocaleString()} polygons`);
	lines.push("Click to show or hide");
	return lines.join("\n");
}

let pickerKey = $state<string | null>(null);

function openPicker(e: MouseEvent, key: string) {
	e.stopPropagation();
	pickerKey = pickerKey === key ? null : key;
}

function choosePattern(key: string, id: string | null) {
	layerStore.setLayerPattern(key, id);
	if (id && fillMode !== "pattern" && canPattern) layerStore.setFillMode("pattern");
	pickerKey = null;
}

const pickerPatterns = $derived.by(() => {
	if (!registry) return [];
	const builtins = registry.listBuiltins().map((p) => ({ id: p.id, name: p.name }));
	const customs = (properties?.customPatterns ?? []).map((p) => ({
		id: p.id,
		name: p.name ?? p.id,
	}));
	return [...builtins, ...customs];
});

/** Draw a pattern preview into a canvas (registry `renderPatternPreview`). */
function patternPreview(
	canvas: HTMLCanvasElement,
	params: { id: string | null; color: string; frame: string; size: number },
) {
	const draw = (p: typeof params) => {
		const dpr = window.devicePixelRatio || 1;
		canvas.width = Math.round(p.size * dpr);
		canvas.height = Math.round(p.size * dpr);
		const ctx = canvas.getContext("2d");
		if (!ctx || !registry || !p.id) return;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.imageSmoothingEnabled = false;
		try {
			registry.renderPatternPreview(ctx, p.id, p.size, {
				color: p.color,
				background: "#111",
				frameColor: p.frame,
			});
		} catch (error) {
			console.warn("[layers] pattern preview failed:", error);
		}
	};
	draw(params);
	return { update: draw };
}

// ---------------------------------------------------------------- fill mode, load, reset

const FILL_MODES: { id: FillMode; label: string; title: string }[] = [
	{ id: "solid", label: "Solid", title: "Filled polygons (O cycles the fill style)" },
	{ id: "pattern", label: "Pattern", title: "Each layer's fill pattern with its frame" },
	{ id: "outline", label: "Outline", title: "Polygon outlines only" },
];

function setFillMode(mode: FillMode) {
	if (mode === "pattern" && !canPattern) return;
	layerStore.setFillMode(mode);
}

let fileInput: HTMLInputElement | undefined = $state();

async function onFilePicked(e: Event) {
	const input = e.currentTarget as HTMLInputElement;
	const file = input.files?.[0];
	input.value = "";
	if (file) await applyLypFile(file, file.name);
}

function summaryTitle(): string {
	if (!properties) return "";
	const lines = [
		`Layer properties: ${properties.label}`,
		`${properties.entryCount} entries, ${properties.matchedLayerCount} layers styled`,
	];
	if (properties.unused.length > 0) lines.push(`${properties.unused.length} entries not in this layout`);
	if (properties.overlapCount > 0)
		lines.push(`${properties.overlapCount} entries overlap an earlier entry (the first one is used)`);
	if (properties.unknownFieldCount > 0)
		lines.push(`${properties.unknownFieldCount} unknown fields ignored`);
	for (const w of properties.warnings.slice(0, 12))
		lines.push(`${w.line !== null ? `line ${w.line}: ` : ""}${w.message}`);
	if (properties.warnings.length > 12) lines.push(`... ${properties.warnings.length - 12} more warnings`);
	lines.push(`Applied ${properties.appliedAt}`);
	return lines.join("\n");
}

function focusSibling(current: HTMLElement, delta: number) {
	const panel = current.closest(".layer-list");
	if (!panel) return;
	const items = Array.from(panel.querySelectorAll<HTMLElement>(".layer-item"));
	const i = items.indexOf(current);
	items[i + delta]?.focus();
}

function testIdKey(key: string): string {
	return key.replace(":", "-");
}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
{#if visible && statistics}
	<div
		class="layer-panel"
		class:collapsed={isCollapsed}
		class:dragging={isDragging}
		class:docked
		style={docked ? (isCollapsed ? undefined : `width: ${dockWidth}px;`) : `left: ${panelPosition.x}px; top: ${panelPosition.y}px; z-index: ${$zIndex}; width: ${PANEL_WIDTH}px;${floatingMaxHeight === null ? "" : ` max-height: min(80vh, ${floatingMaxHeight}px);`}`}
		onmousedown={() => panelZIndexStore.bringToFront("layers")}
		ondragover={handleDockDragOver}
		ondrop={handleDockDrop}
		use:dockInto={docked}
		data-testid="layer-panel"
		data-docked={docked}
	>
		<!-- Collapsed while docked, the panel is the Layers icon on App's right rail (RightRail) -->
		{#if !(docked && isCollapsed)}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="panel-header"
			onmousedown={handleHeaderMouseDown}
			ontouchstart={handleHeaderTouchStart}
			role="button"
			tabindex="0"
			aria-expanded={!isCollapsed}
		>
			<h3>Layers ({allRows.length})</h3>
			<div class="header-controls">
				{#if canDock}
					<button
						type="button"
						class="dock-button"
						aria-pressed={docked}
						aria-label={docked ? "Undock the layer panel" : "Dock the layer panel to the right edge"}
						title={docked ? "Undock: float the panel at its last position" : "Dock to the right edge of the viewer (or drag the panel to the right edge)"}
						onmousedown={stopHeaderPointer}
						ontouchstart={stopHeaderPointer}
						onclick={() => setDocked(!docked)}
						data-testid="layer-dock-toggle"
					>
						<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">
							{#if docked}
								<rect x="1.5" y="2.5" width="13" height="11"></rect>
								<rect x="5.5" y="5.5" width="6" height="5" fill="currentColor" stroke="none"></rect>
							{:else}
								<rect x="1.5" y="2.5" width="13" height="11"></rect>
								<rect x="10" y="2.5" width="4.5" height="11" fill="currentColor" stroke="none"></rect>
							{/if}
						</svg>
					</button>
				{/if}
				<svg class="chevron-icon" class:rotated={isCollapsed} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<polyline points="6 9 12 15 18 9"></polyline>
				</svg>
			</div>
		</div>
		{/if}
		{#if docked && !isCollapsed}
			<!-- A focusable separator is an interactive splitter in ARIA; the checker does not know that. -->
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
			<div
				class="dock-splitter"
				class:dragging={dockDragWidth !== null}
				role="separator"
				aria-orientation="vertical"
				aria-label="Resize the layer column"
				aria-valuenow={dockWidth}
				tabindex="0"
				title="Drag to resize (arrow keys step), double-click to reset"
				data-testid="layer-dock-splitter"
				onpointerdown={handleSplitterDown}
				onpointermove={handleSplitterMove}
				onpointerup={handleSplitterUp}
				onpointercancel={handleSplitterUp}
				onmousedown={stopHeaderPointer}
				ondblclick={resetDockWidth}
				onkeydown={handleSplitterKey}
			></div>
		{/if}
		{#if snapPreview}
			<div
				class="dock-preview"
				style="left: {snapPreview.left}px; top: {snapPreview.top}px; height: {snapPreview.height}px; width: {PANEL_WIDTH}px;"
				data-testid="layer-dock-preview"
			></div>
		{/if}

		{#if !isCollapsed}
			{#if isInSession}
				<div class="layer-sync-controls">
					{#if isHost}
						<label class="sync-toggle">
							<input type="checkbox" checked={isLayerBroadcasting} onchange={handleBroadcastToggle} />
							<span class="toggle-label">Broadcast layers</span>
						</label>
					{:else}
						<label class="sync-toggle">
							<input type="checkbox" checked={isLayerFollowing} onchange={handleFollowToggle} />
							<span class="toggle-label">Follow host</span>
						</label>
					{/if}
				</div>
			{/if}

			<div class="toolbar">
				<input
					class="search"
					type="search"
					placeholder="Search name or layer"
					title="Filter by display name, group or layer number (1/0 or 1:0)"
					value={searchInput}
					oninput={(e) => onSearchInput(e.currentTarget.value)}
					onkeydown={onSearchKey}
					data-testid="layer-search"
				/>
				<div class="row-buttons">
					<button onclick={toggleAll} title="Show or hide every layer">
						{allLayersVisible() ? "Hide All" : "Show All"}
					</button>
					<div class="fill-modes" role="radiogroup" aria-label="Fill style" data-testid="layer-fill-mode">
						{#each FILL_MODES as m (m.id)}
							<button
								class="fill-mode"
								class:active={fillMode === m.id}
								role="radio"
								aria-checked={fillMode === m.id}
								disabled={m.id === "pattern" && !canPattern}
								title={m.id === "pattern" && !canPattern ? "Fill patterns need the WebGL2 renderer with pattern support" : m.title}
								onclick={() => setFillMode(m.id)}
								data-testid="layer-fill-{m.id}"
							>{m.label}</button>
						{/each}
					</div>
				</div>
				<div class="row-buttons">
					<button
						onclick={() => fileInput?.click()}
						title="Apply a KLayout layer properties file (.lyp): display names, colors, fill patterns, hidden layers"
						data-testid="layer-load-lyp"
					>Load layer properties...</button>
					<button
						onclick={resetLayerProperties}
						title="Back to automatic colors and patterns, no names, all layers shown, solid fill"
						data-testid="layer-reset"
					>Reset</button>
					<input
						bind:this={fileInput}
						type="file"
						accept=".lyp"
						class="hidden-input"
						onchange={onFilePicked}
						data-testid="layer-lyp-input"
					/>
				</div>
			</div>

			{#if properties}
				<div class="summary" title={summaryTitle()} data-testid="layer-properties-summary">
					<span class="summary-label">{properties.label}</span>
					<span class="summary-counts">
						{properties.matchedLayerCount} styled{#if properties.unused.length > 0} · {properties.unused.length} not in layout{/if}{#if properties.warnings.length > 0} · {properties.warnings.length} warnings{/if}
					</span>
				</div>
			{/if}

			<div class="layer-list">
				{#each sections as sec (sec.id)}
					{#if sec.title !== null}
						{@const collapsed = collapsedSections.has(sec.id)}
						<div class="section-header" data-testid="layer-section" data-section={sec.title}>
							<input
								type="checkbox"
								checked={sectionAllVisible(sec)}
								indeterminate={!sectionAllVisible(sec) && sec.rows.some((r) => layerVisibility[r.key] ?? true)}
								title="Show or hide every layer in {sec.title}"
								onchange={() => toggleSectionVisibility(sec)}
							/>
							<button class="section-title" onclick={() => toggleSection(sec.id)} title="{sec.title}: {sec.rows.length} layers (click to fold)">
								<span class="fold">{collapsed ? "+" : "-"}</span>
								<span class="section-name">{sec.title}</span>
								<span class="section-count">{sec.rows.length}</span>
							</button>
						</div>
					{/if}
					{#if !collapsedSections.has(sec.id)}
						{#each sec.rows as row (row.key)}
							{@const style = row.style}
							{@const pat = patternOf(row.key, style)}
							<div
								class="layer-item"
								class:hidden-layer={!(layerVisibility[row.key] ?? true)}
								role="button"
								tabindex="0"
								title={rowTitle(row)}
								onclick={() => toggleLayer(row.key)}
								onkeydown={(e) => {
									if (e.key === " " || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); toggleLayer(row.key); }
									else if (e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); focusSibling(e.currentTarget, 1); }
									else if (e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); focusSibling(e.currentTarget, -1); }
								}}
								data-testid="layer-row-{testIdKey(row.key)}"
								data-layer-key={row.key}
							>
								<input type="checkbox" checked={layerVisibility[row.key] ?? true} tabindex="-1" onclick={(e) => e.stopPropagation()} onchange={() => toggleLayer(row.key)} />
								{#if registry && canPattern}
									<button
										class="swatch-button"
										title="Fill pattern: {patternName(pat)}{style?.pattern ? '' : ', automatic'} (click to change)"
										onclick={(e) => openPicker(e, row.key)}
										data-testid="layer-pattern-{testIdKey(row.key)}"
									>
										{#if fillMode === "pattern" && pat}
											<canvas
												class="layer-color"
												use:patternPreview={{ id: pat, color: hex(style?.fillColor ?? 0x888888), frame: hex(style?.frameColor ?? 0x888888), size: 14 }}
											></canvas>
										{:else}
											<span class="layer-color" style="background-color: {hex(style?.fillColor ?? 0x888888)}; border-color: {hex(style?.frameColor ?? 0x666666)}"></span>
										{/if}
									</button>
								{:else}
									<span class="layer-color" style="background-color: {hex(style?.fillColor ?? 0x888888)}"></span>
								{/if}
								<span class="layer-label">
									{#if style?.name}
										<span class="layer-name" data-testid="layer-name">{style.name}</span>
										<span class="layer-ld">{row.layer}/{row.datatype}</span>
									{:else}
										<span class="layer-name" data-testid="layer-name">{row.layer}/{row.datatype}</span>
									{/if}
								</span>
								<span class="layer-count">{row.polygonCount.toLocaleString()}</span>
							</div>
							{#if pickerKey === row.key && registry}
								<!-- svelte-ignore a11y_click_events_have_key_events -->
								<div class="pattern-picker" onclick={(e) => e.stopPropagation()} data-testid="layer-pattern-picker">
									<button class="pattern-choice auto" class:active={!style?.pattern} title="Automatic pattern" onclick={() => choosePattern(row.key, null)}>Auto</button>
									{#each pickerPatterns as p (p.id)}
										<button
											class="pattern-choice"
											class:active={style?.pattern === p.id}
											title="{p.name} ({p.id})"
											onclick={() => choosePattern(row.key, p.id)}
											data-testid="pattern-choice-{p.id}"
										>
											<canvas use:patternPreview={{ id: p.id, color: hex(style?.fillColor ?? 0x888888), frame: hex(style?.frameColor ?? 0x888888), size: 18 }}></canvas>
										</button>
									{/each}
								</div>
							{/if}
						{/each}
					{/if}
				{/each}

				{#if unusedEntries.length > 0}
					<div class="section-header unused-header" title="Entries in the layer properties file with no matching layer in this layout">
						<span class="section-name">Not in layout</span>
						<span class="section-count">{unusedEntries.length}</span>
					</div>
					{#each unusedEntries as u (u.index)}
						<div
							class="unused-item"
							title="{u.name ?? u.source}\nSource {u.source}{u.group ? `\nGroup: ${u.group}` : ''}{u.line !== null ? `\nLine ${u.line}` : ''}\n{u.reason}"
							data-testid="layer-unused-row"
						>
							<span class="layer-name">{u.name ?? u.source}</span>
							<span class="layer-ld">{u.source}</span>
						</div>
					{/each}
				{/if}
			</div>
		{/if}
	</div>
{/if}

<style>
	.layer-panel {
		position: fixed;
		max-height: 80vh;
		background: rgba(0, 0, 0, 0.9);
		color: #ccc;
		border-radius: 0;
		font-family: monospace;
		font-size: 12px;
		display: flex;
		flex-direction: column;
		box-shadow: 0 4px 6px rgba(0, 0, 0, 0.3);
		user-select: none;
	}

	.layer-panel.collapsed { max-height: 44px; }
	.layer-panel.dragging { cursor: grabbing; opacity: 0.9; }

	/* Docked: a full-height column in App's dock slot, right of the viewer */
	.layer-panel.docked {
		position: relative;
		width: 300px; /* inline style carries the resizable width */
		min-width: 0;
		flex: 0 1 auto;
		height: 100%;
		max-height: none;
		box-sizing: border-box;
		border-left: 1px solid #333;
		box-shadow: none;
	}
	/* With the docked minimap below it (DevLog-008-15) the slot stacks vertically: the panel
	   takes the rest of the column height and the list scrolls; it never exceeds the column. */
	:global(.layer-dock-slot:has(> .minimap-panel)) > .layer-panel.docked {
		min-height: 0;
		max-width: 100%;
	}
	.layer-panel.docked .panel-header { cursor: pointer; }

	/* Collapsed while docked: shown as the Layers icon on App's right rail (DevLog-008-22) */
	.layer-panel.docked.collapsed { display: none; }

	.header-controls { display: flex; align-items: center; gap: 8px; }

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

	/* Left edge of the docked column, like the LVS pane splitter */
	.dock-splitter {
		position: absolute;
		top: 0;
		left: -1px;
		width: 6px;
		height: 100%;
		cursor: col-resize;
		touch-action: none;
		z-index: 2;
	}
	.dock-splitter:hover,
	.dock-splitter:focus-visible,
	.dock-splitter.dragging {
		background: #4fc3f7;
		outline: none;
	}

	.dock-preview {
		position: fixed;
		box-sizing: border-box;
		background: rgba(74, 158, 255, 0.15);
		border: 1px solid #4a9eff;
		pointer-events: none;
	}

	.panel-header {
		padding: 12px;
		border-bottom: 1px solid #444;
		display: flex;
		align-items: center;
		justify-content: space-between;
		cursor: grab;
	}

	.layer-panel.dragging .panel-header { cursor: grabbing; }
	.panel-header:hover { background: rgba(255, 255, 255, 0.05); }

	h3 { margin: 0; font-size: 14px; color: #fff; }

	.chevron-icon {
		width: 16px;
		height: 16px;
		color: #888;
		transition: transform 0.2s ease-out;
		flex-shrink: 0;
	}
	.chevron-icon.rotated { transform: rotate(-90deg); }

	.layer-sync-controls {
		padding: 8px 12px;
		background: rgba(255, 255, 255, 0.02);
		border-bottom: 1px solid #333;
	}

	.sync-toggle {
		display: flex;
		align-items: center;
		gap: 8px;
		cursor: pointer;
		user-select: none;
	}

	.sync-toggle input[type="checkbox"] {
		width: 14px;
		height: 14px;
		accent-color: #4a9eff;
		cursor: pointer;
	}

	.toggle-label { font-size: 11px; color: #aaa; }
	.sync-toggle:hover .toggle-label { color: #ddd; }

	.toolbar {
		padding: 6px 8px;
		border-bottom: 1px solid #333;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.search {
		width: 100%;
		box-sizing: border-box;
		padding: 3px 6px;
		background: #1a1a1a;
		color: #ddd;
		border: 1px solid #444;
		border-radius: 0;
		font-family: monospace;
		font-size: 11px;
		user-select: text;
	}
	.search:focus { outline: none; border-color: #4a9eff; }

	.row-buttons { display: flex; gap: 4px; }

	.toolbar button {
		padding: 3px 6px;
		background: #333;
		color: #ccc;
		border: 1px solid #555;
		border-radius: 0;
		cursor: pointer;
		font-size: 11px;
		font-family: monospace;
		white-space: nowrap;
	}
	.row-buttons > button { flex: 1; }
	.toolbar button:hover:not(:disabled) { background: #444; border-color: #666; }
	.toolbar button:disabled { opacity: 0.4; cursor: default; }

	.fill-modes { display: flex; flex: 2; }
	.fill-modes .fill-mode { flex: 1; padding: 3px 2px; }
	.fill-modes .fill-mode + .fill-mode { border-left: none; }
	.fill-modes .fill-mode.active { background: #24476e; border-color: #4a9eff; color: #fff; }

	.hidden-input { display: none; }

	.summary {
		padding: 4px 10px;
		border-bottom: 1px solid #333;
		display: flex;
		justify-content: space-between;
		gap: 8px;
		font-size: 11px;
		color: #888;
		cursor: help;
	}
	.summary-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #aaa; }
	.summary-counts { white-space: nowrap; }

	.layer-list {
		overflow-y: auto;
		-webkit-overflow-scrolling: touch;
		overscroll-behavior: contain;
		padding: 4px 8px 8px;
		flex: 1;
	}

	.section-header {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-top: 6px;
		padding: 3px 4px;
		border-bottom: 1px solid #333;
		color: #ddd;
	}

	.section-title {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 6px;
		background: none;
		border: none;
		border-radius: 0;
		padding: 0;
		color: inherit;
		font: inherit;
		cursor: pointer;
		text-align: left;
		min-width: 0;
	}
	.fold { width: 10px; color: #888; }
	.section-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: bold; }
	.section-count { color: #777; font-size: 11px; }
	.unused-header { color: #888; }

	.layer-item {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 3px 4px;
		margin: 1px 0;
		border-radius: 0;
		cursor: pointer;
	}

	.layer-item:hover { background: rgba(255, 255, 255, 0.05); }
	.layer-item:focus-visible { outline: 1px solid #4a9eff; outline-offset: -1px; }
	.layer-item.hidden-layer .layer-name { color: #666; }

	.swatch-button {
		padding: 0;
		margin: 0;
		background: none;
		border: none;
		border-radius: 0;
		cursor: pointer;
		display: flex;
		flex-shrink: 0;
	}

	.layer-color {
		display: block;
		width: 14px;
		height: 14px;
		box-sizing: border-box;
		border-radius: 0;
		border: 1px solid #666;
		flex-shrink: 0;
	}

	.layer-label {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: baseline;
		gap: 6px;
	}
	.layer-name { color: #ccc; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
	.layer-ld { color: #777; font-size: 10px; white-space: nowrap; flex-shrink: 0; }
	.layer-count { color: #0f0; font-size: 11px; flex-shrink: 0; }
	input[type="checkbox"] { cursor: pointer; margin: 0; }

	.pattern-picker {
		display: grid;
		grid-template-columns: repeat(auto-fill, 22px);
		gap: 2px;
		padding: 4px;
		margin: 2px 0 4px 20px;
		background: #151515;
		border: 1px solid #444;
	}
	.pattern-choice {
		width: 22px;
		height: 22px;
		padding: 1px;
		background: #222;
		border: 1px solid #333;
		border-radius: 0;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.pattern-choice canvas { width: 18px; height: 18px; display: block; }
	.pattern-choice.active { border-color: #4a9eff; }
	.pattern-choice.auto { grid-column: span 2; width: auto; color: #aaa; font-size: 10px; font-family: monospace; }

	.unused-item {
		display: flex;
		align-items: baseline;
		gap: 6px;
		padding: 2px 4px 2px 24px;
		color: #666;
		cursor: help;
	}
	.unused-item .layer-name { color: #666; flex: 1; }
</style>
