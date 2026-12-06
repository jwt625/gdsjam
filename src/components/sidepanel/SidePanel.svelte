<script lang="ts">
/**
 * Docked, tabbed, collapsible and resizable left side panel.
 * Tabs come from the registry (sidePanelRegistry.ts); built-ins are Files and Examples.
 */
import { registerBuiltinSidePanelTabs } from "./builtinTabs";
import { ICONS } from "./icons";
import {
	activeSidePanelTab,
	clampSidePanelWidth,
	SIDE_PANEL_DEFAULT_WIDTH,
	sidePanel,
	sidePanelTabs,
} from "./sidePanelRegistry";

registerBuiltinSidePanelTabs();

const KEYBOARD_STEP_PX = 16;

let windowWidth = $state(typeof window !== "undefined" ? window.innerWidth : 1440);
let dragWidth = $state<number | null>(null);
let dragStart: { x: number; width: number } | null = null;

const collapsed = $derived($sidePanel.collapsed || !$activeSidePanelTab);
// The active tab sizes itself (LVS view): no panel width, no panel resize handle.
const ownsWidth = $derived(!collapsed && !!$activeSidePanelTab?.ownsWidth);
// Re-clamp when the window size changes (the maximum is a share of the window).
const width = $derived.by(() => {
	void windowWidth;
	return clampSidePanelWidth(dragWidth ?? $sidePanel.width);
});

function handlePointerDown(event: PointerEvent) {
	if (event.button !== 0) return;
	event.preventDefault();
	(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
	dragStart = { x: event.clientX, width };
	dragWidth = width;
}

function handlePointerMove(event: PointerEvent) {
	if (!dragStart) return;
	dragWidth = clampSidePanelWidth(dragStart.width + event.clientX - dragStart.x);
}

function handlePointerUp(event: PointerEvent) {
	if (!dragStart) return;
	(event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
	sidePanel.setWidth(dragWidth ?? width);
	dragStart = null;
	dragWidth = null;
}

function handleHandleKeydown(event: KeyboardEvent) {
	if (event.key === "ArrowLeft") sidePanel.setWidth(width - KEYBOARD_STEP_PX);
	else if (event.key === "ArrowRight") sidePanel.setWidth(width + KEYBOARD_STEP_PX);
	else return;
	event.preventDefault();
}
</script>

<svelte:window bind:innerWidth={windowWidth} />

<aside class="side-panel" class:collapsed data-testid="side-panel" data-collapsed={collapsed}>
	<nav class="rail" aria-label="Side panel">
		{#each $sidePanelTabs as tab (tab.id)}
			{@const isActive = !collapsed && $activeSidePanelTab?.id === tab.id}
			<button
				type="button"
				class="rail-button"
				class:active={isActive}
				title={isActive ? `Hide ${tab.title}` : tab.title}
				aria-label={tab.title}
				aria-pressed={isActive}
				data-testid="side-panel-tab-{tab.id}"
				onclick={() => sidePanel.toggle(tab.id)}
			>
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true">
					<path d={tab.icon} stroke-linecap="square" stroke-linejoin="miter" />
				</svg>
			</button>
		{/each}
	</nav>

	<section
		class="content"
		class:owns-width={ownsWidth}
		style:width={ownsWidth ? null : `${width}px`}
		hidden={collapsed}
		aria-label={$activeSidePanelTab?.title}
		data-testid="side-panel-content"
	>
		<header class="content-header">
			<span class="content-title">{$activeSidePanelTab?.title ?? ""}</span>
			<button
				type="button"
				class="collapse-button"
				title="Collapse panel"
				aria-label="Collapse panel"
				onclick={() => sidePanel.collapse()}
			>
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
					<path d={ICONS.collapse} stroke-linecap="square" />
				</svg>
			</button>
		</header>
		<div class="content-body">
			{#each $sidePanelTabs as tab (tab.id)}
				{@const isActive = !collapsed && $activeSidePanelTab?.id === tab.id}
				<div class="tab-body" hidden={!isActive} data-testid="side-panel-body-{tab.id}">
					<tab.component active={isActive} />
				</div>
			{/each}
		</div>
		{#if !ownsWidth}
		<!-- A focusable separator is an interactive splitter in ARIA; the checker does not know that. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
		<div
			class="resize-handle"
			class:dragging={dragWidth !== null}
			role="separator"
			aria-orientation="vertical"
			aria-label="Resize panel"
			aria-valuenow={width}
			tabindex="0"
			title="Drag to resize, double-click to reset"
			data-testid="side-panel-resize"
			onpointerdown={handlePointerDown}
			onpointermove={handlePointerMove}
			onpointerup={handlePointerUp}
			onpointercancel={handlePointerUp}
			ondblclick={() => sidePanel.setWidth(SIDE_PANEL_DEFAULT_WIDTH)}
			onkeydown={handleHandleKeydown}
		></div>
		{/if}
	</section>
</aside>

<style>
	.side-panel {
		display: flex;
		flex-shrink: 0;
		height: 100%;
		min-height: 0;
		background: #141414;
		border-right: 1px solid #333;
		font-family: monospace;
		font-size: 12px;
		color: #ccc;
		user-select: none;
	}

	.rail {
		display: flex;
		flex-direction: column;
		width: 32px;
		flex-shrink: 0;
		background: #0f0f0f;
		border-right: 1px solid #2a2a2a;
	}

	.rail-button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		color: #777;
		cursor: pointer;
	}

	.rail-button:hover {
		color: #ddd;
		background: rgba(255, 255, 255, 0.05);
	}

	/* Active: background and white icon only, no edge bar (stronger than the hover tint) */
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

	.content {
		position: relative;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}

	.content[hidden] {
		display: none;
	}

	.content-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 28px;
		padding: 0 4px 0 10px;
		border-bottom: 1px solid #2a2a2a;
		flex-shrink: 0;
	}

	.content-title {
		font-size: 11px;
		color: #999;
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}

	.collapse-button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 22px;
		height: 22px;
		color: #777;
		cursor: pointer;
	}

	.collapse-button:hover {
		color: #fff;
		background: rgba(255, 255, 255, 0.08);
	}

	.collapse-button svg {
		width: 12px;
		height: 12px;
	}

	.content-body {
		flex: 1;
		min-height: 0;
		position: relative;
	}

	.tab-body {
		position: absolute;
		inset: 0;
	}

	.tab-body[hidden] {
		display: none;
	}

	/* A tab that owns its width is in flow, so the panel takes its width. */
	.owns-width .content-body {
		display: flex;
	}

	.owns-width .tab-body {
		position: relative;
		inset: auto;
	}

	.resize-handle {
		position: absolute;
		top: 0;
		right: -3px;
		width: 6px;
		height: 100%;
		cursor: col-resize;
		z-index: 2;
		touch-action: none;
	}

	.resize-handle:hover,
	.resize-handle.dragging,
	.resize-handle:focus-visible {
		background: rgba(74, 158, 255, 0.5);
		outline: none;
	}
</style>
