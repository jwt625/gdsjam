<script lang="ts">
import { EXAMPLES } from "../../../lib/examples/examples";
import {
	canOpenFiles,
	exampleLoadingId,
	openExampleInViewer,
} from "../../../lib/examples/openInViewer";
import { SCORECARDS } from "../../../lib/examples/scorecards";
import type { Example } from "../../../lib/examples/types";
import ReviewedTag from "../../ui/ReviewedTag.svelte";
import ScoreRadar from "../../ui/ScoreRadar.svelte";
import { ICONS } from "../icons";
import type { SidePanelTabProps } from "../sidePanelRegistry";
import { buildExampleTree, flattenExampleTree, formatExampleSize } from "./exampleTree";

let { active }: SidePanelTabProps = $props();

let query = $state("");
let collapsedFolders = $state(new Set<string>());
let hovered = $state<{ example: Example; rowTop: number; left: number } | null>(null);
let cardHeight = $state(0);
let windowHeight = $state(typeof window !== "undefined" ? window.innerHeight : 800);
let failedPreviews = $state(new Set<string>());
// Align the card with the hovered row, but keep it inside the window.
const cardTop = $derived(
	hovered ? Math.max(8, Math.min(hovered.rowTop, windowHeight - cardHeight - 8)) : 0,
);
let hoverTimer: ReturnType<typeof setTimeout> | null = null;

const tree = $derived(buildExampleTree(EXAMPLES, query));
// While searching, every folder with a match is expanded.
const rows = $derived(flattenExampleTree(tree, query.trim() ? new Set() : collapsedFolders));

function toggleFolder(path: string) {
	const next = new Set(collapsedFolders);
	if (next.has(path)) next.delete(path);
	else next.add(path);
	collapsedFolders = next;
}

function iconFor(example: Example): string {
	if (example.category === "photonics") return ICONS.photonics;
	if (example.category === "digital" || example.category === "mixed") return ICONS.digital;
	return ICONS.demo;
}

function showHover(example: Example, event: MouseEvent | FocusEvent) {
	const row = event.currentTarget as HTMLElement;
	const rect = row.getBoundingClientRect();
	const panel = row.closest("[data-testid='side-panel']")?.getBoundingClientRect();
	if (hoverTimer) clearTimeout(hoverTimer);
	hoverTimer = setTimeout(() => {
		hovered = { example, rowTop: rect.top, left: (panel?.right ?? rect.right) + 6 };
	}, 250);
}

function hideHover() {
	if (hoverTimer) clearTimeout(hoverTimer);
	hoverTimer = null;
	hovered = null;
}

async function handleOpen(example: Example) {
	hideHover();
	if (!$canOpenFiles || $exampleLoadingId) return;
	await openExampleInViewer(example);
}

function sourceHost(url: string): string {
	try {
		return new URL(url).host;
	} catch {
		return url;
	}
}

$effect(() => {
	if (!active) hideHover();
});
</script>

<svelte:window bind:innerHeight={windowHeight} />

