<script lang="ts">
/**
 * The LVS view in the side panel's LVS tab (DevLog-008-19): LvsView plus a resizable splitter on
 * its right edge, the only splitter between the LVS area and the layout. The viewer is never
 * remounted; App's ResizeObserver on the viewer area sends `viewer-resize` to the renderer when
 * the width changes. Mounting marks the session's view as open (layout picking precedence).
 */
import { onDestroy, onMount } from "svelte";
import { get } from "svelte/store";
import { DOCK_RAIL_WIDTH } from "../../lib/layers/layerPanelDock";
import { clampLvsPaneWidth, LVS_PANE_MIN } from "../../lib/lvs/dockWidth";
import type { LvsIndex } from "../../lib/lvs/lvsIndex";
import { type C3LayoutProbe, createRendererProbe } from "../../lib/lvs/rendererProbe";
import type { LvsSource } from "../../lib/lvs/session";
import type { LvsIssue } from "../../lib/lvs/types";
import { layerDockColumn } from "../../lib/viewer/minimapDock";
import { rightRailItems } from "../../lib/viewer/rightRail";
import { gdsStore } from "../../stores/gdsStore";
import { measurementStore } from "../../stores/measurementStore";
import LvsView from "./LvsView.svelte";
import {
	lvsRenderer,
	lvsSession,
	lvsUrlSyncAllowed,
	notifyLvsSelection,
	registerViewApplier,
	takePendingViewState,
} from "./lvsIntegration";

interface Props {
	index: LvsIndex;
	issues: LvsIssue[];
	source?: LvsSource | null;
	onApplyManifest?: (() => void) | null;
}

const { index, issues, source = null, onApplyManifest = null }: Props = $props();

const WIDTH_KEY = "gdsjam_lvs_dock_width";

const session = lvsSession();
const urlSync = lvsUrlSyncAllowed();
/** Read once: the view reads and writes the URL from its mount on. */
const syncUrl = get(urlSync);
/**
 * Without URL sync (embeds), the view starts from the state the embed bridge holds: the start-up
 * link read once, or a `lvsSelect` request sent while no view was open (DevLog-008-23).
 */
const initialState = syncUrl ? undefined : takePendingViewState();
let view = $state<LvsView>();

/** Left edge of the LVS area: the right edge of the side-panel rail (before mount). */
function areaLeft(): number {
	return (
		dock?.getBoundingClientRect().left ??
		document.querySelector("[data-testid='side-panel'] nav")?.getBoundingClientRect().right ??
		0
	);
}

/** Half of the area right of the rail. */
function defaultWidth(): number {
	return Math.max(LVS_PANE_MIN, Math.round((window.innerWidth - areaLeft()) / 2));
}

function storedWidth(): number | null {
	try {
		const stored = Number(localStorage.getItem(WIDTH_KEY));
		if (Number.isFinite(stored) && stored >= LVS_PANE_MIN) return stored;
	} catch {
		// storage unavailable
	}
	return null;
}

let dock = $state<HTMLDivElement>();
/** The user's width (dragged, stepped or stored); the pane shows it clamped to the room left. */
let preferred = $state(storedWidth() ?? defaultWidth());
/** Bumped when the room may have changed (mount, window resize). */
let layoutTick = $state(0);
/**
 * A docked layer column on the right can always fold to its rail, so the pane leaves the rail's
 * width beside the viewer's minimum (DevLog-008-20): the viewer keeps 240 px at the widest pane.
 * The same for the right rail shown for a minimized docked minimap alone (DevLog-008-22).
 */
const railReserve = $derived(
	$layerDockColumn === "none" && $rightRailItems.length === 0 ? 0 : DOCK_RAIL_WIDTH,
);
const width = $derived.by(() => {
	void layoutTick;
	return clampWidth(preferred, railReserve);
});
let probe = $state<C3LayoutProbe | null>(null);

const geometry = $derived($gdsStore.geometry);
const topCellName = $derived.by(() => {
	const sel = $gdsStore.topCellSelection;
	return sel.mode === "single" ? sel.cellName : index.manifest.design.topCell;
});

/** Space right of the LVS area that is not the viewer (the side panel's border). */
function trailing(): number {
	const aside = dock?.closest("[data-testid='side-panel']");
	if (!dock || !aside) return 0;
	return Math.max(0, aside.getBoundingClientRect().right - dock.getBoundingClientRect().right);
}

