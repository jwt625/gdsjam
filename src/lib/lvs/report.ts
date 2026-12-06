/**
 * Correspondence report: schematic components vs layout instance paths.
 *
 * This is a correspondence check, not extraction-based LVS: no devices or nets are extracted from
 * polygons. It counts which schematic components claim layout occurrences, how (exact, alias,
 * geometry), which layout occurrences are declared layout-only, and which connections have both
 * endpoints matched. When a `pathExists` checker is supplied (backed by the loaded layout), claimed
 * paths are also verified to exist.
 */

import type { LvsIndex } from "./lvsIndex";
import { subsystemOf } from "./selection";
import type { LvsComponent, LvsHierarchyNode, LvsLayoutOnly, LvsMatchType } from "./types";

export interface CoverageRow {
	id: string;
	name: string;
	color: string;
	total: number;
	matched: number;
	/** Matched components with at least one claimed path missing in the layout (only with a checker). */
	missing: number;
	/** Nesting depth among subsystem rows (0 for top-level subsystems); 0 for category rows. */
	depth: number;
	/** True when nested subsystem rows follow (counts include them). */
	hasChildren: boolean;
}

export interface CorrespondenceReport {
	totalComponents: number;
	matched: LvsComponent[];
	schematicOnly: LvsComponent[];
	layoutOnly: LvsLayoutOnly[];
	byMatch: Record<LvsMatchType, number>;
	bySubsystem: CoverageRow[];
	byCategory: CoverageRow[];
	connections: { total: number; bothMatched: number; oneMatched: number; noneMatched: number };
	/** Whether claimed paths were checked against a loaded layout. */
	verified: boolean;
	/** Claimed paths that do not exist in the loaded layout (only with a checker). */
	missingPaths: { compId: string; path: string }[];
	/** Paths claimed by more than one component. */
	sharedPaths: { path: string; compIds: string[] }[];
}

export interface ReportOptions {
	/** Returns true when the occurrence path exists in the loaded layout. */
	pathExists?: (path: string) => boolean;
}

export function buildReport(index: LvsIndex, opts: ReportOptions = {}): CorrespondenceReport {
	const comps = index.manifest.components;
	const byMatch: Record<LvsMatchType, number> = { exact: 0, alias: 0, geometry: 0, none: 0 };
	const matched: LvsComponent[] = [];
	const schematicOnly: LvsComponent[] = [];
	const missingPaths: { compId: string; path: string }[] = [];
	const missingComp = new Set<string>();
	for (const c of comps) {
		if (index.isMatched(c)) {
			matched.push(c);
			byMatch[c.layout.match]++;
			if (opts.pathExists)
				for (const p of c.layout.paths)
					if (!opts.pathExists(p)) {
						missingPaths.push({ compId: c.id, path: p });
						missingComp.add(c.id);
					}
		} else {
			schematicOnly.push(c);
			byMatch.none++;
		}
	}
	const row = (
		id: string,
		name: string,
		color: string,
		list: LvsComponent[],
		depth = 0,
		hasChildren = false,
	): CoverageRow => ({
		id,
		name,
		color,
		total: list.length,
		matched: list.filter((c) => index.isMatched(c)).length,
		missing: list.filter((c) => missingComp.has(c.id)).length,
		depth,
		hasChildren,
	});
	// Per subsystem: hierarchy nodes of kind "subsystem" in tree order (parents before children,
	// depth = number of subsystem ancestors), by descendant components; plus unplaced.
	const bySubsystem: CoverageRow[] = [];
	const subChildren = (id: string) =>
		(index.hierChildren.get(id) ?? []).filter((h) => h.kind === "subsystem" || h.kind === "die");
	const walk = (h: LvsHierarchyNode, depth: number) => {
		const kids = subChildren(h.id);
		if (h.kind === "subsystem") {
			bySubsystem.push(
				row(
					h.id,
					h.name,
					index.hierColor(h.id),
					index.compsUnderHier(h.id),
					depth,
					kids.length > 0,
				),
			);
		}
		for (const k of kids) walk(k, h.kind === "subsystem" ? depth + 1 : depth);
	};
	for (const r of index.hierRoots) walk(r, 0);
	const unplaced = comps.filter((c) => subsystemOf(index, c.id) === null);
	if (unplaced.length) bySubsystem.push(row("", "No subsystem", "#8a929e", unplaced));
	const byCategory: CoverageRow[] = [...index.compsByCategory].map(([id, list]) => {
		const cat = index.category(id);
		return row(id, cat.name, cat.color, list);
	});
	const isM = (id: string) => {
		const c = index.compById.get(id);
		return !!c && index.isMatched(c);
	};
	const connections = { total: 0, bothMatched: 0, oneMatched: 0, noneMatched: 0 };
	for (const cn of index.manifest.connections) {
		connections.total++;
		const n = Number(isM(cn.from)) + Number(isM(cn.to));
		if (n === 2) connections.bothMatched++;
		else if (n === 1) connections.oneMatched++;
		else connections.noneMatched++;
	}
	const sharedPaths = [...index.pathToComps]
		.filter(([, ids]) => ids.length > 1)
		.map(([path, compIds]) => ({ path, compIds }));
	return {
		totalComponents: comps.length,
		matched,
		schematicOnly,
		layoutOnly: index.manifest.layoutOnly,
		byMatch,
		bySubsystem,
		byCategory,
		connections,
		verified: !!opts.pathExists,
		missingPaths,
		sharedPaths,
	};
}
