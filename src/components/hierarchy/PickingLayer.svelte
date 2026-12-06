<script lang="ts">
/**
 * Picking host (DevLog-008-06), mounted once inside ViewerCanvas.
 * Attaches the shared pick dispatcher to the layout canvas, owns the picking
 * overlay, pushes selection/hover highlights through the compositor, handles
 * Escape, and registers the Hierarchy side-panel tab.
 */
import { onMount } from "svelte";
import { pickingContext } from "../../lib/picking/context";
import { pickDispatcher } from "../../lib/picking/dispatcher";
import { createPickEngine, type PickEngine, type PickRendererLike } from "../../lib/picking/engine";
import { HierarchyModel } from "../../lib/picking/hierarchyModel";
import { type HighlightRequest, highlightCompositor } from "../../lib/picking/highlight";
import { type OverlayPolygon, PickOverlay } from "../../lib/picking/overlay";
import { pickingSelection } from "../../lib/picking/selection";
import type { PickEvent, SelectionEntry } from "../../lib/picking/types";
import { selectionKey } from "../../lib/picking/types";
import { gdsStore } from "../../stores/gdsStore";
import { lvsSession } from "../lvs/lvsIntegration";
import { registerSidePanelTab } from "../sidepanel/sidePanelRegistry";
import HierarchyTab from "./HierarchyTab.svelte";
import { HIERARCHY_ICON, HOVER_COLOR, SELECTION_COLOR } from "./style";

interface Props {
	renderer: PickRendererLike | null;
	/** True while measurement, comment placement or follow lock owns the pointer. */
	suppressed: boolean;
	/** Bumped by ViewerCanvas after each completed render (re-arms engine and highlights). */
	sceneVersion: number;
}

const { renderer, suppressed, sceneVersion }: Props = $props();

// The layout canvas is this component's sibling inside the viewer container.
let anchor = $state<HTMLElement | null>(null);
const canvas = $derived(
	renderer && anchor
		? (anchor.parentElement?.querySelector<HTMLCanvasElement>("canvas.viewer-canvas") ?? undefined)
		: undefined,
);

let overlay = $state<PickOverlay | null>(null);
let engine: PickEngine | null = null;

const geometry = $derived($gdsStore.geometry);
const renderDocument = $derived($gdsStore.renderDocument);
const topCells = $derived(renderDocument?.topCells ?? []);

// Engine and hierarchy model follow the renderer, the geometry store and the render scope.
const model = $derived(
	geometry ? new HierarchyModel(geometry, topCellsWithoutContext(topCells)) : null,
);

function topCellsWithoutContext(cells: readonly string[]): string[] {
	const roots = cells.filter((n) => !n.includes("CONTEXT_INFO") && !n.startsWith("$$$"));
	return roots.length > 0 ? roots : [...cells];
}

$effect(() => {
	void sceneVersion;
	const next = renderer ? createPickEngine({ renderer, geometry, topCells }) : null;
	engine = next;
	overlay?.setEngine(next);
	highlightCompositor.attach(next?.capability === "exact" ? renderer : null);
	pickingContext.update((c) => ({
		...c,
		engine: next,
		model,
		geometry,
		capability: next?.capability ?? "none",
	}));
});

$effect(() => {
	pickingContext.update((c) => ({ ...c, suppressed }));
	if (suppressed) {
		pickingSelection.clearHover();
		pickDispatcher.resetHover();
	}
});

// A new document or render scope invalidates every path.
let lastScope: unknown = null;
$effect(() => {
	const scope = renderDocument;
	if (lastScope !== null && scope !== lastScope) pickingSelection.reset();
	lastScope = scope;
});

// Attach the dispatcher and the overlay once the renderer is ready (the canvas exists by then;
// ViewerCanvas's canvas binding is not reactive, the renderer is).
$effect(() => {
	if (!canvas || !renderer) return;
	const ov = new PickOverlay(canvas, highlightCompositor);
	ov.setEngine(engine);
	overlay = ov;
	const detach = pickDispatcher.attach({
		canvas,
		getEngine: () => engine,
		isSuppressed: () => suppressed,
	});
	const offClick = pickDispatcher.subscribe(onClick);
	const offHover = pickDispatcher.subscribe((event) => pickingSelection.handleHover(event), {
		click: false,
		hover: true,
	});
	let removeTestApi: (() => void) | null = null;
	let disposed = false;
	if (import.meta.env.VITE_E2E === "true") {
		import("../../lib/picking/e2eHook").then(({ installPickingTestApi }) => {
			if (!disposed)
				removeTestApi = installPickingTestApi(
					() => overlay,
					() => canvas ?? null,
				);
		});
	}
	return () => {
		disposed = true;
		removeTestApi?.();
		offClick();
		offHover();
		detach();
		ov.destroy();
		overlay = null;
	};
});

/**
 * LVS precedence (DevLog-008-06): while the LVS split view is open, a click on layout the LVS
 * manifest claims selects the LVS component (the LVS view resolves the same hit), and the
 * hierarchy selection goes to the same layout path. A second click on it clears both (the LVS
 * view toggles its pin). Unclaimed layout keeps the normal level rules.
 */
