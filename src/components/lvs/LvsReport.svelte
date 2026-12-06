<script lang="ts">
/**
 * Correspondence report: schematic components vs layout instance paths.
 * Not extraction-based LVS; the header says so.
 */
import type { LvsIndex } from "../../lib/lvs/lvsIndex";
import type { CorrespondenceReport, CoverageRow } from "../../lib/lvs/report";
import type { LvsSel } from "../../lib/lvs/selection";
import type { LvsIssue, LvsMatchType } from "../../lib/lvs/types";

interface Props {
	index: LvsIndex;
	report: CorrespondenceReport;
	issues: LvsIssue[];
	onSelect: (sel: LvsSel) => void;
	onHover: (sel: LvsSel | null) => void;
	onFlyTo: (paths: string[]) => void;
}

const { index, report, issues, onSelect, onHover, onFlyTo }: Props = $props();

const MATCH: [LvsMatchType, string, string, string][] = [
	["exact", "Exact", "#9ccc65", "Instance name equals the component name"],
	["alias", "Alias", "#4fc3f7", "Matched through the alias table"],
	["geometry", "Geometry", "#ffb74d", "Matched by geometry; no named instance"],
	["none", "None", "#ef5350", "Schematic only: no layout occurrence claimed"],
];

const total = $derived(Math.max(report.totalComponents, 1));
const pct = (n: number, d: number) => (d ? `${Math.round((100 * n) / d)}%` : "-");
let open = $state<Record<string, boolean>>({
	so: true,
	lo: false,
	miss: true,
	shared: false,
	issues: false,
	cat: false,
});

function bar(r: CoverageRow): string {
	return `${r.total ? (100 * r.matched) / r.total : 0}%`;
}
</script>

