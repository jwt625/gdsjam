/**
 * Picking selection store (DevLog-008-06). Local viewer state only: never
 * synced over collaboration and never written to the URL (decision D1).
 */

import { get, writable } from "svelte/store";
import { type ClickMemory, resolveClick, targetForLevel } from "./levels";
import type { PickEvent, PickLevel, SelectionEntry } from "./types";
import { selectionKey } from "./types";

export interface PickingState {
	selected: SelectionEntry[];
	/** Index of the primary entry in `selected` (-1 when empty). */
	primary: number;
	hover: SelectionEntry | null;
	pickLevel: PickLevel;
	spotlight: boolean;
	lastClick: ClickMemory | null;
	/** Bumped when the primary selection came from the canvas (the tree reveals it). */
	revealVersion: number;
}

const PICK_LEVEL_KEY = "gdsjam_pick_level";

function loadPickLevel(): PickLevel {
	try {
		const raw = typeof localStorage !== "undefined" ? localStorage.getItem(PICK_LEVEL_KEY) : null;
		if (raw === "auto" || raw === "polygon") return raw;
		const n = raw === null ? Number.NaN : Number(raw);
		if (Number.isInteger(n) && n >= 0) return n;
	} catch {
		// storage unavailable
	}
	return "auto";
}

function savePickLevel(level: PickLevel): void {
	try {
		localStorage.setItem(PICK_LEVEL_KEY, String(level));
	} catch {
		// storage unavailable
	}
}

function initialState(): PickingState {
	return {
		selected: [],
		primary: -1,
		hover: null,
		pickLevel: loadPickLevel(),
		spotlight: false,
		lastClick: null,
		revealVersion: 0,
	};
}

function createPickingSelection() {
	const store = writable<PickingState>(initialState());
	const { subscribe, update } = store;

	return {
		subscribe,
		snapshot(): PickingState {
			return get(store);
		},
		/** Apply a canvas click (level, Alt/Ctrl up, Shift add, overlap cycling). */
		handleClick(event: PickEvent): void {
			update((s) => {
				const next = resolveClick(s, event, s.pickLevel);
				const changed =
					next.selected.length !== s.selected.length ||
					next.selected.some((e, i) => selectionKey(e) !== selectionKey(s.selected[i] ?? e)) ||
					next.primary !== s.primary;
				return {
					...s,
					selected: next.selected,
					primary: next.primary,
					lastClick: next.lastClick,
					revealVersion:
						changed && next.selected.length > 0 ? s.revealVersion + 1 : s.revealVersion,
				};
			});
		},
		/** Apply a hover event: the entry a click would select at the current level. */
		handleHover(event: PickEvent): void {
			update((s) => {
				const hover = targetForLevel(event.hits, s.pickLevel);
				const same =
					(hover === null && s.hover === null) ||
					(hover !== null && s.hover !== null && selectionKey(hover) === selectionKey(s.hover));
				return same ? s : { ...s, hover };
			});
		},
		clearHover(): void {
			update((s) => (s.hover ? { ...s, hover: null } : s));
		},
		/** Select one entry (tree row, breadcrumb, search result). `add` keeps the others. */
		select(entry: SelectionEntry, options: { add?: boolean; reveal?: boolean } = {}): void {
			update((s) => {
				const key = selectionKey(entry);
				let selected: SelectionEntry[];
				if (options.add) {
					const rest = s.selected.filter((e) => selectionKey(e) !== key);
					selected = [...rest, entry];
				} else {
					selected = [entry];
				}
				return {
					...s,
					selected,
					primary: selected.length - 1,
					lastClick: null,
					revealVersion: options.reveal ? s.revealVersion + 1 : s.revealVersion,
				};
			});
		},
		/** Make an existing entry primary. */
		setPrimary(index: number): void {
			update((s) => (index >= 0 && index < s.selected.length ? { ...s, primary: index } : s));
		},
		clear(): void {
			update((s) =>
				s.selected.length === 0 && !s.lastClick
					? s
					: { ...s, selected: [], primary: -1, lastClick: null },
			);
		},
		/** Document or render scope changed: drop selection and hover, keep level and spotlight. */
		reset(): void {
			update((s) => ({ ...s, selected: [], primary: -1, hover: null, lastClick: null }));
		},
		setPickLevel(pickLevel: PickLevel): void {
			savePickLevel(pickLevel);
			update((s) => ({ ...s, pickLevel, lastClick: null }));
		},
		setSpotlight(spotlight: boolean): void {
			update((s) => ({ ...s, spotlight }));
		},
	};
}

export const pickingSelection = createPickingSelection();

/** Primary selected entry, or null. */
export function primaryEntry(state: PickingState): SelectionEntry | null {
	return state.selected[state.primary] ?? null;
}
