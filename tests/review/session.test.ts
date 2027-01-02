import { Blob as NodeBlob } from "node:buffer";
import { get, writable } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Comment } from "../../src/lib/collaboration/types";
import { type ReviewLayoutLike, ReviewSession } from "../../src/lib/review/session";
import { commentStore } from "../../src/stores/commentStore";

const LIST = {
	schema: "gdsjam-review/1",
	title: "List",
	units: "um",
	items: ["a", "__proto__"].map((id) => ({
		id,
		title: id,
		bbox: [0, 0, 1, 1],
		uncertain: "u",
		check: "c",
	})),
};
const blob = (json: unknown = LIST) => new Blob([JSON.stringify(json)]);
const layoutOf = (fileName: string, size = 10): ReviewLayoutLike => ({
	document: {},
	fileName,
	statistics: { fileSizeBytes: size },
});
const comment: Comment = {
	id: "1",
	authorId: "u",
	authorName: "You",
	authorColor: "#fff",
	content: "kept",
	worldX: 0,
	worldY: 0,
	createdAt: 1,
	editedAt: null,
	parentId: null,
	rootId: "1",
	deleted: false,
	deletedAt: null,
	reviewItemId: "a",
};

function setup(layout: ReviewLayoutLike, initialUrl: string | null = null) {
	const store = writable(layout);
	const reportError = vi.fn();
	const onLinkedList = vi.fn();
	const session = new ReviewSession({ layout: store, reportError, initialUrl, onLinkedList });
	return { store, session, reportError, onLinkedList };
}

beforeEach(() => {
	localStorage.clear();
	// jsdom's Blob has no arrayBuffer()
	vi.stubGlobal("Blob", NodeBlob);
});
afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("review session", () => {
	it("keeps verdicts and unsent text per layout file", async () => {
		const first = setup(layoutOf("x.gds"));
		await first.session.loadFromFile(blob(), "l.review.json");
		first.session.setVerdict("a", "ok");
		first.session.setVerdict("__proto__", "wrong");
		first.session.setDraft("a", "half");
		first.session.setReplyDraft("c1", "re");

		const again = setup(layoutOf("x.gds")).session.snapshot();
		expect([...again.verdicts]).toEqual([
			["a", "ok"],
			["__proto__", "wrong"],
		]);
		expect(again.drafts.get("a")).toBe("half");
		expect(again.replyDrafts.get("c1")).toBe("re");
		expect(setup(layoutOf("x.gds", 11)).session.snapshot().verdicts.size).toBe(0);

		first.session.setVerdict("a", null);
		first.session.setDraft("a", "");
		const cleared = setup(layoutOf("x.gds")).session.snapshot();
		expect(cleared.verdicts.has("a") || cleared.drafts.has("a")).toBe(false);
	});

	it("applies the linked list to the first layout only and drops it with the layout", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => new Response(JSON.stringify(LIST))),
		);
		const { store, session, onLinkedList } = setup(layoutOf("x.gds"), "/l.review.json");
		await vi.waitFor(() => expect(onLinkedList).toHaveBeenCalledTimes(1));
		session.select("a");
		expect(session.snapshot()).toMatchObject({ source: "/l.review.json", selectedId: "a" });
		session.select("nope");
		expect(session.snapshot().selectedId).toBeNull();
		store.set(layoutOf("y.gds"));
		expect(session.snapshot().list).toBeNull();
		expect(fetch).toHaveBeenCalledTimes(1);
	});

	it("reports a bad file and keeps the list that was loaded", async () => {
		const { session, reportError } = setup(layoutOf("x.gds"));
		await session.loadFromFile(blob(), "good.review.json");
		expect(await session.loadFromFile(blob({}), "bad.review.json")).toBe(false);
		expect(reportError).toHaveBeenCalledWith(expect.stringContaining("bad.review.json"));
		expect(session.snapshot().source).toBe("good.review.json");
	});

	it("flags answers and comments that could not be saved, and keeps them on the page", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const { session } = setup(layoutOf("x.gds"));
		commentStore.initializeForFile("x.gds", 10);
		const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("quota");
		});
		session.setDraft("a", "text");
		commentStore.addComment(comment);
		await Promise.resolve();
		expect(session.snapshot()).toMatchObject({ saveFailed: true });
		expect(session.snapshot().drafts.get("a")).toBe("text");
		expect(get(commentStore).saveFailed).toBe(true);
		expect(get(commentStore).toastMessage).toContain("could not be saved");
		// the viewer calls this on every layout store change
		commentStore.initializeForFile("x.gds", 10);
		expect(get(commentStore).comments.get("1")?.content).toBe("kept");

		setItem.mockRestore();
		session.setDraft("a", "text 2");
		commentStore.updateComment(comment);
		await Promise.resolve();
		expect(session.snapshot().saveFailed).toBe(false);
		expect(get(commentStore).saveFailed).toBe(false);
		commentStore.reset();
		commentStore.initializeForFile("x.gds", 10);
		expect(get(commentStore).comments.get("1")).toMatchObject({
			reviewItemId: "a",
			displayState: "minimal",
		});
	});
});
