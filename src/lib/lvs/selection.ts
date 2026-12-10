/**
 * Selection model for the LVS view: mode, hover vs pin, members and highlight sets.
 * Framework-free; components subscribe to changes.
 */

import type { LvsIndex } from "./lvsIndex";
import { isPathPrefix } from "./paths";
import type { LayoutHighlightSet, LvsBBox, LvsComponent } from "./types";

export type LvsMode = "component" | "category" | "subsystem";
export const LVS_MODES: readonly LvsMode[] = ["component", "category", "subsystem"];

export type LvsSelType = "comp" | "cat" | "hier" | "subcat";
export interface LvsSel {
	type: LvsSelType;
	/** comp: component id; cat: category id; hier: hierarchy id; subcat: `<hierarchy id>|<category id>`. */
	key: string;
}

export function selKey(sel: LvsSel | null): string {
	return sel ? `${sel.type}:${sel.key}` : "";
}

export function parseSelKey(s: string): LvsSel | null {
	const i = s.indexOf(":");
	if (i <= 0) return null;
	const type = s.slice(0, i);
	const key = s.slice(i + 1);
	if (!key || !["comp", "cat", "hier", "subcat"].includes(type)) return null;
	if (type === "subcat" && !key.includes("|")) return null;
	return { type: type as LvsSelType, key };
}

export function sameSel(a: LvsSel | null, b: LvsSel | null): boolean {
	return !!a && !!b && a.type === b.type && a.key === b.key;
}

/** True when the selection refers to something that exists in the index. */
export function selExists(index: LvsIndex, sel: LvsSel): boolean {
	switch (sel.type) {
		case "comp":
			return index.compById.has(sel.key);
		case "cat":
			return index.compsByCategory.has(sel.key) || sel.key in index.manifest.categories;
		case "hier":
			return index.hierById.has(sel.key);
		case "subcat": {
			const [h, c] = sel.key.split("|");
			return (h === "" || index.hierById.has(h as string)) && (c as string).length > 0;
		}
	}
}

/** Subsystem (hierarchy node) a component belongs to, inherited from its top-level parent. */
export function subsystemOf(index: LvsIndex, compId: string): string | null {
	const chain = index.compChain(compId);
	for (let i = chain.length - 1; i >= 0; i--) {
		const s = (chain[i] as LvsComponent).subsystem;
		if (s !== null) return s;
	}
	return null;
}

/** What a hover/click on a component selects in the given mode. */
export function selForComponent(index: LvsIndex, compId: string, mode: LvsMode): LvsSel {
	const c = index.compById.get(compId);
	if (!c || mode === "component") return { type: "comp", key: compId };
	if (mode === "category") return { type: "cat", key: c.category };
	const sub = subsystemOf(index, compId);
	return sub !== null ? { type: "hier", key: sub } : { type: "comp", key: compId };
}

/** Selection for a layout path: nearest claiming component (mode-dependent), else the nearest claiming hierarchy block. */
export function selForPath(index: LvsIndex, path: string, mode: LvsMode): LvsSel | null {
	const r = index.resolvePath(path);
	const id = r?.componentIds[0];
	if (id !== undefined) return selForComponent(index, id, mode);
	const h = r?.hierIds[0];
	return h !== undefined ? { type: "hier", key: h } : null;
}

/** Member components of a selection (a component includes its parts). */
export function members(index: LvsIndex, sel: LvsSel | null): LvsComponent[] {
	if (!sel) return [];
	switch (sel.type) {
		case "comp":
			return index.compWithParts(sel.key);
		case "cat":
			return index.compsByCategory.get(sel.key) ?? [];
		case "hier":
			return index.compsUnderHier(sel.key);
		case "subcat": {
			const [h, cat] = sel.key.split("|") as [string, string];
			// an empty hierarchy id addresses the components without a subsystem
			return (h ? (index.compsDirect.get(h) ?? []) : index.compsUnplaced)
				.filter((c) => c.category === cat)
				.flatMap((c) => index.compWithParts(c.id));
		}
	}
}

