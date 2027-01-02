<script lang="ts">
import { onDestroy, onMount } from "svelte";
import type { Comment } from "../../lib/collaboration/types";
import { followViewerRightInset } from "../../lib/layers/layerPanelDock";
import { minimapRect } from "../../lib/viewer/minimapDock";
import {
	capPanelHeight,
	defaultPanelX,
	floatingBottomLimit,
	floatingTop,
	occupiedRects,
	viewerArea,
	viewerAreaNow,
} from "../../lib/viewer/panelLayout";
import { collaborationStore } from "../../stores/collaborationStore";
import { commentStore } from "../../stores/commentStore";
import { getPanelZIndex, panelZIndexStore } from "../../stores/panelZIndexStore";
// biome-ignore lint/correctness/noUnusedImports: Used in Svelte template
import CommentThreadList from "./CommentThreadList.svelte";

interface Props {
	visible?: boolean;
	onRecenterViewport?: (worldX: number, worldY: number) => void;
}

const { visible = false, onRecenterViewport }: Props = $props();

const zIndex = getPanelZIndex("comments");
const STORAGE_KEY = "comment-panel-state";

// Panel state
let isCollapsed = $state(false);
let panelPosition = $state({ x: -1, y: -1 });
let isDragging = $state(false);
let dragStart = $state({ x: 0, y: 0 });
let mouseDownTime = $state(0);
let mouseDownPos = $state({ x: 0, y: 0 });
const CLICK_THRESHOLD_MS = 200;
const DRAG_THRESHOLD_PX = 5;

// Comment store state
const comments = $derived($commentStore.comments);
const permissions = $derived($commentStore.permissions);
const isInSession = $derived($collaborationStore.isInSession);
const isHost = $derived($collaborationStore.isHost);
const sessionManager = $derived($collaborationStore.sessionManager);

const sortedComments = $derived(
	Array.from(comments.values()).sort((a, b) => a.createdAt - b.createdAt),
);

function getCommentSync() {
	return sessionManager?.getCommentSync() ?? null;
}

function syncUpdatedComment(comment: Comment): void {
	if (!isInSession) return;
	getCommentSync()?.updateComment(comment);
}

function loadState() {
	try {
		const saved = localStorage.getItem(STORAGE_KEY);
		if (saved) {
			const state = JSON.parse(saved);
			if (state.position) panelPosition = state.position;
			if (state.collapsed !== undefined) isCollapsed = state.collapsed;
		}
	} catch (_e) {
		/* ignore */
	}
}

function saveState() {
	try {
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify({ position: panelPosition, collapsed: isCollapsed }),
		);
	} catch (_e) {
		/* ignore */
	}
}

const PANEL_WIDTH = 320;
let panelElement: HTMLDivElement | null = $state(null);

/** At the default spot placed on show, not dragged since. */
let atDefault = false;

/**
 * No saved position: placed when first shown, below the FPS readout in the rightmost free slot
 * along the viewer top (DevLog-008-18). The panel is positioned in the viewer container, so the
 * window-space slot is converted. Not saved until the user drags it.
 */
function initDefaultPosition() {
	if (panelPosition.x !== -1 && panelPosition.y !== -1) return;
	const area = viewerAreaNow();
	if (!area) return;
	const y = floatingTop(area.rect);
	const x = defaultPanelX(PANEL_WIDTH, y, area.rect, occupiedRects(panelElement));
	const container = document.querySelector(".viewer-container")?.getBoundingClientRect();
	panelPosition = {
		x: Math.round(x - (container?.left ?? 0)),
		y: Math.round(y - (container?.top ?? 0)),
	};
	atDefault = true;
}

$effect(() => {
	if (visible) initDefaultPosition();
	else if (atDefault) {
		// Hidden at its default spot: the next show finds a slot in the layout of that moment
		// (the viewer may have moved or narrowed, e.g. beside the LVS pane; DevLog-008-20).
		atDefault = false;
		panelPosition = { x: -1, y: -1 };
	}
});

/** Expanded: bottom above the readout row, the menu button and the minimap below it. */
const maxHeight = $derived.by(() => {
	if (isCollapsed || !$viewerArea || panelPosition.x === -1) return null;
	void $viewerArea;
	const container = document.querySelector(".viewer-container")?.getBoundingClientRect();
	const left = container?.left ?? 0;
	const top = container?.top ?? 0;
	return capPanelHeight(
		{ x: panelPosition.x + left, y: panelPosition.y + top, width: PANEL_WIDTH },
		floatingBottomLimit($viewerArea.rect, $viewerArea.windowHeight),
		[$minimapRect],
	);
});

// Constrain panel position to be within viewport bounds
function constrainPosition() {
	if (panelPosition.x === -1 || panelPosition.y === -1) return;
	const viewportWidth = window.innerWidth;
	const viewportHeight = window.innerHeight;
	const panelWidth = 320;
	const minVisiblePx = 50;

	let newX = panelPosition.x;
	let newY = panelPosition.y;

	if (newX + panelWidth < minVisiblePx) {
		newX = minVisiblePx - panelWidth;
	}
	if (newX > viewportWidth - minVisiblePx) {
		newX = viewportWidth - minVisiblePx;
	}
	if (newY < 0) {
		newY = 0;
	}
	if (newY > viewportHeight - minVisiblePx) {
		newY = viewportHeight - minVisiblePx;
	}

	if (newX !== panelPosition.x || newY !== panelPosition.y) {
		panelPosition = { x: newX, y: newY };
		saveState();
	}
}

