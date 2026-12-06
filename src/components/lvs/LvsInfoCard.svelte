<script lang="ts">
/** Info card for the active selection, or for a layout-only occurrence under the cursor. */
import type { LvsIndex, PathResolution } from "../../lib/lvs/lvsIndex";
import { type LvsSel, members, subsystemOf } from "../../lib/lvs/selection";
import type { LvsComponent, LvsMatchType } from "../../lib/lvs/types";

interface Props {
	index: LvsIndex;
	sel: LvsSel | null;
	/** Layout hover that resolved to a layout-only entry or nothing. */
	layoutHit?: { path: string; res: PathResolution | null } | null;
	onSelect: (sel: LvsSel) => void;
	onFlyTo: (paths: string[]) => void;
	/** Optional check against the loaded layout. */
	pathExists?: ((path: string) => boolean) | null;
}

const { index, sel, layoutHit = null, onSelect, onFlyTo, pathExists = null }: Props = $props();

const MATCH_LABEL: Record<LvsMatchType, string> = {
	exact: "exact name",
	alias: "alias",
	geometry: "geometry",
	none: "schematic only",
};
const MATCH_TIP: Record<LvsMatchType, string> = {
	exact: "Instance name in the layout equals the component name",
	alias: "Matched through the alias table",
	geometry: "Matched by geometry; no named instance",
	none: "No layout occurrence is claimed for this component",
};

/**
 * The design root (no selection, or the single top hierarchy node): title and hint only; the
 * source and credits are in the toolbar's "i" popover (DevLog-008-20).
 */
const isRoot = $derived(
	sel?.type === "hier" && index.hierRoots.length === 1 && index.hierRoots[0]?.id === sel.key,
);
const comp = $derived(sel?.type === "comp" ? (index.compById.get(sel.key) ?? null) : null);
const mem = $derived(sel && sel.type !== "comp" ? members(index, sel) : []);
const group = $derived.by(() => {
	if (!sel || sel.type === "comp") return null;
	if (sel.type === "hier") {
		const h = index.hierById.get(sel.key);
		return h
			? { name: h.name, color: index.hierColor(h.id), desc: h.desc ?? "", kind: h.kind }
			: null;
	}
	if (sel.type === "cat") {
		const c = index.category(sel.key);
		return { name: c.name, color: c.color, desc: c.desc ?? "", kind: "category" };
	}
	const [h, cat] = sel.key.split("|") as [string, string];
	const c = index.category(cat);
	const hn = index.hierById.get(h);
	return {
		name: `${hn ? hn.name : "No subsystem"} / ${c.name}`,
		color: c.color,
		desc: c.desc ?? "",
		kind: "category",
	};
});
const byCat = $derived.by(() => {
	const m = new Map<string, LvsComponent[]>();
	for (const c of mem) {
		const l = m.get(c.category);
		if (l) l.push(c);
		else m.set(c.category, [c]);
	}
	return [...m];
});
const matchedCount = $derived(mem.filter((c) => index.isMatched(c)).length);

function name(id: string): string {
	const c = index.compById.get(id);
	return c ? c.short || c.name : id;
}
</script>

