<script lang="ts">
import { tick, untrack } from "svelte";
import { pickingContext } from "../../lib/picking/context";
import { dbuToMicrons, type OccurrenceInfo, type TreeNode } from "../../lib/picking/hierarchyModel";
import { pathPrefix, pathSegments } from "../../lib/picking/levels";
import { HierarchySearch, SEARCH_PAGE, type SearchResult } from "../../lib/picking/search";
import { pickingSelection, primaryEntry } from "../../lib/picking/selection";
import type { PickLevel, SelectionEntry, WorldBox } from "../../lib/picking/types";
import { ICONS } from "../sidepanel/icons";
import type { SidePanelTabProps } from "../sidepanel/sidePanelRegistry";
import { flattenTree, rowKeyOf } from "./treeRows";

let { active }: SidePanelTabProps = $props();

const ROW_HEIGHT = 22;
const OVERSCAN = 8;

const ctx = $derived($pickingContext);
const model = $derived(ctx.model);
const pick = $derived($pickingSelection);
const primary = $derived(primaryEntry(pick));
const maxDepth = $derived(model ? model.maxDepth() : 0);
const boxMode = $derived(ctx.capability === "box");

let expanded = $state(new Set<string>());
let treeVersion = $state(0);
let scrollTop = $state(0);
let viewportHeight = $state(300);
let treeEl = $state<HTMLDivElement | null>(null);
let focusKey = $state<string | null>(null);
let copied = $state(false);

// Reset tree state when the hierarchy (document or render scope) changes.
let lastModel: unknown = null;
$effect(() => {
	if (model !== lastModel) {
		lastModel = model;
		const roots = model?.roots() ?? [];
		expanded = new Set(roots.length === 1 ? [roots[0]?.key as string] : []);
		scrollTop = 0;
		focusKey = null;
		resetSearch();
	}
});

const rows = $derived.by(() => {
	void treeVersion;
	return model ? flattenTree(model, expanded) : [];
});
const firstRow = $derived(Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN));
const lastRow = $derived(
	Math.min(rows.length, Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN),
);
const visibleRows = $derived(rows.slice(firstRow, lastRow));
const selectedRowKeys = $derived(new Set(pick.selected.map(rowKeyOf)));
const primaryRowKey = $derived(primary ? rowKeyOf(primary) : null);
const hoverRowKey = $derived(pick.hover ? rowKeyOf(pick.hover) : null);

function toggle(node: TreeNode) {
	const next = new Set(expanded);
	if (next.has(node.key)) next.delete(node.key);
	else next.add(node.key);
	expanded = next;
}

function entryForNode(node: TreeNode): SelectionEntry | null {
	if (!model || node.kind === "range" || node.kind === "more") return null;
	return model.entryFor(node.rootCellName, node.path);
}

function selectNode(node: TreeNode, event?: MouseEvent) {
	focusKey = node.key;
	if (node.kind === "more") {
		if (node.moreFor) model?.showMore(node.moreFor);
		treeVersion++;
		return;
	}
	if (node.kind === "range") {
		toggle(node);
		return;
	}
	const entry = entryForNode(node);
	if (entry) pickingSelection.select(entry, { add: event?.shiftKey === true });
}

function flyToEntry(entry: SelectionEntry | null) {
	if (!entry) return;
	const box = entry.worldBBox ?? ctx.engine?.occurrenceBBox(entry.path, entry.rootCellName);
	if (box) ctx.engine?.flyTo(box);
}

function flyNode(node: TreeNode) {
	const entry = entryForNode(node);
	if (!entry) return;
	pickingSelection.select(entry);
	flyToEntry(entry);
}

function selectLevel(level: number) {
	if (!primary || !model) return;
	const entry = model.entryFor(primary.rootCellName, pathPrefix(primary.path, level));
	if (entry) pickingSelection.select(entry, { reveal: true });
}

