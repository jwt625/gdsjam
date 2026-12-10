/**
 * LVS session: which manifest is attached to the loaded layout, its index, the top-cell check and
 * whether the LVS view is open. Local viewer state only; nothing here is synced to collaboration.
 *
 * Activation (DevLog-008-05, Wave 2):
 * - every new layout resets the session and closes the view;
 * - the first layout loaded after start-up uses `?lvs=<url>` when given;
 * - otherwise a layout that came from an example with `lvsUrl` loads that manifest;
 * - a `.lvs.json` file (Files tab, drag-drop, LVS tab picker) applies to the current layout;
 * - load errors and top-cell mismatches go to the app's error toast.
 */

import { get, type Readable, writable } from "svelte/store";
import {
	checkTopCell,
	type ExampleLike,
	findExampleForLayout,
	type TopCellCheck,
	type TopCellSelectionLike,
} from "./activation";
import { type LoadedManifest, loadManifestFromBlob, loadManifestFromUrl } from "./loader";
import { buildIndex, type LvsIndex } from "./lvsIndex";
import type { LvsIssue, LvsManifest } from "./types";

export type LvsSourceKind = "example" | "url" | "file";

export interface LvsSource {
	kind: LvsSourceKind;
	/** Plain-words label: example name, URL or file name. */
	label: string;
	url?: string;
	/** Example credit line when the manifest came with an example. */
	attribution?: string;
}

export type LvsStatus = "idle" | "loading" | "ready" | "error";

export interface LvsSessionState {
	status: LvsStatus;
	source: LvsSource | null;
	manifest: LvsManifest | null;
	index: LvsIndex | null;
	issues: LvsIssue[];
	byteLength: number;
	loadMs: number;
	error: string | null;
	topCell: TopCellCheck | null;
	viewOpen: boolean;
	/** File name of the layout the session belongs to. */
	layoutFile: string | null;
}

/** The parts of the gds store the session reads (structural, for tests). */
export interface LayoutStateLike {
	document: { cells?: { has(name: string): boolean }; topCells?: string[] } | null;
	fileName: string | null;
	topCellSelection: TopCellSelectionLike;
}

export interface LvsSessionDeps {
	layout: Readable<LayoutStateLike>;
	exampleLoadingId: Readable<string | null>;
	examples: readonly ExampleLike[];
	reportError: (message: string) => void;
	/** `?lvs=` value read at start-up, applied to the first layout loaded. */
	initialLvsUrl?: string | null;
	fetchImpl?: typeof fetch;
}

const EMPTY: LvsSessionState = {
	status: "idle",
	source: null,
	manifest: null,
	index: null,
	issues: [],
	byteLength: 0,
	loadMs: 0,
	error: null,
	topCell: null,
	viewOpen: false,
	layoutFile: null,
};

function sameCheck(a: TopCellCheck | null, b: TopCellCheck | null): boolean {
	return a === b || (!!a && !!b && a.state === b.state && a.selected === b.selected);
}

export class LvsSession implements Readable<LvsSessionState> {
	private readonly store = writable<LvsSessionState>({ ...EMPTY });
	private readonly deps: LvsSessionDeps;
	private pendingLvsUrl: string | null;
	private document: LayoutStateLike["document"] = null;
	protected layoutState: LayoutStateLike | null = null;
	private token = 0;
	private inflight: AbortController | null = null;
	/** Manifests fetched ahead of their layout (old deep links check the selection first). */
	private readonly preloaded = new Map<string, LoadedManifest>();
	private readonly unsubs: (() => void)[] = [];

	constructor(deps: LvsSessionDeps) {
		this.deps = deps;
		this.pendingLvsUrl = deps.initialLvsUrl ?? null;
		this.unsubs.push(deps.layout.subscribe((s) => this.onLayout(s)));
	}

	subscribe(run: (value: LvsSessionState) => void): () => void {
		return this.store.subscribe(run);
	}

	snapshot(): LvsSessionState {
		return get(this.store);
	}

	destroy(): void {
		for (const u of this.unsubs.splice(0)) u();
		this.cancel();
	}

	private cancel(): void {
		this.token++;
		this.inflight?.abort();
		this.inflight = null;
	}

	/**
	 * Use `url` for the next layout loaded, as `?lvs=` does for the first one (embed `loadFile`
	 * with `lvsUrl`). Null forgets a pending URL.
	 */
	useForNextLayout(url: string | null): void {
		this.pendingLvsUrl = url;
	}

	/** Hand over a manifest already fetched from `url`; the next `loadFromUrl(url)` uses it once. */
	preload(url: string, loaded: LoadedManifest): void {
		this.preloaded.set(url, loaded);
	}

