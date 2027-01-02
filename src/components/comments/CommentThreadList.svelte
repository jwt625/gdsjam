<script lang="ts">
/**
 * Comment threads with fold, go to, reply and delete. Used by the comment panel and by the review
 * tab (DevLog-010-00).
 */
import type { Comment } from "../../lib/collaboration/types";
import { formatTimestamp, MAX_COMMENT_CHARS, MAX_COMMENTS } from "../../lib/comments/utils";
import { generateUUID } from "../../lib/utils/uuid";
import { collaborationStore } from "../../stores/collaborationStore";
import { commentStore } from "../../stores/commentStore";

interface Props {
	/** Oldest first. */
	comments: Comment[];
	onGoTo: (worldX: number, worldY: number) => void;
	/** Unsent replies by parent comment id, kept by the caller together with `onDraft`. */
	drafts?: ReadonlyMap<string, string>;
	onDraft?: (commentId: string, text: string) => void;
}

interface ThreadRow {
	comment: Comment;
	depth: number;
	childCount: number;
	descendantCount: number;
}

const { comments, onGoTo, drafts, onDraft }: Props = $props();

const permissions = $derived($commentStore.permissions);
const isInSession = $derived($collaborationStore.isInSession);
const isHost = $derived($collaborationStore.isHost);
const sessionManager = $derived($collaborationStore.sessionManager);
const currentUserId = $derived.by(() => {
	// read again when comments change: the id is created with the first comment
	void comments;
	return isInSession
		? ($collaborationStore.userId ?? "")
		: localStorage.getItem("gdsjam_userId") || "";
});

// Timestamp display mode
let showAbsoluteTime = $state(false);

// Thread UI state
let collapsedCommentIds = $state<Set<string>>(new Set());
let replyingToCommentId = $state<string | null>(null);
/** Unsent replies when the parent does not keep them. */
let localDrafts = $state<Record<string, string>>({});

const commentIds = $derived(new Set(comments.map((comment) => comment.id)));

const childrenByParentId = $derived(
	(() => {
		const children = new Map<string, Comment[]>();
		for (const comment of comments) {
			if (!comment.parentId) continue;
			const existing = children.get(comment.parentId) ?? [];
			existing.push(comment);
			children.set(comment.parentId, existing);
		}
		return children;
	})(),
);

const descendantCountById = $derived(
	(() => {
		const memo = new Map<string, number>();
		const countDescendants = (commentId: string): number => {
			const cached = memo.get(commentId);
			if (cached !== undefined) return cached;
			const children = childrenByParentId.get(commentId) ?? [];
			let total = children.length;
			for (const child of children) {
				total += countDescendants(child.id);
			}
			memo.set(commentId, total);
			return total;
		};

		for (const comment of comments) {
			countDescendants(comment.id);
		}
		return memo;
	})(),
);

const threadRows = $derived(
	(() => {
		const rows: ThreadRow[] = [];
		const roots = comments.filter(
			(comment) => !comment.parentId || !commentIds.has(comment.parentId),
		);

		const walk = (comment: Comment, depth: number) => {
			const childCount = (childrenByParentId.get(comment.id) ?? []).length;
			rows.push({
				comment,
				depth,
				childCount,
				descendantCount: descendantCountById.get(comment.id) ?? 0,
			});

			if (collapsedCommentIds.has(comment.id)) return;
			for (const child of childrenByParentId.get(comment.id) ?? []) {
				walk(child, depth + 1);
			}
		};

		for (const root of roots) {
			walk(root, 0);
		}

		return rows;
	})(),
);

function getCurrentUserInfo(): { userId: string; authorName: string; authorColor: string } | null {
	if (isInSession) {
		const userId = currentUserId;
		if (!userId) return null;
		const currentUser = $collaborationStore.connectedUsers.find((u) => u.id === userId);
		return {
			userId,
			authorName: currentUser?.displayName || "Anonymous",
			authorColor: currentUser?.color || "#888888",
		};
	}

	let userId = localStorage.getItem("gdsjam_userId");
	if (!userId) {
		userId = generateUUID();
		localStorage.setItem("gdsjam_userId", userId);
	}

	return {
		userId,
		authorName: "You",
		authorColor: "#4ECDC4",
	};
}

function canCurrentUserComment(): boolean {
	if (!isInSession) return true;
	if (isHost) return true;
	return permissions.viewersCanComment;
}

function getCommentSync() {
	return sessionManager?.getCommentSync() ?? null;
}

function syncUpdatedComment(comment: Comment): void {
	if (!isInSession) return;
	getCommentSync()?.updateComment(comment);
}