/** Highlight color of a member under a selection: subsystem color for hierarchy selections, else category color. */
export function memberColor(index: LvsIndex, sel: LvsSel, c: LvsComponent): string {
	if (sel.type === "hier") return index.hierColor(subsystemOf(index, c.id));
	return index.category(c.category).color;
}

/** True when `path` is one of `blocks` or lies below one of them (C1 prefix semantics). */
function insideAny(blocks: readonly string[], path: string): boolean {
	return blocks.some((b) => isPathPrefix(b, path));
}

/**
 * Layout highlight sets for a selection, one per color. Only matched components contribute paths.
 * A hierarchy node with its own layout block highlights the block plus the member paths that lie
 * outside it (C4 amendment 2026-12-05).
 */
export function highlightSets(
	index: LvsIndex,
	sel: LvsSel | null,
	style: LayoutHighlightSet["style"] = "both",
): LayoutHighlightSet[] {
	if (!sel) return [];
	const block = hierBlockPaths(index, sel);
	const byColor = new Map<string, Set<string>>();
	const add = (color: string, path: string) => {
		let s = byColor.get(color);
		if (!s) {
			s = new Set();
			byColor.set(color, s);
		}
		s.add(path);
	};
	if (block) for (const p of block) add(index.hierColor(sel.key), p);
	for (const c of members(index, sel)) {
		if (!index.isMatched(c)) continue;
		const col = memberColor(index, sel, c);
		for (const p of c.layout.paths) if (!block || !insideAny(block, p)) add(col, p);
	}
	return [...byColor].map(([color, paths]) => ({ paths: [...paths], color, style }));
}

/** Layout block paths claimed by a hierarchy node itself, or null (additive C4 extension). */
export function hierBlockPaths(index: LvsIndex, sel: LvsSel | null): string[] | null {
	if (sel?.type !== "hier") return null;
	const lay = index.hierById.get(sel.key)?.layout;
	return lay && lay.match !== "none" && lay.paths.length ? lay.paths : null;
}

/** Member paths of a hierarchy selection that lie outside its own layout block (empty without a block). */
export function pathsOutsideBlock(index: LvsIndex, sel: LvsSel | null): string[] {
	const block = hierBlockPaths(index, sel);
	if (!block) return [];
	const out = new Set<string>();
	for (const c of members(index, sel))
		if (index.isMatched(c)) for (const p of c.layout.paths) if (!insideAny(block, p)) out.add(p);
	return [...out];
}

/** Layout paths of a selection: a node's own block plus members outside it, else its matched members. */
export function selectionPaths(index: LvsIndex, sel: LvsSel | null): string[] {
	const block = hierBlockPaths(index, sel);
	if (block) return [...new Set([...block, ...pathsOutsideBlock(index, sel)])];
	const out = new Set<string>();
	for (const c of members(index, sel))
		if (index.isMatched(c)) for (const p of c.layout.paths) out.add(p);
	return [...out];
}

/**
 * Layout paths to fly to for a selection: a hierarchy node's own block when present (members
 * outside the block, such as long routes or die-edge ports, are highlighted but not framed),
 * else the selection paths.
 */
export function flyToPaths(index: LvsIndex, sel: LvsSel | null): string[] {
	const block = hierBlockPaths(index, sel);
	return block ? [...block] : selectionPaths(index, sel);
}

export interface LvsCrumb {
	label: string;
	sel: LvsSel;
	kind: string;
}

/** Breadcrumb from the die down to the selection: die > subsystem > ... > component > part. */
export function breadcrumb(index: LvsIndex, sel: LvsSel | null): LvsCrumb[] {
	if (!sel)
		return index.hierRoots
			.slice(0, 1)
			.map((h) => ({ label: h.name, sel: { type: "hier", key: h.id }, kind: h.kind }));
	const hierCrumbs = (id: string | null): LvsCrumb[] =>
		id === null
			? []
			: index
					.hierPath(id)
					.map((h) => ({ label: h.name, sel: { type: "hier", key: h.id }, kind: h.kind }));
	switch (sel.type) {
		case "hier":
			return hierCrumbs(sel.key);
		case "comp": {
			const chain = index.compChain(sel.key);
			const top = chain[0];
			const out = hierCrumbs(top ? subsystemOf(index, top.id) : null);
			chain.forEach((c, i) => {
				out.push({
					label: c.short || c.name,
					sel: { type: "comp", key: c.id },
					kind: i === 0 ? "component" : "part",
				});
			});
			return out;
		}
		case "subcat": {
			const [h, cat] = sel.key.split("|") as [string, string];
			return [...hierCrumbs(h), { label: index.category(cat).name, sel, kind: "category" }];
		}
		case "cat":
			return [{ label: index.category(sel.key).name, sel, kind: "category" }];
	}
}

