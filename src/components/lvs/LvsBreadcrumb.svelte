<script lang="ts">
/** Breadcrumb from the die to the selected schematic level: die > subsystem > component > part. */
import type { LvsCrumb, LvsSel } from "../../lib/lvs/selection";

interface Props {
	crumbs: LvsCrumb[];
	onSelect: (sel: LvsSel) => void;
}

const { crumbs, onSelect }: Props = $props();
</script>

<nav class="crumbs" aria-label="Schematic level" data-testid="lvs-breadcrumb">
	{#each crumbs as c, i}
		{#if i > 0}<span class="sep">&gt;</span>{/if}
		<button class:last={i === crumbs.length - 1} title="{c.kind}: {c.label}" onclick={() => onSelect(c.sel)}>{c.label}</button>
	{/each}
</nav>

<style>
	.crumbs {
		display: flex;
		align-items: center;
		gap: 2px;
		padding: 3px 6px;
		min-height: 22px;
		border-bottom: 1px solid var(--lvs-line, #2a2f38);
		background: var(--lvs-panel, #15181d);
		overflow: hidden;
		white-space: nowrap;
		font-size: 12px;
	}
	button {
		background: none;
		border: 0;
		border-radius: 0;
		color: var(--lvs-muted, #8a929e);
		padding: 0 3px;
		font: inherit;
		cursor: pointer;
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
	}
	button:hover {
		color: #fff;
		background: #222833;
	}
	button.last {
		color: var(--lvs-text, #d7dbe0);
		font-weight: 600;
	}
	.sep {
		color: #4a515c;
		flex: none;
	}
</style>
