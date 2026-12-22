<script lang="ts">
/**
 * Reconstruction confidence scorecard as a radar plot: one axis per aspect on a 1-5 scale, overall score and scoring
 * date above (with the layout version, the model that built it and, if checked by hand, a `reviewed` tag), the hovered (or
 * focused) aspect's note below. Data: `ExampleScorecard` (photonics-atlas rubric).
 */
import { versionTitle } from "../../lib/examples/scorecard";
import type { ExampleScorecard } from "../../lib/examples/types";
import BuilderTag from "./BuilderTag.svelte";
import ReviewedTag from "./ReviewedTag.svelte";

const { card, size = 260 }: { card: ExampleScorecard; size?: number } = $props();

const SHORT: Record<string, string> = {
	scale: "Scale",
	placement: "Placement",
	geometry: "Geometry",
	optical: "Optical",
	electrical: "Electrical",
	completeness: "Completeness",
	review: "Review",
};
const R = 56;
const MAX = 5;
let active = $state<string | null>(null);

const axes = $derived.by(() => {
	const n = card.items.length;
	return card.items.map((it, i) => {
		const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
		const c = Math.cos(a);
		const s = Math.sin(a);
		const r = (R * it.score) / MAX;
		return {
			...it,
			short: SHORT[it.key] ?? it.label,
			ax: R * c,
			ay: R * s,
			px: r * c,
			py: r * s,
			lx: (R + 9) * c,
			ly: (R + 9) * s + (s > 0.3 ? 8 : s < -0.3 ? -2 : 3),
			anchor: c > 0.3 ? "start" : c < -0.3 ? "end" : "middle",
		};
	});
});
const ring = (k: number) =>
	axes.map((p) => `${((p.ax * k) / MAX).toFixed(2)},${((p.ay * k) / MAX).toFixed(2)}`).join(" ");
const shape = $derived(axes.map((p) => `${p.px.toFixed(2)},${p.py.toFixed(2)}`).join(" "));
const note = $derived(axes.find((p) => p.key === active));
</script>

<div class="radar" style:width="{size}px" data-testid="score-radar">
	<div class="head">
		<span class="score">
			<span>Confidence <b>{card.overall.toFixed(1)}</b> / 5</span>
			<span class="ver" title={versionTitle(card.version, card.version_date)} data-testid="score-radar-version">v{card.version}</span>
			{#if card.reviewed}<ReviewedTag date={card.reviewed} />{/if}
		</span>
		<span class="muted">{card.date}, <a href={card.rubric_url} target="_blank" rel="noopener noreferrer">rubric</a> <BuilderTag model={card.built_by} /></span>
	</div>
	<svg viewBox="-152 -78 304 158" width={size} height={(size * 158) / 304} aria-label="Confidence scores">
		{#each [1, 2, 3, 4, 5] as k (k)}
			<polygon class="ring" class:outer={k === MAX} points={ring(k)} />
		{/each}
		{#each axes as p (p.key)}
			<line class="axis" x1="0" y1="0" x2={p.ax} y2={p.ay} />
		{/each}
		<polygon class="shape" points={shape} />
		{#each axes as p (p.key)}
			<g
				class="ax"
				class:on={active === p.key}
				role="button"
				tabindex="0"
				aria-label="{p.label} {p.score} of 5: {p.note}"
				onpointerenter={() => (active = p.key)}
				onpointerleave={() => (active = null)}
				onfocus={() => (active = p.key)}
				onblur={() => (active = null)}
			>
				<line class="hit" x1="0" y1="0" x2={p.lx} y2={p.ly} />
				<circle class="dot" cx={p.px} cy={p.py} r="2.6" />
				<text x={p.lx} y={p.ly} text-anchor={p.anchor}>{p.short} <tspan class="n">{p.score}</tspan></text>
			</g>
		{/each}
	</svg>
	<div class="note" data-testid="score-radar-note">
		{#if note}<b>{note.label} {note.score}/5</b> {note.note}{:else}<span class="muted">Hover an axis for its basis.</span>{/if}
	</div>
</div>

<style>
	.radar {
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: 11px;
		color: #ccc;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0 8px;
		font-size: 12px;
	}
	.head b {
		color: #fff;
	}
	.score {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		white-space: nowrap;
	}
	.ver {
		color: #8a929e;
		font-size: 10px;
		cursor: help;
	}
	.muted {
		color: #8a929e;
	}
	a {
		color: #4fc3f7;
		text-decoration: none;
	}
	a:hover {
		text-decoration: underline;
	}
	svg {
		display: block;
		overflow: visible;
	}
	.ring {
		fill: none;
		stroke: #2a2f38;
		stroke-width: 0.8;
	}
	.ring.outer {
		stroke: #3a414d;
	}
	.axis {
		stroke: #2a2f38;
		stroke-width: 0.8;
	}
	.shape {
		fill: rgba(79, 195, 247, 0.22);
		stroke: #4fc3f7;
		stroke-width: 1.4;
		stroke-linejoin: miter;
	}
	.ax {
		cursor: default;
		outline: none;
	}
	.hit {
		stroke: transparent;
		stroke-width: 14;
	}
	.dot {
		fill: #4fc3f7;
	}
	.ax.on .dot {
		fill: #fff;
	}
	text {
		fill: #aab2bd;
		font-size: 10px;
	}
	.ax.on text {
		fill: #fff;
	}
	tspan.n {
		fill: #fff;
		font-weight: 600;
	}
	.note {
		min-height: 3.2em;
		line-height: 1.35;
		overflow-wrap: anywhere;
	}
	.note b {
		color: #ddd;
		font-weight: 600;
	}
</style>
