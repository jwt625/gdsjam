<script module lang="ts">
export interface LvsToggles {
	outlines: boolean;
	spotlight: boolean;
	fly: boolean;
}
</script>

<script lang="ts">
/**
 * LVS toolbar: hover mode, display toggles, fit; the match count chip and the "i" icon hold the
 * counts (with the layout highlight capability) and the manifest details as hover popovers;
 * optional apply-manifest icon. A badge shows only when the layout cannot be highlighted.
 */
import { scorecardForManifestUrl } from "../../lib/examples/scorecard";
import type { CorrespondenceReport } from "../../lib/lvs/report";
import type { LvsMode } from "../../lib/lvs/selection";
import type { LvsSource } from "../../lib/lvs/session";
import type { LvsManifest } from "../../lib/lvs/types";
import LvsHoverInfo from "./LvsHoverInfo.svelte";

interface Props {
	mode: LvsMode;
	toggles: LvsToggles;
	report: CorrespondenceReport;
	issueCount: number;
	manifest: LvsManifest;
	/** Where the manifest came from (app); null in the harness. */
	source?: LvsSource | null;
	onMode: (m: LvsMode) => void;
	onToggle: (k: keyof LvsToggles) => void;
	onFit: () => void;
	/** Probe capability ("exact highlight", "no layout link"), or null without a layout probe. */
	capabilityLabel?: string | null;
	capabilityTip?: string;
	/** Shows the "apply manifest file" button. */
	onApplyManifest?: (() => void) | null;
	/** Narrow pane: no design title or group labels (the info popover names the design). */
	compact?: boolean;
}

const {
	mode,
	toggles,
	report,
	issueCount,
	manifest,
	source = null,
	onMode,
	onToggle,
	onFit,
	capabilityLabel = null,
	capabilityTip = "",
	onApplyManifest = null,
	compact = false,
}: Props = $props();

const SOURCE_KIND = { example: "Example", url: "URL", file: "File" } as const;
/** Exact highlight is the normal case: listed in the counts popover, not shown as a badge. */
const exact = $derived(capabilityLabel === "exact highlight");
const designName = $derived(manifest.design.name);
const credits = $derived.by(() => {
	const out: string[] = [];
	const c = manifest.provenance.credit;
	if (c) out.push(c);
	const a = source?.attribution;
	if (a && a !== c) out.push(a);
	return out;
});
/** Reconstruction confidence scorecard of the example this manifest belongs to (matched by file name). */
const scorecard = $derived(scorecardForManifestUrl(source?.url));
/** Upload-to-tray icon (24x24 stroke). */
const APPLY_ICON = "M12 15V4M7 9l5-5 5 5M4 15v5h16v-5";

