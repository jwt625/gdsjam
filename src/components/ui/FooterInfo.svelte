<script lang="ts">
// Footer "i" icon: usage notes (controls, touch, privacy) in a popover.
// Opens on mouse hover, keyboard focus, and click/tap (pinned). Escape closes.
const tooltipId = $props.id();

const controls: ReadonlyArray<readonly [string, string]> = [
	["Ctrl/Cmd+O", "open file"],
	["Mouse wheel", "zoom"],
	["Middle mouse or Space+Drag", "pan"],
	["Arrow keys", "move"],
	["Enter", "zoom in"],
	["Shift+Enter", "zoom out"],
	["F", "fit view (hold for fullscreen)"],
	["Esc", "exit fullscreen"],
	["G", "toggle grid"],
	["O", "cycle fill style (solid, pattern, outline)"],
	["P", "toggle info panel"],
	["L", "toggle layer panel"],
	["M", "toggle minimap"],
	["C", "add comment (double-tap for comment panel, hold to toggle visibility)"],
	["H", "help"],
];

let root: HTMLSpanElement | undefined = $state();
let hovered = $state(false);
let focused = $state(false);
let pinned = $state(false);
const open = $derived(hovered || focused || pinned);

function close() {
	hovered = false;
	focused = false;
	pinned = false;
}

function handlePointerEnter(event: PointerEvent) {
	if (event.pointerType === "mouse") hovered = true;
}

function handlePointerLeave(event: PointerEvent) {
	if (event.pointerType === "mouse") hovered = false;
}

function handleFocusIn(event: FocusEvent) {
	// Keyboard focus opens; a tap's focus is handled by the click toggle instead.
	const target = event.target as HTMLElement;
	if (target.matches(":focus-visible")) focused = true;
}

function handleFocusOut() {
	focused = false;
}

function handleClick() {
	if (pinned) {
		close();
	} else {
		pinned = true;
	}
}

function handleWindowKeydown(event: KeyboardEvent) {
	if (open && event.key === "Escape") close();
}

function handleWindowPointerDown(event: PointerEvent) {
	if (pinned && root && !root.contains(event.target as Node)) pinned = false;
}
</script>

<svelte:window onkeydown={handleWindowKeydown} onpointerdown={handleWindowPointerDown} />

<span
	class="footer-info"
	role="group"
	bind:this={root}
	onpointerenter={handlePointerEnter}
	onpointerleave={handlePointerLeave}
	onfocusin={handleFocusIn}
	onfocusout={handleFocusOut}
>
	<button
		type="button"
		class="info-button"
		aria-label="Controls and privacy notes"
		aria-describedby={tooltipId}
		aria-expanded={open}
		onclick={handleClick}
	>
		<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
			<circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.3" />
			<rect x="7.25" y="3.6" width="1.5" height="1.5" fill="currentColor" />
			<rect x="7.25" y="6.4" width="1.5" height="6" fill="currentColor" />
		</svg>
	</button>
	<div id={tooltipId} class="info-popover" role="tooltip" hidden={!open}>
		<div class="info-heading">Controls</div>
		<dl class="info-controls">
			{#each controls as [key, action] (key)}
				<dt>{key}</dt>
				<dd>{action}</dd>
			{/each}
		</dl>
		<div class="info-heading">Touch</div>
		<p class="info-line">One finger to pan, two fingers to zoom</p>
		<div class="info-heading">Privacy</div>
		<p class="info-line">
			When not using sessions, this webapp is client-side only - your GDS file is not uploaded
			anywhere.
		</p>
	</div>
</span>

<style>
	.footer-info {
		position: relative;
		display: inline-block;
		vertical-align: middle;
		margin-right: 0.375rem;
	}

	.info-button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 2px;
		margin: 0;
		border: none;
		border-radius: 0;
		background: transparent;
		color: inherit;
		cursor: help;
		line-height: 0;
	}

	.info-button:hover,
	.info-button[aria-expanded="true"] {
		color: #ddd;
	}

	.info-button:focus-visible {
		outline: 1px solid #4a9eff;
		outline-offset: 0;
	}

	.info-popover {
		position: absolute;
		bottom: calc(100% + 6px);
		left: 0;
		z-index: 1050;
		box-sizing: border-box;
		width: max-content;
		max-width: min(30rem, calc(100vw - 2rem));
		max-height: calc(100vh - 6rem);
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
	}

	.info-popover[hidden] {
		display: none;
	}

	.info-heading {
		margin: 0.375rem 0 0.125rem;
		font-size: 11px;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: #999;
	}

	.info-heading:first-child {
		margin-top: 0;
	}

	.info-controls {
		display: grid;
		grid-template-columns: max-content minmax(0, 1fr);
		column-gap: 0.75rem;
		row-gap: 1px;
		margin: 0;
	}

	.info-controls dt {
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		color: #ddd;
		white-space: nowrap;
	}

	.info-controls dd {
		margin: 0;
	}

	.info-line {
		margin: 0;
		max-width: 26rem;
	}
</style>
