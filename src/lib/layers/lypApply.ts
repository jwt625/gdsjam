/**
 * Resolve parsed `.lyp` entries against the layers of the loaded layout (DevLog-008-09).
 *
 * - An exact `L/D` entry wins over a wildcard; `L/*` and `* /D` win over `* /*`; within a rank the
 *   first entry in the file wins (later ones are counted as overlapping).
 * - A wildcard entry gives its name only when it covers exactly one loaded layer.
 * - Entries that cover no loaded layer, or whose source cannot be matched, are returned as unused.
 */

import type { LypDocument, LypEntry } from "./lyp";

export interface LayerKeyLike {
	layer: number;
	datatype: number;
}

export interface ResolvedLayerStyle {
	name: string | null;
	fillColor: number | null;
	frameColor: number | null;
	pattern: string | null;
	/** `visible && valid`, enclosing groups included. */
	visible: boolean;
	group: string | null;
	transparent: boolean;
	frameWidthPx: number | null;
	/** Entry the style came from. */
	entryIndex: number;
	entryLine: number | null;
	sourceRaw: string;
	/** True when the entry was a wildcard. */
	wildcard: boolean;
}

export interface UnusedLypEntry {
	index: number;
	line: number | null;
	source: string;
	name: string | null;
	group: string | null;
	/** Plain words: "not in layout" or why the source cannot be matched. */
	reason: string;
}

export interface LypResolution {
	/** Keyed by "layer:datatype". */
	byKey: Map<string, ResolvedLayerStyle>;
	unused: UnusedLypEntry[];
	/** Entries that lost a layer to an earlier entry of the same rank. */
	overlapCount: number;
	/** Group paths in file order (sections of the layer panel). */
	groups: string[];
}

export function layerKey(layer: number, datatype: number): string {
	return `${layer}:${datatype}`;
}

function rank(e: LypEntry): number {
	return (e.source.layer !== null ? 1 : 0) + (e.source.datatype !== null ? 1 : 0);
}

function covers(e: LypEntry, l: LayerKeyLike): boolean {
	return (
		(e.source.layer === null || e.source.layer === l.layer) &&
		(e.source.datatype === null || e.source.datatype === l.datatype)
	);
}

export function resolveLyp(doc: LypDocument, layers: Iterable<LayerKeyLike>): LypResolution {
	const loaded = [...layers];
	const best = new Map<string, LypEntry>();
	const coveredBy = new Map<number, string[]>();
	let overlapCount = 0;
	const unused: UnusedLypEntry[] = [];
	const groups: string[] = [];
	const seenGroups = new Set<string>();

	for (const e of doc.entries) {
		if (e.group && !seenGroups.has(e.group)) {
			seenGroups.add(e.group);
			groups.push(e.group);
		}
		if (!e.source.supported) {
			unused.push({
				index: e.index,
				line: e.line,
				source: e.source.raw.trim(),
				name: e.name,
				group: e.group,
				reason: e.source.reason ?? "no layer/datatype",
			});
			continue;
		}
		const keys: string[] = [];
		const r = rank(e);
		let lost = false;
		for (const l of loaded) {
			if (!covers(e, l)) continue;
			const key = layerKey(l.layer, l.datatype);
			keys.push(key);
			const prev = best.get(key);
			if (!prev || rank(prev) < r) best.set(key, e);
			else if (rank(prev) === r) lost = true;
		}
		if (lost) overlapCount++;
		coveredBy.set(e.index, keys);
		if (keys.length === 0)
			unused.push({
				index: e.index,
				line: e.line,
				source: e.source.raw.trim(),
				name: e.name,
				group: e.group,
				reason: "not in layout",
			});
	}

	const byKey = new Map<string, ResolvedLayerStyle>();
	for (const [key, e] of best) {
		const wildcard = rank(e) < 2;
		const single = (coveredBy.get(e.index)?.length ?? 0) === 1;
		byKey.set(key, {
			name: !wildcard || single ? e.name : null,
			fillColor: e.fillColor,
			frameColor: e.frameColor,
			pattern: e.pattern,
			visible: e.visible && e.valid,
			group: e.group,
			transparent: e.transparent,
			frameWidthPx: e.width,
			entryIndex: e.index,
			entryLine: e.line,
			sourceRaw: e.source.raw.trim(),
			wildcard,
		});
	}
	return { byKey, unused, overlapCount, groups };
}