// Reveal: expand ancestors of the primary selection and scroll its row into view.
let lastReveal = -1;
$effect(() => {
	const version = pick.revealVersion;
	const entry = primary;
	// A hidden tab has no layout to scroll; reveal again once it is shown.
	if (!active || version === lastReveal) return;
	lastReveal = version;
	if (!entry || !model) return;
	// Untracked: reveal reads and writes the tree state; the effect must depend only on the reveal request.
	untrack(() => reveal(entry));
});

async function reveal(entry: SelectionEntry) {
	if (!model) return;
	const plan = model.revealPlan(entry.rootCellName, entry.path);
	if (!plan) return;
	const next = new Set(expanded);
	for (const key of plan.expand) next.add(key);
	expanded = next;
	treeVersion++;
	focusKey = plan.target;
	await tick();
	const index = rows.findIndex((r) => r.key === plan.target);
	if (index < 0 || !treeEl) return;
	const top = index * ROW_HEIGHT;
	if (top < treeEl.scrollTop || top + ROW_HEIGHT > treeEl.scrollTop + treeEl.clientHeight) {
		treeEl.scrollTop = Math.max(0, top - treeEl.clientHeight / 2);
		scrollTop = treeEl.scrollTop;
	}
}

function handleTreeKey(event: KeyboardEvent) {
	if (rows.length === 0) return;
	const index = Math.max(
		0,
		rows.findIndex((r) => r.key === focusKey),
	);
	const node = rows[index] as TreeNode;
	let target = index;
	if (event.key === "ArrowDown") target = Math.min(rows.length - 1, index + 1);
	else if (event.key === "ArrowUp") target = Math.max(0, index - 1);
	else if (event.key === "ArrowRight" && node.expandable && !expanded.has(node.key)) {
		toggle(node);
	} else if (event.key === "ArrowLeft" && expanded.has(node.key)) {
		toggle(node);
	} else if (event.key === "Enter") {
		selectNode(node);
	} else return;
	event.preventDefault();
	focusKey = (rows[target] as TreeNode).key;
	if (treeEl) {
		const top = target * ROW_HEIGHT;
		if (top < treeEl.scrollTop) treeEl.scrollTop = top;
		else if (top + ROW_HEIGHT > treeEl.scrollTop + treeEl.clientHeight)
			treeEl.scrollTop = top + ROW_HEIGHT - treeEl.clientHeight;
	}
}

// ------------------------------------------------------------------ level control

function levelValue(level: PickLevel): string {
	return String(level);
}

function onLevelChange(event: Event) {
	const value = (event.currentTarget as HTMLSelectElement).value;
	pickingSelection.setPickLevel(value === "auto" || value === "polygon" ? value : Number(value));
}

// ------------------------------------------------------------------ search

let query = $state("");
let results = $state<SearchResult[]>([]);
let searching = $state(false);
let search = $state<HierarchySearch | null>(null);
let debounce: ReturnType<typeof setTimeout> | null = null;
let searchStatus = $state("");

function resetSearch() {
	search?.cancel();
	search = null;
	results = [];
	searching = false;
	searchStatus = "";
}

async function runSearch() {
	if (debounce) clearTimeout(debounce);
	debounce = null;
	resetSearch();
	const q = query.trim();
	if (!q || !model) return;
	const s = new HierarchySearch(model.geometry, model.rootCellNames, q);
	search = s;
	await loadMore(s);
}

async function loadMore(s: HierarchySearch | null = search) {
	if (!s || s.done) return;
	searching = true;
	const page = await s.next(SEARCH_PAGE);
	if (s !== search || s.isCancelled) return;
	results = [...results, ...page];
	searching = false;
	updateStatus(s);
}

function updateStatus(s: HierarchySearch) {
	const n = results.length;
	const where = `${s.visits.toLocaleString()} occurrences searched`;
	if (n === 0 && s.done) searchStatus = `No match (${where})`;
	else if (s.truncated) searchStatus = `${n} shown; stopped after ${where}`;
	else if (s.done) searchStatus = `${n} ${n === 1 ? "match" : "matches"} (${where})`;
	else searchStatus = `${n} shown (${where})`;
}

