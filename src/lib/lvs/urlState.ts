/**
 * URL state for the LVS view: mode, pinned selection, schematic view and viewBox.
 * Parameters: `lvsmode=component|category|subsystem`, `lvssel=comp:<id>|cat:<id>|hier:<id>|subcat:<hier>|<cat>`,
 * `lvsview=<view id>` (nested schematic view; absent: the root view), `lvssvb=x,y,w,h` (in that
 * view's coordinates). Other query parameters are preserved.
 */

import { LVS_MODES, type LvsMode, type LvsSel, parseSelKey, selKey } from "./selection";

export interface LvsUrlState {
	mode?: LvsMode;
	sel?: LvsSel | null;
	/** Schematic viewBox [x, y, w, h], in the coordinates of `view`. */
	svb?: [number, number, number, number] | null;
	/** Nested schematic view id; null is the root view (DevLog-008-24). */
	view?: string | null;
}

export const URL_KEYS = {
	mode: "lvsmode",
	sel: "lvssel",
	svb: "lvssvb",
	view: "lvsview",
} as const;

/** Longest accepted `lvsview` value (view ids are hierarchy ids, at most 256 characters). */
const MAX_VIEW_ID = 256;

export function decodeUrlState(search: string | URLSearchParams): LvsUrlState {
	const q = typeof search === "string" ? new URLSearchParams(search) : search;
	const out: LvsUrlState = {};
	const m = q.get(URL_KEYS.mode);
	if (m && (LVS_MODES as readonly string[]).includes(m)) out.mode = m as LvsMode;
	const s = q.get(URL_KEYS.sel);
	if (s) {
		const sel = parseSelKey(s);
		if (sel) out.sel = sel;
	}
	const v = q.get(URL_KEYS.svb);
	if (v) {
		const n = v.split(",").map(Number);
		if (n.length === 4 && n.every(Number.isFinite) && (n[2] as number) > 0 && (n[3] as number) > 0)
			out.svb = n as [number, number, number, number];
	}
	const view = q.get(URL_KEYS.view);
	if (view && view.length <= MAX_VIEW_ID) out.view = view;
	return out;
}

/**
 * The view state `search` names, or null when it names none. Embedded pages read it once as the
 * view's initial state and never write it back (DevLog-008-23).
 */
export function viewStateFromSearch(search: string): LvsUrlState | null {
	const s = decodeUrlState(search);
	return s.mode !== undefined || s.sel || s.svb || s.view ? s : null;
}

function round(x: number): string {
	return String(Math.round(x * 100) / 100);
}

/** Write state into a copy of `search`, keeping unrelated parameters. Returns the query string without "?". */
export function encodeUrlState(state: LvsUrlState, search: string | URLSearchParams = ""): string {
	const q = new URLSearchParams(search);
	if (state.mode !== undefined) {
		if (state.mode === "component") q.delete(URL_KEYS.mode);
		else q.set(URL_KEYS.mode, state.mode);
	}
	if (state.sel !== undefined) {
		if (state.sel) q.set(URL_KEYS.sel, selKey(state.sel));
		else q.delete(URL_KEYS.sel);
	}
	if (state.svb !== undefined) {
		if (state.svb) q.set(URL_KEYS.svb, state.svb.map(round).join(","));
		else q.delete(URL_KEYS.svb);
	}
	if (state.view !== undefined) {
		if (state.view) q.set(URL_KEYS.view, state.view);
		else q.delete(URL_KEYS.view);
	}
	return q.toString();
}
