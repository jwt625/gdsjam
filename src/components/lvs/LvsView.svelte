<script lang="ts">
/**
 * LVS view: the hierarchy tree (or the correspondence report), the breadcrumb, the schematic and
 * the info card, cross-probed with a layout viewer through a LayoutProbe.
 * - Standalone (harness): left half is the LVS content, right half hosts the layout (`layout` slot).
 * - Docked (app): only the LVS content, in the side panel's LVS tab; the app's viewer sits next
 *   to it (LvsDock).
 * Keys 1/2/3, Escape, F, O and tree navigation keys are handled here and stopped, so the viewer's
 * window-level shortcuts do not act on them while focus is inside the view.
 */
import { onDestroy, onMount, type Snippet, untrack } from "svelte";
import { type LvsIndex, ROOT_VIEW } from "../../lib/lvs/lvsIndex";
import { describeCapabilities } from "../../lib/lvs/rendererProbe";
import { buildReport } from "../../lib/lvs/report";
import {
	breadcrumb,
	flyToPaths,
	highlightSets,
	type LvsMode,
	type LvsSel,
	memberColor,
	members,
	sameSel,
	selExists,
	selectionPaths,
	selForComponent,
	selForPath,
	selKey,
	subsystemOf,
} from "../../lib/lvs/selection";
import type { LvsSource } from "../../lib/lvs/session";
import {
	clampSideHeight,
	clampSideWidth,
	maxSideHeight,
	maxSideWidth,
	readSideHeightFrac,
	readSideWidth,
	SIDE_HEIGHT_FRAC_DEFAULT,
	SIDE_HEIGHT_KEY,
	SIDE_HEIGHT_MIN,
	SIDE_WIDTH_DEFAULT,
	SIDE_WIDTH_KEY,
	SIDE_WIDTH_MIN,
	writeSideSize,
} from "../../lib/lvs/sideSplit";
import type { LayoutProbe, LvsIssue } from "../../lib/lvs/types";
import { decodeUrlState, encodeUrlState, type LvsUrlState, URL_KEYS } from "../../lib/lvs/urlState";
import LvsBreadcrumb from "./LvsBreadcrumb.svelte";
import LvsInfoCard from "./LvsInfoCard.svelte";
import LvsReport from "./LvsReport.svelte";
import LvsToolbar, { type LvsToggles } from "./LvsToolbar.svelte";
import LvsTree from "./LvsTree.svelte";
import SchematicPane from "./SchematicPane.svelte";

interface Props {
	index: LvsIndex;
	/** Validation and sanitizer warnings shown in the report. */
	issues?: LvsIssue[];
	/** Cross-probe adapter for the layout viewer in the right half. */
	probe?: LayoutProbe | null;
	/** Layout viewer content for the right half. */
	layout?: Snippet;
	/** Called once with the right-half host element (for imperative viewers). */
	onLayoutHost?: (el: HTMLDivElement) => void;
	/** Checks a claimed path against the loaded layout (enables verification in the report). */
	pathExists?: ((path: string) => boolean) | null;
	/** Read and write `lvsmode`, `lvssel`, `lvssvb`, `lvsview` in the page URL. */
	syncUrl?: boolean;
	initialState?: LvsUrlState;
	/** Docked next to the app's viewer: no right half, no internal splitter. */
	docked?: boolean;
	/** Where the manifest came from (shown in the toolbar's info popover). */
	source?: LvsSource | null;
	/** Shows an "apply manifest file" button in the toolbar. */
	onApplyManifest?: (() => void) | null;
	/** The user changed the pinned selection (not called for `applyState`). */
	onSelectionChange?: ((sel: LvsSel | null, mode: LvsMode) => void) | null;
}

const {
	index,
	issues = [],
	probe = null,
	layout,
	onLayoutHost,
	pathExists = null,
	syncUrl = false,
	initialState,
	docked = false,
	source = null,
	onApplyManifest = null,
	onSelectionChange = null,
}: Props = $props();

type VB = [number, number, number, number];

