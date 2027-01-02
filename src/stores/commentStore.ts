/**
 * Comment Store - Manages floating comments state and persistence
 *
 * Storage Strategy:
 * - Solo mode: localStorage with key `gdsjam_comments_${fileName}_${fileSize}`
 * - Collaboration: Y.js shared array `comments`
 *
 * Permissions:
 * - Solo mode: Full access (no restrictions)
 * - Collaboration: Host controls viewer permissions, rate limiting enforced
 */

import { get, writable } from "svelte/store";
import type { Comment, CommentPermissions } from "../lib/collaboration/types";
import type {
	CommentDisplayState,
	CommentStoreState,
	CommentWithDisplayState,
} from "../lib/comments/types";

const STORAGE_KEY_PREFIX = "gdsjam_comments_";
const DEFAULT_PERMISSIONS: CommentPermissions = {
	viewersCanComment: true,
	viewerRateLimit: 1, // 1 comment per minute
	hostRateLimit: 1, // 1 comment per 10 seconds
};
const TOAST_DURATION_MS = 3000; // 3 seconds

let toastTimeout: ReturnType<typeof setTimeout> | null = null;

function normalizeComment(raw: Comment): Comment {
	const parentId = raw.parentId ?? null;
	const rootId = raw.rootId ?? raw.id;
	return {
		...raw,
		parentId,
		rootId,
		deleted: raw.deleted ?? false,
		deletedAt: raw.deletedAt ?? null,
	};
}

/** Review comments start small: a preview bubble would cover the region under review. */
function initialDisplayState(comment: Comment): CommentDisplayState {
	return comment.reviewItemId ? "minimal" : "preview";
}

function toPersistableComments(
	comments: Map<string, CommentWithDisplayState>,
): Map<string, Comment> {
	return new Map(
		Array.from(comments.entries()).map(([id, c]) => {
			// eslint-disable-next-line @typescript-eslint/no-unused-vars
			const { displayState, ...commentData } = c;
			return [id, commentData as Comment];
		}),
	);
}

/**
 * Create the comment store
 */
