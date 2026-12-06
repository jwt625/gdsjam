<script lang="ts">
/**
 * Hierarchy tree: die > subsystem > category > component > part.
 * Search filter, match-status markers, matched/total counts, expansion tiers,
 * keyboard navigation and fixed-row-height virtualization.
 */
import { untrack } from "svelte";
import type { LvsIndex } from "../../lib/lvs/lvsIndex";
import { type LvsSel, sameSel } from "../../lib/lvs/selection";
import {
	ancestorKeys,
	buildTree,
	flattenTree,
	keyForSel,
	keysForTier,
	searchKeys,
	type TreeNode,
	treeByKey,
} from "../../lib/lvs/tree";
import type { LvsMatchType } from "../../lib/lvs/types";

interface Props {
	index: LvsIndex;
	active: LvsSel | null;
	pin: LvsSel | null;
	onHover: (sel: LvsSel | null) => void;
	onSelect: (sel: LvsSel | null) => void;
}

const { index, active, pin, onHover, onSelect }: Props = $props();

const ROW_H = 20;
const OVERSCAN = 8;

const roots = $derived(buildTree(index));
const byKey = $derived(treeByKey(roots));
let open = $state(new Set<string>());
let tier = $state(1);
let query = $state("");
let scrollTop = $state(0);
let viewH = $state(400);
let focusKey = $state<string | null>(null);
let list: HTMLDivElement;

$effect(() => {
	// reset expansion when the tree changes
	open = keysForTier(roots, 1);
	tier = 1;
});

const filter = $derived(searchKeys(roots, query));
const rows = $derived(flattenTree(roots, open, filter));
const start = $derived(Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN));
const end = $derived(Math.min(rows.length, Math.ceil((scrollTop + viewH) / ROW_H) + OVERSCAN));
const visible = $derived(rows.slice(start, end));
const activeKey = $derived(keyForSel(active));
const pinKey = $derived(keyForSel(pin));

const MATCH_TIP: Record<LvsMatchType, string> = {
	exact: "Matched: instance name equals the component name",
	alias: "Matched through the alias table",
	geometry: "Matched by geometry (no named instance)",
	none: "Schematic only: no layout occurrence",
};

function setTier(t: number): void {
	tier = t;
	open = keysForTier(roots, t);
}

function toggle(n: TreeNode): void {
	if (!n.children.length || filter) return;
	const next = new Set(open);
	if (next.has(n.key)) next.delete(n.key);
	else next.add(n.key);
	open = next;
	tier = -1;
}

function scrollToKey(key: string): void {
	const i = rows.findIndex((r) => r.node.key === key);
	if (i < 0 || !list) return;
	const top = i * ROW_H;
	if (top < list.scrollTop) list.scrollTop = top;
	else if (top + ROW_H > list.scrollTop + list.clientHeight)
		list.scrollTop = top + ROW_H - list.clientHeight;
}

// Reveal a pinned selection made elsewhere (schematic, layout, breadcrumb).
$effect(() => {
	const key = pinKey;
	if (!key || !byKey.has(key)) return;
	const anc = ancestorKeys(byKey, key);
	untrack(() => {
		const missing = anc.filter((k) => !open.has(k));
		if (missing.length) {
			const next = new Set(open);
			for (const k of missing) next.add(k);
			open = next;
			tier = -1;
		}
		focusKey = key;
	});
	queueMicrotask(() => scrollToKey(key));
});

function rowClick(n: TreeNode): void {
	focusKey = n.key;
	if (n.sel) onSelect(sameSel(n.sel, pin) ? null : n.sel);
	else toggle(n);
}

function onKey(ev: KeyboardEvent): void {
	if (!rows.length) return;
	let i = rows.findIndex((r) => r.node.key === focusKey);
	const cur = rows[i];
	const go = (j: number) => {
		const r = rows[Math.max(0, Math.min(rows.length - 1, j))];
		if (!r) return;
		focusKey = r.node.key;
		onHover(r.node.sel);
		scrollToKey(r.node.key);
	};
	switch (ev.key) {
		case "ArrowDown":
			go(i < 0 ? 0 : i + 1);
			break;
		case "ArrowUp":
			go(i < 0 ? 0 : i - 1);
			break;
		case "Home":
			go(0);
			break;
		case "End":
			go(rows.length - 1);
			break;
		case "ArrowRight":
			if (!cur) return go(0);
			if (cur.node.children.length && !cur.open) toggle(cur.node);
			else if (cur.open) go(i + 1);
			break;
		case "ArrowLeft":
			if (!cur) return go(0);
			if (cur.open && !filter) toggle(cur.node);
			else if (cur.node.parentKey) {
				i = rows.findIndex((r) => r.node.key === cur.node.parentKey);
				go(i);
			}
			break;
		case "Enter":
		case " ":
			if (cur) rowClick(cur.node);
			break;
		case "Escape":
			if (query) query = "";
			else onSelect(null);
			break;
		default:
			return;
	}
	ev.preventDefault();
	ev.stopPropagation();
}

function rowTitle(n: TreeNode): string {
	if (n.match) {
		const c = index.compById.get(n.key.slice(2));
		const note = c?.layout.note ? `\n${c.layout.note}` : "";
		const paths = c?.layout.paths.length ? `\n${c.layout.paths.join("\n")}` : "";
		return `${n.label}\n${MATCH_TIP[n.match]}${paths}${note}`;
	}
	return `${n.label}: ${n.matched} of ${n.total} components matched to layout`;
}
</script>

