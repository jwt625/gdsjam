<script lang="ts">
/**
 * Side-panel "Review" tab (DevLog-010-00): the list of regions, and for the selected one what is
 * uncertain, what to check, the verdict and the comments. Registered only while a list is loaded.
 */
import { onDestroy, onMount, untrack } from "svelte";
import { MAX_COMMENT_CHARS } from "../../lib/comments/utils";
import { KeyboardShortcutManager } from "../../lib/keyboard/KeyboardShortcutManager";
import { FLY_PADDING } from "../../lib/lvs/rendererProbe";
import { groupComments, isReviewed } from "../../lib/review/comments";
import {
	focusLayers,
	layerFocusOn,
	layerKeysInLayout,
	restoreLayers,
} from "../../lib/review/layerFocus";
import { buildReviewResult, resultFileName } from "../../lib/review/result";
import type { ReviewItem, Verdict } from "../../lib/review/types";
import { bboxCenterWorld, bboxToWorld, umPerDbu } from "../../lib/review/units";
import { createCommentController } from "../../lib/viewer/createCommentController";
import type { ViewerRenderer } from "../../lib/viewer/initializeViewerRenderer";
import { commentStore } from "../../stores/commentStore";
import { gdsStore } from "../../stores/gdsStore";
import CommentThreadList from "../comments/CommentThreadList.svelte";
import { lvsRenderer } from "../lvs/lvsIntegration";
import type { SidePanelTabProps } from "../sidepanel/sidePanelRegistry";
import { reviewSession } from "./reviewIntegration";

let { active }: SidePanelTabProps = $props();

const KEYBOARD_OWNER = "ReviewTab";
const VERDICT_LABELS: [Verdict, string, string][] = [
	["ok", "OK", "Looks right as drawn"],
	["wrong", "Wrong", "Needs a change; say what in a comment"],
	["unsure", "Unsure", "Cannot tell"],
];

const session = reviewSession();
const controller = createCommentController({ getRenderer: () => null, getCanvas: () => null });

// of its own, so that effects follow the list and not every keystroke
const list = $derived($session.list);
const items = $derived(list?.items ?? []);
const grouped = $derived(
	groupComments($commentStore.comments, new Set(items.map((item) => item.id))),
);
const reviewedCount = $derived(
	items.filter((item) => isReviewed($session.verdicts.get(item.id), grouped.byItem.get(item.id)))
		.length,
);
const selectedIndex = $derived(items.findIndex((item) => item.id === $session.selectedId));
const um = $derived(umPerDbu($gdsStore.document?.units.database ?? 1e-9));
const otherLayout = $derived.by(() => {
	const expected = $session.list?.layout;
	const name = (file: string) => file.replace(/\.gz$/i, "");
	return expected && $gdsStore.fileName && name(expected) !== name($gdsStore.fileName)
		? expected
		: null;
});
const saveFailed = $derived($session.saveFailed || $commentStore.saveFailed);

/** Why the last "Add" was refused. */
let refused = $state<string | null>(null);
let copyState = $state<"idle" | "copied" | "failed">("idle");
let copyTimer: ReturnType<typeof setTimeout> | undefined;
let listElement = $state<HTMLElement>();

/** Clicked while the layout is still being drawn: zoom when the viewer is ready. */
let waitingZoom = $state<ReviewItem | null>(null);

function zoomTo(item: ReviewItem): void {
	waitingZoom = $lvsRenderer ? null : item;
	$lvsRenderer?.flyTo(bboxToWorld(item.bbox, um), {
		animate: true,
		durationMs: 300,
		padding: FLY_PADDING,
	});
}

$effect(() => {
	if ($lvsRenderer && waitingZoom) zoomTo(waitingZoom);
});

function select(item: ReviewItem | undefined): void {
	if (!item) return;
	if (item.id !== $session.selectedId) {
		refused = null;
		session.select(item.id);
	}
	zoomTo(item);
	requestAnimationFrame(() =>
		listElement?.querySelector(".item.selected")?.scrollIntoView({ block: "nearest" }),
	);
}

function close(): void {
	waitingZoom = null;
	session.select(null);
}

/** Previous / next, from either end when nothing is selected. */
function step(by: 1 | -1): void {
	if (selectedIndex < 0) select(by > 0 ? items[0] : items[items.length - 1]);
	else select(items[selectedIndex + by]);
}

function toggleVerdict(item: ReviewItem, verdict: Verdict): void {
	session.setVerdict(item.id, $session.verdicts.get(item.id) === verdict ? null : verdict);
}

