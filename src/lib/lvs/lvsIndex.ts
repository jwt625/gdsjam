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
	itemsByComp: Map<string, LvsSchematicItem[]>;
	groupBBox: Map<string, LvsBBox>;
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
	const itemsByComp = new Map<string, LvsSchematicItem[]>();
	for (const it of manifest.schematic?.items ?? [])
		for (const id of it.comps) push(itemsByComp, id, it);
	const groupBBox = new Map<string, LvsBBox>(
		(manifest.schematic?.groups ?? []).map((g) => [g.id, g.bbox]),
	);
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
		resolvePath,
		isMatched: isMatchedComponent,
	};
}
