/**
 * Pick-level semantics (DevLog-008-06): which entry of a leaf-to-root hit
 * chain a click selects, Alt/Ctrl up one level, Shift add, and cycling
 * through overlapping candidates on repeated clicks. Pure functions.
 */

import {
	type PickEvent,
	type PickHit,
	type PickLevel,
	type SelectionEntry,
	selectionKey,
	type WorldBox,
} from "./types";

/** Segments of a C1 path ("/" has none). Names are percent-encoded, so "/" only separates. */
export function pathSegments(path: string): string[] {
	if (path === "/" || path === "") return [];
	return path.slice(1).split("/");
}

export function lastSegment(path: string): string {
	const segments = pathSegments(path);
	return segments[segments.length - 1] ?? "";
}

/** True when a segment carries an instance name (`name`, `name@3`, `name[1,2]`), not `@ordinal`. */
export function isNamedSegment(segment: string): boolean {
	return segment !== "" && !segment.startsWith("@");
}

/** Path prefix with `level` segments ("/" for level 0). */
export function pathPrefix(path: string, level: number): string {
	const segments = pathSegments(path).slice(0, Math.max(0, level));
	return segments.length === 0 ? "/" : `/${segments.join("/")}`;
}

/** Root and every ancestor prefix of `path`, then `path` itself: ["/", "/a", "/a/b"]. */
export function ancestorPaths(path: string): string[] {
	const segments = pathSegments(path);
	const out = ["/"];
	for (let i = 1; i <= segments.length; i++) out.push(`/${segments.slice(0, i).join("/")}`);
	return out;
}

/** Selection entry for a hit, as an occurrence or (polygon leaves only) as a polygon. */
export function entryFromHit(hit: PickHit, asPolygon: boolean): SelectionEntry {
	const entry: SelectionEntry = {
		path: hit.path,
		level: hit.level,
		rootCellName: hit.rootCellName,
		cellId: hit.cellId,
		cellName: hit.cellName,
		kind: "occurrence",
	};
	if (asPolygon && hit.kind === "polygon") {
		entry.kind = "polygon";
		entry.layerId = hit.layerId;
		entry.batchIndex = hit.batchIndex;
		entry.polygonIndex = hit.polygonIndex;
		entry.worldBBox = { ...hit.worldBBox };
	} else if (hit.kind === "occurrence") {
		// Leaf boxes of polygon/proxy hits describe the polygon or the proxy, not the occurrence.
		entry.worldBBox = { ...hit.worldBBox };
	}
	return entry;
}

/** The chain entry at the requested pick level (chain ordered leaf to root). */
export function targetForLevel(chain: readonly PickHit[], level: PickLevel): SelectionEntry | null {
	const leaf = chain[0];
	if (!leaf) return null;
	if (level === "polygon") return entryFromHit(leaf, true);
	if (level === "auto") {
		for (const hit of chain) {
			if (hit.level >= 1 && isNamedSegment(lastSegment(hit.path))) return entryFromHit(hit, false);
		}
		return entryFromHit(leaf, false);
	}
	if (level >= leaf.level) return entryFromHit(leaf, false);
	const hit = chain.find((h) => h.level === level);
	return hit ? entryFromHit(hit, false) : entryFromHit(leaf, false);
}

function boxArea(b: WorldBox | undefined): number {
	return b ? Math.max(0, b.maxX - b.minX) * Math.max(0, b.maxY - b.minY) : Number.POSITIVE_INFINITY;
}

function encloses(outer: WorldBox, inner: WorldBox): boolean {
	return (
		outer.minX <= inner.minX &&
		outer.minY <= inner.minY &&
		outer.maxX >= inner.maxX &&
		outer.maxY >= inner.maxY
	);
}

/** The Auto target of a chain with its occurrence bbox (from the chain's occurrence entry). */
export function autoTarget(
	chain: readonly PickHit[],
): { entry: SelectionEntry; box?: WorldBox } | null {
	const entry = targetForLevel(chain, "auto");
	if (!entry) return null;
	const box =
		entry.worldBBox ??
		chain.find((h) => h.kind === "occurrence" && h.path === entry.path)?.worldBBox;
	return box ? { entry, box } : { entry };
}

function isNamedTarget(entry: SelectionEntry): boolean {
	return entry.level >= 1 && isNamedSegment(lastSegment(entry.path));
}

/**
 * Candidate order for clicks and hover (the Auto rule; DevLog-008-06):
 * 1. Chains whose polygons are hit, by the bbox area of their Auto target (smallest named
 *    instance first; ties keep the renderer order).
 * 2. Background polygons: when the best hit polygon's bbox encloses a smaller named occurrence
 *    whose bbox contains the cursor (from `boxChains`, bounding-box containment), that polygon is
 *    background there (die outline, frame, fill) and the occurrence goes first.
 * Every chain stays in the list, so repeated clicks still cycle to the others.
 */