<div class="lvs-tree" data-testid="lvs-tree">
	<div class="bar">
		<input
			class="search"
			type="search"
			placeholder="Filter name, id or path"
			bind:value={query}
			onkeydown={(e) => {
				if (e.key === "ArrowDown") {
					list?.focus();
					onKey(e);
				}
			}}
			aria-label="Filter hierarchy"
		/>
		<span class="tiers" title="Expand to tier">
			{#each [[0, "0", "Collapse all"], [1, "1", "Show subsystems"], [2, "2", "Show categories"], [3, "3", "Show components"], [9, "All", "Show every part"]] as [t, label, tip]}
				<button class:on={tier === t} title={tip as string} onclick={() => setTier(t as number)}>{label}</button>
			{/each}
		</span>
	</div>
	<div
		class="rows"
		bind:this={list}
		bind:clientHeight={viewH}
		onscroll={() => (scrollTop = list.scrollTop)}
		onkeydown={onKey}
		onmouseleave={() => onHover(null)}
		onblur={() => onHover(null)}
		tabindex="0"
		role="tree"
		aria-label="Component hierarchy"
		aria-activedescendant={focusKey ? `lvs-row-${focusKey}` : undefined}
	>
		<div class="spacer" style:height="{rows.length * ROW_H}px">
			{#each visible as row, j (row.node.key)}
				{@const n = row.node}
				<div
					id="lvs-row-{n.key}"
					class="row k-{n.kind}"
					class:act={n.key === activeKey}
					class:pin={n.key === pinKey}
					class:focus={n.key === focusKey}
					style:top="{(start + j) * ROW_H}px"
					style:padding-left="{4 + n.depth * 12}px"
					role="treeitem"
					aria-selected={n.key === pinKey}
					aria-expanded={n.children.length ? row.open : undefined}
					aria-level={n.depth + 1}
					tabindex="-1"
					title={rowTitle(n)}
					onmouseenter={() => onHover(n.sel)}
					onclick={() => rowClick(n)}
					onkeydown={() => {}}
				>
					<span
						class="caret"
						role="presentation"
						onclick={(e) => {
							e.stopPropagation();
							toggle(n);
						}}
					>{n.children.length ? (row.open ? "▾" : "▸") : ""}</span>
					<span class="sw" style:background={n.color}></span>
					<span class="nm">{n.label}</span>
					{#if n.match}
						<span class="mk m-{n.matchedNode ? n.match : 'none'}" aria-label={MATCH_TIP[n.matchedNode ? n.match : "none"]}></span>
					{:else}
						<span class="ct" class:full={n.matched === n.total}>{n.matched}/{n.total}</span>
					{/if}
				</div>
			{/each}
		</div>
		{#if rows.length === 0}
			<div class="none">No match</div>
		{/if}
	</div>
</div>

<style>
	.lvs-tree {
		display: flex;
		flex-direction: column;
		min-height: 0;
		height: 100%;
		font-size: 12px;
	}
	.bar {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		padding: 4px;
		border-bottom: 1px solid var(--lvs-line, #2a2f38);
		align-items: center;
	}
	.search {
		/* wraps above the tier buttons when the column is too narrow for both */
		flex: 1 1 90px;
		min-width: 0;
		background: #0e1013;
		color: var(--lvs-text, #d7dbe0);
		border: 1px solid var(--lvs-line, #2a2f38);
		border-radius: 0;
		padding: 2px 5px;
		font: inherit;
		font-size: 11px;
	}
	.search:focus {
		outline: 1px solid #4fc3f7;
	}
	.tiers {
		display: flex;
		border: 1px solid var(--lvs-line, #2a2f38);
	}
	.tiers button {
		background: var(--lvs-panel2, #1b1f26);
		color: var(--lvs-muted, #8a929e);
		border: 0;
		border-right: 1px solid var(--lvs-line, #2a2f38);
		border-radius: 0;
		padding: 1px 5px;
		font: inherit;
		font-size: 11px;
		cursor: pointer;
	}
	.tiers button:last-child {
		border-right: 0;
	}
	.tiers button.on {
		background: #24384a;
		color: #fff;
	}
	.rows {
		position: relative;
		flex: 1;
		overflow-y: auto;
		overflow-x: hidden;
		min-height: 0;
		outline: none;
	}
	.rows:focus-visible {
		box-shadow: inset 0 0 0 1px #4fc3f7;
	}
	.spacer {
		position: relative;
	}
	.row {
		position: absolute;
		left: 0;
		right: 0;
		height: 20px;
		display: flex;
		align-items: center;
		gap: 5px;
		padding-right: 6px;
		cursor: pointer;
		color: #c9ced6;
		white-space: nowrap;
	}
	.row.k-die,
	.row.k-subsystem,
	.row.k-group {
		font-weight: 600;
		color: var(--lvs-text, #d7dbe0);
	}
	.row:hover,
	.row.act {
		background: #222833;
	}
	.row.pin {
		background: #24384a;
	}
	.rows:focus-visible .row.focus {
		box-shadow: inset 0 0 0 1px #4fc3f7;
	}
	.caret {
		width: 10px;
		flex: none;
		color: var(--lvs-muted, #8a929e);
		text-align: center;
	}
	.sw {
		width: 9px;
		height: 9px;
		flex: none;
	}
	.nm {
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
		flex: 1;
	}
	.ct {
		color: var(--lvs-muted, #8a929e);
		font-size: 10px;
		font-variant-numeric: tabular-nums;
		font-weight: 400;
	}
	.ct.full {
		color: #6f8f5a;
	}
	.mk {
		width: 8px;
		height: 8px;
		flex: none;
	}
	.m-exact {
		background: #9ccc65;
	}
	.m-alias {
		background: #4fc3f7;
	}
	.m-geometry {
		background: #ffb74d;
	}
	.m-none {
		border: 1px solid #ef5350;
	}
	.none {
		padding: 8px;
		color: var(--lvs-muted, #8a929e);
	}
</style>
