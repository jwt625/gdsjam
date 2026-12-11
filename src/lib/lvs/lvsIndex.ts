/**
 * Lookup structures over a validated LVS manifest.
 */

import { normalizePath, pathAncestors } from "./paths";
import type {
	LvsBBox,
	LvsCategory,
	LvsComponent,
	LvsConnection,
	LvsHierarchyNode,
	LvsLayoutOnly,
	LvsManifest,
	LvsSchematicGroup,
	LvsSchematicItem,
} from "./types";

export const FALLBACK_CATEGORY: LvsCategory = { name: "Uncategorized", color: "#8a929e" };
export const FALLBACK_SUBSYSTEM_COLOR = "#8a929e";
/** Display colors for subsystems that carry no color in the manifest (assigned in manifest order). */
export const SUBSYSTEM_PALETTE = [
	"#ff5252",
	"#ffd740",
	"#e040fb",
	"#448aff",
	"#69f0ae",
	"#40c4ff",
	"#ff6e40",
	"#b388ff",
	"#c6ff00",
	"#ff4081",
	"#18ffff",
	"#ffab40",
	"#8c9eff",
	"#ea80fc",
	"#b9f6ca",
	"#ffd180",
];

/** Id of the root schematic view (nested view ids are hierarchy ids, never empty). */
export const ROOT_VIEW = "";

/** One schematic view: the root (`ROOT_VIEW`) or a nested view (C4 amendment "schematic views"). */
export interface LvsViewInfo {
	id: string;
	/** Parent view id (`ROOT_VIEW` for top-level views), null for the root. */
	parent: string | null;
	title: string;
	viewBox: [number, number, number, number];
	groups: LvsSchematicGroup[];
	items: LvsSchematicItem[];
	/** Group bboxes of this view, in its coordinates. */
	groupBBox: Map<string, LvsBBox>;
}

export interface PathResolution {
	/** The manifest path that matched (the picked path or its nearest ancestor). */
	matchedPath: string;
	componentIds: string[];
	/** Hierarchy nodes whose own layout block matched (only when no component claims the path). */
	hierIds: string[];
	layoutOnly: LvsLayoutOnly | null;
	/** True when the picked path itself matched (not an ancestor). */
	exact: boolean;
}

export interface LvsIndex {
	manifest: LvsManifest;
	compById: Map<string, LvsComponent>;
	hierById: Map<string, LvsHierarchyNode>;
	/** Hierarchy roots in manifest order. */
	hierRoots: LvsHierarchyNode[];
	hierChildren: Map<string, LvsHierarchyNode[]>;
	/** Components attached directly to a hierarchy node (top-level components only, no parts). */
	compsDirect: Map<string, LvsComponent[]>;
	/** Top-level components whose subsystem is null. */
	compsUnplaced: LvsComponent[];
	/** Parts of a component (components whose parent is that component). */
	partsOf: Map<string, LvsComponent[]>;
	compsByCategory: Map<string, LvsComponent[]>;
	/** Schematic items per component, over every view. */
	itemsByComp: Map<string, LvsSchematicItem[]>;
	/** Group bboxes of the root view. */
	groupBBox: Map<string, LvsBBox>;
	/** Schematic views by id, root first (`ROOT_VIEW`); empty without a schematic. */
	views: Map<string, LvsViewInfo>;
	/** True when the schematic has nested views. */
	hasViews: boolean;
	/** View chain from the root to `id` (inclusive); empty for an unknown view. */
	viewPath(id: string): LvsViewInfo[];
	connectionsOut: Map<string, LvsConnection[]>;
	connectionsIn: Map<string, LvsConnection[]>;
	pathToComps: Map<string, string[]>;
	/** Layout blocks claimed by hierarchy nodes (additive C4 extension). */
	pathToHier: Map<string, string[]>;
	layoutOnlyByPath: Map<string, LvsLayoutOnly>;
	category(id: string): LvsCategory;
	/** Hierarchy node chain from the root to `id` (inclusive). */
	hierPath(id: string): LvsHierarchyNode[];
	/** Component chain from the top-level component to `id` (inclusive). */
	compChain(id: string): LvsComponent[];
	/** Component plus all nested parts. */
	compWithParts(id: string): LvsComponent[];
	/** All components (including parts) under a hierarchy node and its descendants. */
	compsUnderHier(id: string): LvsComponent[];
	/** Subsystem color: hierarchy node color, else nearest ancestor color, else fallback. */
	hierColor(id: string | null): string;
	/**
	 * View a selection lives in: a component's device view (else its nearest parent component's,
	 * else the view of another item drawing it, such as a wire, else its subsystem's); a hierarchy node's block view (else its nearest ancestor's, else the
	 * root); a subsystem category's node's. Null: no preference (categories, unknown ids).
	 * With `current` (the view shown): a hierarchy node (or subsystem category) whose own view is
	 * `current` or one of its ancestors keeps `current`, so selecting a row while inside it does not
	 * jump out to the block.
	 */
	homeView(sel: { type: string; key: string } | null, current?: string): string | null;
	/** Nearest-ancestor lookup from a layout path (a deeper pick maps to its enclosing component). */
	resolvePath(path: string): PathResolution | null;
	isMatched(c: LvsComponent): boolean;
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V): void {
	const a = m.get(k);
	if (a) a.push(v);
	else m.set(k, [v]);
}

