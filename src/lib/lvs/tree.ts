/**
 * Hierarchy tree for the LVS view: die > subsystem > category > component > part.
 * The category tier groups the top-level components attached to a hierarchy node.
 */

import type { LvsIndex } from "./lvsIndex";
import type { LvsSel } from "./selection";
import type { LvsComponent, LvsHierarchyNode, LvsMatchType } from "./types";

export type TreeNodeKind = "die" | "subsystem" | "category" | "component" | "part" | "group";

export interface TreeNode {
	key: string;
	kind: TreeNodeKind;
	label: string;
	color: string;
	sel: LvsSel | null;
	depth: number;
	parentKey: string | null;
	children: TreeNode[];
	/** Group nodes: component totals (including parts). */
	total?: number;
	matched?: number;
	/** Component nodes. */
	match?: LvsMatchType;
	matchedNode?: boolean;
	conf?: "L" | "I";
	/** Lowercase text used by the search filter. */
	search: string;
}

export interface TreeRow {
	node: TreeNode;
	open: boolean;
}

function countOf(index: LvsIndex, comps: LvsComponent[]): { total: number; matched: number } {
	return { total: comps.length, matched: comps.filter((c) => index.isMatched(c)).length };
}

export function buildTree(index: LvsIndex): TreeNode[] {
	const compNode = (c: LvsComponent, depth: number, parentKey: string, part: boolean): TreeNode => {
		const key = `c:${c.id}`;
		const node: TreeNode = {
			key,
			kind: part ? "part" : "component",
			label: c.name,
			color: index.category(c.category).color,
			sel: { type: "comp", key: c.id },
			depth,
			parentKey,
			children: [],
			match: c.layout.match,
			matchedNode: index.isMatched(c),
			search: [c.name, c.short ?? "", c.id, ...c.layout.paths].join(" ").toLowerCase(),
			...(c.conf ? { conf: c.conf } : {}),
		};
		node.children = (index.partsOf.get(c.id) ?? []).map((p) => compNode(p, depth + 1, key, true));
		return node;
	};
	const categoryGroups = (
		comps: LvsComponent[],
		hierId: string,
		depth: number,
		parentKey: string,
	): TreeNode[] => {
		const byCat = new Map<string, LvsComponent[]>();
		for (const c of comps) {
			const l = byCat.get(c.category);
			if (l) l.push(c);
			else byCat.set(c.category, [c]);
		}
		const order = Object.keys(index.manifest.categories);
		const cats = [...byCat.keys()].sort((a, b) => {
			const ia = order.indexOf(a);
			const ib = order.indexOf(b);
			return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
		});
		return cats.map((cat) => {
			const list = byCat.get(cat) as LvsComponent[];
			const key = `sc:${hierId}|${cat}`;
			const all = list.flatMap((c) => index.compWithParts(c.id));
			const meta = index.category(cat);
			return {
				key,
				kind: "category" as const,
				label: meta.name,
				color: meta.color,
				sel: { type: "subcat" as const, key: `${hierId}|${cat}` },
				depth,
				parentKey,
				children: list.map((c) => compNode(c, depth + 1, key, false)),
				...countOf(index, all),
				search: meta.name.toLowerCase(),
			};
		});
	};
	const hierNode = (h: LvsHierarchyNode, depth: number, parentKey: string | null): TreeNode => {
		const key = `h:${h.id}`;
		const childHier = (index.hierChildren.get(h.id) ?? []).filter(
			// hierarchy entries of kind component/part that mirror a component are shown as that component
			(ch) => !((ch.kind === "component" || ch.kind === "part") && index.compById.has(ch.id)),
		);
		return {
			key,
			kind: h.kind === "die" ? "die" : "subsystem",
			label: h.name,
			color: index.hierColor(h.id),
			sel: { type: "hier", key: h.id },
			depth,
			parentKey,
			children: [
				...childHier.map((ch) => hierNode(ch, depth + 1, key)),
				...categoryGroups(index.compsDirect.get(h.id) ?? [], h.id, depth + 1, key),
			],
			...countOf(index, index.compsUnderHier(h.id)),
			search: `${h.name} ${h.id}`.toLowerCase(),
		};
	};
	const roots = index.hierRoots
		.filter((h) => !((h.kind === "component" || h.kind === "part") && index.compById.has(h.id)))
		.map((h) => hierNode(h, 0, null));
	if (index.compsUnplaced.length) {
		const key = "u:";
		const all = index.compsUnplaced.flatMap((c) => index.compWithParts(c.id));
		roots.push({
			key,
			kind: "group",
			label: "No subsystem",
			color: "#8a929e",
			sel: null,
			depth: 0,
			parentKey: null,
			children: categoryGroups(index.compsUnplaced, "", 1, key),
			...countOf(index, all),
			search: "no subsystem",
		});
	}
	return roots;
}

export function walkTree(nodes: TreeNode[], fn: (n: TreeNode) => void): void {
	for (const n of nodes) {
		fn(n);
		walkTree(n.children, fn);
	}
}

/** Keys of nodes open at a given expansion tier (nodes with depth < tier). */
export function keysForTier(roots: TreeNode[], tier: number): Set<string> {
	const out = new Set<string>();
	walkTree(roots, (n) => {
		if (n.children.length && n.depth < tier) out.add(n.key);
	});
	return out;
}

/** Keys of nodes matching a query plus all their ancestors; null when the query is empty. */
export function searchKeys(roots: TreeNode[], query: string): Set<string> | null {
	const q = query.trim().toLowerCase();
	if (!q) return null;
	const out = new Set<string>();
	const visit = (n: TreeNode, chain: string[]): boolean => {
		let any = n.search.includes(q);
		for (const ch of n.children) if (visit(ch, [...chain, n.key])) any = true;
		if (any) {
			out.add(n.key);
			for (const k of chain) out.add(k);
		}
		return any;
	};
	for (const r of roots) visit(r, []);
	return out;
}

/** Visible rows in display order. With a search set, only matching nodes and ancestors show, fully opened. */
export function flattenTree(
	roots: TreeNode[],
	open: Set<string>,
	filter: Set<string> | null,
): TreeRow[] {
	const rows: TreeRow[] = [];
	const add = (n: TreeNode) => {
		if (filter && !filter.has(n.key)) return;
		const isOpen = filter ? n.children.some((c) => filter.has(c.key)) : open.has(n.key);
		rows.push({ node: n, open: isOpen });
		if (isOpen) for (const c of n.children) add(c);
	};
	for (const r of roots) add(r);
	return rows;
}

/** Map from node key to node. */
export function treeByKey(roots: TreeNode[]): Map<string, TreeNode> {
	const m = new Map<string, TreeNode>();
	walkTree(roots, (n) => m.set(n.key, n));
	return m;
}

/** Tree node key for a selection, if the tree has one. */
export function keyForSel(sel: LvsSel | null): string | null {
	if (!sel) return null;
	switch (sel.type) {
		case "comp":
			return `c:${sel.key}`;
		case "hier":
			return `h:${sel.key}`;
		case "subcat":
			return `sc:${sel.key}`;
		case "cat":
			return null;
	}
}

/** Ancestor keys (root first) of a node. */
export function ancestorKeys(byKey: Map<string, TreeNode>, key: string): string[] {
	const out: string[] = [];
	let cur = byKey.get(key);
	while (cur?.parentKey) {
		out.unshift(cur.parentKey);
		cur = byKey.get(cur.parentKey);
	}
	return out;
}
