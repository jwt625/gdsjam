/**
 * Right icon rail (DevLog-008-22): one rail at the window's right edge that docked panels put
 * their icon on while minimized (the layer column collapsed, the docked minimap minimized). It is
 * shown only while it has items. App renders it; panels register their items here.
 */
import { derived, type Readable, writable } from "svelte/store";
import type { LayerDockColumn } from "./minimapDock";

export type RailItemId = "layers" | "minimap";

export interface RailItem {
	id: RailItemId;
	/** Top items sit at the rail's top, bottom items at its bottom. */
	slot: "top" | "bottom";
	/** Tooltip. */
	title: string;
	ariaLabel: string;
	/** Stroke path, 24x24 viewBox, square caps (like the side-panel rail icons). */
	icon: string;
	/** Shown panel (stronger background), e.g. the expanded layer column. */
	active: boolean;
	testId: string;
	onActivate: () => void;
}

/** Stacked-layers stroke icon. */
export const LAYERS_RAIL_ICON = "M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5";
/** Minimap stroke icon: the layout frame with a small viewport rectangle in it. */
export const MINIMAP_RAIL_ICON = "M3 5h18v14H3zM11 9h6v5h-6z";

const ORDER: Record<RailItemId, number> = { layers: 0, minimap: 1 };

/** Top items first, then bottom items; a fixed order inside each group (layers before minimap). */
export function sortRailItems(items: readonly RailItem[]): RailItem[] {
	return [...items].sort(
		(a, b) => (a.slot === b.slot ? 0 : a.slot === "top" ? -1 : 1) || ORDER[a.id] - ORDER[b.id],
	);
}

/**
 * How the layer panel shows on the rail: `collapsed` (the docked column folded to the rail, click
 * expands), `active` (the column is expanded and the rail is shown for the minimap: the icon is
 * highlighted, click collapses the column), or `none`.
 */
export function layerRailMode(
	column: LayerDockColumn,
	minimapOnRail: boolean,
): "none" | "collapsed" | "active" {
	if (column === "rail") return "collapsed";
	if (column === "column" && minimapOnRail) return "active";
	return "none";
}

/** The docked minimap is on the rail: docked (corner or column), shown (not hidden by M) and minimized. */
export function isMinimapOnRail(docked: boolean, visible: boolean, minimized: boolean): boolean {
	return docked && visible && minimized;
}

const items = writable<Partial<Record<RailItemId, RailItem>>>({});

/** Registered items in display order. The rail is shown when this is not empty. */
export const rightRailItems: Readable<RailItem[]> = derived(items, (map) =>
	sortRailItems(Object.values(map).filter((item): item is RailItem => !!item)),
);

/** Register (or with null remove) a panel's rail item. */
export function setRailItem(id: RailItemId, item: RailItem | null): void {
	items.update((map) => {
		if (!item && !map[id]) return map;
		const next = { ...map };
		if (item) next[id] = item;
		else delete next[id];
		return next;
	});
}

/**
 * Enter and Space activate a focused button. The viewer's window-level shortcuts (Enter zooms,
 * Space pans) would cancel that, so rail and minimize buttons stop these two keys.
 */
export function keepActivationKeys(e: KeyboardEvent): void {
	if (e.key === "Enter" || e.key === " ") e.stopPropagation();
}

/** Focus a rail item's button once it is rendered (keyboard users keep their place). */
export function focusRailItem(id: RailItemId): void {
	requestAnimationFrame(() =>
		document.querySelector<HTMLElement>(`[data-rail-item="${id}"]`)?.focus(),
	);
}

/** True while the docked minimap is minimized to the rail (set by the minimap). */
export const minimapOnRail = writable(false);

/** Window rect of the shown rail (CSS px), or null; the menu button keeps clear of it. */
export const rightRailRect = writable<{
	left: number;
	top: number;
	right: number;
	bottom: number;
} | null>(null);
