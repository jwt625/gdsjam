<script lang="ts">
// Gallery card "i" icon: the example's full credit in a popover, same look as the footer info button.
// Opens on hover and keyboard focus; fixed position so the card's overflow clipping does not cut it.
// Lives inside the card <button>, so it is a focusable span and swallows clicks (no example load).
const tooltipId = $props.id();
let { text }: { text: string } = $props();

let icon: HTMLSpanElement | undefined = $state();
let open = $state(false);
let pos = $state({ left: 0, top: 0, below: false });

function show() {
	if (!icon) return;
	const r = icon.getBoundingClientRect();
	const below = r.top < 240;
	pos = {
		left: Math.min(r.left, window.innerWidth - 336),
		top: below ? r.bottom + 6 : r.top - 6,
		below,
	};
	open = true;
}
function hide() {
	open = false;
}
function stop(e: Event) {
	e.stopPropagation();
	e.preventDefault();
}
</script>

<span
	class="example-info-icon"
	role="button"
	tabindex="0"
	aria-label="Full credit"
	aria-describedby={tooltipId}
	bind:this={icon}
	onpointerenter={show}
	onpointerleave={hide}
	onfocus={show}
	onblur={hide}
	onclick={stop}
	onkeydown={(e) => {
		if (e.key === "Escape") hide();
		else if (e.key === "Enter" || e.key === " ") stop(e);
	}}
>
	<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
		<circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.3" />
		<rect x="7.25" y="3.6" width="1.5" height="1.5" fill="currentColor" />
		<rect x="7.25" y="6.4" width="1.5" height="6" fill="currentColor" />
	</svg>
</span>
<span
	id={tooltipId}
	class="example-info-popover"
	class:below={pos.below}
	role="tooltip"
	hidden={!open}
	style:left="{pos.left}px"
	style:top="{pos.top}px">{text}</span
>

<style>
	.example-info-icon {
		display: inline-flex;
		align-items: center;
		vertical-align: middle;
		margin-left: 0.25rem;
		padding: 1px;
		color: #888;
		cursor: help;
		line-height: 0;
	}

	.example-info-icon:hover,
	.example-info-icon:focus-visible {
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
		pointer-events: none;
	}

	.example-info-popover.below {
		transform: none;
	}

	.example-info-popover[hidden] {
		display: none;
	}
</style>
