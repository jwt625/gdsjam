<script module lang="ts">
export interface LvsToggles {
	outlines: boolean;
	links: boolean;
	spotlight: boolean;
	fly: boolean;
}
</script>

<script lang="ts">
/** LVS toolbar: hover mode, display toggles, fit, match summary. */
import type { LvsMode } from "../../lib/lvs/selection";

interface Props {
	mode: LvsMode;
	toggles: LvsToggles;
	designName: string;
	matched: number;
	total: number;
	onMode: (m: LvsMode) => void;
	onToggle: (k: keyof LvsToggles) => void;
	onFit: () => void;
	/** Probe capability badge ("exact highlight", "box highlight"), or null without a layout probe. */
	capabilityLabel?: string | null;
	capabilityTip?: string;
	onExit?: (() => void) | null;
	/** Narrow pane: no design title or group labels (the side-panel tab names the design). */
	compact?: boolean;
}

const {
	mode,
	toggles,
	designName,
	matched,
	total,
	onMode,
	onToggle,
	onFit,
	capabilityLabel = null,
	capabilityTip = "",
	onExit = null,
	compact = false,
}: Props = $props();

const MODES: [LvsMode, string, string][] = [
	["component", "Component", "Hover and click select one component (key 1)"],
	["category", "Category", "Hover and click select every component of the same category (key 2)"],
	["subsystem", "Subsystem", "Hover and click select the whole subsystem (key 3)"],
];
const TOGGLES: [keyof LvsToggles, string, string][] = [
	["outlines", "Outlines", "Faint outlines of every matched layout occurrence (O)"],
	["links", "Links", "Connector lines between schematic and layout"],
	["spotlight", "Spotlight", "Dim everything outside the selection"],
	["fly", "Fly", "Zoom the layout and schematic to a selection on click"],
];
</script>

<div class="lvs-toolbar" data-testid="lvs-toolbar">
	{#if !compact}<span class="title" title={designName}>{designName}</span>{/if}
	{#if !compact}<span class="lbl">Mode</span>{/if}
	<span class="grp">
		{#each MODES as [m, label, tip]}
			<button class:on={mode === m} title={tip} onclick={() => onMode(m)}>{label}</button>
		{/each}
	</span>
	{#if !compact}<span class="lbl">Show</span>{/if}
	<span class="grp">
		{#each TOGGLES as [k, label, tip]}
			<button class:on={toggles[k]} title={tip} onclick={() => onToggle(k)}>{label}</button>
		{/each}
	</span>
	<span class="grp"><button title="Fit schematic and layout (F)" onclick={onFit}>Fit</button></span>
	{#if capabilityLabel}
		<span class="cap" class:box={capabilityLabel !== "exact highlight"} title={capabilityTip} data-testid="lvs-capability">{capabilityLabel}</span>
	{/if}
	<span class="sum" title="Schematic components with at least one claimed layout instance path">
		{matched}/{total} matched
	</span>
	{#if onExit}
		<span class="grp"><button class="exit" title="Close the LVS view and return to the layout" onclick={onExit} data-testid="lvs-exit">Exit</button></span>
	{/if}
</div>

<style>
	.lvs-toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
		padding: 3px 6px;
		background: var(--lvs-panel, #15181d);
		border-bottom: 1px solid var(--lvs-line, #2a2f38);
		font-size: 12px;
	}
	.title {
		font-weight: 600;
		max-width: 240px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.lbl {
		color: var(--lvs-muted, #8a929e);
	}
	.grp {
		display: flex;
		border: 1px solid var(--lvs-line, #2a2f38);
	}
	button {
		background: var(--lvs-panel2, #1b1f26);
		color: var(--lvs-text, #d7dbe0);
		border: 0;
		border-right: 1px solid var(--lvs-line, #2a2f38);
		border-radius: 0;
		padding: 3px 7px;
		font: inherit;
		cursor: pointer;
		white-space: nowrap;
	}
	.grp button:last-child {
		border-right: 0;
	}
	button:hover {
		background: #252a33;
	}
	button.on {
		background: #24384a;
		color: #fff;
	}
	.cap {
		border: 1px solid #35546e;
		color: #9fd3f0;
		padding: 1px 5px;
		font-size: 11px;
		white-space: nowrap;
	}
	.cap.box {
		border-color: #6e5a35;
		color: #f0cf9f;
	}
	.exit {
		color: #fff;
	}
	.sum {
		margin-left: auto;
		color: var(--lvs-muted, #8a929e);
		font-variant-numeric: tabular-nums;
	}
</style>