<div class="info" data-testid="lvs-info">
	{#if comp}
		{@const sub = subsystemOf(index, comp.id)}
		{@const cat = index.category(comp.category)}
		{@const parent = comp.parent ? index.compById.get(comp.parent) : null}
		{@const parts = index.partsOf.get(comp.id) ?? []}
		{@const outs = index.connectionsOut.get(comp.id) ?? []}
		{@const ins = index.connectionsIn.get(comp.id) ?? []}
		{@const m = index.isMatched(comp) ? comp.layout.match : "none"}
		<h2>{comp.name}</h2>
		<div class="chips">
			<button class="chip" title="Select all of this category" onclick={() => onSelect({ type: "cat", key: comp.category })}>
				<span class="sw" style:background={cat.color}></span>{cat.name}
			</button>
			{#if sub}
				{@const hn = index.hierById.get(sub)}
				<button class="chip" title="Select this subsystem" onclick={() => onSelect({ type: "hier", key: sub })}>
					<span class="sw" style:background={index.hierColor(sub)}></span>{hn?.name ?? sub}
				</button>
			{/if}
			{#if comp.conf}
				<span class="chip ev-{comp.conf}" title={comp.conf === "L" ? "Identified from a label" : "Inferred"}>{comp.conf === "L" ? "labeled" : "inferred"}</span>
			{/if}
			<span class="chip m-{m}" title={MATCH_TIP[m]}>{MATCH_LABEL[m]}</span>
		</div>
		{#if parent}
			<p class="hint">Part of <button class="lnk" onclick={() => onSelect({ type: "comp", key: parent.id })}>{parent.name}</button></p>
		{/if}
		{#if comp.desc}<p>{comp.desc}</p>{/if}
		<dl>
			<dt>Layout</dt>
			<dd>
				{#if comp.layout.paths.length}
					{#each comp.layout.paths as p}
						{@const missing = pathExists ? !pathExists(p) : false}
						<button class="path" class:missing title={missing ? "Not found in the loaded layout" : "Fly to this occurrence"} onclick={() => onFlyTo([p])}>{p}</button>
					{/each}
				{:else}
					<span class="hint">none</span>
				{/if}
				{#if comp.layout.note}<div class="hint">{comp.layout.note}</div>{/if}
			</dd>
			{#if parts.length}
				<dt>Parts</dt>
				<dd class="links">
					{#each parts as p}<button class="lnk" onclick={() => onSelect({ type: "comp", key: p.id })}>{p.short || p.name}</button>{/each}
				</dd>
			{/if}
			{#if ins.length}
				<dt>In</dt>
				<dd class="links">
					{#each ins as cn}<button class="lnk" title={cn.note || cn.from} onclick={() => onSelect({ type: "comp", key: cn.from })}>{name(cn.from)}</button>{/each}
				</dd>
			{/if}
			{#if outs.length}
				<dt>Out</dt>
				<dd class="links">
					{#each outs as cn}<button class="lnk" title={cn.note || cn.to} onclick={() => onSelect({ type: "comp", key: cn.to })}>{name(cn.to)}</button>{/each}
				</dd>
			{/if}
			{#if comp.labels?.length}
				<dt>Labels</dt>
				<dd>{#each comp.labels as l}<code>{l}</code> {/each}</dd>
			{/if}
			<dt>Id</dt>
			<dd><code>{comp.id}</code></dd>
		</dl>
		{#if !index.itemsByComp.has(comp.id)}<p class="hint">Not drawn in the schematic.</p>{/if}
	{:else if group && !isRoot}
		<h2><span class="sw big" style:background={group.color}></span>{group.name}</h2>
		{#if group.desc}<p>{group.desc}</p>{/if}
		{#if sel?.type === "hier" && index.hierById.get(sel.key)?.layout}
			{@const lay = index.hierById.get(sel.key)?.layout}
			{#if lay}
				<dl>
					<dt>Block</dt>
					<dd>
						{#each lay.paths as p}
							{@const missing = pathExists ? !pathExists(p) : false}
							<button class="path" class:missing title={missing ? "Not found in the loaded layout" : "Fly to this block"} onclick={() => onFlyTo([p])}>{p}</button>
						{:else}
							<span class="hint">none</span>
						{/each}
						<span class="chip m-{lay.match}" title={MATCH_TIP[lay.match]}>{MATCH_LABEL[lay.match]}</span>
						{#if lay.note}<div class="hint">{lay.note}</div>{/if}
					</dd>
				</dl>
			{/if}
		{/if}
		<p class="hint">{mem.length} component{mem.length === 1 ? "" : "s"}, {matchedCount} matched to layout</p>
		{#each byCat as [cid, list]}
			{@const c = index.category(cid)}
			<div class="catrow">
				<button class="chip" onclick={() => onSelect({ type: "cat", key: cid })} title="Select all of this category">
					<span class="sw" style:background={c.color}></span>{c.name} {list.length}
				</button>
				<span class="names">
					{#each list.slice(0, 24) as x}<button class="lnk" onclick={() => onSelect({ type: "comp", key: x.id })}>{x.short || x.name}</button>{/each}{#if list.length > 24}<span class="hint"> +{list.length - 24}</span>{/if}
				</span>
			</div>
		{/each}
	{:else if layoutHit}
		<h2 class="mono">{layoutHit.path}</h2>
		{#if layoutHit.res?.layoutOnly}
			<p><span class="chip">layout only: {layoutHit.res.layoutOnly.kind}</span></p>
			{#if layoutHit.res.layoutOnly.note}<p>{layoutHit.res.layoutOnly.note}</p>{/if}
			<p class="hint">Declared in the manifest as layout-only ({layoutHit.res.matchedPath}).</p>
		{:else}
			<p class="hint">No schematic component claims this occurrence or any of its ancestors.</p>
		{/if}
	{:else}
		{@const d = index.manifest.design}
		<h2 class="one" title={d.name}>{d.name}</h2>
		<p class="hint">Hover or select a component in the tree, schematic or layout.</p>
	{/if}
</div>

<style>
	.info {
		padding: 8px 10px;
		overflow-y: auto;
		height: 100%;
		min-height: 0;
		font-size: 12px;
		line-height: 1.4;
	}
	h2 {
		margin: 0 0 6px;
		font-size: 13px;
		font-weight: 600;
		color: #fff;
		display: flex;
		align-items: center;
		gap: 6px;
	}
	h2.one {
		display: block;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	h2.mono {
		font-family: monospace;
		font-weight: 400;
		word-break: break-all;
	}
	p {
		margin: 4px 0;
	}
	.hint {
		color: var(--lvs-muted, #8a929e);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-bottom: 4px;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		padding: 1px 5px;
		border: 1px solid var(--lvs-line, #2a2f38);
		background: var(--lvs-panel2, #1b1f26);
		color: var(--lvs-text, #d7dbe0);
		border-radius: 0;
		font: inherit;
		font-size: 11px;
	}
	button.chip {
		cursor: pointer;
	}
	button.chip:hover {
		background: #252a33;
	}
	.sw {
		display: inline-block;
		width: 9px;
		height: 9px;
		flex: none;
	}
	.sw.big {
		width: 11px;
		height: 11px;
	}
	.ev-L {
		color: #9ccc65;
	}
	.ev-I {
		color: #ffb74d;
	}
	.m-exact {
		color: #9ccc65;
	}
	.m-alias {
		color: #4fc3f7;
	}
	.m-geometry {
		color: #ffb74d;
	}
	.m-none {
		color: #ef5350;
	}
	dl {
		display: grid;
		grid-template-columns: 44px 1fr;
		gap: 2px 6px;
		margin: 6px 0 0;
	}
	dt {
		color: var(--lvs-muted, #8a929e);
	}
	dd {
		margin: 0;
		min-width: 0;
	}
	.links {
		display: flex;
		flex-wrap: wrap;
		gap: 0 8px;
	}
	.lnk,
	.path {
		background: none;
		border: 0;
		border-radius: 0;
		padding: 0;
		color: #8fc6ea;
		cursor: pointer;
		font: inherit;
		text-align: left;
	}
	.lnk:hover,
	.path:hover {
		color: #fff;
		text-decoration: underline;
	}
	.path {
		display: block;
		font-family: monospace;
		font-size: 11px;
		word-break: break-all;
	}
	.path.missing {
		color: #ef5350;
	}
	code {
		color: #c5cae9;
		font-size: 11px;
	}
	.catrow {
		display: flex;
		gap: 6px;
		align-items: baseline;
		margin: 3px 0;
	}
	.catrow .chip {
		flex: none;
	}
	.names {
		display: flex;
		flex-wrap: wrap;
		gap: 0 6px;
		min-width: 0;
	}
</style>
