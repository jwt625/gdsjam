/**
 * App wiring for the LVS view (DevLog-008-05, Wave 2; merged tab and deep links DevLog-008-19):
 * the session singleton, the renderer handle, the "LVS" side-panel tab (registered while a
 * manifest is loading, loaded or failed), the Files-tab handler for `.lvs.json`, drag-drop onto
 * the viewer, the layout source in the URL and the start-up restore of a linked LVS selection.
 * Embed bridge (DevLog-008-23): an embedded page reads the linked view state once (no URL writes),
 * takes `lvsSelect` requests and reports the user's selections.
 */

import { derived, get, type Readable, writable } from "svelte/store";
import { isEmbeddedPage } from "../../lib/embed/embedMode";
import { EXAMPLES, getExampleById } from "../../lib/examples/examples";
import { exampleLoadingId, openExampleInViewer } from "../../lib/examples/openInViewer";
import { lypParamFromSearch } from "../../lib/layers/lyp";
import { isLvsFileName, lvsParamFromSearch } from "../../lib/lvs/activation";
import {
	hasLvsViewParams,
	type LayoutSource,
	legacyLinkExample,
	searchForLayoutSource,
	startupLayout,
} from "../../lib/lvs/deepLink";
import { loadManifestFromUrl } from "../../lib/lvs/loader";
import { buildIndex } from "../../lib/lvs/lvsIndex";
import type { C3RendererLike } from "../../lib/lvs/rendererProbe";
import { type LvsMode, type LvsSel, selExists, selKey } from "../../lib/lvs/selection";
import { LvsSession } from "../../lib/lvs/session";
import { type LvsUrlState, viewStateFromSearch } from "../../lib/lvs/urlState";
import { reviewParamFromSearch } from "../../lib/review/parse";
import { collaborationStore } from "../../stores/collaborationStore";
import { gdsStore } from "../../stores/gdsStore";
import { registerFileHandler, registerSidePanelTab, sidePanel } from "../sidepanel";
import LvsPanelTab from "./LvsPanelTab.svelte";

export const LVS_TAB_ID = "lvs";

/** Old LVS links (selection without `example=`) were made when this was the only example with a manifest. */
const LEGACY_LVS_EXAMPLE_ID = "infinera-pic";
/** Circuit-like stroke icon (24x24, square caps). */
const LVS_ICON = "M3 6h6v4H3zM15 14h6v4h-6zM9 8h3v8h3M3 18h6M6 10v8";

/** The live viewer renderer (set by App when the viewer is ready; null otherwise). */
export const lvsRenderer = writable<C3RendererLike | null>(null);

/**
 * The loaded layout came from an example or a URL, so a link can reproduce it; false in embed
 * mode and in a session (`room` in the URL), where the URL is not written.
 */
const layoutLinkable = writable(false);

let session: LvsSession | null = null;

/** The app-wide LVS session (created on first use). */
export function lvsSession(): LvsSession {
	if (!session) {
		session = new LvsSession({
			layout: gdsStore,
			exampleLoadingId,
			examples: EXAMPLES,
			// setError also ends the loading state; while another layout is loading, the stale
			// session is about to be reset, so only log.
			reportError: (message) => {
				if (get(gdsStore).isLoading) console.warn(`[lvs] ${message}`);
				else gdsStore.setError(message);
			},
			initialLvsUrl: typeof location !== "undefined" ? lvsParamFromSearch(location.search) : null,
		});
	}
	return session;
}

let urlSync: Readable<boolean> | null = null;
/**
 * True when the LVS view may write its state to the URL: the layout came from an example or a
 * URL, the manifest is not a local file (a link could not reproduce either), and the page is not
 * embedded or in a collaboration session (also one started after the layout loaded).
 */
export function lvsUrlSyncAllowed(): Readable<boolean> {
	urlSync ??= derived(
		[layoutLinkable, lvsSession(), collaborationStore],
		([$linkable, $s, $collab]) => $linkable && $s.source?.kind !== "file" && !$collab.isInSession,
	);
	return urlSync;
}