export function rankCandidates(
	polygonChains: readonly PickHit[][],
	boxChains: readonly PickHit[][] = [],
): PickHit[][] {
	const ranked = polygonChains
		.map((chain, index) => ({ chain, index, area: boxArea(autoTarget(chain)?.box) }))
		.sort((a, b) => a.area - b.area || a.index - b.index)
		.map((r) => r.chain);
	const best = ranked[0];
	const leaf = best?.[0];
	if (!best || !leaf || boxChains.length === 0) return ranked;
	const bestArea = boxArea(autoTarget(best)?.box);
	let fallback: { chain: PickHit[]; area: number } | null = null;
	for (const chain of boxChains) {
		const t = autoTarget(chain);
		if (!t?.box || !isNamedTarget(t.entry)) continue;
		const area = boxArea(t.box);
		if (area < bestArea && encloses(leaf.worldBBox, t.box) && (!fallback || area < fallback.area))
			fallback = { chain, area };
	}
	return fallback ? [fallback.chain, ...ranked] : ranked;
}

/** Polygon level: chains with a polygon (or proxy) leaf first, order otherwise kept. */
export function polygonChainsFirst(candidates: readonly PickHit[][]): PickHit[][] {
	const exact = candidates.filter((c) => c[0] && c[0].kind !== "occurrence");
	const rest = candidates.filter((c) => !(c[0] && c[0].kind !== "occurrence"));
	return [...exact, ...rest];
}

/** Occurrence one level above `entry` within `chain` (a polygon goes to its own occurrence). */
export function parentInChain(
	chain: readonly PickHit[],
	entry: SelectionEntry,
): SelectionEntry | null {
	const wanted = entry.kind === "polygon" ? entry.level : Math.max(0, entry.level - 1);
	const hit = chain.find((h) => h.level === wanted);
	return hit ? entryFromHit(hit, false) : null;
}

function chainContains(chain: readonly PickHit[], entry: SelectionEntry): boolean {
	return chain.some((hit) => {
		if (hit.rootCellName !== entry.rootCellName || hit.path !== entry.path) return false;
		if (entry.kind !== "polygon") return true;
		return (
			hit.kind === "polygon" &&
			hit.layerId === entry.layerId &&
			hit.batchIndex === entry.batchIndex &&
			hit.polygonIndex === entry.polygonIndex
		);
	});
}

export interface ClickMemory {
	x: number;
	y: number;
	/** Keys of the distinct targets of the click's candidates. */
	signature: string;
	index: number;
}

export interface SelectionSnapshot {
	selected: SelectionEntry[];
	primary: number;
	lastClick: ClickMemory | null;
}

/** Same-spot tolerance for cycling through overlapping candidates, CSS px. */
export const CYCLE_SLOP_PX = 4;

/** Distinct level targets of the candidate chains, best first, with the chain each came from. */
export function distinctTargets(
	candidates: readonly PickHit[][],
	level: PickLevel,
): { entry: SelectionEntry; chain: PickHit[] }[] {
	const seen = new Set<string>();
	const out: { entry: SelectionEntry; chain: PickHit[] }[] = [];
	for (const chain of candidates) {
		const entry = targetForLevel(chain, level);
		if (!entry) continue;
		const key = selectionKey(entry);
		if (seen.has(key)) continue;
		seen.add(key);
		out.push({ entry, chain });
	}
	return out;
}

/**
 * New selection after a click.
 * - Empty space: clear (Shift keeps the selection).
 * - Alt/Option or Ctrl: parent of the primary selection when the click is inside it,
 *   else one level above the plain-click target.
 * - Shift: toggle the target in the selection.
 * - Repeated plain click on the same spot: next overlapping candidate.
 */
export function resolveClick(
	state: SelectionSnapshot,
	event: Pick<PickEvent, "candidates" | "hits" | "modifiers" | "screen">,
	level: PickLevel,
): SelectionSnapshot {
	const given =
		event.candidates.length > 0 ? event.candidates : event.hits.length > 0 ? [event.hits] : [];
	const candidates = level === "polygon" ? polygonChainsFirst(given) : given;
	const { shift, alt, ctrl } = event.modifiers;
	const up = alt || ctrl;
	if (candidates.length === 0) {
		return shift ? { ...state, lastClick: null } : { selected: [], primary: -1, lastClick: null };
	}
	const targets = distinctTargets(candidates, level);
	if (targets.length === 0) return state;

	let target: SelectionEntry | null = null;
	let lastClick: ClickMemory | null = null;
	if (up) {
		const primary = state.selected[state.primary];
		const containing = primary ? candidates.find((chain) => chainContains(chain, primary)) : null;
		if (primary && containing) {
			target = parentInChain(containing, primary);
		} else {
			const first = targets[0] as { entry: SelectionEntry; chain: PickHit[] };
			target = parentInChain(first.chain, first.entry);
		}
	} else {
		const signature = targets.map((t) => selectionKey(t.entry)).join("\n");
		const last = state.lastClick;
		let index = 0;
		if (
			!shift &&
			last &&
			last.signature === signature &&
			Math.hypot(last.x - event.screen.x, last.y - event.screen.y) <= CYCLE_SLOP_PX
		) {
			index = (last.index + 1) % targets.length;
		}
		target = (targets[index] as { entry: SelectionEntry }).entry;
		lastClick = { x: event.screen.x, y: event.screen.y, signature, index };
	}
	if (!target) return state;

	if (shift) {
		const key = selectionKey(target);
		const existing = state.selected.findIndex((e) => selectionKey(e) === key);
		if (existing >= 0) {
			const selected = state.selected.filter((_, i) => i !== existing);
			return { selected, primary: selected.length - 1, lastClick };
		}
		const selected = [...state.selected, target];
		return { selected, primary: selected.length - 1, lastClick };
	}
	return { selected: [target], primary: 0, lastClick };
}