function lvsClaim(event: PickEvent): SelectionEntry | null {
	const leaf = event.hits[0];
	if (!leaf || !model) return null;
	const lvs = lvsSession().snapshot();
	if (!lvs.viewOpen || !lvs.index) return null;
	const res = lvs.index.resolvePath(leaf.path);
	if (!res || (res.componentIds.length === 0 && res.hierIds.length === 0)) return null;
	return model.entryFor(leaf.rootCellName, res.matchedPath);
}

function onClick(event: PickEvent) {
	const claimed = lvsClaim(event);
	if (!claimed) {
		pickingSelection.handleClick(event);
		return;
	}
	const current = pickingSelection.snapshot();
	const key = selectionKey(claimed);
	const toggleOff =
		!event.modifiers.shift &&
		current.selected.length === 1 &&
		selectionKey(current.selected[0] as SelectionEntry) === key;
	if (toggleOff) pickingSelection.clear();
	else pickingSelection.select(claimed, { add: event.modifiers.shift, reveal: true });
}

// Selection and hover -> compositor sets and overlay polygons.
function groupByRoot(entries: SelectionEntry[]): Map<string, string[]> {
	const byRoot = new Map<string, string[]>();
	for (const e of entries) {
		const list = byRoot.get(e.rootCellName) ?? [];
		if (!list.includes(e.path)) list.push(e.path);
		byRoot.set(e.rootCellName, list);
	}
	return byRoot;
}

$effect(() => {
	const state = $pickingSelection;
	const occurrences = state.selected.filter((e) => e.kind === "occurrence");
	const polygons = state.selected.filter((e) => e.kind === "polygon");
	const selectionSets: HighlightRequest[] = [];
	for (const [root, paths] of groupByRoot(occurrences)) {
		selectionSets.push({
			paths,
			rootCellName: root,
			color: SELECTION_COLOR,
			fillAlpha: 0.35,
			outlineWidthPx: 2,
		});
	}
	// Polygon selections: the occurrence stays undimmed under spotlight; the polygon itself is
	// drawn by the overlay (the renderer highlights whole occurrences only).
	for (const [root, paths] of groupByRoot(polygons)) {
		selectionSets.push({
			paths,
			rootCellName: root,
			color: SELECTION_COLOR,
			fillAlpha: 0,
			outlineWidthPx: 0,
		});
	}
	highlightCompositor.set("selection", selectionSets, { spotlight: state.spotlight });

	const hover = state.hover;
	const hoverSelected =
		hover !== null && state.selected.some((e) => selectionKey(e) === selectionKey(hover));
	highlightCompositor.set(
		"hover",
		hover && !hoverSelected && hover.kind === "occurrence"
			? [
					{
						paths: [hover.path],
						rootCellName: hover.rootCellName,
						color: HOVER_COLOR,
						fillAlpha: 0.1,
						outlineWidthPx: 1,
					},
				]
			: null,
	);

	const shapes: OverlayPolygon[] = polygons.map((entry) => ({
		entry,
		color: SELECTION_COLOR,
		fillAlpha: 0.35,
		widthPx: 2,
	}));
	if (hover && !hoverSelected && hover.kind === "polygon")
		shapes.push({ entry: hover, color: HOVER_COLOR, fillAlpha: 0.12, widthPx: 1 });
	overlay?.setPolygons(shapes);
});

function isTextInput(target: EventTarget | null): boolean {
	const t = target as HTMLElement | null;
	return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
}

function handleKeyDown(event: KeyboardEvent) {
	if (event.code !== "Escape" || event.defaultPrevented) return;
	if (suppressed || isTextInput(event.target)) return;
	if (pickingSelection.snapshot().selected.length === 0) return;
	pickingSelection.clear();
}

onMount(() => {
	const unregister = registerSidePanelTab({
		id: "hierarchy",
		title: "Hierarchy",
		icon: HIERARCHY_ICON,
		order: 30,
		component: HierarchyTab,
	});
	return () => {
		unregister();
		highlightCompositor.set("selection", null);
		highlightCompositor.set("hover", null);
		highlightCompositor.attach(null);
		pickingSelection.reset();
		pickingContext.set({
			engine: null,
			model: null,
			geometry: null,
			capability: "none",
			suppressed: false,
		});
	};
});

const boxMode = $derived($pickingContext.capability === "box");
const showBoxLabel = $derived(
	boxMode && ($pickingSelection.selected.length > 0 || $pickingSelection.hover !== null),
);
</script>

<svelte:window onkeydown={handleKeyDown} />

<span class="anchor" bind:this={anchor} aria-hidden="true"></span>

{#if showBoxLabel}
	<div
		class="capability-label"
		data-testid="picking-capability-label"
		title="This renderer has no polygon picking: occurrences are picked and highlighted by their bounding boxes. The WebGL2 renderer picks exact polygons."
	>
		Box selection
	</div>
{/if}

<style>
	.anchor {
		display: none;
	}

	.capability-label {
		position: absolute;
		left: 50%;
		bottom: 34px;
		transform: translateX(-50%);
		padding: 2px 6px;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 11px;
		color: #9cc8ff;
		background: rgba(74, 158, 255, 0.14);
		border: 1px solid rgba(74, 158, 255, 0.45);
		pointer-events: auto;
		cursor: help;
		z-index: 20;
		white-space: nowrap;
	}
</style>