function onQueryInput() {
	if (debounce) clearTimeout(debounce);
	debounce = setTimeout(runSearch, 300);
}

function onQueryKey(event: KeyboardEvent) {
	if (event.key === "Enter") runSearch();
	else if (event.key === "Escape") {
		query = "";
		resetSearch();
		event.stopPropagation();
	}
}

function selectResult(result: SearchResult, fly = false) {
	if (!model) return;
	const entry = model.entryFor(result.rootCellName, result.path);
	if (!entry) return;
	pickingSelection.select(entry, { reveal: true });
	if (fly) flyToEntry(entry);
}

// ------------------------------------------------------------------ info

const info = $derived.by((): OccurrenceInfo | null => {
	if (!primary || !model) return null;
	return model.info(primary.rootCellName, primary.path);
});
const polygonInfo = $derived(
	primary?.kind === "polygon" ? (ctx.engine?.polygonInfo(primary) ?? null) : null,
);

function um(dbu: number): string {
	if (!model) return String(dbu);
	const v = dbuToMicrons(model.geometry, dbu);
	return Number.isInteger(v) ? v.toFixed(0) : v.toFixed(3).replace(/\.?0+$/, "");
}

function boxText(b: WorldBox | null | undefined): string {
	if (!b) return "empty";
	return `(${um(b.minX)}, ${um(b.minY)}) to (${um(b.maxX)}, ${um(b.maxY)})`;
}

function sizeText(b: WorldBox | null | undefined): string {
	if (!b) return "";
	return `${um(b.maxX - b.minX)} x ${um(b.maxY - b.minY)}`;
}

function transformText(rotation: number, mirror: boolean, mag: number): string {
	const parts = [`R${rotation}`];
	if (mirror) parts.push("mirror x");
	if (mag !== 1) parts.push(`x${mag}`);
	return parts.join(" ");
}

async function copyPath() {
	if (!primary) return;
	try {
		await navigator.clipboard.writeText(primary.path);
		copied = true;
		setTimeout(() => {
			copied = false;
		}, 1200);
	} catch {
		copied = false;
	}
}

const crumbs = $derived(
	primary ? ["/", ...pathSegments(primary.path)].map((label, level) => ({ label, level })) : [],
);

function nodeTitle(node: TreeNode): string {
	if (node.kind === "more")
		return `Show ${Math.min(node.remaining ?? 0, 200)} more of ${node.remaining} references`;
	if (node.kind === "range") return `Array elements ${node.label} (row-major)`;
	const lines = [
		`${node.rootCellName === node.cellName && node.kind === "root" ? "Top cell" : "Path"}: ${node.path}`,
		`Cell: ${node.cellName}`,
		`Level: ${node.level}`,
	];
	if (node.kind === "array") lines.push(`Array: ${node.cols} x ${node.rows} elements`);
	else lines.push(`Child references: ${node.childCount}`);
	lines.push("Click to select, double-click to fly to it, Shift+click to add");
	return lines.join("\n");
}
</script>