/** Apply a manifest file to the current layout and show the LVS tab. */
export async function applyLvsFile(file: Blob, name: string): Promise<boolean> {
	const ok = await lvsSession().loadFromFile(file, name);
	if (ok) sidePanel.open(LVS_TAB_ID);
	return ok;
}

let urlLoad: { url: string; fileName: string } | null = null;
/** App: the layout about to be parsed came from `?url=` (called after the fetch). */
export function markUrlLayoutLoad(url: string, fileName: string): void {
	urlLoad = { url, fileName };
}

/**
 * Start-up `?example=<id>`, or an old LVS link without a source: when exactly one example has an
 * LVS manifest and the linked selection exists in it, open that example (the manifest fetched for
 * the check is reused). `room` and `url` take precedence (handled by App).
 */
export async function openStartupLayout(search: string): Promise<void> {
	const start = startupLayout(search);
	if (start.kind === "example") {
		const example = getExampleById(start.id);
		if (!example) {
			gdsStore.setError(`The link names an unknown example "${start.id}"`);
			return;
		}
		await openExampleInViewer(example);
		return;
	}
	if (start.kind !== "legacy") return;
	const example = legacyLinkExample(EXAMPLES, LEGACY_LVS_EXAMPLE_ID);
	if (!example?.lvsUrl) return;
	try {
		const loaded = await loadManifestFromUrl(example.lvsUrl);
		// The user opened or dropped a file during the fetch: keep it.
		const g = get(gdsStore);
		if (g.document || g.isLoading || get(exampleLoadingId) !== null) return;
		if (!selExists(buildIndex(loaded.manifest), start.sel)) return;
		lvsSession().preload(example.lvsUrl, loaded);
		await openExampleInViewer(example);
	} catch (error) {
		console.warn("[lvs] old LVS link: manifest check failed", error);
	}
}

function lvsFileFrom(dt: DataTransfer | null): File | null {
	if (!dt) return null;
	for (const f of Array.from(dt.files)) if (isLvsFileName(f.name)) return f;
	return null;
}

function overViewer(target: EventTarget | null): boolean {
	const el = target instanceof Element ? target : null;
	return !!el?.closest(".viewer-wrapper, [data-testid='lvs-dock']");
}

function replaceSearch(search: string): void {
	history.replaceState(
		history.state,
		"",
		`${location.pathname}${search ? `?${search}` : ""}${location.hash}`,
	);
}

/** Keeps `layoutLinkable` and the layout source in the URL (not in embed mode or a session). */
function trackLayoutSource(): () => void {
	const embedded = isEmbeddedPage();
	// The sessions apply the start-up `lvs` / `lyp` / `review` to the first layout loaded (same parsers).
	let sideFiles: { lvs: boolean; lyp: boolean; review: boolean } | null = {
		lvs: lvsParamFromSearch(location.search) !== null,
		lyp: lypParamFromSearch(location.search) !== null,
		review: reviewParamFromSearch(location.search) !== null,
	};
	let doc: unknown = null;
	return gdsStore.subscribe((s) => {
		if (s.document === doc) return;
		doc = s.document;
		if (!s.document) return;
		const exampleId = get(exampleLoadingId);
		const viaUrl = urlLoad && urlLoad.fileName === s.fileName ? urlLoad.url : null;
		urlLoad = null;
		const applied = sideFiles ?? { lvs: false, lyp: false, review: false };
		sideFiles = null;
		const source: LayoutSource = exampleId
			? { kind: "example", id: exampleId, ...applied }
			: viaUrl
				? { kind: "url", url: viaUrl }
				: { kind: "local" };
		const urlWritable = !embedded && !new URLSearchParams(location.search).has("room");
		layoutLinkable.set(urlWritable && source.kind !== "local");
		if (!urlWritable) return;
		const next = searchForLayoutSource(location.search, source);
		if (next !== null) replaceSearch(next);
	});
}