function handleWindowResize() {
	constrainPosition();
}

// Drag handlers
function handlePointerStart(clientX: number, clientY: number) {
	mouseDownTime = Date.now();
	mouseDownPos = { x: clientX, y: clientY };
	dragStart = { x: clientX - panelPosition.x, y: clientY - panelPosition.y };
}

function handlePointerMove(clientX: number, clientY: number) {
	const dx = Math.abs(clientX - mouseDownPos.x);
	const dy = Math.abs(clientY - mouseDownPos.y);
	if (!isDragging && (dx > DRAG_THRESHOLD_PX || dy > DRAG_THRESHOLD_PX)) isDragging = true;
	if (isDragging) {
		atDefault = false;
		panelPosition = { x: clientX - dragStart.x, y: clientY - dragStart.y };
	}
}

function handlePointerEnd(clientX: number, clientY: number) {
	const elapsed = Date.now() - mouseDownTime;
	const dx = Math.abs(clientX - mouseDownPos.x);
	const dy = Math.abs(clientY - mouseDownPos.y);

	if (elapsed < CLICK_THRESHOLD_MS && dx < DRAG_THRESHOLD_PX && dy < DRAG_THRESHOLD_PX) {
		isCollapsed = !isCollapsed;
	}

	isDragging = false;
	saveState();
}

// Mouse handlers
function handleHeaderMouseDown(e: MouseEvent) {
	handlePointerStart(e.clientX, e.clientY);
	window.addEventListener("mousemove", handleMouseMove);
	window.addEventListener("mouseup", handleMouseUp);
}

function handleMouseMove(e: MouseEvent) {
	handlePointerMove(e.clientX, e.clientY);
}

function handleMouseUp(e: MouseEvent) {
	window.removeEventListener("mousemove", handleMouseMove);
	window.removeEventListener("mouseup", handleMouseUp);
	handlePointerEnd(e.clientX, e.clientY);
}

// Touch handlers
function handleHeaderTouchStart(e: TouchEvent) {
	if (e.touches.length !== 1) return;
	const touch = e.touches[0]!;
	handlePointerStart(touch.clientX, touch.clientY);
	window.addEventListener("touchmove", handleTouchMove);
	window.addEventListener("touchend", handleTouchEnd);
	window.addEventListener("touchcancel", handleTouchEnd);
}

function handleTouchMove(e: TouchEvent) {
	if (e.touches.length !== 1) return;
	e.preventDefault();
	const touch = e.touches[0]!;
	handlePointerMove(touch.clientX, touch.clientY);
}

function handleTouchEnd(e: TouchEvent) {
	e.preventDefault();
	window.removeEventListener("touchmove", handleTouchMove);
	window.removeEventListener("touchend", handleTouchEnd);
	window.removeEventListener("touchcancel", handleTouchEnd);
	const touch = e.changedTouches[0]!;
	handlePointerEnd(touch.clientX, touch.clientY);
}

function handleClearAll() {
	if (!confirm("Soft-delete all comments?")) {
		return;
	}

	for (const comment of comments.values()) {
		if (comment.deleted) continue;
		const deletedAt = Date.now();
		const updatedComment: Comment = {
			...comment,
			content: "[deleted]",
			deleted: true,
			deletedAt,
			editedAt: deletedAt,
		};
		commentStore.updateComment(updatedComment, isInSession);
		syncUpdatedComment(updatedComment);
	}
}

function handleToggleViewerComments() {
	const newValue = !permissions.viewersCanComment;
	commentStore.updatePermissions({ ...permissions, viewersCanComment: newValue });

	// Sync to Y.js if in collaboration mode
	if (isInSession) {
		getCommentSync()?.updatePermissions({ ...permissions, viewersCanComment: newValue });
	}
}

// Move with the viewer's right edge when the layer panel docks there (DevLog-008-12). The panel
// is positioned inside the viewer container, so convert to window coordinates for the rule.
let stopFollowDock: (() => void) | null = null;
function viewerLeft(): number {
	return document.querySelector(".viewer-container")?.getBoundingClientRect().left ?? 0;
}

onMount(() => {
	loadState();
	window.addEventListener("resize", handleWindowResize);
	stopFollowDock = followViewerRightInset(
		() => (panelPosition.x === -1 ? null : { x: panelPosition.x + viewerLeft(), width: 320 }),
		(x) => {
			panelPosition = { ...panelPosition, x: x - viewerLeft() };
			saveState();
		},
		{ glueOnlyAfterShift: true },
	);
});