function toggleFold(commentId: string): void {
	const next = new Set(collapsedCommentIds);
	if (next.has(commentId)) {
		next.delete(commentId);
	} else {
		next.add(commentId);
	}
	collapsedCommentIds = next;
}

function handleSoftDeleteComment(commentId: string): void {
	const comment = $commentStore.comments.get(commentId);
	if (!comment || comment.deleted) return;

	const needsConfirmation = comment.content.length > 140;
	if (needsConfirmation && !confirm("Delete this comment?")) {
		return;
	}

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

function handleDeleteThread(rootId: string): void {
	if (!isHost) return;
	if (!confirm("Delete this whole thread?")) return;

	for (const comment of $commentStore.comments.values()) {
		if (comment.rootId !== rootId || comment.deleted) continue;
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

function startReply(commentId: string): void {
	if (!canCurrentUserComment()) {
		commentStore.showToast("Commenting is disabled by the host");
		return;
	}
	replyingToCommentId = commentId;
}

function setDraft(commentId: string, text: string): void {
	if (onDraft) onDraft(commentId, text);
	else localDrafts = { ...localDrafts, [commentId]: text };
}

function draftOf(commentId: string): string {
	return (drafts ? drafts.get(commentId) : localDrafts[commentId]) ?? "";
}

function cancelReply(commentId: string): void {
	replyingToCommentId = null;
	setDraft(commentId, "");
}

function submitReply(parentComment: Comment): void {
	const trimmed = draftOf(parentComment.id).trim();
	if (!trimmed) return;
	if (trimmed.length > MAX_COMMENT_CHARS) {
		commentStore.showToast(`Comment is too long (${MAX_COMMENT_CHARS} character max)`);
		return;
	}
	if ($commentStore.comments.size >= MAX_COMMENTS) {
		commentStore.showToast(`Comment limit reached (${MAX_COMMENTS} comments maximum)`);
		return;
	}

	const userInfo = getCurrentUserInfo();
	if (!userInfo) return;

	if (isInSession) {
		if (!isHost && !permissions.viewersCanComment) {
			commentStore.showToast("Commenting is disabled by the host");
			return;
		}
		if (!commentStore.checkRateLimit(userInfo.userId, isHost)) {
			const rateLimit = isHost ? "10 seconds" : "1 minute";
			commentStore.showToast(
				`Please wait before posting another comment (${rateLimit} rate limit)`,
			);
			return;
		}
	}

	const replyComment: Comment = {
		id: generateUUID(),
		authorId: userInfo.userId,
		authorName: userInfo.authorName,
		authorColor: userInfo.authorColor,
		content: trimmed,
		worldX: parentComment.worldX,
		worldY: parentComment.worldY,
		createdAt: Date.now(),
		editedAt: null,
		parentId: parentComment.id,
		rootId: parentComment.rootId,
		deleted: false,
		deletedAt: null,
		...(parentComment.reviewItemId ? { reviewItemId: parentComment.reviewItemId } : {}),
	};

	commentStore.addComment(replyComment, isInSession);
	if (isInSession) {
		getCommentSync()?.addComment(replyComment);
	}

	cancelReply(parentComment.id);
}
</script>

{#each threadRows as row (row.comment.id)}
	{@const comment = row.comment}
	<div class="comment-item" style="margin-left: {Math.min(row.depth, 10) * 14}px;">
		<div class="comment-header">
			<div class="header-left">
				{#if row.childCount > 0}
					<button
						class="fold-btn"
						onclick={() => toggleFold(comment.id)}
						title={collapsedCommentIds.has(comment.id) ? "Unfold replies" : "Fold replies"}
					>
						{collapsedCommentIds.has(comment.id) ? "+" : "-"}
					</button>
				{/if}
				<span class="author" style="color: {comment.authorColor}">{comment.authorName}</span>
			</div>
			<span
				class="timestamp"
				onclick={() => { showAbsoluteTime = !showAbsoluteTime; }}
				onkeydown={(e) => e.key === 'Enter' && (showAbsoluteTime = !showAbsoluteTime)}
				role="button"
				tabindex="0"
				title="Click to toggle between absolute and relative time"
			>
				{formatTimestamp(comment.createdAt, showAbsoluteTime ? "absolute" : "relative")}
			</span>
		</div>

		<div class="comment-text" class:deleted={comment.deleted}>{comment.content}</div>

		<div class="comment-actions">
			<button
				class="action-btn"
				onclick={() => onGoTo(comment.worldX, comment.worldY)}
				title="Recenter viewport to this thread anchor"
			>
				<svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
					<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path>
					<circle cx="12" cy="10" r="3"></circle>
				</svg>
				Go to
			</button>

			<button
				class="action-btn"
				onclick={() => startReply(comment.id)}
				disabled={!canCurrentUserComment()}
				title={canCurrentUserComment() ? "Reply to this comment" : "Replies are disabled by host"}
			>
				Reply
			</button>

			{#if row.descendantCount > 0}
				<span class="thread-meta">{row.descendantCount} replies</span>
			{/if}

			{#if isHost || comment.authorId === currentUserId}
				<button
					class="action-btn delete"
					onclick={() => handleSoftDeleteComment(comment.id)}
					disabled={comment.deleted}
					title="Soft-delete comment"
				>
					Delete
				</button>
			{/if}

			{#if isHost && comment.parentId === null}
				<button
					class="action-btn danger"
					onclick={() => handleDeleteThread(comment.rootId)}
					title="Host: soft-delete whole thread"
				>
					Delete Thread
				</button>
			{/if}
		</div>

		{#if replyingToCommentId === comment.id || (drafts && draftOf(comment.id))}
			<div class="reply-composer">
				<textarea
					value={draftOf(comment.id)}
					oninput={(e) => setDraft(comment.id, e.currentTarget.value)}
					maxlength={MAX_COMMENT_CHARS}
					placeholder="Write a reply..."
					rows="3"
				></textarea>
				<div class="reply-actions">
					<button class="action-btn" onclick={() => submitReply(comment)}>
						Post Reply
					</button>
					<button class="action-btn" onclick={() => cancelReply(comment.id)}>
						Cancel
					</button>
				</div>
			</div>
		{/if}
	</div>
{/each}

<style>
.comment-item {
	padding: 10px;
	background: rgba(20, 20, 20, 0.6);
	border: 1px solid #333;
	border-radius: 0;
}

.comment-item:hover {
	background: rgba(255, 255, 255, 0.05);
}

.comment-header {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	margin-bottom: 6px;
}

.header-left {
	display: flex;
	align-items: center;
	gap: 6px;
	min-width: 0;
}

.fold-btn {
	width: 18px;
	height: 18px;
	padding: 0;
	background: rgba(50, 50, 50, 0.9);
	border: 1px solid #555;
	border-radius: 0;
	color: #ccc;
	font-size: 11px;
	cursor: pointer;
}

.author {
	font-size: 11px;
	font-weight: 600;
}

.timestamp {
	font-size: 10px;
	color: #888;
	cursor: pointer;
	white-space: nowrap;
	flex-shrink: 0;
}

.timestamp:hover {
	color: #aaa;
}

.comment-text {
	font-size: 11px;
	color: #aaa;
	line-height: 1.4;
	white-space: pre-wrap;
	word-wrap: break-word;
	margin-bottom: 8px;
}

.comment-text.deleted {
	color: #777;
	font-style: italic;
}

.comment-actions {
	display: flex;
	gap: 8px;
	flex-wrap: wrap;
}

.thread-meta {
	display: inline-flex;
	align-items: center;
	color: #888;
	font-size: 10px;
}

.action-btn {
	padding: 4px 8px;
	background: rgba(40, 40, 40, 0.6);
	border: 1px solid #444;
	border-radius: 0;
	color: #aaa;
	font-size: 10px;
	cursor: pointer;
	display: flex;
	align-items: center;
	gap: 4px;
	transition: none;
}

.action-btn:hover:not(:disabled) {
	background: rgba(60, 60, 60, 0.8);
	border-color: #555;
	color: #ccc;
}

.action-btn:disabled {
	opacity: 0.5;
	cursor: not-allowed;
}

.action-btn.delete {
	background: rgba(120, 40, 40, 0.35);
	border-color: rgba(255, 100, 100, 0.25);
}

.action-btn.danger {
	background: rgba(140, 45, 45, 0.45);
	border-color: rgba(255, 110, 110, 0.35);
}

.reply-composer {
	margin-top: 8px;
	padding-top: 8px;
	border-top: 1px solid #333;
}

.reply-composer textarea {
	width: 100%;
	resize: vertical;
	min-height: 56px;
	background: rgba(10, 10, 10, 0.9);
	border: 1px solid #444;
	border-radius: 0;
	color: #ccc;
	font-family: monospace;
	font-size: 11px;
	padding: 6px;
	box-sizing: border-box;
}

.reply-actions {
	display: flex;
	gap: 8px;
	margin-top: 6px;
}

.btn-icon {
	width: 12px;
	height: 12px;
	flex-shrink: 0;
}
</style>
