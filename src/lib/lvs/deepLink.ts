/**
 * Self-contained links (DevLog-008-19): the URL names the loaded layout's source, so a link to an
 * LVS selection opens the same layout and manifest in a fresh page.
 * - `example=<id>`: a built-in example (layout, layer properties and LVS manifest as on a click);
 * - `url=<link>` (+ `lvs=`, `lyp=`): a remote file;
 * - local files and session downloads cannot be linked: no source and no LVS view parameters.
 * Pure helpers; the wiring is in `src/components/lvs/lvsIntegration.ts` and `App.svelte`.
 */

import { type LvsSel, parseSelKey } from "./selection";
import { URL_KEYS } from "./urlState";

export const EXAMPLE_PARAM = "example";
/** Parameters that name the layout and its side files. */
const SOURCE_PARAMS = [EXAMPLE_PARAM, "url", "lvs", "lyp"] as const;

export type LayoutSource =
	/**
	 * `lvs` / `lyp`: the start-up URL's manifest / layer properties were applied to this example
	 * (they replace the example's own), so the URL keeps them to reproduce what is shown.
	 */
	| { kind: "example"; id: string; lvs?: boolean; lyp?: boolean }
	| { kind: "url"; url: string }
	| { kind: "local" };

/**
 * Query string (without "?") naming `source`, other parameters kept; null when the URL already
 * says so. An example drops `url`, and `lvs` / `lyp` unless they were applied to it. Local layouts
 * drop every source and LVS view parameter: a link cannot reproduce them.
 */
export function searchForLayoutSource(search: string, source: LayoutSource): string | null {
	const q = new URLSearchParams(search);
	const before = q.toString();
	if (source.kind === "example") {
		if (q.get(EXAMPLE_PARAM) !== source.id) q.set(EXAMPLE_PARAM, source.id);
		q.delete("url");
		if (!source.lvs) q.delete("lvs");
		if (!source.lyp) q.delete("lyp");
	} else if (source.kind === "url") {
		if (q.get("url") !== source.url) q.set("url", source.url);
		q.delete(EXAMPLE_PARAM);
	} else {
		for (const k of SOURCE_PARAMS) q.delete(k);
		for (const k of Object.values(URL_KEYS)) q.delete(k);
	}
	const after = q.toString();
	return after === before ? null : after;
}

/** True when the URL carries LVS view state (`lvsmode`, `lvssel` or `lvssvb`). */
export function hasLvsViewParams(search: string): boolean {
	const q = new URLSearchParams(search);
	return Object.values(URL_KEYS).some((k) => q.has(k));
}

export type StartupLayout =
	| { kind: "none" }
	| { kind: "example"; id: string }
	/** Old link: LVS selection without a source; resolved against the examples' manifests. */
	| { kind: "legacy"; sel: LvsSel };

/**
 * Which layout `example=` or an old LVS link asks for at start-up. `room` (session) and `url`
 * take precedence and are handled by the app; then `example`; then an LVS selection alone.
 */
export function startupLayout(search: string): StartupLayout {
	const q = new URLSearchParams(search);
	if (q.get("room") || q.get("url")) return { kind: "none" };
	const id = q.get(EXAMPLE_PARAM)?.trim();
	if (id) return { kind: "example", id };
	const raw = q.get(URL_KEYS.sel);
	const sel = raw ? parseSelKey(raw) : null;
	return sel ? { kind: "legacy", sel } : { kind: "none" };
}

/** The one example with an LVS manifest, or null when there are none or several. */
export function legacyLinkExample<T extends { lvsUrl?: string }>(examples: readonly T[]): T | null {
	const withLvs = examples.filter((e) => !!e.lvsUrl);
	return withLvs.length === 1 ? (withLvs[0] as T) : null;
}