const init: LvsUrlState = untrack(() => ({
	...(initialState ?? {}),
	...(syncUrl && typeof location !== "undefined" ? decodeUrlState(location.search) : {}),
}));

let mode = $state<LvsMode>(init.mode ?? "component");
let hover = $state<LvsSel | null>(null);
let pin = $state<LvsSel | null>(
	untrack(() => (init.sel && selExists(index, init.sel) ? init.sel : null)),
);
let toggles = $state<LvsToggles>({ outlines: true, spotlight: true, fly: true });
let tab = $state<"tree" | "report">("tree");
let leftFrac = $state(0.5);
/**
 * Schematic view shown first (DevLog-008-24): `lvsview` when the manifest has it (`lvssvb` then
 * applies to it); else the root when `lvssvb` is given (links from before views); else the pinned
 * selection's home view. An unknown `lvsview` shows the root and drops `lvssvb`.
 */
const initView: string = untrack(() => {
	if (init.view) return index.views.has(init.view) ? init.view : ROOT_VIEW;
	if (pin && !init.svb) return index.homeView(pin) ?? ROOT_VIEW;
	return ROOT_VIEW;
});
const initSvb: VB | null = untrack(() =>
	init.view && !index.views.has(init.view) ? null : (init.svb ?? null),
);
let svb = $state<VB | null>(initSvb);
/** Current schematic view (`ROOT_VIEW` for the root). */
let sview = $state<string>(initView);
let tip = $state<{ x: number; y: number; title: string; sub: string } | null>(null);
let layoutHit = $state<{ path: string; res: ReturnType<LvsIndex["resolvePath"]> } | null>(null);

let root: HTMLDivElement;
let rootWidth = $state(0);
/** Below this width the tree stacks above the schematic instead of beside it. */
const NARROW_PX = 600;
const narrow = $derived(rootWidth > 0 && rootWidth < NARROW_PX);

let layoutHost: HTMLDivElement | undefined = $state();
let schematic: SchematicPane | undefined = $state();

const active = $derived(hover ?? pin);
const mem = $derived(members(index, active));
const lit = $derived.by(() => {
	const m = new Map<string, string>();
	if (active) for (const c of mem) m.set(c.id, memberColor(index, active, c));
	return m;
});
const sets = $derived(highlightSets(index, active));
const crumbs = $derived(breadcrumb(index, pin));
const report = $derived(buildReport(index, pathExists ? { pathExists } : {}));
const capability = $derived(describeCapabilities(probe?.capabilities));

// ---------- selection ----------
function setPin(
	sel: LvsSel | null,
	source: "tree" | "schematic" | "layout" | "other" | "external",
	toggle = false,
): void {
	const next = toggle && sameSel(sel, pin) ? null : sel;
	const changed = next === null ? pin !== null : !sameSel(next, pin);
	pin = next;
	hover = null;
	if (changed && source !== "external") onSelectionChange?.(next, mode);
	if (!next || !toggles.fly) return;
	const ids = members(index, next).map((c) => c.id);
	if (source !== "layout") {
		const paths = flyToPaths(index, next);
		if (paths.length) probe?.flyTo(paths);
	}
	if (source !== "schematic") {
		// a changed selection moves the pane to the view it lives in; a view the user opened is
		// kept while the selection stays the same (DevLog-008-24)
		if (changed) {
			const home = index.homeView(next, sview);
			if (home !== null) schematic?.showView(home);
		}
		schematic?.zoomTo(next, ids);
	}
}

/**
 * Apply requested state (embed `lvsSelect`, DevLog-008-23): the mode, then the selection (null
 * clears it; one the manifest does not have is ignored), flying the layout and schematic to it.
 */
export function applyState(state: LvsUrlState): void {
	if (state.mode) setMode(state.mode);
	if (state.sel === undefined) return;
	if (state.sel && !selExists(index, state.sel)) return;
	setPin(state.sel, "external");
}

function selectFromTree(sel: LvsSel | null): void {
	setPin(sel, "tree");
}

function selectOther(sel: LvsSel): void {
	setPin(sel, "other");
}