function createCommentStore() {
	const initialState: CommentStoreState = {
		comments: new Map(),
		commentModeActive: false,
		allCommentsVisible: true,
		previousVisibilityState: true,
		rateLimits: new Map(),
		permissions: { ...DEFAULT_PERMISSIONS },
		fileIdentifier: null,
		toastMessage: null,
		saveFailed: false,
	};

	const { subscribe, set, update } = writable<CommentStoreState>(initialState);

	/** Deferred: saving runs inside `update` callbacks, whose result would overwrite this. */
	const reportSave = (ok: boolean) =>
		queueMicrotask(() => {
			if (get({ subscribe }).saveFailed === ok) update((state) => ({ ...state, saveFailed: !ok }));
			if (!ok)
				commentStore.showToast(
					"Comments could not be saved in this browser (storage full or blocked)",
				);
		});

	return {
		subscribe,

		/**
		 * Initialize for a new file
		 * Only reinitializes if fileIdentifier has changed (different file)
		 */
		initializeForFile: (fileName: string, fileSize: number) => {
			const fileIdentifier = `${fileName}_${fileSize}`;
			// Already initialized: reading again would drop comments that could not be saved
			if (get({ subscribe }).fileIdentifier === fileIdentifier) return;

			update((state) => {
				return {
					...state,
					fileIdentifier,
					comments: new Map(),
					commentModeActive: false,
					allCommentsVisible: true,
					previousVisibilityState: true,
					rateLimits: new Map(),
					saveFailed: false,
				};
			});

			// Load from localStorage (solo mode)
			commentStore.loadFromLocalStorage(fileIdentifier);
		},

		/**
		 * Initialize for collaboration session
		 * Note: Does NOT clear comments - Y.js sync will populate them via syncFromYjs
		 * Only reinitializes if fileIdentifier has changed (different file)
		 */
		initializeForSession: (fileHash: string, permissions: CommentPermissions) => {
			update((state) => {
				// Skip if already initialized for this file
				if (state.fileIdentifier === fileHash) {
					// Just update permissions, don't reset anything else
					return {
						...state,
						permissions,
					};
				}

				return {
					...state,
					fileIdentifier: fileHash,
					comments: new Map(), // Clear comments only when switching files
					commentModeActive: false,
					allCommentsVisible: true,
					previousVisibilityState: true,
					rateLimits: new Map(),
					permissions,
				};
			});
		},

		/**
		 * Load comments from localStorage (solo mode only)
		 */
		loadFromLocalStorage: (fileIdentifier: string) => {
			try {
				const key = `${STORAGE_KEY_PREFIX}${fileIdentifier}`;
				const stored = localStorage.getItem(key);
				if (!stored) return;

				const commentsArray: Comment[] = JSON.parse(stored);
				// Add default display state when loading
				const commentsMap = new Map(
					commentsArray.map((c) => {
						const normalized = normalizeComment(c);
						return [
							normalized.id,
							{ ...normalized, displayState: initialDisplayState(normalized) },
						] as const;
					}),
				);

				update((state) => ({
					...state,
					comments: commentsMap,
				}));
			} catch (error) {
				console.error("[commentStore] Failed to load from localStorage:", error);
			}
		},

		/**
		 * Save comments to localStorage (solo mode only)
		 */
		saveToLocalStorage: (fileIdentifier: string, comments: Map<string, Comment>) => {
			try {
				const key = `${STORAGE_KEY_PREFIX}${fileIdentifier}`;
				const commentsArray = Array.from(comments.values());
				localStorage.setItem(key, JSON.stringify(commentsArray));
				reportSave(true);
			} catch (error) {
				console.error("[commentStore] Failed to save to localStorage:", error);
				reportSave(false);
			}
		},

		/**
		 * Sync comments from Y.js (collaboration mode)
		 * Merges Y.js comments with local state, preserving display states for existing comments
		 */
		syncFromYjs: (comments: Comment[]) => {
			update((state) => {
				const newCommentsMap = new Map<string, CommentWithDisplayState>();

				// Merge Y.js comments with existing local state
				for (const comment of comments) {
					const normalized = normalizeComment(comment);
					const existingComment = state.comments.get(normalized.id);
					if (existingComment) {
						// Preserve display state for existing comments
						newCommentsMap.set(normalized.id, {
							...normalized,
							displayState: existingComment.displayState,
						});
					} else {
						// New comment - default to preview state
						newCommentsMap.set(normalized.id, {
							...normalized,
							displayState: initialDisplayState(normalized),
						});
					}
				}

				return {
					...state,
					comments: newCommentsMap,
				};
			});
		},

		/**
		 * Sync permissions from Y.js (collaboration mode)
		 */
		syncPermissionsFromYjs: (permissions: CommentPermissions) => {
			update((state) => {
				return {
					...state,
					permissions,
				};
			});
		},

		/**
		 * Toggle comment mode on/off
		 */
		toggleCommentMode: () => {
			update((state) => {
				const newMode = !state.commentModeActive;
				return {
					...state,
					commentModeActive: newMode,
				};
			});
		},

		/**
		 * Set comment mode explicitly
		 */
		setCommentMode: (active: boolean) => {
			update((state) => ({
				...state,
				commentModeActive: active,
			}));
		},

		/**
		 * Add a new comment
		 */
		addComment: (comment: Comment, isCollaboration: boolean = false) => {
			update((state) => {
				const newComments = new Map(state.comments);
				const normalized = normalizeComment(comment);
				// Add default display state
				const commentWithState: CommentWithDisplayState = {
					...normalized,
					displayState: initialDisplayState(normalized),
				};
				newComments.set(normalized.id, commentWithState);

				// Save to localStorage if solo mode (without displayState)
				if (!isCollaboration && state.fileIdentifier) {
					const commentsForStorage = toPersistableComments(newComments);
					commentStore.saveToLocalStorage(state.fileIdentifier, commentsForStorage);
				}

				return {
					...state,
					comments: newComments,
				};
			});
		},

		/**
		 * Delete a comment
		 */
		deleteComment: (commentId: string, isCollaboration: boolean = false) => {
			update((state) => {
				const newComments = new Map(state.comments);
				newComments.delete(commentId);

				// Save to localStorage if solo mode (without displayState)
				if (!isCollaboration && state.fileIdentifier) {
					const commentsForStorage = toPersistableComments(newComments);
					commentStore.saveToLocalStorage(state.fileIdentifier, commentsForStorage);
				}

				return {
					...state,
					comments: newComments,
				};
			});
		},

		/**
		 * Update a comment (for thread operations / edits / soft delete sync)
		 */
		updateComment: (comment: Comment, isCollaboration: boolean = false) => {
			update((state) => {
				const existing = state.comments.get(comment.id);
				if (!existing) return state;

				const normalized = normalizeComment(comment);
				const newComments = new Map(state.comments);
				newComments.set(normalized.id, {
					...normalized,
					displayState: existing.displayState,
				});

				if (!isCollaboration && state.fileIdentifier) {
					commentStore.saveToLocalStorage(state.fileIdentifier, toPersistableComments(newComments));
				}

				return {
					...state,
					comments: newComments,
				};
			});
		},

		/**
		 * Soft-delete a single comment by ID.
		 */
		softDeleteComment: (commentId: string, isCollaboration: boolean = false) => {
			update((state) => {
				const existing = state.comments.get(commentId);
				if (!existing || existing.deleted) return state;

				const newComments = new Map(state.comments);
				newComments.set(commentId, {
					...existing,
					content: "[deleted]",
					deleted: true,
					deletedAt: Date.now(),
					editedAt: Date.now(),
				});

				if (!isCollaboration && state.fileIdentifier) {
					commentStore.saveToLocalStorage(state.fileIdentifier, toPersistableComments(newComments));
				}

				return {
					...state,
					comments: newComments,
				};
			});
		},

		/**
		 * Update comment display state (local UI only, not persisted)
		 */
		updateCommentDisplayState: (commentId: string, displayState: CommentDisplayState) => {
			update((state) => {
				const comment = state.comments.get(commentId);
				if (!comment) return state;

				const updatedComment = { ...comment, displayState };
				const newComments = new Map(state.comments);
				newComments.set(commentId, updatedComment);

				return {
					...state,
					comments: newComments,
				};
			});
		},

		/**
		 * Cycle comment display state:
		 * - For short comments (≤140 chars): minimal -> preview -> minimal
		 * - For long comments (>140 chars): minimal -> preview -> full -> minimal
		 */
		cycleDisplayState: (commentId: string) => {
			update((state) => {
				const comment = state.comments.get(commentId);
				if (!comment) return state;

				const isShortComment = comment.content.length <= 140;
				let newState: CommentDisplayState;

				switch (comment.displayState) {
					case "minimal":
						newState = "preview";
						break;
					case "preview":
						// Skip "full" state for short comments
						newState = isShortComment ? "minimal" : "full";
						break;
					case "full":
						newState = "minimal";
						break;
					default:
						newState = "preview";
				}

				const updatedComment = { ...comment, displayState: newState };
				const newComments = new Map(state.comments);
				newComments.set(commentId, updatedComment);

				return {
					...state,
					comments: newComments,
				};
			});
		},

		/**
		 * Toggle all comments visibility
		 */
		toggleAllCommentsVisibility: () => {
			update((state) => {
				const newVisibility = !state.allCommentsVisible;
				return {
					...state,
					allCommentsVisible: newVisibility,
				};
			});
		},

		/**
		 * Set all comments visibility (for hold `c` temporary peek)
		 */
		setAllCommentsVisibility: (visible: boolean, savePrevious: boolean = false) => {
			update((state) => {
				const updates: Partial<CommentStoreState> = {
					allCommentsVisible: visible,
				};

				if (savePrevious) {
					updates.previousVisibilityState = state.allCommentsVisible;
				}

				return {
					...state,
					...updates,
				};
			});
		},

		/**
		 * Restore previous visibility state (after hold `c` release)
		 */
		restorePreviousVisibility: () => {
			update((state) => ({
				...state,
				allCommentsVisible: state.previousVisibilityState,
			}));
		},

		/**
		 * Check rate limit for a user
		 * Returns true if user can comment, false if rate limited
		 */
		checkRateLimit: (userId: string, isHost: boolean): boolean => {
			let canComment = true;

			update((state) => {
				const now = Date.now();
				const rateLimit = isHost
					? state.permissions.hostRateLimit
					: state.permissions.viewerRateLimit;
				const windowMs = isHost ? 10000 : 60000; // 10s for host, 60s for viewer

				// Get or create rate limit state
				let rateLimitState = state.rateLimits.get(userId);
				if (!rateLimitState) {
					rateLimitState = {
						userId,
						recentComments: [],
						lastViolation: null,
					};
				}

				// Filter out old timestamps outside the window
				const recentComments = rateLimitState.recentComments.filter(
					(timestamp) => now - timestamp < windowMs,
				);

				// Check if rate limit exceeded
				if (recentComments.length >= rateLimit) {
					canComment = false;
					rateLimitState.lastViolation = now;
				} else {
					// Add current timestamp
					recentComments.push(now);
				}

				// Update rate limit state
				const newRateLimits = new Map(state.rateLimits);
				newRateLimits.set(userId, {
					...rateLimitState,
					recentComments,
				});

				return {
					...state,
					rateLimits: newRateLimits,
				};
			});

			return canComment;
		},

		/**
		 * Update permissions (host only, collaboration mode)
		 */
		updatePermissions: (permissions: Partial<CommentPermissions>) => {
			update((state) => ({
				...state,
				permissions: {
					...state.permissions,
					...permissions,
				},
			}));
		},

		/**
		 * Show toast notification
		 */
		showToast: (message: string) => {
			// Clear any existing timeout
			if (toastTimeout) {
				clearTimeout(toastTimeout);
			}

			update((state) => ({
				...state,
				toastMessage: message,
			}));

			// Auto-hide after duration
			toastTimeout = setTimeout(() => {
				update((state) => ({
					...state,
					toastMessage: null,
				}));
				toastTimeout = null;
			}, TOAST_DURATION_MS);
		},

		/**
		 * Hide toast notification
		 */
		hideToast: () => {
			if (toastTimeout) {
				clearTimeout(toastTimeout);
				toastTimeout = null;
			}
			update((state) => ({
				...state,
				toastMessage: null,
			}));
		},

		/**
		 * Reset store (clear all data)
		 */
		reset: () => {
			// Clear toast timeout
			if (toastTimeout) {
				clearTimeout(toastTimeout);
				toastTimeout = null;
			}
			set(initialState);
		},
	};
}

export const commentStore = createCommentStore();