/**
 * Opens the LVS tab once the manifest is ready, its top cell matches and the layout is rendered.
 * `firstLayoutOnly`: give up when another layout replaces the first one seen (start-up links).
 * Returns a cancel function.
 */
function openViewWhenReady(firstLayoutOnly: boolean): () => void {
	let firstDoc: unknown = null;
	let done = false;
	let unsub: (() => void) | null = null;
	const stop = () => {
		done = true;
		// may run inside the first (synchronous) callback, before `unsub` is assigned
		queueMicrotask(() => unsub?.());
	};
	unsub = derived([lvsSession(), lvsRenderer, gdsStore], (x) => x).subscribe(
		([s, renderer, gds]) => {
			if (done) return;
			if (gds.document && firstLayoutOnly) {
				firstDoc ??= gds.document;
				// another layout replaced the linked one
				if (gds.document !== firstDoc) return stop();
			}
			const top = s.topCell?.state;
			if (s.status === "error" || top === "mismatch" || top === "missing") return stop();
			if (s.status !== "ready" || top !== "match" || !renderer) return;
			if (gds.isLoading || gds.isRendering) return;
			stop();
			// embed mode without the side panel has nowhere to show the view
			if (document.querySelector("[data-testid='side-panel']")) sidePanel.open(LVS_TAB_ID);
		},
	);
	return () => {
		done = true;
		unsub?.();
	};
}

/**
 * A start-up URL with LVS view parameters (and no session) opens the LVS tab once the first
 * layout's manifest is ready, its top cell matches and the layout is rendered. The view then
 * reads the mode, selection and schematic view from the URL (an embedded page: from the state
 * read here, once) and flies the layout to the selection.
 */
function restoreLinkedView(): () => void {
	const search = location.search;
	if (!hasLvsViewParams(search) || new URLSearchParams(search).has("room")) return () => {};
	// The view of an embedded page never reads or writes the URL (DevLog-008-21); it starts from
	// this copy instead (DevLog-008-23).
	if (isEmbeddedPage()) pendingViewState = viewStateFromSearch(search);
	return openViewWhenReady(true);
}

// ---------- embed bridge (DevLog-008-23) ----------

/**
 * Embedded pages show the LVS tab by default: once per layout, when an LVS manifest is loading
 * or loaded for it (side panel shown, `sidepanel=1`). Without a manifest nothing changes.
 */
function openLvsTabInEmbed(): () => void {
	let doc: unknown = null;
	let opened = false;
	return derived([lvsSession(), gdsStore], (x) => x).subscribe(([s, gds]) => {
		if (gds.document !== doc) {
			doc = gds.document;
			opened = false;
		}
		if (opened || !doc || (s.status !== "loading" && s.status !== "ready")) return;
		opened = true;
		if (document.querySelector("[data-testid='side-panel']")) sidePanel.open(LVS_TAB_ID);
	});
}

/** A selection made in the LVS view: `sel` as in `lvssel` (`comp:<id>`, ...), null when cleared. */
export interface LvsSelectionEvent {
	sel: string | null;
	mode: LvsMode;
}

/** State for the next LVS view mount (embedded start-up link, or `lvsSelect` with no view open). */
let pendingViewState: LvsUrlState | null = null;
let viewApplier: ((state: LvsUrlState) => void) | null = null;
let viewWaiter: (() => void) | null = null;
const selectionListeners = new Set<(event: LvsSelectionEvent) => void>();

/** LvsDock at mount: the state to start from, handed out once. */
export function takePendingViewState(): LvsUrlState | undefined {
	const state = pendingViewState;
	pendingViewState = null;
	return state ?? undefined;
}

/** LvsDock: the mounted view applies requested state through `apply`. Returns an unregister function. */
export function registerViewApplier(apply: (state: LvsUrlState) => void): () => void {
	viewApplier = apply;
	return () => {
		if (viewApplier === apply) viewApplier = null;
	};
}

