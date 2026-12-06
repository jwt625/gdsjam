<script lang="ts">
/**
 * Right icon rail (DevLog-008-22): minimized docked panels (the collapsed layer column, the
 * minimized docked minimap) show here as icons, mirrored from the side panel's rail. Rendered by
 * App right of the dock column; shown only while a panel has an item on it.
 */
import { railInset } from "../../lib/layers/layerPanelDock";
import { rightRailItems, rightRailRect } from "../../lib/viewer/rightRail";

let railElement: HTMLElement | null = $state(null);

/**
 * Enter and Space activate the focused button. The viewer's window-level shortcuts (Enter zooms,
 * Space pans) would cancel that, so these two keys stop at the button.
 */
function keepActivationKeys(e: KeyboardEvent) {
	if (e.key === "Enter" || e.key === " ") e.stopPropagation();
}

const topItems = $derived($rightRailItems.filter((item) => item.slot === "top"));
const bottomItems = $derived($rightRailItems.filter((item) => item.slot === "bottom"));

// Publish the rail's width (viewer right inset) and window rect (menu button) while shown.
$effect(() => {
	const el = railElement;
	if (!el) {
		railInset.set(0);
		rightRailRect.set(null);
		return;
	}
	const publish = () => {
		const r = el.getBoundingClientRect();
		railInset.set(el.offsetWidth);
		rightRailRect.set({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
	};
	publish();
	const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(publish) : null;
	observer?.observe(el);
	window.addEventListener("resize", publish);
	return () => {
		observer?.disconnect();
		window.removeEventListener("resize", publish);
		railInset.set(0);
		rightRailRect.set(null);
	};
});
</script>

{#if $rightRailItems.length > 0}
	<nav class="right-rail" aria-label="Minimized panels" bind:this={railElement} data-testid="right-rail">
		{#each topItems as item (item.id)}
			{@render railButton(item)}
		{/each}
		<div class="spacer"></div>
		{#each bottomItems as item (item.id)}
			{@render railButton(item)}
		{/each}
	</nav>
{/if}

{#snippet railButton(item: (typeof $rightRailItems)[number])}
	<button
		type="button"
		class="rail-button"
		class:active={item.active}
		title={item.title}
		aria-label={item.ariaLabel}
		aria-pressed={item.active}
		onclick={() => item.onActivate()}
		onkeydown={keepActivationKeys}
		data-testid={item.testId}
		data-rail-item={item.id}
	>
		<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true">
			<path d={item.icon} stroke-linecap="square" stroke-linejoin="miter" />
		</svg>
	</button>
{/snippet}

<style>
	/* The side panel's rail, mirrored on the right edge: 32 px buttons + 1 px divider (border-box) */
	.right-rail {
		display: flex;
		flex-direction: column;
		width: 33px;
		flex-shrink: 0;
		background: #0f0f0f;
		border-left: 1px solid #2a2a2a;
		user-select: none;
	}

	.spacer {
		flex: 1;
	}

	.rail-button {
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		width: 32px;
		height: 32px;
		padding: 0;
		background: none;
		border: none;
		border-radius: 0;
		color: #777;
		cursor: pointer;
	}

	.rail-button:hover {
		color: #ddd;
		background: rgba(255, 255, 255, 0.05);
	}

	/* Active: background and white icon only, no edge bar (like the side panel's rail) */
	.rail-button.active {
		color: #fff;
		background: rgba(74, 158, 255, 0.22);
	}

	.rail-button:focus-visible {
		outline: 1px solid #4a9eff;
		outline-offset: -1px;
	}

	.rail-button svg {
		width: 16px;
		height: 16px;
	}
</style>