function hoverComp(id: string | null, ev: MouseEvent | null): void {
	hover = id ? selForComponent(index, id, mode) : null;
	if (id && ev) {
		const c = index.compById.get(id);
		if (c) showTip(ev.clientX, ev.clientY, c.name, tipSub(c.id));
	} else tip = null;
}

/** Hover over a schematic block: the hover of its hierarchy node. */
function hoverHier(id: string, ev: MouseEvent | null, opens: boolean): void {
	hover = { type: "hier", key: id };
	const node = index.hierById.get(id);
	const n = index.compsUnderHier(id).length;
	const sub = `${n} component${n === 1 ? "" : "s"}${opens ? " | double-click to open" : ""}`;
	if (ev) showTip(ev.clientX, ev.clientY, node?.name ?? id, sub);
	else tip = null;
}

function tipSub(id: string): string {
	const c = index.compById.get(id);
	if (!c) return "";
	const sub = subsystemOf(index, id);
	const sname = sub ? index.hierById.get(sub)?.name : null;
	return `${index.category(c.category).name}${sname ? ` | ${sname}` : ""}`;
}

let mouse: [number, number] = [0, 0];
function showTip(x: number, y: number, title: string, sub: string): void {
	tip = {
		x: Math.min(x + 14, window.innerWidth - 260),
		y: Math.min(y + 14, window.innerHeight - 40),
		title,
		sub,
	};
}

// ---------- probe wiring ----------
$effect(() => {
	probe?.highlight(sets);
});
$effect(() => {
	probe?.setSpotlight?.(toggles.spotlight && !!active);
});
$effect(() => {
	if (!probe?.setOutlines) return;
	if (!toggles.outlines) {
		probe.setOutlines(null);
		return;
	}
	const byColor = new Map<string, string[]>();
	for (const c of index.manifest.components) {
		if (!index.isMatched(c)) continue;
		const col = index.category(c.category).color;
		const l = byColor.get(col);
		if (l) l.push(...c.layout.paths);
		else byColor.set(col, [...c.layout.paths]);
	}
	probe.setOutlines([...byColor].map(([color, paths]) => ({ color, paths })));
});
$effect(() => {
	const p = probe;
	if (!p) return;
	const offHover = p.onHover((hit) => {
		if (!hit) {
			hover = null;
			layoutHit = null;
			tip = null;
			return;
		}
		const res = index.resolvePath(hit.path);
		const id = res?.componentIds[0];
		const hid = res?.hierIds[0];
		hover = selForPath(index, hit.path, mode);
		layoutHit = id === undefined && hid === undefined ? { path: hit.path, res } : null;
		const via = res && !res.exact ? ` | via ${res.matchedPath}` : "";
		if (id !== undefined) {
			const c = index.compById.get(id);
			showTip(mouse[0], mouse[1], c?.name ?? id, `${tipSub(id)}${via}`);
		} else if (hid !== undefined) {
			showTip(mouse[0], mouse[1], index.hierById.get(hid)?.name ?? hid, `subsystem block${via}`);
		} else
			showTip(
				mouse[0],
				mouse[1],
				hit.path,
				res?.layoutOnly ? `layout only: ${res.layoutOnly.kind}` : "no schematic component",
			);
	});
	const offPick = p.onPick((hit) => {
		if (!hit) {
			setPin(null, "layout");
			return;
		}
		const sel = selForPath(index, hit.path, mode);
		setPin(sel, "layout", sel !== null);
	});
	return () => {
		offHover();
		offPick();
	};
});

// ---------- schematic view / URL ----------
let urlTimer: ReturnType<typeof setTimeout> | undefined;
function onSchematicView(vb: VB, view: string): void {
	svb = vb;
	sview = view;
}
$effect(() => {
	if (!syncUrl) return;
	const state: LvsUrlState = { mode, sel: pin, svb, view: sview === ROOT_VIEW ? null : sview };
	clearTimeout(urlTimer);
	urlTimer = setTimeout(() => {
		const q = encodeUrlState(state, location.search);
		const url = `${location.pathname}${q ? `?${q}` : ""}${location.hash}`;
		history.replaceState(history.state, "", url);
	}, 250);
});

