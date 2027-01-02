import { describe, expect, it } from "vitest";
import type { Comment } from "../../src/lib/collaboration/types";
import { groupComments, isReviewed } from "../../src/lib/review/comments";
import { buildReviewResult, type ResultInput, resultFileName } from "../../src/lib/review/result";
import type { ReviewItem } from "../../src/lib/review/types";
import { bboxCenterWorld, bboxToWorld, umPerDbu } from "../../src/lib/review/units";

const item = (id: string): ReviewItem => ({
	id,
	title: `Item ${id}`,
	bbox: [10, 20, 30, 60],
	uncertain: "u",
	check: "c",
	layers: [],
	repeats: null,
});

let clock = 0;
const comment = (id: string, over: Partial<Comment> = {}): Comment => ({
	id,
	authorId: "user-secret",
	authorName: "Name Secret",
	authorColor: "#fff",
	content: `text ${id}`,
	worldX: 20000,
	worldY: 40000,
	createdAt: ++clock * 1000,
	editedAt: null,
	parentId: null,
	rootId: over.parentId ?? id,
	deleted: false,
	deletedAt: null,
	...over,
});
const mapOf = (...list: Comment[]) => new Map(list.map((c) => [c.id, c]));

const input = (over: Partial<ResultInput> = {}): ResultInput => ({
	list: { title: "T", layout: null, created: null, items: [item("a"), item("b")] },
	source: "x.review.json",
	layoutFile: "chip.gds",
	layoutBytes: 1234,
	um: umPerDbu(1e-9),
	verdicts: new Map(),
	drafts: new Map(),
	replyDrafts: new Map(),
	comments: new Map(),
	now: new Date("2027-01-01T12:00:00Z"),
	...over,
});

describe("units", () => {
	it("converts micrometers to database units of the document", () => {
		expect(bboxToWorld([10, 20, 30, 60], umPerDbu(1e-9)).maxY).toBeCloseTo(60000, 6);
		expect(bboxToWorld([10, 20, 30, 60], umPerDbu(5e-9)).minX).toBeCloseTo(2000, 6);
		expect(bboxCenterWorld([10, 20, 30, 60], umPerDbu(1e-9)).worldX).toBeCloseTo(20000, 6);
	});
});

describe("exported result", () => {
	it("lists every item and the general comments, without user names or ids", () => {
		const r = buildReviewResult(
			input({
				verdicts: new Map([["a", "wrong"]]),
				comments: mapOf(
					comment("1", { reviewItemId: "a" }),
					comment("2", { reviewItemId: "a", parentId: "1" }),
					comment("3"),
				),
			}),
		);
		expect(r).toMatchObject({
			schema: "gdsjam-review-result/1",
			exported: "2027-01-01T12:00:00.000Z",
			layout: { file: "chip.gds", size_bytes: 1234 },
			review: { title: "T", source: "x.review.json" },
		});
		expect(r.items.map((i) => [i.id, i.verdict, i.comments.length])).toEqual([
			["a", "wrong", 1],
			["b", null, 0],
		]);
		expect(r.items[0]?.comments[0]).toMatchObject({ text: "text 1", x: 20, y: 40, edited: null });
		expect(r.items[0]?.comments[0]?.replies.map((c) => c.text)).toEqual(["text 2"]);
		expect(r.general_comments.map((c) => c.text)).toEqual(["text 3"]);
		expect(JSON.stringify(r)).not.toMatch(/secret/i);
	});

	it("skips deleted comments but keeps replies below them", () => {
		const comments = mapOf(
			comment("1", { reviewItemId: "a", deleted: true, content: "[deleted]" }),
			comment("2", { reviewItemId: "a", parentId: "1" }),
			comment("4", { reviewItemId: "b", deleted: true }),
		);
		const r = buildReviewResult(input({ comments }));
		expect(r.items[0]?.comments.map((c) => c.text)).toEqual(["text 2"]);
		expect(r.items[1]?.comments).toEqual([]);
		const { byItem } = groupComments(comments, new Set(["a", "b"]));
		expect(byItem.get("a")).toHaveLength(2);
		expect(byItem.has("b")).toBe(false);
	});

	it("exports unsent text as drafts and never drops it", () => {
		const r = buildReviewResult(
			input({
				comments: mapOf(
					comment("1", { reviewItemId: "a" }),
					comment("2", { reviewItemId: "gone" }),
				),
				drafts: new Map([
					["b", " half a thought "],
					["old", "other list"],
					["a", "  "],
				]),
				replyDrafts: new Map([
					["1", "re"],
					["missing", "lost parent"],
				]),
			}),
		);
		expect(r.items[1]?.comments).toEqual([
			{
				text: "half a thought",
				x: 20,
				y: 40,
				created: null,
				edited: null,
				replies: [],
				draft: true,
			},
		]);
		expect(r.items[0]?.comments).toHaveLength(1);
		expect(r.items[0]?.comments[0]?.replies[0]).toMatchObject({ text: "re", draft: true });
		expect(r.general_comments.map((c) => [c.text, c.item_id, c.draft])).toEqual([
			["text 2", "gone", undefined],
			["other list", "old", true],
			["lost parent", undefined, true],
		]);
	});

	it("names the file after the layout", () => {
		const now = new Date(2027, 0, 2, 3, 4, 5);
		expect(resultFileName("chip_v2.gds", now)).toBe("chip_v2.review-result_20270102_030405.json");
		expect(resultFileName("chip.GDS.gz", now)).toBe("chip.review-result_20270102_030405.json");
	});

	it("counts an item as reviewed with a verdict or a comment", () => {
		expect(isReviewed(undefined, undefined)).toBe(false);
		expect(isReviewed("ok", undefined)).toBe(true);
		expect(isReviewed(undefined, [comment("9")])).toBe(true);
		expect(isReviewed(undefined, [comment("9", { deleted: true })])).toBe(false);
	});
});