const MODES: [LvsMode, string, string][] = [
	["component", "Component", "Hover and click select one component (key 1)"],
	["category", "Category", "Hover and click select every component of the same category (key 2)"],
	["subsystem", "Subsystem", "Hover and click select the whole subsystem (key 3)"],
];
const TOGGLES: [keyof LvsToggles, string, string][] = [
	["outlines", "Outlines", "Faint outlines of every matched layout occurrence (O)"],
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
	{#if capabilityLabel && !exact}
		<span class="cap" title={capabilityTip} data-testid="lvs-capability-warning">{capabilityLabel}</span>
	{/if}
	<span class="end">
		<LvsHoverInfo label="Correspondence counts" testid="lvs-counts">
			{#snippet trigger()}<span data-testid="lvs-matched">{report.matched.length}/{report.totalComponents}</span>{/snippet}
			<table class="kv">
				<tbody>
					<tr><td>Matched</td><td class="n">{report.matched.length} / {report.totalComponents}</td></tr>
					<tr><td>Schematic only</td><td class="n">{report.schematicOnly.length}</td></tr>
					<tr><td>Layout only</td><td class="n">{report.layoutOnly.length}</td></tr>
					<tr><td>Connections, both ends matched</td><td class="n">{report.connections.bothMatched} / {report.connections.total}</td></tr>
					<tr><td>Warnings</td><td class="n">{issueCount}</td></tr>
					<tr><td>Top cell</td><td class="n mono">{manifest.design.topCell}</td></tr>
					{#if capabilityLabel}
						<tr title={capabilityTip}><td>Layout link</td><td class="n" data-testid="lvs-capability">{capabilityLabel}</td></tr>
					{/if}
				</tbody>
			</table>
		</LvsHoverInfo>
		<LvsHoverInfo label="Manifest source and credits" testid="lvs-about" triggerClass="icon">
			{#snippet trigger()}
				<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
					<circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.3" />
					<rect x="7.25" y="3.6" width="1.5" height="1.5" fill="currentColor" />
					<rect x="7.25" y="6.4" width="1.5" height="6" fill="currentColor" />
				</svg>
			{/snippet}
			<div class="about">
				<div class="name">{designName}</div>
				{#if source}
					<div><span class="k">{SOURCE_KIND[source.kind]}</span>
						{#if source.url}<a href={source.url} target="_blank" rel="noopener noreferrer">{source.label}</a>{:else}{source.label}{/if}
					</div>
				{/if}
				{#if manifest.design.gdsFile}<div><span class="k">Layout file</span> {manifest.design.gdsFile}</div>{/if}
				{#if manifest.provenance.generatedAt}<div><span class="k">Generated</span> {manifest.provenance.generatedAt}</div>{/if}
				{#if manifest.provenance.source}<div class="muted">{manifest.provenance.source}</div>{/if}
				{#each credits as c}<div>{c}</div>{/each}
				{#if scorecard}
					<div class="sc" data-testid="lvs-scorecard">
						<div class="sc-head">
							<span>Confidence <b>{scorecard.overall.toFixed(1)}</b> / 5</span>
							<span class="k">scored {scorecard.date}, <a href={scorecard.rubric_url} target="_blank" rel="noopener noreferrer">rubric</a></span>
						</div>
						{#each scorecard.items as it (it.key)}
							<div class="sc-row"><span>{it.label}</span><span class="sc-n">{it.score}/5</span></div>
							<div class="sc-note">{it.note}</div>
						{/each}
					</div>
				{/if}
				<div class="muted">Correspondence check: schematic components vs layout instance paths. No devices or nets are extracted from polygons.</div>
			</div>
		</LvsHoverInfo>
		{#if onApplyManifest}
			<button class="icon-btn" title="Apply a .lvs.json manifest file to this layout" aria-label="Apply manifest file" onclick={onApplyManifest} data-testid="lvs-apply-manifest">
				<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d={APPLY_ICON} stroke-linecap="square" stroke-linejoin="miter" /></svg>
			</button>
		{/if}
	</span>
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
		border: 1px solid #6e5a35;
		color: #f0cf9f;
		padding: 1px 5px;
		font-size: 11px;
		white-space: nowrap;
	}
	.end {
		margin-left: auto;
		display: inline-flex;
		align-items: center;
		gap: 2px;
	}
	.icon-btn {
		display: inline-flex;
		align-items: center;
		background: none;
		border: 0;
		padding: 2px 3px;
		color: var(--lvs-muted, #8a929e);
	}
	.icon-btn:hover {
		background: none;
		color: var(--lvs-text, #d7dbe0);
	}
	.kv {
		border-collapse: collapse;
		min-width: 220px;
	}
	.kv td {
		padding: 1px 0;
		border-bottom: 1px solid #23272e;
	}
	.kv td.n {
		padding-left: 12px;
		text-align: right;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.mono {
		font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
	}
	.about {
		display: flex;
		flex-direction: column;
		gap: 3px;
		max-width: 24rem;
		overflow-wrap: anywhere;
	}
	.about .name {
		font-weight: 600;
		color: #ddd;
	}
	.about .k,
	.about .muted {
		color: #8a929e;
	}
	.about a {
		color: #4fc3f7;
		text-decoration: none;
	}
	.about a:hover {
		text-decoration: underline;
	}
	.sc {
		margin-top: 3px;
		padding-top: 4px;
		border-top: 1px solid #23272e;
	}
	.sc-head {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 2px;
	}
	.sc-head b {
		color: #ddd;
	}
	.sc-row {
		display: flex;
		justify-content: space-between;
		margin-top: 3px;
	}
	.sc-n {
		font-variant-numeric: tabular-nums;
	}
	.sc-note {
		color: #8a929e;
		font-size: 11px;
	}
</style>