// ---------- toolbar / keys ----------
function fit(): void {
	schematic?.fitAll();
	const all = index.hierRoots.map((h) => h.id);
	const paths = all.flatMap((id) => selectionPaths(index, { type: "hier", key: id }));
	if (paths.length) probe?.flyTo(paths);
}
function onToggle(k: keyof LvsToggles): void {
	toggles[k] = !toggles[k];
}
function setMode(m: LvsMode): void {
	mode = m;
	hover = null;
}
/** Keys the view owns while focus is inside it (stopped before the viewer's window handlers). */
const OWN_KEYS = new Set(["1", "2", "3", "Escape", "f", "F", "o", "O"]);
/** Navigation keys used by the tree and lists; the viewer would also pan or zoom on them. */
const NAV_KEYS = new Set([
	"ArrowUp",
	"ArrowDown",
	"ArrowLeft",
	"ArrowRight",
	"Home",
	"End",
	"PageUp",
	"PageDown",
	"Enter",
	" ",
]);
function isTyping(t: EventTarget | null): boolean {
	const el = t as HTMLElement | null;
	return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
}
function onKey(ev: KeyboardEvent): void {
	if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
	if (isTyping(ev.target)) {
		// typing in the search box must not trigger viewer shortcuts either
		if (ev.key !== "Escape") ev.stopPropagation();
		return;
	}
	if (NAV_KEYS.has(ev.key)) {
		ev.stopPropagation();
		return;
	}
	if (!OWN_KEYS.has(ev.key)) return;
	ev.stopPropagation();
	ev.preventDefault();
	if (ev.key === "1") setMode("component");
	else if (ev.key === "2") setMode("category");
	else if (ev.key === "3") setMode("subsystem");
	else if (ev.key === "Escape") setPin(null, "other");
	else if (ev.key === "f" || ev.key === "F") fit();
	else if (ev.key === "o" || ev.key === "O") onToggle("outlines");
}
function onKeyUp(ev: KeyboardEvent): void {
	if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
	if (OWN_KEYS.has(ev.key) || NAV_KEYS.has(ev.key) || isTyping(ev.target)) ev.stopPropagation();
}
/** Keyboard focus follows the pointer into the view so its keys work after a schematic click. */
function focusInside(ev: PointerEvent): void {
	if (!root || root.contains(document.activeElement)) return;
	if ((ev.target as HTMLElement | null)?.closest?.("button, input, a, [tabindex]")) return;
	root.focus({ preventScroll: true });
}

