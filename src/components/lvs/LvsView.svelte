<script lang="ts">
/**
 * LVS view: left half shows the hierarchy tree (or the correspondence report), the breadcrumb,
 * the schematic and the info card; right half hosts the layout viewer. Hover and click
 * cross-probe in both directions through a LayoutProbe.
 */
import { onDestroy, onMount, type Snippet, untrack } from "svelte";
import type { LvsIndex } from "../../lib/lvs/lvsIndex";
import { buildReport } from "../../lib/lvs/report";
import {
	breadcrumb,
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
	subsystemOf,
} from "../../lib/lvs/selection";
import type { LayoutProbe, LvsIssue } from "../../lib/lvs/types";
import { decodeUrlState, encodeUrlState, type LvsUrlState } from "../../lib/lvs/urlState";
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
	/** Read and write `lvsmode`, `lvssel`, `lvssvb` in the page URL. */
	syncUrl?: boolean;
	initialState?: LvsUrlState;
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
let toggles = $state<LvsToggles>({ outlines: true, links: true, spotlight: true, fly: true });
let tab = $state<"tree" | "report">("tree");
let leftFrac = $state(0.5);
let svb = $state<VB | null>(init.svb ?? null);
let tip = $state<{ x: number; y: number; title: string; sub: string } | null>(null);
let layoutHit = $state<{ path: string; res: ReturnType<LvsIndex["resolvePath"]> } | null>(null);
let links = $state<{ d: string; color: string; a: [number, number]; b: [number, number] }[]>([]);

let root: HTMLDivElement;

let layoutHost: HTMLDivElement;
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

// ---------- selection ----------
function setPin(
	sel: LvsSel | null,
	source: "tree" | "schematic" | "layout" | "other",
	toggle = false,
): void {
	const next = toggle && sameSel(sel, pin) ? null : sel;
	pin = next;
	hover = null;
	if (!next || !toggles.fly) return;
	const ids = members(index, next).map((c) => c.id);
	if (source !== "layout") {
		const paths = selectionPaths(index, next);
		if (paths.length) probe?.flyTo(paths);
	}
	if (source !== "schematic") schematic?.zoomTo(next, ids);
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
	const offView = p.onViewChange?.(scheduleLinks);
	return () => {
		offHover();
		offPick();
		offView?.();
	};
});

// ---------- connector lines ----------
let linkRaf = 0;
function scheduleLinks(): void {
	if (linkRaf) return;
	linkRaf = requestAnimationFrame(() => {
		linkRaf = 0;
		computeLinks();
	});
}
function computeLinks(): void {
	if (!root || !toggles.links || !active || !probe?.getClientRect || !schematic) {
		if (links.length) links = [];
		return;
	}
	const rr = root.getBoundingClientRect();
	const lr = layoutHost.getBoundingClientRect();
	const out: typeof links = [];
	for (const c of mem) {
		if (out.length >= 48) break;
		if (!index.isMatched(c)) continue;
		const a = schematic.anchorClient(c.id);
		if (!a) continue;
		const r = probe.getClientRect(c.layout.paths[0] as string);
		if (!r) continue;
		const b: [number, number] = [r.x + r.width / 2, r.y + r.height / 2];
		if (b[0] < lr.left || b[0] > lr.right || b[1] < lr.top || b[1] > lr.bottom) continue;
		const x1 = a[0] - rr.left;
		const y1 = a[1] - rr.top;
		const x2 = b[0] - rr.left;
		const y2 = b[1] - rr.top;
		const mx = (x1 + x2) / 2;
		out.push({
			d: `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`,
			color: memberColor(index, active, c),
			a: [x1, y1],
			b: [x2, y2],
		});
	}
	links = out;
}
$effect(() => {
	void active;
	void mem;
	void toggles.links;
	void leftFrac;
	scheduleLinks();
});