/** Shown width: 320 px floor and a 240 px viewer; on a phone-width window the viewer keeps 120 px. */
function clampWidth(px: number, reserve = railReserve): number {
	return clampLvsPaneWidth(px, window.innerWidth - areaLeft() - trailing() - reserve);
}

// Probe over the live renderer; rebuilt when the renderer, geometry or top cell changes.
$effect(() => {
	const renderer = $lvsRenderer;
	// A new layout rebuilds the probe (its occurrence-bbox cache belongs to one layout).
	void geometry;
	const top = topCellName;
	if (!renderer) return;
	const container = document.querySelector<HTMLElement>("[data-testid='viewer']");
	const canvas = container?.querySelector<HTMLCanvasElement>("canvas[data-testid='viewer-canvas']");
	if (!container || !canvas) return;
	const p = createRendererProbe({
		renderer,
		canvas,
		overlayParent: container,
		topCellName: top,
		isPickSuppressed: () =>
			container.classList.contains("comment-mode") || get(measurementStore).measurementModeActive,
	});
	if (!p) return;
	probe = p;
	// E2E-only handle; the guard is a build-time constant, so production builds drop it.
	if (import.meta.env.VITE_E2E === "true")
		(window as unknown as { __GDSJAM_LVS__?: unknown }).__GDSJAM_LVS__ = { probe: p, index };
	return () => {
		p.destroy();
		if (probe === p) probe = null;
	};
});

const pathExists = $derived(probe ? (p: string) => probe?.pathExists(p) ?? false : null);

// ---------- splitter ----------
let dragging = $state(false);
function onDown(ev: PointerEvent): void {
	dragging = true;
	(ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
	ev.preventDefault();
}
function onMove(ev: PointerEvent): void {
	if (!dragging || !dock) return;
	preferred = clampWidth(ev.clientX - dock.getBoundingClientRect().left);
}
function onUp(): void {
	if (!dragging) return;
	dragging = false;
	persist();
}
function onKey(ev: KeyboardEvent): void {
	const step = ev.shiftKey ? 64 : 16;
	if (ev.key === "ArrowLeft") preferred = clampWidth(width - step);
	else if (ev.key === "ArrowRight") preferred = clampWidth(width + step);
	else return;
	ev.preventDefault();
	ev.stopPropagation();
	persist();
}
function persist(): void {
	try {
		localStorage.setItem(WIDTH_KEY, String(preferred));
	} catch {
		// storage unavailable
	}
}
/** Double-click: back to half of the area and forget the stored width. */
function onReset(): void {
	try {
		localStorage.removeItem(WIDTH_KEY);
	} catch {
		// storage unavailable
	}
	preferred = defaultWidth();
}

function onWindowResize(): void {
	layoutTick++;
}
const offApplier = registerViewApplier((state) => view?.applyState(state));
onMount(() => {
	session.openView();
	layoutTick++;
	window.addEventListener("resize", onWindowResize);
});
onDestroy(() => {
	offApplier();
	window.removeEventListener("resize", onWindowResize);
	session.closeView();
});
</script>

<div class="lvs-dock" class:dragging bind:this={dock} style:width="{width}px" data-testid="lvs-dock">
	<div class="pane">
		<LvsView bind:this={view} {index} {issues} {probe} {pathExists} docked={true} {syncUrl} {initialState} {source} {onApplyManifest} onSelectionChange={notifyLvsSelection} />
	</div>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (a focusable separator is a resize widget) -->
	<div
		class="splitter"
		role="separator"
		aria-orientation="vertical"
		aria-label="Resize the LVS pane"
		aria-valuenow={width}
		tabindex="0"
		title="Drag to resize (arrow keys step, double-click resets)"
		data-testid="lvs-splitter"
		onpointerdown={onDown}
		onpointermove={onMove}
		onpointerup={onUp}
		onpointercancel={onUp}
		onkeydown={onKey}
		ondblclick={onReset}
	></div>
</div>

<style>
	.lvs-dock {
		position: relative;
		flex: 0 0 auto;
		display: flex;
		min-width: 0;
		height: 100%;
		min-height: 0;
		background: #0e1013;
	}
	.pane {
		flex: 1;
		min-width: 0;
		min-height: 0;
	}
	.splitter {
		flex: 0 0 5px;
		background: #2a2f38;
		cursor: col-resize;
		touch-action: none;
	}
	.splitter:hover,
	.splitter:focus-visible,
	.dragging .splitter {
		background: #4fc3f7;
		outline: none;
	}
	.dragging {
		user-select: none;
	}
</style>