<div class="examples-tab" data-testid="side-panel-examples">
	<label class="search">
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
			<path d={ICONS.search} stroke-linecap="square" />
		</svg>
		<input
			type="search"
			placeholder="Filter examples"
			aria-label="Filter examples"
			bind:value={query}
			data-testid="side-panel-examples-search"
		/>
	</label>

	<div class="tree" role="tree" aria-label="Examples">
		{#each rows as row (row.node.kind === "folder" ? `d:${row.node.path}` : `e:${row.node.example.id}`)}
			{#if row.node.kind === "folder"}
				{@const folder = row.node}
				{@const isOpen = query.trim() !== "" || !collapsedFolders.has(folder.path)}
				<button
					type="button"
					class="row folder"
					role="treeitem"
					aria-expanded={isOpen}
					aria-selected="false"
					style="padding-left: {6 + row.depth * 12}px"
					title="{folder.path} ({folder.count})"
					onclick={() => toggleFolder(folder.path)}
				>
					<svg class="chevron" class:open={isOpen} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
						<path d={ICONS.chevronRight} stroke-linecap="square" />
					</svg>
					<span class="name">{folder.name}</span>
					<span class="meta">{folder.count}</span>
				</button>
			{:else}
				{@const example = row.node.example}
				{@const reviewed = SCORECARDS[example.id]?.reviewed}
				<button
					type="button"
					class="row example"
					class:loading={$exampleLoadingId === example.id}
					role="treeitem"
					aria-selected="false"
					style="padding-left: {6 + row.depth * 12 + 14}px"
					disabled={!$canOpenFiles || $exampleLoadingId !== null}
					title={$canOpenFiles ? "" : "Only the session host can open files"}
					data-testid="side-panel-example-{example.id}"
					onclick={() => handleOpen(example)}
					onmouseenter={(e) => showHover(example, e)}
					onmouseleave={hideHover}
					onfocus={(e) => showHover(example, e)}
					onblur={hideHover}
				>
					<svg class="type-icon {example.category}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
						<path d={iconFor(example)} stroke-linecap="square" />
					</svg>
					<span class="name">{example.name}</span>
					{#if example.isCompressed}
						<span class="badge" title="Gzip compressed">GZ</span>
					{/if}
					{#if reviewed}
						<ReviewedTag date={reviewed} />
					{/if}
					{#if example.lvsUrl}
						<span class="badge schematic" title="Schematic available">SCH</span>
					{/if}
					<span class="meta">{formatExampleSize(example.fileSizeMB)}</span>
				</button>
			{/if}
		{:else}
			<p class="empty">No examples match.</p>
		{/each}
	</div>
</div>

{#if hovered}
	{@const ex = hovered.example}
	{@const sc = SCORECARDS[ex.id]}
	<div
		class="hover-card"
		style="top: {cardTop}px; left: {hovered.left}px"
		bind:offsetHeight={cardHeight}
		role="tooltip"
		data-testid="side-panel-example-card"
	>
		{#if ex.previewOverviewUrl && !failedPreviews.has(ex.id)}
			<img
				src={ex.previewOverviewUrl}
				alt=""
				onerror={() => {
					failedPreviews = new Set(failedPreviews).add(ex.id);
				}}
			/>
		{/if}
		<div class="card-body">
			<div class="card-title">{ex.name}</div>
			<div class="card-desc">{ex.description}</div>
			{#if sc}<div class="card-radar"><ScoreRadar card={sc} size={250} /></div>{/if}
			<dl>
				<dt>Size</dt><dd>{formatExampleSize(ex.fileSizeMB)}{ex.isCompressed ? " (gzip)" : ""}</dd>
				<dt>Source</dt><dd>{sourceHost(ex.sourceUrl)}</dd>
				<dt>Credit</dt><dd>{ex.attribution}</dd>
				{#if ex.details}
					<dt>Details</dt><dd>{ex.details}</dd>
				{/if}
				<dt>License</dt><dd>{ex.license}</dd>
				{#if ex.lvsUrl}
					<dt>Schematic</dt><dd>available</dd>
				{/if}
			</dl>
		</div>
	</div>
{/if}

<style>
	.card-radar {
		margin: 4px 0 2px;
	}

	.examples-tab {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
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
		font-size: 12px;
		color: #ddd;
	}

	.tree {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding-bottom: 8px;
	}

	.row {
		display: flex;
		align-items: center;
		gap: 6px;
		width: 100%;
		height: 24px;
		padding-right: 8px;
		text-align: left;
		cursor: pointer;
		color: #bbb;
		white-space: nowrap;
	}

	.row:hover:not(:disabled) {
		background: rgba(255, 255, 255, 0.06);
		color: #fff;
	}

	.row:focus-visible {
		outline: 1px solid #4a9eff;
		outline-offset: -1px;
	}

	.row:disabled {
		cursor: not-allowed;
		opacity: 0.55;
	}

	.row.loading {
		opacity: 1;
		color: #4a9eff;
		background: rgba(74, 158, 255, 0.1);
	}

	.folder {
		color: #888;
		text-transform: lowercase;
	}

	.chevron {
		width: 10px;
		height: 10px;
		flex-shrink: 0;
		transition: transform 0.1s;
	}

	.chevron.open {
		transform: rotate(90deg);
	}

	.type-icon {
		width: 13px;
		height: 13px;
		flex-shrink: 0;
	}

	.type-icon.photonics {
		color: #4ade80;
	}

	.type-icon.digital,
	.type-icon.mixed {
		color: #60a5fa;
	}

	.type-icon.demo {
		color: #c084fc;
	}

	.name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.meta {
		color: #666;
		font-size: 11px;
		flex-shrink: 0;
	}

	.badge {
		flex-shrink: 0;
		padding: 0 3px;
		font-size: 9px;
		line-height: 13px;
		letter-spacing: 0.04em;
		color: #999;
		border: 1px solid #444;
	}

	.badge.schematic {
		color: #fbbf24;
		border-color: #6b5314;
	}

	.empty {
		padding: 8px 12px;
		color: #666;
	}

	.hover-card {
		position: fixed;
		z-index: 2100;
		width: 280px;
		background: rgba(0, 0, 0, 0.95);
		border: 1px solid #444;
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.5);
		pointer-events: none;
		font-size: 11px;
		color: #bbb;
	}

	.hover-card img {
		width: 100%;
		aspect-ratio: 3 / 2;
		object-fit: cover;
		background: #111;
		border-bottom: 1px solid #333;
	}

	.card-body {
		padding: 8px 10px 10px;
	}

	.card-title {
		color: #fff;
		font-size: 12px;
		margin-bottom: 2px;
	}

	.card-desc {
		color: #999;
		margin-bottom: 6px;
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
	}
</style>