// ---------- schematic view / URL ----------
let urlTimer: ReturnType<typeof setTimeout> | undefined;
function onSchematicView(vb: VB): void {
	svb = vb;
	scheduleLinks();
}
$effect(() => {
	if (!syncUrl) return;
	const state: LvsUrlState = { mode, sel: pin, svb };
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
function onKey(ev: KeyboardEvent): void {
	const t = ev.target as HTMLElement;
	if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || ev.metaKey || ev.ctrlKey || ev.altKey)
		return;
	if (ev.key === "1") setMode("component");
	else if (ev.key === "2") setMode("category");
	else if (ev.key === "3") setMode("subsystem");
	else if (ev.key === "Escape") setPin(null, "other");
	else if (ev.key === "f" || ev.key === "F") fit();
	else if (ev.key === "o" || ev.key === "O") onToggle("outlines");
	else return;
	ev.preventDefault();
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

function trackMouse(ev: MouseEvent): void {
	mouse = [ev.clientX, ev.clientY];
}

onMount(() => {
	onLayoutHost?.(layoutHost);
	window.addEventListener("resize", scheduleLinks);
	if (pin && toggles.fly) {
		const p0 = pin;
		requestAnimationFrame(() => {
			const paths = selectionPaths(index, p0);
			if (paths.length) probe?.flyTo(paths);
			if (!init.svb)
				schematic?.zoomTo(
					p0,
					members(index, p0).map((c) => c.id),
				);
		});
	}
});
onDestroy(() => {
	cancelAnimationFrame(linkRaf);
	clearTimeout(urlTimer);
	if (typeof window !== "undefined") window.removeEventListener("resize", scheduleLinks);
	probe?.clear();
	probe?.setSpotlight?.(false);
	probe?.setOutlines?.(null);
});
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions (keyboard shortcuts and mouse tracking for the whole view) -->
<div
	class="lvs-view"
	bind:this={root}
	onkeydown={onKey}
	onmousemove={trackMouse}
	role="application"
	aria-label="Layout and schematic correspondence"
	data-testid="lvs-view"
	style:--left="{leftFrac * 100}%"
>
	<LvsToolbar
		{mode}
		{toggles}
		designName={index.manifest.design.name}
		matched={report.matched.length}
		total={report.totalComponents}
		onMode={setMode}
		{onToggle}
		onFit={fit}
	/>
	<div class="main">
		<div class="left">
			<div class="side">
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
			<div class="center">
				<LvsBreadcrumb {crumbs} onSelect={selectOther} />
				<div class="sch">
					<SchematicPane
						bind:this={schematic}
						{index}
						{lit}
						spotlight={toggles.spotlight}
						initialViewBox={init.svb ?? null}
						onHoverComp={hoverComp}
						onClickComp={(id) => setPin(id ? selForComponent(index, id, mode) : null, "schematic", true)}
						onViewChange={onSchematicView}
					/>
				</div>
				<div class="card">
					<LvsInfoCard {index} sel={active} {layoutHit} onSelect={selectOther} onFlyTo={(p) => probe?.flyTo(p)} {pathExists} />
				</div>
			</div>
		</div>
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
	</div>
	{#if links.length}
		<svg class="conn" aria-hidden="true">
			{#each links as l}
				<path d={l.d} fill="none" stroke={l.color} stroke-width="1.3" stroke-dasharray="5 4" opacity="0.85" />
				<circle cx={l.a[0]} cy={l.a[1]} r="2.8" fill={l.color} />
				<circle cx={l.b[0]} cy={l.b[1]} r="2.8" fill={l.color} />
			{/each}
		</svg>
	{/if}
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
	.main {
		flex: 1;
		min-height: 0;
		display: grid;
		grid-template-columns: var(--left) 5px 1fr;
	}
	.left {
		min-width: 0;
		min-height: 0;
		display: grid;
		grid-template-columns: minmax(180px, 250px) minmax(0, 1fr);
	}
	.side {
		display: flex;
		flex-direction: column;
		min-height: 0;
		background: var(--lvs-panel);
		border-right: 1px solid var(--lvs-line);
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
		background: var(--lvs-panel);
		color: #fff;
		box-shadow: inset 0 -2px 0 #4fc3f7;
	}
	.tabbody {
		flex: 1;
		min-height: 0;
	}
	.center {
		display: grid;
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
	.conn {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
		z-index: 5;
	}
	.tip {
		position: fixed;
		pointer-events: none;
		background: rgba(14, 16, 19, 0.94);
		border: 1px solid var(--lvs-line);
		padding: 3px 7px;
		z-index: 30;
		max-width: 320px;
		font-size: 12px;
	}
	.tip span {
		color: var(--lvs-muted);
	}
</style>