onDestroy(() => {
	window.removeEventListener("resize", handleWindowResize);
	stopFollowDock?.();
});
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
{#if visible}
	<div
		class="comment-panel"
		class:collapsed={isCollapsed}
		class:dragging={isDragging}
		bind:this={panelElement}
		style="left: {panelPosition.x}px; top: {panelPosition.y}px; z-index: {$zIndex};{maxHeight === null ? '' : ` max-height: min(600px, ${maxHeight}px);`}"
		onmousedown={() => panelZIndexStore.bringToFront("comments")}
	>
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="panel-header"
			onmousedown={handleHeaderMouseDown}
			ontouchstart={handleHeaderTouchStart}
			role="button"
			tabindex="0"
			aria-expanded={!isCollapsed}
		>
			<h3>Comments ({sortedComments.length})</h3>
			<svg class="chevron-icon" class:rotated={isCollapsed} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
				<polyline points="6 9 12 15 18 9"></polyline>
			</svg>
		</div>

		{#if !isCollapsed}
			<div class="panel-content">
				<!-- Host controls -->
				{#if isHost}
					<div class="host-controls">
						<button
							class="control-btn"
							onclick={handleToggleViewerComments}
							title={permissions.viewersCanComment ? "Disable viewer comments and replies" : "Enable viewer comments and replies"}
						>
							<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
								{#if permissions.viewersCanComment}
									<rect x="3" y="11" width="18" height="11" rx="0" ry="0"></rect>
									<path d="M7 11V7a5 5 0 0 1 9.9-1"></path>
								{:else}
									<rect x="3" y="11" width="18" height="11" rx="0" ry="0"></rect>
									<path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
								{/if}
							</svg>
							{permissions.viewersCanComment ? "Viewers Can Comment/Reply" : "Viewers Cannot Comment/Reply"}
						</button>
						<button
							class="control-btn danger"
							onclick={handleClearAll}
							disabled={sortedComments.length === 0}
							title="Soft-delete all comments"
						>
							<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
								<polyline points="3 6 5 6 21 6"></polyline>
								<path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
							</svg>
							Soft Delete All
						</button>
					</div>
				{/if}

				<div class="comment-list">
					{#if sortedComments.length === 0}
						<div class="empty-state">No comments yet</div>
					{:else}
						<CommentThreadList comments={sortedComments} onGoTo={(x, y) => onRecenterViewport?.(x, y)} />
					{/if}
				</div>
			</div>
		{/if}
	</div>
{/if}

<style>
.comment-panel {
	position: absolute;
	/* Column so a capped height scrolls the content instead of cutting it (DevLog-008-18) */
	display: flex;
	flex-direction: column;
	width: 320px;
	max-height: 600px;
	background: rgba(0, 0, 0, 0.9);
	border: 1px solid #444;
	border-radius: 0;
	box-shadow: 0 4px 6px rgba(0, 0, 0, 0.3);
	overflow: hidden;
	user-select: none;
	font-family: monospace;
	font-size: 12px;
	color: #ccc;
	transition: none;
}

.comment-panel.dragging {
	cursor: move;
	opacity: 0.9;
}

.panel-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 12px;
	border-bottom: 1px solid #444;
	cursor: grab;
}

.panel-header h3 {
	margin: 0;
	font-size: 12px;
	font-weight: normal;
	color: #ccc;
}

.chevron-icon {
	width: 16px;
	height: 16px;
	color: #ccc;
	transition: none;
}

.chevron-icon.rotated {
	transform: rotate(-90deg);
}

.panel-content {
	display: flex;
	flex-direction: column;
	gap: 12px;
	padding: 12px;
	max-height: 540px;
	min-height: 0;
	flex: 0 1 auto;
	overflow-y: auto;
	-webkit-overflow-scrolling: touch;
	overscroll-behavior: contain;
}

.host-controls {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding-bottom: 12px;
	border-bottom: 1px solid #444;
}

.control-btn {
	padding: 8px 12px;
	background: rgba(40, 40, 40, 0.8);
	border: 1px solid #555;
	border-radius: 0;
	color: #ccc;
	font-size: 11px;
	cursor: pointer;
	display: flex;
	align-items: center;
	gap: 6px;
	transition: none;
}

.control-btn:hover:not(:disabled) {
	background: rgba(60, 60, 60, 0.9);
	border-color: #666;
}

.control-btn:disabled {
	opacity: 0.5;
	cursor: not-allowed;
}

.control-btn.danger {
	background: rgba(180, 50, 50, 0.3);
	border-color: rgba(255, 100, 100, 0.3);
}

.control-btn.danger:hover:not(:disabled) {
	background: rgba(200, 60, 60, 0.5);
	border-color: rgba(255, 100, 100, 0.5);
}

.comment-list {
	display: flex;
	flex-direction: column;
	gap: 12px;
}

.empty-state {
	padding: 24px;
	text-align: center;
	color: #888;
	font-size: 11px;
}

.btn-icon {
	width: 12px;
	height: 12px;
	flex-shrink: 0;
}

@media (max-width: 1023px) {
	.comment-panel {
		width: min(320px, calc(100vw - 32px));
		max-height: calc(100vh - 120px);
	}
}
</style>