export function isMatchedComponent(c: LvsComponent): boolean {
	return c.layout.match !== "none" && c.layout.paths.length > 0;
}

export function buildIndex(manifest: LvsManifest): LvsIndex {
	const compById = new Map(manifest.components.map((c) => [c.id, c]));
	const hierById = new Map(manifest.hierarchy.map((h) => [h.id, h]));
	const hierChildren = new Map<string, LvsHierarchyNode[]>();
	const hierRoots: LvsHierarchyNode[] = [];
	for (const h of manifest.hierarchy) {
		if (h.parent === null) hierRoots.push(h);
		else push(hierChildren, h.parent, h);
	}
	const compsDirect = new Map<string, LvsComponent[]>();
	const compsUnplaced: LvsComponent[] = [];
	const partsOf = new Map<string, LvsComponent[]>();
	const compsByCategory = new Map<string, LvsComponent[]>();
	for (const c of manifest.components) {
		push(compsByCategory, c.category, c);
		if (c.parent !== null) push(partsOf, c.parent, c);
		else if (c.subsystem !== null) push(compsDirect, c.subsystem, c);
		else compsUnplaced.push(c);
	}
	const sch = manifest.schematic;
	const views = new Map<string, LvsViewInfo>();
	if (sch) {
		const bboxes = (gs: LvsSchematicGroup[]) =>
			new Map<string, LvsBBox>(gs.map((g) => [g.id, g.bbox]));
		views.set(ROOT_VIEW, {
			id: ROOT_VIEW,
			parent: null,
			title: sch.title ?? manifest.design.name,
			viewBox: sch.viewBox,
			groups: sch.groups,
			items: sch.items,
			groupBBox: bboxes(sch.groups),
		});
		for (const v of sch.views ?? [])
			views.set(v.id, {
				id: v.id,
				parent: v.parent ?? ROOT_VIEW,
				title: v.title ?? hierById.get(v.id)?.name ?? v.id,
				viewBox: v.viewBox,
				groups: v.groups,
				items: v.items,
				groupBBox: bboxes(v.groups),
			});
	}
	const hasViews = views.size > 1;
	const itemsByComp = new Map<string, LvsSchematicItem[]>();
	/**
	 * Component -> view of its device item; component -> view of any other item drawing it (wire,
	 * label, frame: waveguides drawn as wires); hierarchy node -> view of its block.
	 */
	const deviceView = new Map<string, string>();
	const drawnView = new Map<string, string>();
	const blockView = new Map<string, string>();
	for (const v of views.values())
		for (const it of v.items) {
			for (const id of it.comps) push(itemsByComp, id, it);
			if (it.kind === "block") {
				if (it.hier !== undefined && !blockView.has(it.hier)) blockView.set(it.hier, v.id);
			} else if (it.kind === "device" || it.kind === undefined) {
				for (const id of it.comps) if (!deviceView.has(id)) deviceView.set(id, v.id);
			} else if (it.kind !== "port")
				for (const id of it.comps) if (!drawnView.has(id)) drawnView.set(id, v.id);
		}
	const groupBBox = views.get(ROOT_VIEW)?.groupBBox ?? new Map<string, LvsBBox>();
	const connectionsOut = new Map<string, LvsConnection[]>();
	const connectionsIn = new Map<string, LvsConnection[]>();
	for (const cn of manifest.connections) {
		push(connectionsOut, cn.from, cn);
		push(connectionsIn, cn.to, cn);
	}
	const pathToComps = new Map<string, string[]>();
	for (const c of manifest.components)
		if (isMatchedComponent(c))
			for (const p of c.layout.paths) push(pathToComps, normalizePath(p), c.id);
	const pathToHier = new Map<string, string[]>();
	for (const h of manifest.hierarchy)
		if (h.layout && h.layout.match !== "none")
			for (const p of h.layout.paths) {
				const np = normalizePath(p);
				// a block at the top cell would claim every unclaimed pick; keep it for highlight and fly-to only
				if (np !== "/") push(pathToHier, np, h.id);
			}
	const paletteColor = new Map<string, string>();
	manifest.hierarchy
		.filter((h) => h.kind === "subsystem")
		.forEach((h, i) => {
			paletteColor.set(h.id, SUBSYSTEM_PALETTE[i % SUBSYSTEM_PALETTE.length] as string);
		});
	const layoutOnlyByPath = new Map(manifest.layoutOnly.map((l) => [normalizePath(l.path), l]));

	const category = (id: string): LvsCategory => manifest.categories[id] ?? FALLBACK_CATEGORY;

	const hierPath = (id: string): LvsHierarchyNode[] => {
		const out: LvsHierarchyNode[] = [];
		let cur = hierById.get(id);
		while (cur && out.length < 64) {
			out.unshift(cur);
			cur = cur.parent !== null ? hierById.get(cur.parent) : undefined;
		}
		return out;
	};
	const compChain = (id: string): LvsComponent[] => {
		const out: LvsComponent[] = [];
		let cur = compById.get(id);
		while (cur && out.length < 64) {
			out.unshift(cur);
			cur = cur.parent !== null ? compById.get(cur.parent) : undefined;
		}
		return out;
	};
	const compWithParts = (id: string): LvsComponent[] => {
		const out: LvsComponent[] = [];
		const root = compById.get(id);
		if (!root) return out;
		const stack = [root];
		while (stack.length) {
			const c = stack.pop() as LvsComponent;
			out.push(c);
			const parts = partsOf.get(c.id);
			if (parts) for (let i = parts.length - 1; i >= 0; i--) stack.push(parts[i] as LvsComponent);
		}
		return out;
	};
	const underCache = new Map<string, LvsComponent[]>();
	const compsUnderHier = (id: string): LvsComponent[] => {
		const hit = underCache.get(id);
		if (hit) return hit;
		const out: LvsComponent[] = [];
		for (const c of compsDirect.get(id) ?? []) out.push(...compWithParts(c.id));
		for (const ch of hierChildren.get(id) ?? []) out.push(...compsUnderHier(ch.id));
		underCache.set(id, out);
		return out;
	};
	const hierColor = (id: string | null): string => {
		let cur = id !== null ? hierById.get(id) : undefined;
		const own = cur;
		if (own && !own.color && !(own.category && manifest.categories[own.category])) {
			const pc = paletteColor.get(own.id);
			if (pc) return pc;
		}
		while (cur) {
			if (cur.color) return cur.color;
			if (cur.category && manifest.categories[cur.category])
				return (manifest.categories[cur.category] as LvsCategory).color;
			cur = cur.parent !== null ? hierById.get(cur.parent) : undefined;
		}
		return FALLBACK_SUBSYSTEM_COLOR;
	};
	const viewPath = (id: string): LvsViewInfo[] => {
		const out: LvsViewInfo[] = [];
		let cur = views.get(id);
		while (cur && out.length < 64) {
			out.unshift(cur);
			cur = cur.parent !== null ? views.get(cur.parent) : undefined;
		}
		return out;
	};
	const hierHome = (id: string, current?: string): string => {
		if (current !== undefined && views.has(id) && viewPath(current).some((v) => v.id === id))
			return current;
		for (const h of hierPath(id).reverse()) {
			const v = blockView.get(h.id);
			if (v !== undefined) return v;
		}
		return ROOT_VIEW;
	};
	const homeView = (sel: { type: string; key: string } | null, current?: string): string | null => {
		if (!sel || !sch) return null;
		if (!hasViews) return ROOT_VIEW;
		switch (sel.type) {
			case "comp": {
				const chain = compChain(sel.key);
				for (const m of [deviceView, drawnView])
					for (let i = chain.length - 1; i >= 0; i--) {
						const v = m.get((chain[i] as LvsComponent).id);
						if (v !== undefined) return v;
					}
				let sub: string | null = null;
				for (let i = chain.length - 1; i >= 0 && sub === null; i--)
					sub = (chain[i] as LvsComponent).subsystem;
				return sub !== null ? hierHome(sub) : null;
			}
			case "hier":
				return hierById.has(sel.key) ? hierHome(sel.key, current) : null;
			case "subcat": {
				const h = sel.key.split("|")[0] as string;
				return h && hierById.has(h) ? hierHome(h, current) : null;
			}
			default:
				return null;
		}
	};
	const resolvePath = (path: string): PathResolution | null => {
		const anc = pathAncestors(normalizePath(path));
		for (let i = 0; i < anc.length; i++) {
			const p = anc[i] as string;
			const ids = pathToComps.get(p);
			if (ids)
				return { matchedPath: p, componentIds: ids, hierIds: [], layoutOnly: null, exact: i === 0 };
			const hs = pathToHier.get(p);
			if (hs)
				return { matchedPath: p, componentIds: [], hierIds: hs, layoutOnly: null, exact: i === 0 };
			const lo = layoutOnlyByPath.get(p);
			if (lo)
				return { matchedPath: p, componentIds: [], hierIds: [], layoutOnly: lo, exact: i === 0 };
		}
		return null;
	};

	return {
		manifest,
		compById,
		hierById,
		hierRoots,
		hierChildren,
		compsDirect,
		compsUnplaced,
		partsOf,
		compsByCategory,
		itemsByComp,
		groupBBox,
		views,
		hasViews,
		viewPath,
		connectionsOut,
		connectionsIn,
		pathToComps,
		pathToHier,
		layoutOnlyByPath,
		category,
		hierPath,
		compChain,
		compWithParts,
		compsUnderHier,
		hierColor,
		homeView,
		resolvePath,
		isMatched: isMatchedComponent,
	};
}
