/**
 * Review session: the list attached to the loaded layout, the selected item, and what was entered
 * besides comments (verdicts, unsent text). Comments live in the comment store.
 *
 * Verdicts and unsent text are kept in localStorage per layout file (name + size, as the comments)
 * and item id, written on every change. Local viewer state only; nothing here is synced.
 */

import { get, type Readable, writable } from "svelte/store";
import { loadReviewFromBlob, loadReviewFromUrl } from "./parse";
import { type ReviewList, VERDICTS, type Verdict } from "./types";

const STORAGE_KEY_PREFIX = "gdsjam_review_";

export interface ReviewState {
	list: ReviewList | null;
	/** URL or file name the list came from. */
	source: string | null;
	/** Layout file name + size, as the comment store's solo key. */
	layoutKey: string | null;
	selectedId: string | null;
	verdicts: ReadonlyMap<string, Verdict>;
	/** Unsent comments by item id. */
	drafts: ReadonlyMap<string, string>;
	/** Unsent replies by parent comment id. */
	replyDrafts: ReadonlyMap<string, string>;
	/** The last write to localStorage failed: the answers exist only on this page. */
	saveFailed: boolean;
}

/** The parts of the gds store the session reads. */
export interface ReviewLayoutLike {
	document: unknown;
	fileName: string | null;
	statistics: { fileSizeBytes: number } | null;
}

export interface ReviewSessionDeps {
	layout: Readable<ReviewLayoutLike>;
	reportError: (message: string) => void;
	/** `?review=` value read at start-up, applied to the first layout loaded. */
	initialUrl?: string | null;
	/** The list named by `initialUrl` is loaded. */
	onLinkedList?: () => void;
}

type Answers = Pick<ReviewState, "verdicts" | "drafts" | "replyDrafts">;

const emptyAnswers = (): Answers => ({
	verdicts: new Map(),
	drafts: new Map(),
	replyDrafts: new Map(),
});

function emptyState(): ReviewState {
	return {
		list: null,
		source: null,
		layoutKey: null,
		selectedId: null,
		...emptyAnswers(),
		saveFailed: false,
	};
}

/** Stored as entry lists: item ids come from the file and must not become object keys. */
function readAnswers(layoutKey: string): Answers {
	const answers = emptyAnswers();
	try {
		const raw = localStorage.getItem(STORAGE_KEY_PREFIX + layoutKey);
		if (!raw) return answers;
		const stored = JSON.parse(raw) as Record<string, unknown>;
		const entries = (value: unknown): [string, string][] =>
			Array.isArray(value)
				? value.filter(
						(e): e is [string, string] =>
							Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "string",
					)
				: [];
		return {
			verdicts: new Map(
				entries(stored.verdicts).filter((e): e is [string, Verdict] =>
					(VERDICTS as readonly string[]).includes(e[1]),
				),
			),
			drafts: new Map(entries(stored.drafts)),
			replyDrafts: new Map(entries(stored.replyDrafts)),
		};
	} catch (error) {
		console.error("[review] Failed to read the saved answers:", error);
		return answers;
	}
}

function writeAnswers(layoutKey: string, answers: Answers): boolean {
	try {
		localStorage.setItem(
			STORAGE_KEY_PREFIX + layoutKey,
			JSON.stringify({
				verdicts: [...answers.verdicts],
				drafts: [...answers.drafts],
				replyDrafts: [...answers.replyDrafts],
			}),
		);
		return true;
	} catch (error) {
		console.error("[review] Failed to save the answers:", error);
		return false;
	}
}

export class ReviewSession implements Readable<ReviewState> {
	private readonly store = writable<ReviewState>(emptyState());
	private readonly deps: ReviewSessionDeps;
	protected pendingUrl: string | null;
	private document: unknown = null;
	private token = 0;
	private inflight: AbortController | null = null;
	private readonly unsubscribe: () => void;

	constructor(deps: ReviewSessionDeps) {
		this.deps = deps;
		this.pendingUrl = deps.initialUrl ?? null;
		this.unsubscribe = deps.layout.subscribe((s) => this.onLayout(s));
	}

	subscribe(run: (value: ReviewState) => void): () => void {
		return this.store.subscribe(run);
	}

	snapshot(): ReviewState {
		return get(this.store);
	}

	destroy(): void {
		this.unsubscribe();
		this.cancel();
	}

	/** Apply a list file to the current layout. */
	loadFromFile(blob: Blob, name: string): Promise<boolean> {
		return this.load(name, () => loadReviewFromBlob(blob));
	}

	loadFromUrl(url: string): Promise<boolean> {
		return this.load(url, (signal) => loadReviewFromUrl(url, signal));
	}

	select(itemId: string | null): void {
		this.store.update((s) => ({
			...s,
			selectedId: s.list?.items.some((i) => i.id === itemId) ? itemId : null,
		}));
	}

	/** Set the verdict, or clear it with null. */
	setVerdict(itemId: string, verdict: Verdict | null): void {
		this.change("verdicts", itemId, verdict);
	}

	setDraft(itemId: string, text: string): void {
		this.change("drafts", itemId, text || null);
	}

	setReplyDraft(commentId: string, text: string): void {
		this.change("replyDrafts", commentId, text || null);
	}

	private change(field: keyof Answers, key: string, value: string | null): void {
		this.store.update((s) => {
			if (!s.layoutKey) return s;
			const map = new Map<string, string>(s[field]);
			if (value === null) map.delete(key);
			else map.set(key, value);
			const next = { ...s, [field]: map } as ReviewState;
			return { ...next, saveFailed: !writeAnswers(s.layoutKey, next) };
		});
	}

	private cancel(): void {
		this.token++;
		this.inflight?.abort();
		this.inflight = null;
	}

	private async load(
		source: string,
		read: (signal: AbortSignal) => Promise<ReviewList>,
	): Promise<boolean> {
		if (!this.document) {
			this.deps.reportError("Open a layout before applying a review list");
			return false;
		}
		this.cancel();
		const token = this.token;
		const controller = new AbortController();
		this.inflight = controller;
		try {
			const list = await read(controller.signal);
			if (token !== this.token) return false;
			this.store.update((s) => ({ ...s, list, source, selectedId: null }));
			return true;
		} catch (error) {
			if (token !== this.token) return false;
			this.deps.reportError(
				`Review list ${source}: ${error instanceof Error ? error.message : String(error)}`,
			);
			return false;
		}
	}

	protected onLayout(layout: ReviewLayoutLike): void {
		if (layout.document === this.document) return;
		this.document = layout.document;
		this.cancel();
		if (!layout.document) {
			this.store.set(emptyState());
			return;
		}
		const layoutKey = `${layout.fileName}_${layout.statistics?.fileSizeBytes ?? 0}`;
		this.store.set({ ...emptyState(), layoutKey, ...readAnswers(layoutKey) });
		const url = this.pendingUrl;
		this.pendingUrl = null;
		if (url)
			void this.loadFromUrl(url).then((ok) => {
				if (ok) this.deps.onLinkedList?.();
			});
	}
}
