<script lang="ts">
/**
 * Docked LVS pane: a flex sibling left of the viewer area. Holds LvsView in docked mode and a
 * resizable splitter on its right edge. The viewer is never remounted; App's ResizeObserver on the
 * viewer area sends `viewer-resize` to the renderer when the splitter moves.
 */
import { onDestroy } from "svelte";
import { get } from "svelte/store";
import type { LvsIndex } from "../../lib/lvs/lvsIndex";
import type { C3LayoutProbe } from "../../lib/lvs/rendererProbe";
import { createRendererProbe, type GeometryLayoutProbe } from "../../lib/lvs/rendererProbe";
import type { LvsIssue } from "../../lib/lvs/types";
import { gdsStore } from "../../stores/gdsStore";
import { measurementStore } from "../../stores/measurementStore";
import LvsView from "./LvsView.svelte";
import { lvsRenderer } from "./lvsIntegration";

interface Props {
	index: LvsIndex;
	issues: LvsIssue[];
	onExit: () => void;
}

const { index, issues, onExit }: Props = $props();

const WIDTH_KEY = "gdsjam_lvs_dock_width";
const MIN_WIDTH = 320;
const MIN_VIEWER = 240;

function initialWidth(): number {
	try {
		const stored = Number(localStorage.getItem(WIDTH_KEY));
		if (Number.isFinite(stored) && stored >= MIN_WIDTH) return stored;
	} catch {
		// storage unavailable
	}
	const area = document.querySelector(".viewer-wrapper")?.clientWidth ?? window.innerWidth;
	return Math.max(MIN_WIDTH, Math.round(area / 2));
}

let width = $state(initialWidth());
let dock = $state<HTMLDivElement>();
let probe = $state<C3LayoutProbe | GeometryLayoutProbe | null>(null);

const geometry = $derived($gdsStore.geometry);
const topCellName = $derived.by(() => {
	const sel = $gdsStore.topCellSelection;
	return sel.mode === "single" ? sel.cellName : index.manifest.design.topCell;
});

function clampWidth(px: number): number {
	const left = dock?.getBoundingClientRect().left ?? 0;
	const max = Math.max(MIN_WIDTH, window.innerWidth - left - MIN_VIEWER);
	return Math.round(Math.min(max, Math.max(MIN_WIDTH, px)));
}

// Probe over the live renderer; rebuilt when the renderer, geometry or top cell changes.
$effect(() => {
	const renderer = $lvsRenderer;
	const geom = geometry;
	const top = topCellName;
	if (!renderer) return;
	const container = document.querySelector<HTMLElement>("[data-testid='viewer']");
	const canvas = container?.querySelector<HTMLCanvasElement>("canvas[data-testid='viewer-canvas']");
	if (!container || !canvas) return;
	const p = createRendererProbe({
		renderer,
		canvas,
		overlayParent: container,
		geometry: geom,
		topCellName: top,
		isPickSuppressed: () =>
			container.classList.contains("comment-mode") || get(measurementStore).measurementModeActive,
	});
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
	width = clampWidth(ev.clientX - dock.getBoundingClientRect().left);
}
function onUp(): void {
	if (!dragging) return;
	dragging = false;
	persist();
}
function onKey(ev: KeyboardEvent): void {
	const step = ev.shiftKey ? 64 : 16;
	if (ev.key === "ArrowLeft") width = clampWidth(width - step);
	else if (ev.key === "ArrowRight") width = clampWidth(width + step);
	else return;
	ev.preventDefault();
	ev.stopPropagation();
	persist();
}
function persist(): void {
	try {
		localStorage.setItem(WIDTH_KEY, String(width));
	} catch {
		// storage unavailable
	}
}

function onWindowResize(): void {
	width = clampWidth(width);
}
window.addEventListener("resize", onWindowResize);
onDestroy(() => window.removeEventListener("resize", onWindowResize));
</script>

<div class="lvs-dock" class:dragging bind:this={dock} style:width="{width}px" data-testid="lvs-dock">
	<div class="pane">
		<LvsView {index} {issues} {probe} {pathExists} docked={true} {onExit} syncUrl={true} />
	</div>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (a focusable separator is a resize widget) -->
	<div
		class="splitter"
		role="separator"
		aria-orientation="vertical"
		aria-label="Resize the LVS pane"
		aria-valuenow={width}
		tabindex="0"
		title="Drag to resize (arrow keys step)"
		data-testid="lvs-splitter"
		onpointerdown={onDown}
		onpointermove={onMove}
		onpointerup={onUp}
		onpointercancel={onUp}
		onkeydown={onKey}
	></div>
</div>

<style>
	.lvs-dock {
		position: relative;
		flex: 0 0 auto;
		display: flex;
		min-width: 0;
		min-height: 0;
		max-width: calc(100% - 240px);
		background: #0e1013;
		z-index: 2;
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