/**
 * Schematic group that frames a selection ("schematic level"):
 * - component: its own group, else the nearest enclosing component group, else the nearest subsystem group;
 * - hierarchy node: its own group;
 * - subsystem category: null (framed by its member items);
 * - category: null.
 * `groups` are the bboxes of the view shown (default: the root view's).
 */
export function schematicGroupFor(
	index: LvsIndex,
	sel: LvsSel | null,
	groups: ReadonlyMap<string, LvsBBox> = index.groupBBox,
): string | null {
	if (!sel) return null;
	if (sel.type === "hier") return groups.has(sel.key) ? sel.key : null;
	if (sel.type !== "comp") return null;
	const chain = index.compChain(sel.key);
	for (let i = chain.length - 1; i >= 0; i--) {
		const id = (chain[i] as LvsComponent).id;
		if (groups.has(id)) return id;
	}
	const sub = subsystemOf(index, sel.key);
	if (sub === null) return null;
	const hp = index.hierPath(sub);
	for (let i = hp.length - 1; i >= 0; i--) {
		const id = (hp[i] as { id: string }).id;
		if (groups.has(id)) return id;
	}
	return null;
}

export type SelectionListener = (model: LvsSelectionModel) => void;

export class LvsSelectionModel {
	readonly index: LvsIndex;
	mode: LvsMode = "component";
	hover: LvsSel | null = null;
	pin: LvsSel | null = null;
	private listeners = new Set<SelectionListener>();

	constructor(index: LvsIndex, init: { mode?: LvsMode; pin?: LvsSel | null } = {}) {
		this.index = index;
		if (init.mode) this.mode = init.mode;
		if (init.pin && selExists(index, init.pin)) this.pin = init.pin;
	}

	get active(): LvsSel | null {
		return this.hover ?? this.pin;
	}

	subscribe(fn: SelectionListener): () => void {
		this.listeners.add(fn);
		fn(this);
		return () => this.listeners.delete(fn);
	}

	private emit(): void {
		for (const fn of this.listeners) fn(this);
	}

	setMode(mode: LvsMode): void {
		if (mode === this.mode) return;
		this.mode = mode;
		this.hover = null;
		this.emit();
	}

	setHover(sel: LvsSel | null): void {
		if (sameSel(sel, this.hover) || (sel === null && this.hover === null)) return;
		this.hover = sel;
		this.emit();
	}

	/** Pin a selection. With `toggle`, pinning the current pin clears it. */
	setPin(sel: LvsSel | null, toggle = false): void {
		const next = toggle && sameSel(sel, this.pin) ? null : sel;
		if (sameSel(next, this.pin) || (next === null && this.pin === null)) return;
		this.pin = next;
		this.emit();
	}

	clear(): void {
		if (!this.hover && !this.pin) return;
		this.hover = null;
		this.pin = null;
		this.emit();
	}

	/** Mode-dependent selection for a component (schematic or layout hover/click). */
	selFor(compId: string): LvsSel {
		return selForComponent(this.index, compId, this.mode);
	}

	/** Resolve a layout path to a selection via nearest-ancestor lookup. */
	selForPath(path: string): LvsSel | null {
		return selForPath(this.index, path, this.mode);
	}

	members(sel: LvsSel | null = this.active): LvsComponent[] {
		return members(this.index, sel);
	}

	highlightSets(sel: LvsSel | null = this.active): LayoutHighlightSet[] {
		return highlightSets(this.index, sel);
	}
}