	/**
	 * Mark the LVS view as shown (the LVS tab mounts it). Only with a ready manifest whose top
	 * cell matches. `viewOpen` lets layout picking give the LVS view precedence.
	 */
	openView(): boolean {
		const s = this.snapshot();
		if (s.status !== "ready" || s.topCell?.state !== "match") return false;
		if (!s.viewOpen) this.store.update((x) => ({ ...x, viewOpen: true }));
		return true;
	}

	closeView(): void {
		if (this.snapshot().viewOpen) this.store.update((x) => ({ ...x, viewOpen: false }));
	}

	/** Load a manifest from a URL and attach it to the current layout. */
	async loadFromUrl(url: string, source?: Partial<LvsSource>): Promise<boolean> {
		const src: LvsSource = { kind: "url", label: url, url, ...source };
		const pre = this.preloaded.get(url);
		if (pre) {
			this.preloaded.delete(url);
			return this.load(src, async () => pre);
		}
		return this.load(src, (signal) =>
			loadManifestFromUrl(url, {
				signal,
				...(this.deps.fetchImpl ? { fetchImpl: this.deps.fetchImpl } : {}),
			}),
		);
	}

	/** Apply a user-supplied manifest file (`.lvs.json`, optionally gzipped) to the current layout. */
	async loadFromFile(blob: Blob, name: string): Promise<boolean> {
		return this.load({ kind: "file", label: name }, () => loadManifestFromBlob(blob));
	}

	private async load(
		source: LvsSource,
		fetcher: (signal: AbortSignal) => Promise<LoadedManifest>,
	): Promise<boolean> {
		if (!this.document) {
			this.deps.reportError("Open a layout before applying an LVS manifest");
			return false;
		}
		this.cancel();
		const token = this.token;
		const ctrl = new AbortController();
		this.inflight = ctrl;
		const t0 = performance.now();
		this.store.update((s) => ({
			...EMPTY,
			layoutFile: s.layoutFile,
			status: "loading",
			source,
		}));
		try {
			const loaded = await fetcher(ctrl.signal);
			if (token !== this.token) return false;
			const index = buildIndex(loaded.manifest);
			const topCell = this.topCellFor(loaded.manifest);
			this.store.update((s) => ({
				...s,
				status: "ready",
				manifest: loaded.manifest,
				index,
				issues: loaded.issues,
				byteLength: loaded.byteLength,
				loadMs: performance.now() - t0,
				error: null,
				topCell,
			}));
			if (topCell && (topCell.state === "mismatch" || topCell.state === "missing"))
				this.deps.reportError(`LVS manifest from ${source.label}: ${topCell.message}`);
			return true;
		} catch (error) {
			if (token !== this.token) return false;
			const message = error instanceof Error ? error.message : String(error);
			this.store.update((s) => ({ ...s, status: "error", error: message }));
			// located issues are one per line; the toast shows them inline
			this.deps.reportError(`LVS manifest from ${source.label}: ${message.split("\n").join("; ")}`);
			return false;
		} finally {
			if (this.inflight === ctrl) this.inflight = null;
		}
	}

	private topCellFor(manifest: LvsManifest): TopCellCheck | null {
		const st = this.layoutState;
		if (!st?.document) return null;
		const doc = st.document;
		return checkTopCell(
			manifest,
			st.topCellSelection,
			doc.cells ? (n) => doc.cells?.has(n) ?? false : null,
			doc.topCells ?? [],
		);
	}

	protected onLayout(state: LayoutStateLike): void {
		this.layoutState = state;
		if (state.document !== this.document) {
			this.document = state.document;
			this.cancel();
			this.store.set({ ...EMPTY, layoutFile: state.document ? state.fileName : null });
			if (state.document) this.activateForNewLayout(state);
			return;
		}
		// same layout: re-check the top cell when the selection changes
		const s = this.snapshot();
		if (!s.manifest) return;
		const check = this.topCellFor(s.manifest);
		if (sameCheck(check, s.topCell)) return;
		const viewOpen = s.viewOpen && check?.state === "match";
		this.store.update((x) => ({ ...x, topCell: check, viewOpen }));
		if (check && check.state === "mismatch")
			this.deps.reportError(`LVS manifest from ${s.source?.label ?? "file"}: ${check.message}`);
	}

	private activateForNewLayout(state: LayoutStateLike): void {
		if (this.pendingLvsUrl) {
			const url = this.pendingLvsUrl;
			this.pendingLvsUrl = null;
			void this.loadFromUrl(url, { kind: "url", label: url });
			return;
		}
		const example = findExampleForLayout(this.deps.examples, {
			loadingExampleId: get(this.deps.exampleLoadingId),
			fileName: state.fileName,
		});
		if (example?.lvsUrl) {
			void this.loadFromUrl(example.lvsUrl, {
				kind: "example",
				label: example.name,
				...(example.attribution ? { attribution: example.attribution } : {}),
			});
		}
	}
}