<div class="hierarchy-tab" data-testid="hierarchy-tab">
	{#if !model && !ctx.engine}
		<p class="empty">Open a layout to browse its hierarchy.</p>
	{:else}
		<div class="toolbar">
			<label class="level" title="Which hierarchy level a click in the layout selects. Auto: deepest named instance. Polygon: the polygon under the cursor. Alt or Ctrl+click goes up one level, Shift+click adds, clicking again on the same spot cycles through overlapping candidates, Escape clears.">
				<span>Pick</span>
				<select value={levelValue(pick.pickLevel)} onchange={onLevelChange} data-testid="hierarchy-pick-level">
					<option value="auto">Auto</option>
					{#each Array.from({ length: maxDepth + 1 }, (_, i) => i) as level}
						<option value={String(level)}>Level {level}{level === 0 ? " (top)" : ""}</option>
					{/each}
					<option value="polygon" disabled={boxMode}>Polygon</option>
				</select>
			</label>
			<button
				type="button"
				class="tool"
				class:on={pick.spotlight}
				aria-pressed={pick.spotlight}
				title="Spotlight: dim everything outside the selection"
				data-testid="hierarchy-spotlight"
				onclick={() => pickingSelection.setSpotlight(!pick.spotlight)}
			>
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M8 8h8v8H8z" stroke-linecap="square" /></svg>
			</button>
			<button
				type="button"
				class="tool"
				title="Fly to the selection (double-click a row also flies)"
				disabled={!primary}
				data-testid="hierarchy-fly"
				onclick={() => flyToEntry(primary)}
			>
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5M10 10h4v4h-4z" stroke-linecap="square" /></svg>
			</button>
			<button
				type="button"
				class="tool"
				title="Clear the selection (Escape)"
				disabled={pick.selected.length === 0}
				data-testid="hierarchy-clear"
				onclick={() => pickingSelection.clear()}
			>
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d={ICONS.close} stroke-linecap="square" /></svg>
			</button>
			{#if boxMode}
				<span class="mode-tag" title="This renderer has no polygon picking: occurrences are picked and highlighted by their bounding boxes. The WebGL2 renderer picks exact polygons.">box</span>
			{/if}
		</div>

		<nav class="breadcrumb" aria-label="Selected path" data-testid="hierarchy-breadcrumb">
			{#if primary}
				{#each crumbs as crumb, i (i)}
					{#if i > 0}<span class="sep">&gt;</span>{/if}
					<button
						type="button"
						class="crumb"
						class:current={i === crumbs.length - 1 && primary.kind !== "polygon"}
						title="Select level {crumb.level}: {pathPrefix(primary.path, crumb.level)}"
						data-testid="hierarchy-crumb-{crumb.level}"
						onclick={() => selectLevel(crumb.level)}
					>{crumb.label}</button>
				{/each}
				{#if primary.kind === "polygon" && polygonInfo}
					<span class="sep">&gt;</span>
					<span class="crumb current" title="Polygon on layer {polygonInfo.layer}, datatype {polygonInfo.datatype}">{polygonInfo.layer}:{polygonInfo.datatype}</span>
				{/if}
				{#if pick.selected.length > 1}
					<span class="multi" title="Shift+click adds or removes; the breadcrumb shows the last one">+{pick.selected.length - 1}</span>
				{/if}
			{:else}
				<span class="hint">Click the layout or a row to select</span>
			{/if}
		</nav>

		{#if model}
			<label class="search">
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
					<path d={ICONS.search} stroke-linecap="square" />
				</svg>
				<input
					type="search"
					placeholder="Find instance or cell"
					aria-label="Find instance or cell"
					bind:value={query}
					oninput={onQueryInput}
					onkeydown={onQueryKey}
					data-testid="hierarchy-search"
				/>
			</label>

			{#if query.trim()}
				<div class="results" data-testid="hierarchy-results">
					{#each results as result (result.rootCellName + result.path)}
						<button
							type="button"
							class="result"
							title="{result.path}&#10;Cell: {result.cellName}&#10;Matched: {result.matched === 'instance' ? 'instance name' : 'cell name'}&#10;Double-click to fly to it"
							onclick={() => selectResult(result)}
							ondblclick={() => selectResult(result, true)}
						>
							<span class="r-path">{result.path}</span>
							<span class="r-cell">{result.cellName}</span>
						</button>
					{/each}
					<div class="status">
						<span data-testid="hierarchy-search-status">{searching ? "Searching" : searchStatus}</span>
						{#if search && !search.done && !searching}
							<button type="button" class="more-btn" onclick={() => loadMore()} data-testid="hierarchy-search-more">More</button>
						{/if}
					</div>
				</div>
			{/if}

			<div
				class="tree"
				role="tree"
				aria-label="Hierarchy"
				tabindex="0"
				bind:this={treeEl}
				bind:clientHeight={viewportHeight}
				onscroll={(e) => (scrollTop = (e.currentTarget as HTMLDivElement).scrollTop)}
				onkeydown={handleTreeKey}
				data-testid="hierarchy-tree"
			>
				<div class="spacer" style="height: {rows.length * ROW_HEIGHT}px">
					{#each visibleRows as node, i}
						{@const index = firstRow + i}
						{@const isOpen = expanded.has(node.key)}
						<div
							class="row {node.kind}"
							class:selected={selectedRowKeys.has(node.key)}
							class:primary={primaryRowKey === node.key}
							class:hovered={hoverRowKey === node.key}
							class:focused={focusKey === node.key}
							role="treeitem"
							aria-selected={selectedRowKeys.has(node.key)}
							aria-expanded={node.expandable ? isOpen : undefined}
							aria-level={node.depth + 1}
							style="top: {index * ROW_HEIGHT}px; padding-left: {4 + node.depth * 12}px"
							title={nodeTitle(node)}
							data-testid="hierarchy-row"
							data-path={node.path}
							data-kind={node.kind}
							tabindex="-1"
							onclick={(e) => selectNode(node, e)}
							onkeydown={(e) => {
								if (e.key === " ") {
									e.preventDefault();
									selectNode(node);
								}
							}}
							ondblclick={() => flyNode(node)}
						>
							{#if node.expandable}
								<button
									type="button"
									class="chevron"
									class:open={isOpen}
									aria-label={isOpen ? "Collapse" : "Expand"}
									tabindex="-1"
									onclick={(e) => {
										e.stopPropagation();
										toggle(node);
									}}
								>
									<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d={ICONS.chevronRight} stroke-linecap="square" /></svg>
								</button>
							{:else}
								<span class="chevron-space"></span>
							{/if}
							{#if node.kind === "more"}
								<span class="label more">{node.remaining} more</span>
							{:else}
								<span class="label" class:unnamed={node.kind !== "root" && node.kind !== "range" && node.name === undefined}>{node.label}</span>
								{#if node.kind !== "range" && node.kind !== "element" && node.kind !== "root"}
									<span class="cell">{node.cellName}</span>
								{:else}
									<span class="cell"></span>
								{/if}
								{#if node.kind === "array"}
									<span class="count" title="Array columns x rows">{node.cols}x{node.rows}</span>
								{:else if node.kind === "range"}
									<span class="count">{node.childCount}</span>
								{:else if node.childCount > 0}
									<span class="count" title="Child references">{node.childCount}</span>
								{/if}
								{#if node.kind !== "range"}
									<span class="lvl" title="Level {node.level}">{node.level}</span>
								{/if}
							{/if}
						</div>
					{/each}
				</div>
			</div>
		{:else}
			<p class="empty">The hierarchy tree needs the GDSII geometry store; it is not available for this file. Picking in the layout still works.</p>
		{/if}

		{#if primary}
			<section class="info" data-testid="hierarchy-info">
				<div class="info-path">
					<code title={primary.path} data-testid="hierarchy-info-path">{primary.path}</code>
					<button type="button" class="tool small" title="Copy path" onclick={copyPath} data-testid="hierarchy-copy">
						{#if copied}
							<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12l5 5 9-10" stroke-linecap="square" /></svg>
						{:else}
							<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M8 8h12v12H8zM4 4h12v4M4 4v12h4" stroke-linecap="square" /></svg>
						{/if}
					</button>
				</div>
				<dl>
					<dt>Cell</dt><dd title={primary.cellName}>{primary.cellName}</dd>
					<dt>Level</dt><dd>{primary.level}{primary.kind === "polygon" ? " (polygon)" : ""}</dd>
					{#if info?.instanceName !== undefined}
						<dt>Instance</dt><dd>{info.instanceName}</dd>
					{/if}
					{#if info?.array}
						<dt>Array</dt>
						<dd data-testid="hierarchy-info-array">
							{#if info.array.col !== undefined}[{info.array.col},{info.array.row}] of {/if}{info.array.cols} x {info.array.rows}
						</dd>
					{/if}
					{#if primary.kind === "polygon" && polygonInfo}
						<dt>Layer</dt>
						<dd data-testid="hierarchy-info-layer">{polygonInfo.layer}:{polygonInfo.datatype}</dd>
						<dt>Shape</dt>
						<dd>{polygonInfo.shape ?? "polygon"}, {polygonInfo.vertexCount} vertices</dd>
						<dt>Box µm</dt><dd>{boxText(primary.worldBBox)}</dd>
						<dt>Size µm</dt><dd>{sizeText(primary.worldBBox)}</dd>
					{:else if info}
						<dt>Box µm</dt><dd data-testid="hierarchy-info-bbox">{boxText(info.bbox)}</dd>
						<dt>Size µm</dt><dd>{sizeText(info.bbox)}</dd>
					{/if}
					{#if info?.placement}
						<dt>Placed</dt>
						<dd title="The instance's own transform in its parent: rotation in degrees, mirror about x before rotation, magnification">
							{transformText(info.placement.rotation, info.placement.mirror, info.placement.magnification)}
						</dd>
						<dt>World</dt>
						<dd title="Composed transform of this occurrence and its origin in µm">
							{transformText(info.placement.worldRotation, info.placement.worldMirror, Math.round(info.placement.worldMagnification * 1e6) / 1e6)} at ({um(info.placement.originX)}, {um(info.placement.originY)})
						</dd>
					{/if}
					{#if info}
						<dt>Content</dt><dd>{info.childCount} references, {info.localPolygons} polygons</dd>
					{/if}
				</dl>
			</section>
		{/if}
	{/if}
</div>

<style>
	.hierarchy-tab {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		font-size: 12px;
		color: #bbb;
	}

	.empty {
		padding: 8px 12px;
		color: #666;
	}

	.toolbar {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 6px 6px 4px;
	}

	.level {
		display: flex;
		align-items: center;
		gap: 6px;
		flex: 1;
		min-width: 0;
		color: #888;
	}

	.level select {
		flex: 1;
		min-width: 0;
		height: 22px;
		background: #111;
		color: #ddd;
		border: 1px solid #333;
		border-radius: 0;
		font: inherit;
	}

	.level select:focus {
		outline: none;
		border-color: #4a9eff;
	}

	.tool {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 22px;
		border: 1px solid #333;
		background: #111;
		color: #aaa;
		cursor: pointer;
		flex-shrink: 0;
	}

	.tool.small {
		width: 18px;
		height: 18px;
	}

	.tool svg {
		width: 13px;
		height: 13px;
	}

	.tool:hover:not(:disabled) {
		color: #fff;
		border-color: #555;
	}

	.tool.on {
		color: #4a9eff;
		border-color: #4a9eff;
		background: rgba(74, 158, 255, 0.12);
	}

	.tool:disabled {
		opacity: 0.4;
		cursor: default;
	}

	.mode-tag {
		padding: 0 4px;
		font-size: 10px;
		line-height: 16px;
		color: #9cc8ff;
		background: rgba(74, 158, 255, 0.12);
		border: 1px solid rgba(74, 158, 255, 0.4);
		cursor: help;
	}

	.breadcrumb {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px;
		min-height: 24px;
		padding: 2px 6px 4px;
		border-bottom: 1px solid #333;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 11px;
	}

	.crumb {
		padding: 0 3px;
		color: #9cc8ff;
		cursor: pointer;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.crumb:hover {
		background: rgba(74, 158, 255, 0.15);
		color: #fff;
	}

	.crumb.current {
		color: #fff;
	}

	.sep {
		color: #555;
	}

	.multi {
		margin-left: 4px;
		color: #888;
	}

	.hint {
		color: #666;
		font-family: inherit;
	}

	.search {
		display: flex;
		align-items: center;
		gap: 6px;
		margin: 6px;
		padding: 0 6px;
		border: 1px solid #333;
		background: #111;
	}

	.search:focus-within {
		border-color: #4a9eff;
	}

	.search svg {
		width: 12px;
		height: 12px;
		color: #666;
		flex-shrink: 0;
	}

	.search input {
		flex: 1;
		min-width: 0;
		height: 24px;
		border: none;
		outline: none;
		background: transparent;
		font-size: 12px;
		color: #ddd;
	}

	.results {
		max-height: 30%;
		overflow-y: auto;
		border-bottom: 1px solid #333;
		flex-shrink: 0;
	}

	.result {
		display: flex;
		gap: 6px;
		width: 100%;
		height: 22px;
		align-items: center;
		padding: 0 8px;
		text-align: left;
		cursor: pointer;
		white-space: nowrap;
	}

	.result:hover {
		background: rgba(255, 255, 255, 0.06);
	}

	.r-path {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		direction: rtl;
		text-align: left;
		color: #ddd;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 11px;
	}

	.r-cell {
		max-width: 40%;
		overflow: hidden;
		text-overflow: ellipsis;
		color: #666;
		font-size: 11px;
	}

	.status {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 6px;
		padding: 2px 8px 4px;
		color: #666;
		font-size: 11px;
	}

	.more-btn {
		padding: 0 6px;
		border: 1px solid #444;
		color: #bbb;
		cursor: pointer;
	}

	.more-btn:hover {
		color: #fff;
		border-color: #4a9eff;
	}

	.tree {
		position: relative;
		flex: 1;
		min-height: 80px;
		overflow-y: auto;
		overscroll-behavior: contain;
		outline: none;
	}

	.tree:focus-visible {
		box-shadow: inset 0 0 0 1px #4a9eff;
	}

	.spacer {
		position: relative;
	}

	.row {
		position: absolute;
		left: 0;
		right: 0;
		height: 22px;
		display: flex;
		align-items: center;
		gap: 4px;
		padding-right: 6px;
		cursor: pointer;
		white-space: nowrap;
		color: #bbb;
	}

	.row:hover {
		background: rgba(255, 255, 255, 0.06);
		color: #fff;
	}

	.row.hovered {
		background: rgba(255, 255, 255, 0.05);
	}

	.row.selected {
		background: rgba(74, 158, 255, 0.16);
		color: #fff;
	}

	.row.primary {
		background: rgba(74, 158, 255, 0.28);
	}

	.row.focused {
		box-shadow: inset 0 0 0 1px rgba(74, 158, 255, 0.6);
	}

	.chevron,
	.chevron-space {
		width: 14px;
		height: 14px;
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		color: #777;
	}

	.chevron svg {
		width: 10px;
		height: 10px;
	}

	.chevron.open svg {
		transform: rotate(90deg);
	}

	.label {
		flex-shrink: 1;
		min-width: 20px;
		max-width: 55%;
		overflow: hidden;
		text-overflow: ellipsis;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: 11px;
	}

	.label.unnamed {
		color: #888;
	}

	.label.more {
		color: #4a9eff;
		max-width: none;
	}

	.row.range .label {
		color: #888;
	}

	.cell {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		color: #666;
		font-size: 11px;
	}

	.count {
		flex-shrink: 0;
		color: #777;
		font-size: 10px;
	}

	.lvl {
		flex-shrink: 0;
		min-width: 14px;
		padding: 0 2px;
		font-size: 9px;
		line-height: 13px;
		text-align: center;
		color: #888;
		border: 1px solid #3a3a3a;
	}

	.info {
		flex-shrink: 0;
		max-height: 45%;
		overflow-y: auto;
		border-top: 1px solid #333;
		padding: 6px 8px 8px;
		font-size: 11px;
	}

	.info-path {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-bottom: 4px;
	}

	.info-path code {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
		color: #fff;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	}

	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 2px 8px;
	}

	dt {
		color: #666;
	}

	dd {
		color: #ccc;
		overflow-wrap: anywhere;
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	}
</style>
