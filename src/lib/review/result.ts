/**
 * Build the exported answers (`gdsjam-review-result/1`): every item with its verdict and comments,
 * plus the general comments. No user names or ids. Text typed but not added is exported with
 * `draft: true`.
 */

import type { Comment } from "../collaboration/types";
import { groupComments, reviewItemOf } from "./comments";
import { REVIEW_RESULT_SCHEMA, type ReviewBBox, type ReviewList, type Verdict } from "./types";
import { bboxCenterWorld, worldToUm } from "./units";

export interface ResultComment {
	text: string;
	/** Micrometers; null for an orphaned draft. */
	x: number | null;
	y: number | null;
	created: string | null;
	edited: string | null;
	replies: ResultComment[];
	draft?: true;
	/** General comments only: the comment was made for an item that is not in this list. */
	item_id?: string;
}

export interface ReviewResult {
	schema: typeof REVIEW_RESULT_SCHEMA;
	exported: string;
	layout: { file: string; size_bytes: number };
	review: { title: string; source: string };
	units: "um";
	items: {
		id: string;
		title: string;
		bbox: ReviewBBox;
		verdict: Verdict | null;
		comments: ResultComment[];
	}[];
	general_comments: ResultComment[];
}

export interface ResultInput {
	list: ReviewList;
	/** URL or file name of the list. */
	source: string;
	layoutFile: string;
	layoutBytes: number;
	/** Micrometers per database unit. */
	um: number;
	verdicts: ReadonlyMap<string, Verdict>;
	/** Unsent comments by item id. */
	drafts: ReadonlyMap<string, string>;
	/** Unsent replies by parent comment id. */
	replyDrafts: ReadonlyMap<string, string>;
	comments: ReadonlyMap<string, Comment>;
	now: Date;
}

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

export function buildReviewResult(input: ResultInput): ReviewResult {
	const { comments, um } = input;
	const itemIds = new Set(input.list.items.map((i) => i.id));
	const { byItem, general } = groupComments(comments, itemIds);
	const usedReplyDrafts = new Set<string>();

	const draftEntry = (text: string, x: number | null, y: number | null): ResultComment => ({
		text: text.trim(),
		x,
		y,
		created: null,
		edited: null,
		replies: [],
		draft: true,
	});

	/** Threads as nested replies; a reply to a deleted comment moves up to the next kept one. */
	const threads = (group: readonly Comment[]): ResultComment[] => {
		const out: ResultComment[] = [];
		const byId = new Map<string, ResultComment>();
		const live = group.filter((c) => !c.deleted);
		for (const c of live) {
			const entry: ResultComment = {
				text: c.content,
				x: worldToUm(c.worldX, um),
				y: worldToUm(c.worldY, um),
				created: iso(c.createdAt),
				edited: iso(c.editedAt),
				replies: [],
			};
			byId.set(c.id, entry);
		}
		for (const c of live) {
			const entry = byId.get(c.id) as ResultComment;
			let parent = c.parentId;
			while (parent && !byId.has(parent)) parent = comments.get(parent)?.parentId ?? null;
			((parent ? byId.get(parent)?.replies : undefined) ?? out).push(entry);
		}
		for (const c of live) {
			const text = input.replyDrafts.get(c.id);
			const entry = byId.get(c.id) as ResultComment;
			if (!text?.trim()) continue;
			usedReplyDrafts.add(c.id);
			entry.replies.push(draftEntry(text, entry.x, entry.y));
		}
		return out;
	};

	const items = input.list.items.map((item) => {
		const list = threads(byItem.get(item.id) ?? []);
		const draft = input.drafts.get(item.id);
		if (draft?.trim()) {
			const center = bboxCenterWorld(item.bbox, um);
			list.push(draftEntry(draft, worldToUm(center.worldX, um), worldToUm(center.worldY, um)));
		}
		return {
			id: item.id,
			title: item.title,
			bbox: item.bbox,
			verdict: input.verdicts.get(item.id) ?? null,
			comments: list,
		};
	});

	const generalOut: ResultComment[] = [];
	const generalGroups = new Map<string | undefined, Comment[]>();
	for (const c of general) {
		const key = reviewItemOf(c, comments);
		generalGroups.set(key, [...(generalGroups.get(key) ?? []), c]);
	}
	for (const [itemId, group] of generalGroups)
		for (const entry of threads(group))
			generalOut.push(itemId === undefined ? entry : { ...entry, item_id: itemId });
	// unsent text whose item or parent comment is gone: still exported
	for (const [itemId, text] of input.drafts)
		if (!itemIds.has(itemId) && text.trim())
			generalOut.push({ ...draftEntry(text, null, null), item_id: itemId });
	for (const [commentId, text] of input.replyDrafts)
		if (!usedReplyDrafts.has(commentId) && text.trim())
			generalOut.push(draftEntry(text, null, null));

	return {
		schema: REVIEW_RESULT_SCHEMA,
		exported: input.now.toISOString(),
		layout: { file: input.layoutFile, size_bytes: input.layoutBytes },
		review: { title: input.list.title, source: input.source },
		units: "um",
		items,
		general_comments: generalOut,
	};
}

/** `<layout base name>.review-result_<YYYYMMDD_HHMMSS>.json`, local time. */
export function resultFileName(layoutFile: string, now: Date): string {
	const base = layoutFile.replace(/\.gz$/i, "").replace(/\.(gds|gdsii|dxf)$/i, "");
	const p = (n: number) => String(n).padStart(2, "0");
	const date = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}`;
	const time = `${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
	return `${base}.review-result_${date}_${time}.json`;
}