function addComment(item: ReviewItem): void {
	const text = ($session.drafts.get(item.id) ?? "").trim();
	if (!text || text.length > MAX_COMMENT_CHARS) return;
	if (controller.submitComment(text, bboxCenterWorld(item.bbox, um), item.id)) {
		session.setDraft(item.id, "");
		refused = null;
	} else refused = $commentStore.toastMessage ?? "The comment could not be added";
}

function handleDraftKeydown(event: KeyboardEvent, item: ReviewItem): void {
	if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
	event.preventDefault();
	addComment(item);
}

function goTo(worldX: number, worldY: number): void {
	($lvsRenderer as ViewerRenderer | null)?.setViewportCenter(worldX, worldY);
}

function resultJson(now: Date): string {
	const s = session.snapshot();
	if (!s.list) return "";
	const result = buildReviewResult({
		list: s.list,
		source: s.source ?? "",
		layoutFile: $gdsStore.fileName ?? "",
		layoutBytes: $gdsStore.statistics?.fileSizeBytes ?? 0,
		um,
		verdicts: s.verdicts,
		drafts: s.drafts,
		replyDrafts: s.replyDrafts,
		comments: $commentStore.comments,
		now,
	});
	return `${JSON.stringify(result, null, 2)}\n`;
}

function exportJson(): void {
	const now = new Date();
	const url = URL.createObjectURL(new Blob([resultJson(now)], { type: "application/json" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = resultFileName($gdsStore.fileName ?? "layout", now);
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function copyJson(): Promise<void> {
	try {
		await navigator.clipboard.writeText(resultJson(new Date()));
		copyState = "copied";
	} catch (error) {
		console.error("[review] Copy failed:", error);
		copyState = "failed";
	}
	clearTimeout(copyTimer);
	copyTimer = setTimeout(() => (copyState = "idle"), 2000);
}

const formatUm = (value: number) => String(Math.round(value * 1000) / 1000);

const focusedLayers = $derived(
	active && $layerFocusOn ? (items[selectedIndex]?.layers ?? null) : null,
);
// the switch follows the selected item; off, no item or another tab: the layers shown before
$effect(() => {
	void $gdsStore.document;
	const layers = focusedLayers;
	untrack(() => (layers ? focusLayers(layers) : restoreLayers()));
});

onMount(() => {
	KeyboardShortcutManager.registerMany(KEYBOARD_OWNER, [
		{
			id: "review-previous",
			key: "BracketLeft",
			context: () => active,
			callback: () => step(-1),
			description: "Previous review item ([)",
		},
		{
			id: "review-next",
			key: "BracketRight",
			context: () => active,
			callback: () => step(1),
			description: "Next review item (])",
		},
	]);
});

onDestroy(() => {
	KeyboardShortcutManager.unregisterByOwner(KEYBOARD_OWNER);
	clearTimeout(copyTimer);
	restoreLayers();
});
</script>

{#if $session.list}
	<div class="review" data-testid="review-tab">
		<header>
			<div class="title" title="{$session.source ?? ''}{$session.list.created ? `\nCreated ${$session.list.created}` : ''}">
				{$session.list.title}
			</div>
			{#if otherLayout}
				<div class="warn" title="The regions may not fit the open layout" data-testid="review-other-layout">
					Made for {otherLayout}
				</div>
			{/if}
			{#if saveFailed}
				<div class="warn" title="The browser's storage is full or blocked" data-testid="review-save-failed">
					Not saved in this browser. Export before you close or reload the page.
				</div>
			{/if}
			<div class="bar">
				<span
					class="progress"
					title="Items with a verdict or a comment{grouped.general.length > 0 ? `\nGeneral comments: ${grouped.general.length}` : ''}"
					data-testid="review-progress">{reviewedCount} of {items.length} reviewed</span
				>
				<button type="button" title="Previous item ([)" aria-label="Previous item" disabled={selectedIndex === 0} onclick={() => step(-1)} data-testid="review-previous">
					<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6" /></svg>
				</button>
				<button type="button" title="Next item (])" aria-label="Next item" disabled={selectedIndex === items.length - 1} onclick={() => step(1)} data-testid="review-next">
					<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" /></svg>
				</button>
				<span class="end">
					<button type="button" title="Copy the same JSON to the clipboard" onclick={copyJson} data-testid="review-copy">
						{copyState === "copied" ? "Copied" : copyState === "failed" ? "Copy failed" : "Copy"}
					</button>
					<button type="button" title="Download all verdicts and comments, also general comments and text not added yet" onclick={exportJson} data-testid="review-export">
						Export JSON
					</button>
				</span>
			</div>
		</header>

		<ol bind:this={listElement}>
			{#each items as item, index (item.id)}
				{@const selected = index === selectedIndex}
				{@const verdict = $session.verdicts.get(item.id)}
				{@const comments = grouped.byItem.get(item.id) ?? []}
				{@const liveCount = comments.filter((c) => !c.deleted).length}
				{@const draft = $session.drafts.get(item.id) ?? ""}
				<li class="item" class:selected data-testid="review-item">
					<div class="row">
						<button type="button" class="head" aria-expanded={selected} title={selected ? "Zoom to this region again" : "Zoom to this region"} onclick={() => select(item)} data-testid="review-item-head">
							<span class="number">{index + 1}</span>
							<span class="name">{item.title}</span>
							{#if draft.trim()}<span class="tag draft" title="Text typed but not added">draft</span>{/if}
							{#if liveCount > 0}<span class="tag" title={liveCount === 1 ? "1 comment" : `${liveCount} comments`}>{liveCount}</span>{/if}
							{#if verdict}<span class="tag {verdict}">{VERDICT_LABELS.find(([v]) => v === verdict)?.[1]}</span>{/if}
						</button>
						{#if selected}
							<button type="button" class="close" title="Close this item; comments placed on the layout are then general" aria-label="Close this item" onclick={close} data-testid="review-close-item">
								<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg>
							</button>
						{/if}
					</div>
					{#if selected}
						<div class="body" data-testid="review-item-body">
							<dl>
								<dt>Uncertain</dt>
								<dd>{item.uncertain}</dd>
								<dt>Check</dt>
								<dd class="check">{item.check}</dd>
								{#if item.repeats}
									<dt>Repeats</dt>
									<dd>{item.repeats}</dd>
								{/if}
								<dt>Region</dt>
								<dd class="muted" title="In µm, layout coordinates">
									x {formatUm(item.bbox[0])} to {formatUm(item.bbox[2])}, y {formatUm(item.bbox[1])} to {formatUm(item.bbox[3])} µm
								</dd>
							</dl>

							{#if item.layers.length > 0}
								{@const shown = layerKeysInLayout(item.layers).length}
								<button
									type="button"
									class="layers"
									class:on={$layerFocusOn}
									role="switch"
									aria-checked={$layerFocusOn}
									disabled={shown === 0}
									title={shown === 0
										? `None of these layers is in the layout: ${item.layers.join(", ")}`
										: `Layers ${item.layers.join(", ")}\nStays on for every item you open; turn it off to bring back the layers shown before`}
									onclick={() => layerFocusOn.update((on) => !on)}
									data-testid="review-layers"
								>
									<span class="track" aria-hidden="true"></span>Show only these layers
								</button>
							{/if}

							<div class="verdicts" role="group" aria-label="Verdict">
								{#each VERDICT_LABELS as [value, label, tip] (value)}
									<button type="button" class={value} class:on={verdict === value} aria-pressed={verdict === value} title={verdict === value ? "Click to clear" : tip} onclick={() => toggleVerdict(item, value)} data-testid="review-verdict-{value}">{label}</button>
								{/each}
							</div>

							{#if comments.length > 0}
								<div class="comments" data-testid="review-comments">
									<CommentThreadList {comments} onGoTo={goTo} drafts={$session.replyDrafts} onDraft={(id, text) => session.setReplyDraft(id, text)} />
								</div>
							{/if}

							<textarea
								rows="3"
								placeholder="Comment"
								title="Enter adds the comment, Shift+Enter starts a new line. To point at an exact spot, press C and click on the layout."
								value={draft}
								oninput={(e) => session.setDraft(item.id, e.currentTarget.value)}
								onkeydown={(e) => handleDraftKeydown(e, item)}
								data-testid="review-draft"
							></textarea>
							<div class="bar">
								{#if draft.trim().length > MAX_COMMENT_CHARS}
									<span class="warn">{draft.trim().length} of {MAX_COMMENT_CHARS} characters</span>
								{:else if refused}
									<span class="warn" data-testid="review-refused">{refused}</span>
								{/if}
								<span class="end">
									<button type="button" title="Add the comment at the centre of the region (Enter)" disabled={!draft.trim() || draft.trim().length > MAX_COMMENT_CHARS} onclick={() => addComment(item)} data-testid="review-add-comment">Add comment</button>
								</span>
							</div>
						</div>
					{/if}
				</li>
			{/each}
		</ol>
	</div>
{/if}

<style>
	.review {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}
	header {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 8px 10px;
		border-bottom: 1px solid #2a2a2a;
	}
	.title {
		color: #ddd;
		overflow-wrap: anywhere;
	}
	.bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
	}
	.progress {
		margin-right: 4px;
		color: #999;
	}
	.end {
		display: flex;
		gap: 4px;
		margin-left: auto;
	}
	.warn {
		color: #ef9a9a;
		overflow-wrap: anywhere;
	}
	button {
		border: 1px solid #3a3a3a;
		border-radius: 0;
		background: #1e1e1e;
		color: #ccc;
		padding: 3px 7px;
		font: inherit;
		cursor: pointer;
	}
	button:hover:not(:disabled) {
		background: #2b2b2b;
		color: #fff;
	}
	button:disabled {
		opacity: 0.4;
		cursor: default;
	}
	button:focus-visible,
	textarea:focus-visible {
		outline: 1px solid #4a9eff;
		outline-offset: -1px;
	}
	svg {
		display: block;
		width: 12px;
		height: 12px;
		margin: 2px 0;
		fill: none;
		stroke: currentColor;
		stroke-width: 2;
		stroke-linecap: square;
	}
	ol {
		flex: 1;
		min-height: 0;
		margin: 0;
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}
	.item {
		border-bottom: 1px solid #242424;
	}
	.item.selected {
		background: #1b1f26;
	}
	.row {
		display: flex;
	}
	.item.selected .row {
		background: rgba(74, 158, 255, 0.22);
	}
	.head {
		display: flex;
		flex: 1;
		min-width: 0;
		align-items: baseline;
		gap: 6px;
		padding: 6px 10px;
		border: 0;
		background: none;
		text-align: left;
	}
	.head:hover:not(:disabled) {
		background: rgba(255, 255, 255, 0.05);
	}
	.item.selected .head {
		color: #fff;
	}
	.head .number {
		min-width: 2ch;
		color: #888;
		text-align: right;
	}
	.item.selected .head .number {
		color: #fff;
	}
	.name {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.close {
		border: 0;
		background: none;
	}
	.tag {
		padding: 0 5px;
		background: rgba(255, 255, 255, 0.1);
		color: #bbb;
		font-size: 11px;
		white-space: nowrap;
	}
	.tag.ok,
	.verdicts .ok.on,
	.verdicts .ok.on:hover:not(:disabled) {
		background: rgba(102, 187, 106, 0.22);
		color: #a5d6a7;
	}
	.tag.wrong,
	.verdicts .wrong.on,
	.verdicts .wrong.on:hover:not(:disabled) {
		background: rgba(239, 83, 80, 0.24);
		color: #ef9a9a;
	}
	.tag.unsure,
	.tag.draft,
	.verdicts .unsure.on,
	.verdicts .unsure.on:hover:not(:disabled) {
		background: rgba(255, 202, 40, 0.2);
		color: #ffe082;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 8px 10px 10px;
		user-select: text;
	}
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 4px 8px;
		margin: 0;
		line-height: 1.45;
	}
	dt {
		color: #888;
	}
	dd {
		margin: 0;
		min-width: 0;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}
	.check {
		color: #fff;
	}
	.muted {
		color: #999;
	}
	.layers {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
	}
	.track {
		width: 22px;
		height: 12px;
		box-sizing: border-box;
		border: 1px solid #7a828c;
		background: linear-gradient(#7a828c, #7a828c) 1px center / 8px 8px no-repeat;
	}
	.layers.on .track {
		border-color: #4fc3f7;
		background: linear-gradient(#4fc3f7, #4fc3f7) 11px center / 8px 8px no-repeat;
	}
	.layers.on,
	.layers.on:hover:not(:disabled) {
		background: #24384a;
		color: #fff;
	}
	.verdicts {
		display: flex;
	}
	.verdicts button {
		flex: 1;
	}
	.verdicts button + button {
		border-left: 0;
	}
	.comments {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	textarea {
		box-sizing: border-box;
		width: 100%;
		min-height: 48px;
		resize: vertical;
		border: 1px solid #3a3a3a;
		border-radius: 0;
		background: #0f0f0f;
		color: #ddd;
		padding: 6px;
		font: inherit;
	}
</style>