// ---------- splitter ----------
let splitDrag = false;
function splitDown(ev: PointerEvent): void {
	splitDrag = true;
	(ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
}
function splitMove(ev: PointerEvent): void {
	if (!splitDrag) return;
	const r = root.getBoundingClientRect();
	leftFrac = Math.min(0.8, Math.max(0.2, (ev.clientX - r.left) / Math.max(r.width, 1)));
}
function splitUp(): void {
	splitDrag = false;
}
function splitKey(ev: KeyboardEvent): void {
	if (ev.key === "ArrowLeft") leftFrac = Math.max(0.2, leftFrac - 0.02);
	else if (ev.key === "ArrowRight") leftFrac = Math.min(0.8, leftFrac + 0.02);
}

// ---------- side column splitter (Hierarchy and Report | schematic) ----------
// Side by side: a pixel width. Stacked (narrow): a fraction of the height. The stored values are
// preferences; the rendered size is clamped to the current pane, so shrinking the pane (window,
// dock splitter) does not overwrite them.
const storage = typeof localStorage === "undefined" ? null : localStorage;
let sideW = $state(readSideWidth(storage));
let sideFrac = $state(readSideHeightFrac(storage));
let leftW = $state(0);
let leftH = $state(0);
let leftEl: HTMLDivElement | undefined = $state();
let sideDrag = $state(false);
let sideMoved = false;
const sideWidthPx = $derived(clampSideWidth(sideW, leftW));
const sideHeightPx = $derived(clampSideHeight(sideFrac * leftH, leftH));

function setSideFromPointer(ev: PointerEvent): void {
	if (!leftEl) return;
	const r = leftEl.getBoundingClientRect();
	if (narrow) {
		if (r.height > 0) sideFrac = clampSideHeight(ev.clientY - r.top, r.height) / r.height;
	} else sideW = clampSideWidth(ev.clientX - r.left, r.width);
}
function sideDown(ev: PointerEvent): void {
	if (ev.pointerType === "mouse" && ev.button !== 0) return;
	sideDrag = true;
	sideMoved = false;
	(ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
	ev.preventDefault();
}
function sideMove(ev: PointerEvent): void {
	if (!sideDrag) return;
	sideMoved = true;
	setSideFromPointer(ev);
}
function sideUp(): void {
	if (!sideDrag) return;
	sideDrag = false;
	if (sideMoved) persistSide();
}
function persistSide(): void {
	if (narrow) writeSideSize(storage, SIDE_HEIGHT_KEY, sideFrac);
	else writeSideSize(storage, SIDE_WIDTH_KEY, sideW);
}
function sideKey(ev: KeyboardEvent): void {
	const step = ev.shiftKey ? 64 : 16;
	const [less, more] = narrow ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
	const d = ev.key === less ? -step : ev.key === more ? step : 0;
	if (!d) return;
	ev.preventDefault();
	ev.stopPropagation();
	if (narrow) {
		if (leftH > 0) sideFrac = clampSideHeight(sideHeightPx + d, leftH) / leftH;
	} else sideW = clampSideWidth(sideWidthPx + d, leftW);
	persistSide();
}
/** Double-click: back to the default size and forget the stored one. */
function sideReset(): void {
	if (narrow) {
		sideFrac = SIDE_HEIGHT_FRAC_DEFAULT;
		writeSideSize(storage, SIDE_HEIGHT_KEY, null);
	} else {
		sideW = SIDE_WIDTH_DEFAULT;
		writeSideSize(storage, SIDE_WIDTH_KEY, null);
	}
}

function trackMouse(ev: MouseEvent): void {
	mouse = [ev.clientX, ev.clientY];
}

/** A pinned selection at mount (URL or initial state) flies the layout once the probe exists. */
let initialFly = untrack(() => pin !== null);
let flyFrame = 0;
$effect(() => {
	const p = probe;
	if (!initialFly || !p) return;
	initialFly = false;
	const p0 = untrack(() => pin);
	if (!p0 || !untrack(() => toggles.fly)) return;
	// Two frames: opening the LVS tab resizes the viewer (ResizeObserver, then a frame later
	// `viewer-resize`); the fly-to zoom is computed for the final viewer size.
	flyFrame = requestAnimationFrame(() => {
		flyFrame = requestAnimationFrame(() => {
			const paths = flyToPaths(index, p0);
			if (paths.length) p.flyTo(paths);
		});
	});
});

onMount(() => {
	if (layoutHost) onLayoutHost?.(layoutHost);
	// layout hover tooltips follow the cursor over the viewer too, outside this element
	window.addEventListener("mousemove", trackMouse, { passive: true });
	if (pin && toggles.fly && !initSvb) {
		const p0 = pin;
		requestAnimationFrame(() =>
			schematic?.zoomTo(
				p0,
				members(index, p0).map((c) => c.id),
			),
		);
	}
});
onDestroy(() => {
	clearTimeout(urlTimer);
	cancelAnimationFrame(flyFrame);
	if (syncUrl && typeof location !== "undefined") {
		// LVS URL state belongs to the open view only
		const q = new URLSearchParams(location.search);
		for (const k of Object.values(URL_KEYS)) q.delete(k);
		const qs = q.toString();
		history.replaceState(
			history.state,
			"",
			`${location.pathname}${qs ? `?${qs}` : ""}${location.hash}`,
		);
	}
	if (typeof window !== "undefined") {
		window.removeEventListener("mousemove", trackMouse);
	}
	probe?.clear();
	probe?.setSpotlight?.(false);
	probe?.setOutlines?.(null);
});
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (keyboard shortcuts and mouse tracking for the whole view) -->
<div
	class="lvs-view"
	class:docked
	class:narrow
	bind:this={root}
	bind:clientWidth={rootWidth}
	onkeydown={onKey}
	onkeyup={onKeyUp}
	onpointerdown={focusInside}
	role="application"
	tabindex="-1"
	aria-label="Layout and schematic correspondence"
	data-testid="lvs-view"
	data-pin={selKey(pin)}
	data-mode={mode}
	style:--left="{docked ? 100 : leftFrac * 100}%"
>
	<LvsToolbar
		{mode}
		{toggles}
		onMode={setMode}
		{onToggle}
		onFit={fit}
		capabilityLabel={probe ? capability.label : null}
		capabilityTip={capability.tip}
		{report}
		issueCount={issues.length}
		manifest={index.manifest}
		{source}
		{onApplyManifest}
		compact={docked}
	/>
	<div class="main">
		<div
			class="left"
			class:resizing={sideDrag}
			bind:this={leftEl}
			bind:clientWidth={leftW}
			bind:clientHeight={leftH}
			style:--side-w="{sideWidthPx}px"
			style:--side-h="{sideHeightPx}px"
		>
			<div class="side" data-testid="lvs-side">
				<div class="tabs">
					<button class:on={tab === "tree"} onclick={() => (tab = "tree")}>Hierarchy</button>
					<button class:on={tab === "report"} onclick={() => (tab = "report")} title="Correspondence check: schematic components vs layout instances">Report</button>
				</div>
				<div class="tabbody">
					{#if tab === "tree"}
						<LvsTree {index} {active} {pin} onHover={(s) => (hover = s)} onSelect={selectFromTree} />
					{:else}
						<LvsReport {index} {report} {issues} onSelect={selectOther} onHover={(s) => (hover = s)} onFlyTo={(p) => probe?.flyTo(p)} />
					{/if}
				</div>
			</div>
			<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (a focusable separator is a resize widget) -->
			<div
				class="side-splitter"
				role="separator"
				aria-orientation={narrow ? "horizontal" : "vertical"}
				aria-label={narrow ? "Resize the hierarchy and report panel height" : "Resize the hierarchy and report column"}
				aria-valuenow={narrow ? sideHeightPx : sideWidthPx}
				aria-valuemin={narrow ? SIDE_HEIGHT_MIN : SIDE_WIDTH_MIN}
				aria-valuemax={narrow ? maxSideHeight(leftH) : maxSideWidth(leftW)}
				tabindex="0"
				title="Drag to resize (arrow keys step, double-click resets)"
				data-testid="lvs-side-splitter"
				onpointerdown={sideDown}
				onpointermove={sideMove}
				onpointerup={sideUp}
				onpointercancel={sideUp}
				onkeydown={sideKey}
				ondblclick={sideReset}
			></div>
			<div class="center">
				<LvsBreadcrumb {crumbs} onSelect={selectOther} />
				<div class="sch">
					<SchematicPane
						bind:this={schematic}
						{index}
						{lit}
						spotlight={toggles.spotlight}
						initialViewBox={initSvb}
						initialView={initView}
						onHoverComp={hoverComp}
						onClickComp={(id) => setPin(id ? selForComponent(index, id, mode) : null, "schematic", true)}
						onHoverHier={hoverHier}
						onClickHier={(id) => setPin({ type: "hier", key: id }, "schematic")}
						onViewChange={onSchematicView}
					/>
				</div>
				<div class="card">
					<LvsInfoCard {index} sel={active} {layoutHit} onSelect={selectOther} onFlyTo={(p) => probe?.flyTo(p)} {pathExists} />
				</div>
			</div>
		</div>
		{#if !docked}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (a focusable separator is a resize widget) -->
		<div
			class="splitter"
			role="separator"
			aria-orientation="vertical"
			aria-valuenow={Math.round(leftFrac * 100)}
			aria-valuemin={20}
			aria-valuemax={80}
			tabindex="0"
			title="Drag to resize"
			onpointerdown={splitDown}
			onpointermove={splitMove}
			onpointerup={splitUp}
			onpointercancel={splitUp}
			onkeydown={splitKey}
		></div>
		<div class="right" bind:this={layoutHost} data-testid="lvs-layout-host">
			{#if layout}{@render layout()}{/if}
		</div>
		{/if}
	</div>
	{#if tip}
		<div class="tip" style:left="{tip.x}px" style:top="{tip.y}px"><b>{tip.title}</b>{#if tip.sub}<br /><span>{tip.sub}</span>{/if}</div>
	{/if}
</div>

<style>
	.lvs-view {
		--lvs-bg: #0e1013;
		--lvs-panel: #15181d;
		--lvs-panel2: #1b1f26;
		--lvs-line: #2a2f38;
		--lvs-text: #d7dbe0;
		--lvs-muted: #8a929e;
		position: relative;
		display: flex;
		flex-direction: column;
		width: 100%;
		height: 100%;
		min-height: 0;
		background: var(--lvs-bg);
		color: var(--lvs-text);
		font: 12px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
		overflow: hidden;
	}
	.lvs-view :global(*) {
		border-radius: 0;
	}
	.lvs-view:focus {
		outline: none;
	}
	.main {
		flex: 1;
		min-height: 0;
		display: grid;
		grid-template-columns: var(--left) 5px 1fr;
	}
	.docked .main {
		grid-template-columns: minmax(0, 1fr);
	}
	.narrow .left {
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: var(--side-h) 5px minmax(0, 1fr);
	}
	.left {
		min-width: 0;
		min-height: 0;
		display: grid;
		grid-template-columns: var(--side-w) 5px minmax(0, 1fr);
	}
	.left.resizing {
		user-select: none;
	}
	.side {
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		overflow: hidden;
		background: var(--lvs-panel);
	}
	.side-splitter {
		background: var(--lvs-line);
		cursor: col-resize;
		touch-action: none;
	}
	.narrow .side-splitter {
		cursor: row-resize;
	}
	.side-splitter:hover,
	.side-splitter:focus-visible,
	.resizing .side-splitter {
		background: #4fc3f7;
		outline: none;
	}
	.tabs {
		display: flex;
		border-bottom: 1px solid var(--lvs-line);
	}
	.tabs button {
		flex: 1;
		background: var(--lvs-panel2);
		color: var(--lvs-muted);
		border: 0;
		border-right: 1px solid var(--lvs-line);
		padding: 4px 6px;
		font: inherit;
		cursor: pointer;
	}
	.tabs button:last-child {
		border-right: 0;
	}
	.tabs button.on {
		background: #24384a;
		color: #fff;
	}
	.tabbody {
		flex: 1;
		min-height: 0;
	}
	.center {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		grid-template-rows: auto minmax(0, 62fr) minmax(0, 38fr);
		min-width: 0;
		min-height: 0;
	}
	.sch {
		min-height: 0;
		position: relative;
	}
	.card {
		min-height: 0;
		background: var(--lvs-panel);
		border-top: 1px solid var(--lvs-line);
	}
	.splitter {
		background: var(--lvs-line);
		cursor: col-resize;
		touch-action: none;
	}
	.splitter:hover,
	.splitter:focus-visible {
		background: #4fc3f7;
		outline: none;
	}
	.right {
		position: relative;
		min-width: 0;
		min-height: 0;
		overflow: hidden;
		background: #08090b;
	}
	.tip {
		position: fixed;
		pointer-events: none;
		background: rgba(14, 16, 19, 0.94);
		border: 1px solid var(--lvs-line);
		padding: 3px 7px;
		/* above the viewer's floating panels (minimap, layers: z-index 100 and up) */
		z-index: 1100;
		max-width: 320px;
		font-size: 12px;
	}
	.tip span {
		color: var(--lvs-muted);
	}
</style>
