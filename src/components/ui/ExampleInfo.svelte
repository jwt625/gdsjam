<script lang="ts">
// Gallery card "i" icon: the example's confidence radar (reconstructions) and full credit in a popover, same look as
// the footer info button. Opens on hover and keyboard focus; a click keeps it open (pinned) until a click outside or
// Escape. The popover is moved to <body> (the icon sits inside the card <button>, which must not contain the popover's
// links and controls), fixed position so the card's overflow clipping does not cut it. The icon is a focusable span
// that swallows clicks (no example load).
import type { ExampleScorecard } from "../../lib/examples/types";
import ScoreRadar from "./ScoreRadar.svelte";

const tooltipId = $props.id();
let { text, card = null }: { text: string; card?: ExampleScorecard | null } = $props();

let icon: HTMLSpanElement | undefined = $state();
let pop: HTMLDivElement | undefined = $state();
let hovered = $state(false);
let focused = $state(false);
let pinned = $state(false);
const open = $derived(hovered || focused || pinned);
let pos = $state({ left: 0, top: 0, below: false, maxH: 400 });
let leaveTimer: ReturnType<typeof setTimeout> | null = null;

function place() {
	if (!icon) return;
	const r = icon.getBoundingClientRect();
	const above = r.top - 12;
	const belowSpace = window.innerHeight - r.bottom - 12;
	const below = belowSpace > above;
	const w = card ? 352 : 336;
	pos = {
		left: Math.max(4, Math.min(r.left, window.innerWidth - w)),
		top: below ? r.bottom + 6 : r.top - 6,
		below,
		maxH: Math.max(160, below ? belowSpace : above),
	};
}
function enter() {
	if (leaveTimer) clearTimeout(leaveTimer);
	leaveTimer = null;
	if (!open) place();
	hovered = true;
}
function leave() {
	// a short grace period lets the pointer move from the icon into the popover
	if (leaveTimer) clearTimeout(leaveTimer);
	leaveTimer = setTimeout(() => {
		hovered = false;
	}, 180);
}
function stop(e: Event) {
	e.stopPropagation();
	e.preventDefault();
}
function togglePin(e: Event) {
	stop(e);
	if (!open) place();
	pinned = !pinned;
}
function close() {
	pinned = false;
	hovered = false;
	focused = false;
}

/** Moves the node to <body> so it is not inside the card button. */
function portal(node: HTMLElement) {
	document.body.appendChild(node);
	return { destroy: () => node.remove() };
}

$effect(() => {
	if (!pinned) return;
	const down = (e: PointerEvent) => {
		const t = e.target as Node;
		if (!pop?.contains(t) && !icon?.contains(t)) pinned = false;
	};
	const key = (e: KeyboardEvent) => {
		if (e.key === "Escape") close();
	};
	document.addEventListener("pointerdown", down, true);
	document.addEventListener("keydown", key);
	return () => {
		document.removeEventListener("pointerdown", down, true);
		document.removeEventListener("keydown", key);
	};
});
$effect(() => () => {
	if (leaveTimer) clearTimeout(leaveTimer);
});
</script>

<span
	class="example-info-icon"
	class:pinned
	role="button"
	tabindex="0"
	aria-label={card ? "Confidence and full credit" : "Full credit"}
	aria-describedby={tooltipId}
	aria-expanded={open}
	title={pinned ? "Click to close" : "Click to keep open"}
	data-testid="example-info-icon"
	bind:this={icon}
	onpointerenter={enter}
	onpointerleave={leave}
	onfocus={() => {
		place();
		focused = true;
	}}
	onblur={() => {
		focused = false;
	}}
	onclick={togglePin}
	onkeydown={(e) => {
		if (e.key === "Escape") close();
		else if (e.key === "Enter" || e.key === " ") togglePin(e);
	}}
>
	<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
		<circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.3" />
		<rect x="7.25" y="3.6" width="1.5" height="1.5" fill="currentColor" />
		<rect x="7.25" y="6.4" width="1.5" height="6" fill="currentColor" />
	</svg>
</span>
<div
	use:portal
	id={tooltipId}
	class="example-info-popover"
	class:below={pos.below}
	class:wide={!!card}
	role="tooltip"
	hidden={!open}
	data-testid="example-info-popover"
	bind:this={pop}
	onpointerenter={enter}
	onpointerleave={leave}
	style:left="{pos.left}px"
	style:top="{pos.top}px"
	style:max-height="{pos.maxH}px"
>
	{#if card}<ScoreRadar {card} size={326} />{/if}
	<div class="text" class:sep={!!card}>{text}</div>
</div>

<style>
	.example-info-icon {
		display: inline-flex;
		align-items: center;
		vertical-align: middle;
		margin-left: 0.25rem;
		padding: 1px;
		color: #888;
		cursor: pointer;
		line-height: 0;
	}

	.example-info-icon:hover,
	.example-info-icon:focus-visible,
	.example-info-icon.pinned {
		color: #ddd;
		outline: none;
	}

	.example-info-popover {
		position: fixed;
		z-index: 1050;
		transform: translateY(-100%);
		box-sizing: border-box;
		width: 20rem;
		max-width: calc(100vw - 1rem);
		overflow-y: auto;
		padding: 0.5rem 0.625rem;
		background: #141414;
		border: 1px solid #333;
		border-radius: 0;
		box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5);
		font-size: 12px;
		line-height: 1.4;
		color: #ccc;
		text-align: left;
		white-space: normal;
		cursor: auto;
	}

	.example-info-popover.wide {
		width: 22rem;
	}

	.example-info-popover.below {
		transform: none;
	}

	.example-info-popover[hidden] {
		display: none;
	}

	.text.sep {
		margin-top: 0.375rem;
		padding-top: 0.375rem;
		border-top: 1px solid #2a2f38;
	}
</style>
