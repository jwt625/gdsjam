/** Which comments belong to which review item. */

import type { Comment } from "../collaboration/types";

export interface GroupedComments<T extends Comment> {
	byItem: Map<string, T[]>;
	/** Comments without an item, or whose item is not in the list. */
	general: T[];
}

/**
 * Group by the thread's item (replies follow their root), oldest first. Deleted comments stay only
 * while a comment below them is not deleted, so the thread keeps its shape.
 */
export function groupComments<T extends Comment>(
	comments: ReadonlyMap<string, T>,
	itemIds: ReadonlySet<string>,
): GroupedComments<T> {
	const keep = new Set<string>();
	for (const comment of comments.values()) {
		if (comment.deleted) continue;
		for (
			let c: T | undefined = comment;
			c && !keep.has(c.id);
			c = c.parentId ? comments.get(c.parentId) : undefined
		)
			keep.add(c.id);
	}
	const grouped: GroupedComments<T> = { byItem: new Map(), general: [] };
	const sorted = [...comments.values()]
		.filter((c) => keep.has(c.id))
		.sort((a, b) => a.createdAt - b.createdAt);
	for (const comment of sorted) {
		const item = reviewItemOf(comment, comments);
		if (item !== undefined && itemIds.has(item)) {
			const list = grouped.byItem.get(item);
			if (list) list.push(comment);
			else grouped.byItem.set(item, [comment]);
		} else grouped.general.push(comment);
	}
	return grouped;
}

export function reviewItemOf<T extends Comment>(
	comment: T,
	comments: ReadonlyMap<string, T>,
): string | undefined {
	return comments.get(comment.rootId)?.reviewItemId ?? comment.reviewItemId;
}

/** An item is reviewed when it has a verdict or a comment (drafts do not count). */
export function isReviewed(
	verdict: string | undefined,
	comments: readonly Comment[] | undefined,
): boolean {
	return verdict !== undefined || !!comments?.some((c) => !c.deleted);
}
