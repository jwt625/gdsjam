<script lang="ts">
/**
 * Toolbar hover details (pattern of `ui/FooterInfo.svelte`): opens on mouse hover, keyboard focus
 * and click/tap (pinned); Escape or a pointer press outside closes it. The popover opens below the
 * trigger, aligned to its right edge; fixed position, so the LVS view's overflow does not clip it.
 */
import type { Snippet } from "svelte";

interface Props {
	/** Accessible name of the trigger button. */
	label: string;
	/** Trigger content (text or icon). */
	trigger: Snippet;
	/** Popover content. */
	children: Snippet;
	testid: string;
	/** Extra class on the trigger button. */
	triggerClass?: string;
}

const { label, trigger, children, testid, triggerClass = "" }: Props = $props();
const popoverId = $props.id();

let root: HTMLSpanElement | undefined = $state();
let hovered = $state(false);
let focused = $state(false);
let pinned = $state(false);
const open = $derived(hovered || focused || pinned);
let place = $state({ top: 0, right: 0, maxWidth: 0 });
$effect(() => {
	if (!open || !root) return;
	const r = root.getBoundingClientRect();
	place = {
		top: Math.round(r.bottom + 4),
		right: Math.max(4, Math.round(window.innerWidth - r.right)),
		maxWidth: Math.max(200, Math.round(r.right - 8)),
	};
});

function close(): void {
	hovered = false;
	focused = false;
	pinned = false;
}
function onEnter(ev: PointerEvent): void {
	if (ev.pointerType === "mouse") hovered = true;
}
function onLeave(ev: PointerEvent): void {
	if (ev.pointerType === "mouse") hovered = false;
}
function onFocusIn(ev: FocusEvent): void {
	// keyboard focus opens; a tap's focus is handled by the click toggle
	if ((ev.target as HTMLElement).matches(":focus-visible")) focused = true;
}
function onClick(): void {
	if (pinned) close();
	else pinned = true;
}
function onWindowKey(ev: KeyboardEvent): void {
	if (open && ev.key === "Escape") close();
}
function onWindowDown(ev: PointerEvent): void {
	if (pinned && root && !root.contains(ev.target as Node)) pinned = false;
}
</script>

<svelte:window onkeydown={onWindowKey} onpointerdown={onWindowDown} />

<span
	class="hover-info"
	role="group"
	bind:this={root}
	onpointerenter={onEnter}
	onpointerleave={onLeave}
	onfocusin={onFocusIn}
	onfocusout={() => (focused = false)}
>
	<button
		type="button"
		class="trigger {triggerClass}"
		aria-label={label}
		aria-describedby={popoverId}
		aria-expanded={open}
		onclick={onClick}
		data-testid={testid}
	>{@render trigger()}</button>
	<div
		id={popoverId}
		class="popover"
		role="tooltip"
		hidden={!open}
		style:top="{place.top}px"
		style:right="{place.right}px"
		style:max-width="min(26rem, {place.maxWidth}px)"
		data-testid="{testid}-popover"
	>
		{@render children()}
	</div>
</span>

<style>
	.hover-info {
		position: relative;
		display: inline-flex;
	}
	.trigger {
		display: inline-flex;
		align-items: center;
		background: none;
		border: 0;
		border-radius: 0;
		padding: 2px 3px;
		margin: 0;
		font: inherit;
		color: var(--lvs-muted, #8a929e);
		cursor: help;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	.trigger:hover,
	.trigger[aria-expanded="true"] {
		color: var(--lvs-text, #d7dbe0);
	}
	.trigger:focus-visible {
		outline: 1px solid #4fc3f7;
		outline-offset: 0;
	}
	.popover {
		position: fixed;
		/* above the schematic, the info card and the viewer's floating panels */
		z-index: 1050;
		box-sizing: border-box;
		width: max-content;
		max-height: 70vh;
		overflow-y: auto;
		padding: 6px 8px;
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
	.popover[hidden] {
		display: none;
	}
</style>
