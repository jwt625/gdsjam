/**
 * Side panel tab registry and panel state.
 *
 * Other features add tabs with `registerSidePanelTab` without editing the panel
 * internals. Panel state (collapsed, active tab, width) persists in localStorage.
 */

import type { Component } from "svelte";
import { derived, get, type Readable, writable } from "svelte/store";

export interface SidePanelTabProps {
	/** True while this tab is the visible one (panel open and tab active). */
	active: boolean;
}

export interface SidePanelTab {
	/** Stable unique id, also used to persist the active tab. */
	id: string;
	/** Plain-words label shown in the rail tooltip and the panel header. */
	title: string;
	/** SVG path data for a 24x24 stroke icon (stroke="currentColor", fill="none"). */
	icon: string;
	/** Sort key; lower first. Built-ins: files 10, examples 20. */
	order?: number;
	/** Svelte component rendered as the tab body. */
	component: Component<SidePanelTabProps>;
	/**
	 * The tab sizes itself and draws its own resize splitter (the LVS view). While it is shown the
	 * panel content takes the tab body's width and drops the panel's resize handle.
	 */
	ownsWidth?: boolean;
}

export interface SidePanelState {
	collapsed: boolean;
	/** Requested tab id. May name a tab that is not registered (yet). */
	activeTabId: string;
	width: number;
}

export const SIDE_PANEL_STORAGE_KEY = "gdsjam_side_panel";
export const SIDE_PANEL_DEFAULT_WIDTH = 280;
export const SIDE_PANEL_MIN_WIDTH = 200;
export const SIDE_PANEL_MAX_WIDTH = 640;
/** Largest share of the window the panel may take. */
export const SIDE_PANEL_MAX_WINDOW_FRACTION = 0.6;
/** Below this window width the panel starts collapsed when nothing is stored. */
export const SIDE_PANEL_AUTO_COLLAPSE_BELOW = 1024;
const DEFAULT_TAB_ID = "examples";

const DEFAULT_ORDER = 100;

const tabsStore = writable<SidePanelTab[]>([]);

function sortTabs(tabs: SidePanelTab[]): SidePanelTab[] {
	return [...tabs].sort(
		(a, b) => (a.order ?? DEFAULT_ORDER) - (b.order ?? DEFAULT_ORDER) || a.id.localeCompare(b.id),
	);
}

/** Add a tab, or replace the tab with the same id. Returns an unregister function. */
export function registerSidePanelTab(tab: SidePanelTab): () => void {
	tabsStore.update((tabs) => sortTabs([...tabs.filter((t) => t.id !== tab.id), tab]));
	return () => {
		// Only remove the exact registration, not a later replacement with the same id.
		tabsStore.update((tabs) => tabs.filter((t) => t !== tab));
	};
}

/** Remove a tab by id. */
export function unregisterSidePanelTab(id: string): void {
	tabsStore.update((tabs) => tabs.filter((t) => t.id !== id));
}

/** Registered tabs, sorted by `order`. */
export const sidePanelTabs: Readable<SidePanelTab[]> = { subscribe: tabsStore.subscribe };

function maxWidthForWindow(): number {
	if (typeof window === "undefined") return SIDE_PANEL_MAX_WIDTH;
	return Math.max(
		SIDE_PANEL_MIN_WIDTH,
		Math.min(SIDE_PANEL_MAX_WIDTH, Math.floor(window.innerWidth * SIDE_PANEL_MAX_WINDOW_FRACTION)),
	);
}

/** Clamp a width to the allowed range for the current window. */
export function clampSidePanelWidth(px: number): number {
	if (!Number.isFinite(px)) return SIDE_PANEL_DEFAULT_WIDTH;
	return Math.round(Math.min(maxWidthForWindow(), Math.max(SIDE_PANEL_MIN_WIDTH, px)));
}

function defaultState(): SidePanelState {
	const narrow =
		typeof window !== "undefined" && window.innerWidth < SIDE_PANEL_AUTO_COLLAPSE_BELOW;
	return { collapsed: narrow, activeTabId: DEFAULT_TAB_ID, width: SIDE_PANEL_DEFAULT_WIDTH };
}

function loadState(): SidePanelState {
	const fallback = defaultState();
	try {
		const raw =
			typeof localStorage !== "undefined" ? localStorage.getItem(SIDE_PANEL_STORAGE_KEY) : null;
		if (!raw) return fallback;
		const parsed = JSON.parse(raw) as Partial<SidePanelState>;
		return {
			collapsed: typeof parsed.collapsed === "boolean" ? parsed.collapsed : fallback.collapsed,
			activeTabId:
				typeof parsed.activeTabId === "string" && parsed.activeTabId
					? parsed.activeTabId
					: fallback.activeTabId,
			width: typeof parsed.width === "number" ? parsed.width : fallback.width,
		};
	} catch {
		return fallback;
	}
}

function saveState(state: SidePanelState): void {
	try {
		localStorage.setItem(SIDE_PANEL_STORAGE_KEY, JSON.stringify(state));
	} catch {
		// Storage can be unavailable (private mode, quota); the panel still works.
	}
}

/**
 * Id of the tab shown for a requested id: the requested one if registered, else the first
 * registered (as `activeSidePanelTab`); the requested id while no tab is registered.
 */
function shownTabId(tabs: SidePanelTab[], requested: string): string {
	return (tabs.find((t) => t.id === requested) ?? tabs[0])?.id ?? requested;
}

function createSidePanelStore() {
	const state = writable<SidePanelState>(loadState());
	const apply = (fn: (s: SidePanelState) => SidePanelState) => {
		state.update((s) => {
			const next = fn(s);
			saveState(next);
			return next;
		});
	};

	return {
		subscribe: state.subscribe,
		/** Expand the panel, optionally switching to a tab. */
		open(tabId?: string): void {
			apply((s) => ({ ...s, collapsed: false, activeTabId: tabId ?? s.activeTabId }));
		},
		collapse(): void {
			apply((s) => ({ ...s, collapsed: true }));
		},
		/**
		 * Rail-button behavior: clicking the visible tab collapses, any other tab opens it. The
		 * visible tab is the shown one (the requested tab may not be registered, e.g. "lvs").
		 */
		toggle(tabId: string): void {
			apply((s) =>
				!s.collapsed && shownTabId(get(tabsStore), s.activeTabId) === tabId
					? { ...s, collapsed: true }
					: { ...s, collapsed: false, activeTabId: tabId },
			);
		},
		/** Set the content width in CSS px (clamped, persisted). */
		setWidth(px: number): void {
			apply((s) => ({ ...s, width: clampSidePanelWidth(px) }));
		},
		/** Re-read persisted state (tests and storage events). */
		reload(): void {
			state.set(loadState());
		},
		/** Current state snapshot. */
		snapshot(): SidePanelState {
			return get(state);
		},
	};
}

export const sidePanel = createSidePanelStore();

/** The tab actually shown: the requested one if registered, else the first registered tab. */
export const activeSidePanelTab: Readable<SidePanelTab | null> = derived(
	[sidePanelTabs, sidePanel],
	([$tabs, $panel]) => $tabs.find((t) => t.id === $panel.activeTabId) ?? $tabs[0] ?? null,
);