/**
 * Embed `lvsSelect`: applied to the open view; with no view open, kept for the next one and the
 * LVS tab opens once the manifest is ready (when the side panel is shown).
 */
export function requestViewState(state: LvsUrlState): void {
	if (viewApplier) {
		viewApplier(state);
		return;
	}
	const next: LvsUrlState = { ...(pendingViewState ?? {}), ...state };
	// a selection sent before the view opens wins over the start-up link's nested view (and the
	// view box framed in it): the view then opens where the selection lives (DevLog-008-24)
	if (state.sel !== undefined && state.view === undefined && next.view !== undefined) {
		delete next.view;
		delete next.svb;
	}
	pendingViewState = next;
	viewWaiter?.();
	viewWaiter = openViewWhenReady(false);
}

/** Listen to selections the user makes in the LVS view. Returns an unsubscribe function. */
export function onLvsSelection(listener: (event: LvsSelectionEvent) => void): () => void {
	selectionListeners.add(listener);
	return () => {
		selectionListeners.delete(listener);
	};
}

/** LvsView (through LvsDock): the user pinned `sel` (null: cleared). */
export function notifyLvsSelection(sel: LvsSel | null, mode: LvsMode): void {
	const event: LvsSelectionEvent = { sel: sel ? selKey(sel) : null, mode };
	for (const listener of selectionListeners) listener(event);
}

let installed = 0;
let teardown: (() => void) | null = null;

/**
 * Register the tab (while a manifest is present), the file handler, drag-drop, the URL source
 * tracking and the linked-view restore. Reference-counted; returns an uninstall function.
 */
export function installLvsIntegration(): () => void {
	installed++;
	if (installed === 1) {
		const lvs = lvsSession();
		const offRestore = restoreLinkedView();
		const offEmbedTab = isEmbeddedPage() ? openLvsTabInEmbed() : () => {};
		const offSource = trackLayoutSource();
		let offTab: (() => void) | null = null;
		const offSession = lvs.subscribe((s) => {
			const want = s.status !== "idle";
			if (want && !offTab)
				offTab = registerSidePanelTab({
					id: LVS_TAB_ID,
					title: "LVS",
					icon: LVS_ICON,
					order: 40,
					component: LvsPanelTab,
					ownsWidth: true,
				});
			else if (!want && offTab) {
				offTab();
				offTab = null;
			}
		});
		const offHandler = registerFileHandler({
			id: "lvs-manifest",
			label: "Apply LVS manifest to the open layout",
			test: isLvsFileName,
			open: async (file) => {
				await applyLvsFile(new Blob([await file.read()]), file.name);
			},
		});
		const onDragOver = (ev: DragEvent) => {
			if (!get(gdsStore).document || !overViewer(ev.target)) return;
			if (!ev.dataTransfer?.types.includes("Files")) return;
			// allow the drop; the drop handler decides whether it is a manifest
			ev.preventDefault();
		};
		const onDrop = (ev: DragEvent) => {
			if (!get(gdsStore).document || !overViewer(ev.target)) return;
			const f = lvsFileFrom(ev.dataTransfer);
			if (!f) return;
			ev.preventDefault();
			ev.stopPropagation();
			void applyLvsFile(f, f.name);
		};
		window.addEventListener("dragover", onDragOver, true);
		window.addEventListener("drop", onDrop, true);
		teardown = () => {
			offRestore();
			offEmbedTab();
			viewWaiter?.();
			viewWaiter = null;
			offSource();
			offSession();
			offTab?.();
			offHandler();
			window.removeEventListener("dragover", onDragOver, true);
			window.removeEventListener("drop", onDrop, true);
		};
	}
	return () => {
		installed = Math.max(0, installed - 1);
		if (installed === 0) {
			teardown?.();
			teardown = null;
		}
	};
}