<div class="report" data-testid="lvs-report">
	<div class="head">
		<strong>Correspondence check</strong>
		<span class="hint" title="Each schematic component is compared with the layout instance paths it claims in the manifest. No devices or nets are extracted from layout polygons, so this is not an extraction-based LVS.">schematic components vs layout instances</span>
	</div>

	<div class="kpis">
		<div title="Components with at least one claimed layout path"><b>{report.matched.length}</b><span>matched</span></div>
		<div title="Components without a layout occurrence"><b class="bad">{report.schematicOnly.length}</b><span>schematic only</span></div>
		<div title="Layout occurrences declared as having no schematic component"><b>{report.layoutOnly.length}</b><span>layout only</span></div>
		<div title="Components in the manifest"><b>{report.totalComponents}</b><span>total</span></div>
	</div>

	<div class="stack" title="Match types">
		{#each MATCH as [k, , color, tip]}
			{#if report.byMatch[k]}
				<span style:width="{(100 * report.byMatch[k]) / total}%" style:background={color} title="{tip}: {report.byMatch[k]}"></span>
			{/if}
		{/each}
	</div>
	<div class="legend">
		{#each MATCH as [k, label, color, tip]}
			<span title={tip}><i style:background={color}></i>{label} {report.byMatch[k]}</span>
		{/each}
	</div>

	<p class="verify" class:ok={report.verified && report.missingPaths.length === 0} class:warn={report.verified && report.missingPaths.length > 0}>
		{#if report.verified}
			{report.missingPaths.length
				? `${report.missingPaths.length} claimed path${report.missingPaths.length === 1 ? "" : "s"} not found in the loaded layout`
				: "All claimed paths exist in the loaded layout"}
		{:else}
			Claimed paths not verified against a loaded layout
		{/if}
	</p>

	<h3>Connections</h3>
	<table class="conn">
		<tbody>
			<tr title="Both endpoints are matched to layout"><td>both ends matched</td><td class="n">{report.connections.bothMatched}</td><td class="n hint">{pct(report.connections.bothMatched, report.connections.total)}</td></tr>
			<tr><td>one end matched</td><td class="n">{report.connections.oneMatched}</td><td class="n hint">{pct(report.connections.oneMatched, report.connections.total)}</td></tr>
			<tr><td>no end matched</td><td class="n">{report.connections.noneMatched}</td><td class="n hint">{pct(report.connections.noneMatched, report.connections.total)}</td></tr>
		</tbody>
	</table>

	<h3>Per subsystem</h3>
	<table class="cov">
		<tbody>
			{#each report.bySubsystem as r}
				<tr
					class="click"
					onclick={() => r.id && onSelect({ type: "hier", key: r.id })}
					onmouseenter={() => onHover(r.id ? { type: "hier", key: r.id } : null)}
					onmouseleave={() => onHover(null)}
				>
					<td class="nm" class:parent={r.hasChildren} style:padding-left="{4 + r.depth * 12}px" title={r.hasChildren ? `${r.name}: counts include nested subsystems` : r.name}><i style:background={r.color}></i>{r.name}</td>
					<td class="barcell"><span class="bar"><span style:width={bar(r)}></span></span></td>
					<td class="n">{r.matched}/{r.total}</td>
					{#if report.verified}<td class="n" class:bad={r.missing > 0} title="Matched components with a claimed path missing in the layout">{r.missing || ""}</td>{/if}
				</tr>
			{/each}
		</tbody>
	</table>

	<button class="sec" onclick={() => (open.cat = !open.cat)}>{open.cat ? "▾" : "▸"} Per category</button>
	{#if open.cat}
		<table class="cov">
			<tbody>
				{#each report.byCategory as r}
					<tr class="click" onclick={() => onSelect({ type: "cat", key: r.id })} onmouseenter={() => onHover({ type: "cat", key: r.id })} onmouseleave={() => onHover(null)}>
						<td class="nm" title={r.name}><i style:background={r.color}></i>{r.name}</td>
						<td class="barcell"><span class="bar"><span style:width={bar(r)}></span></span></td>
						<td class="n">{r.matched}/{r.total}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{/if}

	<button class="sec" onclick={() => (open.so = !open.so)}>{open.so ? "▾" : "▸"} Schematic only ({report.schematicOnly.length})</button>
	{#if open.so}
		<ul>
			{#each report.schematicOnly as c}
				<li>
					<button class="lnk" onclick={() => onSelect({ type: "comp", key: c.id })} onmouseenter={() => onHover({ type: "comp", key: c.id })} onmouseleave={() => onHover(null)} title={c.layout.note || c.id}>
						<i style:background={index.category(c.category).color}></i>{c.name}
					</button>
				</li>
			{/each}
		</ul>
	{/if}

	<button class="sec" onclick={() => (open.lo = !open.lo)}>{open.lo ? "▾" : "▸"} Layout only ({report.layoutOnly.length})</button>
	{#if open.lo}
		<ul>
			{#each report.layoutOnly as l}
				<li><button class="lnk mono" onclick={() => onFlyTo([l.path])} title={l.note || "Fly to this occurrence"}>{l.path}</button> <span class="hint">{l.kind}</span></li>
			{/each}
		</ul>
	{/if}

	{#if report.verified && report.missingPaths.length}
		<button class="sec" onclick={() => (open.miss = !open.miss)}>{open.miss ? "▾" : "▸"} Missing in layout ({report.missingPaths.length})</button>
		{#if open.miss}
			<ul>
				{#each report.missingPaths as m}
					<li><button class="lnk mono bad" onclick={() => onSelect({ type: "comp", key: m.compId })}>{m.path}</button></li>
				{/each}
			</ul>
		{/if}
	{/if}

	{#if report.sharedPaths.length}
		<button class="sec" onclick={() => (open.shared = !open.shared)}>{open.shared ? "▾" : "▸"} Shared paths ({report.sharedPaths.length})</button>
		{#if open.shared}
			<ul>
				{#each report.sharedPaths as s}
					<li title={s.compIds.join(", ")}><button class="lnk mono" onclick={() => onFlyTo([s.path])}>{s.path}</button> <span class="hint">{s.compIds.length} components</span></li>
				{/each}
			</ul>
		{/if}
	{/if}

	{#if issues.length}
		<button class="sec" onclick={() => (open.issues = !open.issues)}>{open.issues ? "▾" : "▸"} Manifest warnings ({issues.length})</button>
		{#if open.issues}
			<ul class="issues">
				{#each issues.slice(0, 200) as it}
					<li><code>{it.at}</code> {it.message}</li>
				{/each}
			</ul>
		{/if}
	{/if}
</div>

<style>
	.report {
		container-type: inline-size;
		padding: 6px 8px;
		overflow-y: auto;
		height: 100%;
		min-height: 0;
		font-size: 12px;
	}
	.head {
		display: flex;
		flex-direction: column;
		margin-bottom: 6px;
	}
	.hint {
		color: var(--lvs-muted, #8a929e);
		font-size: 11px;
	}
	.kpis {
		display: grid;
		/* four in a row, two by two in a narrow column */
		grid-template-columns: repeat(auto-fit, minmax(64px, 1fr));
		gap: 1px;
		background: var(--lvs-line, #2a2f38);
		border: 1px solid var(--lvs-line, #2a2f38);
		margin-bottom: 6px;
	}
	.kpis div {
		background: var(--lvs-panel2, #1b1f26);
		padding: 3px 4px;
		display: flex;
		flex-direction: column;
	}
	.kpis b {
		font-size: 15px;
		font-variant-numeric: tabular-nums;
		color: #fff;
	}
	.kpis span {
		color: var(--lvs-muted, #8a929e);
		font-size: 10px;
	}
	.bad {
		color: #ef5350 !important;
	}
	.stack {
		display: flex;
		height: 8px;
		background: #0e1013;
	}
	.stack span {
		height: 100%;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: 2px 10px;
		margin: 3px 0 6px;
		color: var(--lvs-muted, #8a929e);
		font-size: 11px;
	}
	i {
		display: inline-block;
		width: 8px;
		height: 8px;
		margin-right: 4px;
		vertical-align: baseline;
	}
	.verify {
		margin: 0 0 6px;
		padding: 2px 5px;
		background: rgba(138, 146, 158, 0.12);
		color: var(--lvs-muted, #8a929e);
		font-size: 11px;
	}
	.verify.ok {
		background: rgba(156, 204, 101, 0.12);
		color: #b5d98f;
	}
	.verify.warn {
		background: rgba(239, 83, 80, 0.14);
		color: #ef9a9a;
	}
	h3 {
		margin: 8px 0 2px;
		font-size: 11px;
		font-weight: 600;
		color: var(--lvs-muted, #8a929e);
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	table {
		width: 100%;
		border-collapse: collapse;
	}
	td {
		padding: 1px 2px;
		white-space: nowrap;
	}
	td.n {
		text-align: right;
		font-variant-numeric: tabular-nums;
		width: 1%;
	}
	td.nm {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		/* takes the width the other columns leave, truncated with a tooltip */
		max-width: 0;
	}
	td.nm.parent {
		font-weight: 600;
	}
	td.barcell {
		width: 40%;
	}
	.conn td:first-child {
		white-space: normal;
	}
	/* a narrow column keeps the names and counts and drops the bars */
	@container (max-width: 260px) {
		td.barcell {
			display: none;
		}
	}
	.bar {
		display: block;
		height: 6px;
		background: #2a1416;
	}
	.bar span {
		display: block;
		height: 100%;
		background: #6f8f5a;
	}
	tr.click {
		cursor: pointer;
	}
	tr.click:hover {
		background: #222833;
	}
	.sec {
		display: block;
		width: 100%;
		text-align: left;
		margin-top: 6px;
		background: none;
		border: 0;
		border-top: 1px solid var(--lvs-line, #2a2f38);
		border-radius: 0;
		color: var(--lvs-text, #d7dbe0);
		padding: 4px 0 2px;
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0 0 0 10px;
	}
	li {
		padding: 1px 0;
	}
	.lnk {
		background: none;
		border: 0;
		border-radius: 0;
		padding: 0;
		color: #8fc6ea;
		cursor: pointer;
		font: inherit;
		text-align: left;
	}
	.lnk:hover {
		color: #fff;
	}
	.mono {
		font-family: monospace;
		font-size: 11px;
		overflow-wrap: anywhere;
	}
	.issues li {
		font-size: 11px;
		color: #ffcc80;
	}
	code {
		color: #c5cae9;
	}
</style>
