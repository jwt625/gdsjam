/**
 * Layer properties session (DevLog-008-09): which `.lyp` applies to the loaded layout, from where,
 * and the ordering rules. Local viewer state only.
 *
 * - Every new layout cancels an in-flight load (a stale file never applies to a newer layout).
 * - The first layout after start-up uses `?lyp=<url>` when given; otherwise a layout that came
 *   from an example with `lypUrl` loads that file.
 * - A `.lyp` file (Files tab, panel picker, drag-drop) applies to the current layout.
 * - The layout always loads first; the file is applied by `deps.apply` once parsed.
 * - Errors go to `deps.reportError` (the app's error toast).
 */

import { get, type Readable, writable } from "svelte/store";
import { type ExampleLike, findExampleForLayout } from "../lvs/activation";
import { LYP_MAX_BYTES, type LypDocument, LypParseError, parseLyp } from "./lyp";

export type LypSourceKind = "example" | "url" | "file";

export interface LypSourceInfo {
	kind: LypSourceKind;
	/** Plain-words label: example name, URL or file name. */
	label: string;
	url?: string;
}

export type LypStatus = "idle" | "loading" | "ready" | "error";

export interface LypSessionState {
	status: LypStatus;
	source: LypSourceInfo | null;
	error: string | null;
	byteLength: number;
}

/** Minimal layout shape the session reads (gdsStore satisfies it). */
export interface LypLayoutStateLike {
	document: { layers: Map<string, unknown> } | null;
	fileName: string | null;
}

export interface LypExampleLike extends ExampleLike {
	lypUrl?: string;
}

export interface LypSessionDeps<D extends LypLayoutStateLike["document"]> {
	layout: Readable<{ document: D; fileName: string | null }>;
	exampleLoadingId: Readable<string | null>;
	examples: readonly LypExampleLike[];
	reportError: (message: string) => void;
	/** Apply a parsed file to this document (store styles, visibility, renderer). */
	apply: (document: NonNullable<D>, parsed: LypDocument, source: LypSourceInfo) => void;
	/** `?lyp=` value read at start-up, applied to the first layout loaded. */
	initialLypUrl?: string | null;
	fetchImpl?: typeof fetch;
	maxBytes?: number;
}

/** Blob text (FileReader where `Blob.text` is missing, as in jsdom). */
function readBlobText(blob: Blob): Promise<string> {
	if (typeof blob.text === "function") return blob.text();
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result ?? ""));
		reader.onerror = () => reject(reader.error ?? new Error("could not read the file"));
		reader.readAsText(blob);
	});
}

const EMPTY: LypSessionState = { status: "idle", source: null, error: null, byteLength: 0 };

export class LypSession<D extends LypLayoutStateLike["document"] = LypLayoutStateLike["document"]>
	implements Readable<LypSessionState>
{
	private readonly store = writable<LypSessionState>({ ...EMPTY });
	private readonly deps: LypSessionDeps<D>;
	private pendingUrl: string | null;
	private document: D | null = null;
	private token = 0;
	private inflight: AbortController | null = null;
	private readonly unsubs: (() => void)[] = [];

	constructor(deps: LypSessionDeps<D>) {
		this.deps = deps;
		this.pendingUrl = deps.initialLypUrl ?? null;
		this.unsubs.push(deps.layout.subscribe((s) => this.onLayout(s.document, s.fileName)));
	}

	subscribe(run: (value: LypSessionState) => void): () => void {
		return this.store.subscribe(run);
	}

	snapshot(): LypSessionState {
		return get(this.store);
	}

	destroy(): void {
		for (const u of this.unsubs.splice(0)) u();
		this.cancel();
	}

	/**
	 * Use `url` for the next layout loaded, as `?lyp=` does for the first one (embed `loadFile`
	 * with `lypUrl`). Null forgets a pending URL.
	 */
	useForNextLayout(url: string | null): void {
		this.pendingUrl = url;
	}

	/** Cancel any in-flight load and forget the applied file (the reset action). */
	clear(): void {
		this.cancel();
		this.store.set({ ...EMPTY });
	}

	private cancel(): void {
		this.token++;
		this.inflight?.abort();
		this.inflight = null;
	}

	/** Load a `.lyp` from a URL and apply it to the current layout. */
	loadFromUrl(url: string, source?: Partial<LypSourceInfo>): Promise<boolean> {
		const src: LypSourceInfo = { kind: "url", label: url, url, ...source };
		return this.load(src, async (signal) => {
			const fetchImpl = this.deps.fetchImpl ?? fetch;
			const res = await fetchImpl(url, { signal });
			if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`.trim());
			const max = this.deps.maxBytes ?? LYP_MAX_BYTES;
			const declared = Number(res.headers.get("content-length"));
			if (Number.isFinite(declared) && declared > max)
				throw new LypParseError(
					`file is ${declared.toLocaleString("en-US")} bytes, above the ${max.toLocaleString("en-US")} byte limit`,
				);
			return res.text();
		});
	}

	/** Apply a user-supplied `.lyp` file to the current layout. */
	loadFromFile(blob: Blob, name: string): Promise<boolean> {
		return this.load({ kind: "file", label: name }, async () => {
			const max = this.deps.maxBytes ?? LYP_MAX_BYTES;
			if (blob.size > max)
				throw new LypParseError(
					`file is ${blob.size.toLocaleString("en-US")} bytes, above the ${max.toLocaleString("en-US")} byte limit`,
				);
			return readBlobText(blob);
		});
	}

	private async load(
		source: LypSourceInfo,
		read: (signal: AbortSignal) => Promise<string>,
	): Promise<boolean> {
		const doc = this.document;
		if (!doc) {
			this.deps.reportError("Open a layout before applying layer properties");
			return false;
		}
		this.cancel();
		const token = this.token;
		const ctrl = new AbortController();
		this.inflight = ctrl;
		this.store.set({ ...EMPTY, status: "loading", source });
		try {
			const text = await read(ctrl.signal);
			if (token !== this.token || doc !== this.document) return false;
			const parsed = parseLyp(text, { maxBytes: this.deps.maxBytes ?? LYP_MAX_BYTES });
			if (token !== this.token || doc !== this.document) return false;
			this.deps.apply(doc as NonNullable<D>, parsed, source);
			this.store.set({ status: "ready", source, error: null, byteLength: text.length });
			return true;
		} catch (error) {
			if (token !== this.token) return false;
			const message = error instanceof Error ? error.message : String(error);
			this.store.set({ ...EMPTY, status: "error", source, error: message });
			this.deps.reportError(`Layer properties from ${source.label}: ${message}`);
			return false;
		} finally {
			if (this.inflight === ctrl) this.inflight = null;
		}
	}

	protected onLayout(document: D, fileName: string | null): void {
		if (document === this.document) return;
		this.document = document;
		this.cancel();
		this.store.set({ ...EMPTY });
		if (!document) return;
		if (this.pendingUrl) {
			const url = this.pendingUrl;
			this.pendingUrl = null;
			void this.loadFromUrl(url);
			return;
		}
		const example = findExampleForLayout(this.deps.examples, {
			loadingExampleId: get(this.deps.exampleLoadingId),
			fileName,
		}) as LypExampleLike | null;
		if (example?.lypUrl)
			void this.loadFromUrl(example.lypUrl, { kind: "example", label: example.name });
	}
}
