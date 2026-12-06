<script lang="ts">
/**
 * Side-panel "LVS" tab (DevLog-008-19): the LVS view itself while the tab is shown and the
 * manifest is ready for the selected top cell; otherwise one line of status with "Apply manifest
 * file". Leaving the tab (another tab, collapsing the panel) unmounts the view.
 */
import {
	clampSidePanelWidth,
	type SidePanelTabProps,
	sidePanel,
} from "../sidepanel/sidePanelRegistry";
import LvsDock from "./LvsDock.svelte";
import { applyLvsFile, lvsSession } from "./lvsIntegration";

let { active }: SidePanelTabProps = $props();

const session = lvsSession();
let picker = $state<HTMLInputElement>();

const showView = $derived(
	active && $session.status === "ready" && !!$session.index && $session.topCell?.state === "match",
);
const line = $derived.by(() => {
	const s = $session;
	if (s.status === "loading")
		return `Loading the LVS manifest from ${s.source?.label ?? "the link"}`;
	if (s.status === "error") return `LVS manifest not loaded: ${s.error?.split("\n")[0] ?? ""}`;
	if (s.topCell && s.topCell.state !== "match") return s.topCell.message;
	return "No LVS manifest for this layout";
});

function pickFile(): void {
	picker?.click();
}

async function onPick(ev: Event): Promise<void> {
	const input = ev.currentTarget as HTMLInputElement;
	const f = input.files?.[0];
	input.value = "";
	if (f) await applyLvsFile(f, f.name);
}
</script>

{#if showView && $session.index}
	<LvsDock index={$session.index} issues={$session.issues} source={$session.source} onApplyManifest={pickFile} />
{:else if active}
	<div class="lvs-empty" style:width="{clampSidePanelWidth($sidePanel.width)}px" data-testid="lvs-tab">
		<span class="line" class:err={$session.status === "error" || ($session.topCell && $session.topCell.state !== "match")} title={$session.error ?? line} data-testid="lvs-status">{line}</span>
		<button type="button" title="Apply a .lvs.json manifest to the open layout" onclick={pickFile} data-testid="lvs-pick-file">Apply manifest file</button>
	</div>
{/if}
<input bind:this={picker} type="file" accept=".json,.gz,application/json" onchange={onPick} hidden data-testid="lvs-file-input" />

<style>
	.lvs-empty {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 4px 8px;
		box-sizing: border-box;
		padding: 8px 10px;
		font-size: 12px;
		color: #aab2bd;
	}
	.line {
		overflow-wrap: anywhere;
	}
	.err {
		color: #ef9a9a;
	}
	button {
		background: none;
		border: 0;
		border-radius: 0;
		padding: 0;
		font: inherit;
		color: #4fc3f7;
		cursor: pointer;
	}
	button:hover {
		text-decoration: underline;
	}
</style>
