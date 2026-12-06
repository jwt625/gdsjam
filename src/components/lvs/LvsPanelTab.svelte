<script lang="ts">
/** Side-panel "LVS" tab: manifest status, source and credit, open/close the LVS view, file picker. */
import { buildReport } from "../../lib/lvs/report";
import { gdsStore } from "../../stores/gdsStore";
import type { SidePanelTabProps } from "../sidepanel";
import { applyLvsFile, lvsSession } from "./lvsIntegration";

let { active: _active }: SidePanelTabProps = $props();

const session = lvsSession();
let picker = $state<HTMLInputElement>();

const report = $derived($session.index ? buildReport($session.index) : null);
const hasLayout = $derived(!!$gdsStore.document);
const credit = $derived.by(() => {
	const out: string[] = [];
	const c = $session.manifest?.provenance.credit;
	if (c) out.push(c);
	const a = $session.source?.attribution;
	if (a && a !== c) out.push(a);
	return out;
});
const SOURCE_KIND = { example: "Example", url: "URL", file: "File" } as const;

async function onPick(ev: Event): Promise<void> {
	const input = ev.currentTarget as HTMLInputElement;
	const f = input.files?.[0];
	input.value = "";
	if (f) await applyLvsFile(f, f.name);
}

function toggleView(): void {
	if ($session.viewOpen) session.closeView();
	else session.openView();
}
</script>

<div class="lvs-tab" data-testid="lvs-tab">
	{#if !$session.index}
		<p class="what">An LVS manifest (.lvs.json) maps schematic components to layout instance paths for cross-probing.</p>
	{/if}

	{#if !hasLayout}
		<p class="muted">Open a layout first.</p>
	{:else if $session.status === "idle"}
		<p class="muted" data-testid="lvs-status">No manifest for {$session.layoutFile ?? "this layout"}.</p>
	{:else if $session.status === "loading"}
		<p class="muted" data-testid="lvs-status">Loading manifest from {$session.source?.label}</p>
	{:else if $session.status === "error"}
		<p class="err" data-testid="lvs-status" title={$session.error ?? ""}>Manifest not loaded: {$session.error?.split("\n")[0]}</p>
	{:else if $session.index && report}
		{@const m = $session.index.manifest}
		<div class="design" title={m.design.name}>{m.design.name}</div>
		<table class="kv" data-testid="lvs-status">
			<tbody>
				<tr title="Schematic components with at least one claimed layout instance path"><td>Matched</td><td class="n" data-testid="lvs-matched">{report.matched.length} / {report.totalComponents}</td></tr>
				<tr title="Components without a layout occurrence"><td>Schematic only</td><td class="n">{report.schematicOnly.length}</td></tr>
				<tr title="Layout occurrences declared as having no schematic component"><td>Layout only</td><td class="n">{report.layoutOnly.length}</td></tr>
				<tr title="Connections between components"><td>Connections, both ends matched</td><td class="n">{report.connections.bothMatched} / {report.connections.total}</td></tr>
				<tr title="Manifest warnings (validation and SVG sanitizing)"><td>Warnings</td><td class="n">{$session.issues.length}</td></tr>
				<tr><td>Top cell</td><td class="n mono" class:bad={$session.topCell?.state !== "match"} title={$session.topCell?.message || "Matches the selected top cell"}>{m.design.topCell}</td></tr>
			</tbody>
		</table>
		{#if $session.topCell && $session.topCell.state !== "match"}
			<p class="err" data-testid="lvs-topcell">{$session.topCell.message}</p>
		{/if}
		<button
			class="primary"
			data-testid="lvs-open-view"
			disabled={$session.topCell?.state !== "match"}
			title={$session.viewOpen ? "Return to the layout-only view" : "Hierarchy, schematic and layout side by side, cross-probed"}
			onclick={toggleView}
		>{$session.viewOpen ? "Close LVS view" : "Open LVS view"}</button>
		<div class="src">
			<div><span class="muted">Source</span> {$session.source ? SOURCE_KIND[$session.source.kind] : ""}:
				{#if $session.source?.url}
					<a href={$session.source.url} target="_blank" rel="noopener noreferrer" title={$session.source.url}>{$session.source.label}</a>
				{:else}
					<span>{$session.source?.label}</span>
				{/if}
			</div>
			{#if m.provenance.generatedAt}<div><span class="muted">Generated</span> {m.provenance.generatedAt}</div>{/if}
			{#each credit as c}<div class="credit" title={c}>{c}</div>{/each}
			<div class="muted note">Correspondence check: schematic components vs layout instance paths. No devices or nets are extracted from polygons.</div>
		</div>
	{/if}

	<div class="pick">
		<button disabled={!hasLayout} title={hasLayout ? "Apply a .lvs.json manifest to the open layout" : "Open a layout first"} onclick={() => picker?.click()} data-testid="lvs-pick-file">Apply manifest file</button>
		<input bind:this={picker} type="file" accept=".json,.gz,application/json" onchange={onPick} hidden />
	</div>
</div>

<style>
	.lvs-tab {
		display: flex;
		flex-direction: column;
		gap: 8px;
		height: 100%;
		box-sizing: border-box;
		overflow-y: auto;
		padding: 8px 10px;
		font-size: 12px;
		color: #d7dbe0;
	}
	p {
		margin: 0;
	}
	.what {
		color: #aab2bd;
		line-height: 1.4;
	}
	.muted {
		color: #8a929e;
	}
	.err {
		color: #ef9a9a;
		overflow-wrap: anywhere;
	}
	.design {
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.kv {
		width: 100%;
		border-collapse: collapse;
	}
	.kv td {
		padding: 2px 0;
		border-bottom: 1px solid #23272e;
	}
	.kv td.n {
		text-align: right;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.mono {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	}
	.bad {
		color: #ef9a9a;
	}
	button {
		background: #1b1f26;
		color: #d7dbe0;
		border: 1px solid #2a2f38;
		border-radius: 0;
		padding: 5px 8px;
		font: inherit;
		cursor: pointer;
		text-align: center;
	}
	button:hover:not(:disabled) {
		background: #252a33;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	button.primary {
		background: #24384a;
		border-color: #35546e;
		color: #fff;
	}
	button.primary:hover:not(:disabled) {
		background: #2c4760;
	}
	.src {
		display: flex;
		flex-direction: column;
		gap: 3px;
		overflow-wrap: anywhere;
	}
	.src a {
		color: #4fc3f7;
		text-decoration: none;
	}
	.src a:hover {
		text-decoration: underline;
	}
	.credit {
		color: #aab2bd;
		display: -webkit-box;
		-webkit-line-clamp: 4;
		line-clamp: 4;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.note {
		font-size: 11px;
		margin-top: 2px;
	}
	.pick {
		display: flex;
		flex-direction: column;
		border-top: 1px solid #23272e;
		padding-top: 8px;
	}
</style>
