/**
 * Pure helpers for LVS activation: which example a loaded layout came from, the top-cell check,
 * file-name tests and the `?lvs=` parameter. The store that uses them is `session.ts`.
 */

import type { LvsManifest } from "./types";

/** Minimal example shape (src/lib/examples/types.ts `Example`). */
export interface ExampleLike {
	id: string;
	name: string;
	url: string;
	isCompressed: boolean;
	lvsUrl?: string;
	attribution?: string;
}

/** Last path segment of a URL without query or fragment, or null. */
export function urlBasename(url: string): string | null {
	try {
		const u = new URL(url, "http://localhost/");
		const seg = u.pathname.split("/").filter(Boolean).pop();
		return seg ? decodeURIComponent(seg) : null;
	} catch {
		return null;
	}
}

/**
 * File names a layout from this example can carry in the viewer:
 * - the example-derived name (`loadExample`: display name with spaces as `_` and reserved file-name
 *   characters as `-`, plus `.gds`), used by the Examples tab and passed to collaboration peers;
 * - the URL basename without `.gz` (`?url=` loads and downloaded copies).
 * Keep in step with `src/lib/examples/exampleLoader.ts` (cross-workstream request in DevLog-008-05).
 */
export function exampleFileNames(example: ExampleLike): string[] {
	const out = new Set<string>();
	let derived = example.name.replace(/\s+/g, "_").replace(/[\\/:*?"<>|]/g, "-");
	if (example.isCompressed) derived = derived.replace(/\.gz$/, "");
	if (!derived.toLowerCase().endsWith(".gds")) derived = `${derived}.gds`;
	out.add(derived);
	const base = urlBasename(example.url);
	if (base) out.add(base.replace(/\.gz$/i, ""));
	return [...out];
}

/**
 * Example a loaded layout came from: the example being loaded when the layout arrived, else an
 * example whose URL basename or derived file name equals the layout's file name.
 */
export function findExampleForLayout(
	examples: readonly ExampleLike[],
	opts: { loadingExampleId?: string | null; fileName?: string | null },
): ExampleLike | null {
	if (opts.loadingExampleId) {
		const e = examples.find((x) => x.id === opts.loadingExampleId);
		if (e) return e;
	}
	const name = opts.fileName?.replace(/\.gz$/i, "");
	if (!name) return null;
	return examples.find((x) => exampleFileNames(x).includes(name)) ?? null;
}

export type TopCellState = "match" | "mismatch" | "choose" | "missing" | "unknown";

export interface TopCellCheck {
	state: TopCellState;
	expected: string;
	selected: string | null;
	/** Plain-words explanation (empty for a match). */
	message: string;
}

export type TopCellSelectionLike =
	| { mode: "required" }
	| { mode: "single"; cellName: string }
	| { mode: "all" };

/**
 * Compare the manifest's top cell with the viewer's top-cell selection.
 * `cellExists` tells whether the layout has a cell with that name.
 */
export function checkTopCell(
	manifest: Pick<LvsManifest, "design">,
	selection: TopCellSelectionLike | null,
	cellExists: ((name: string) => boolean) | null,
	topCells: readonly string[] = [],
): TopCellCheck {
	const expected = manifest.design.topCell;
	if (cellExists && !cellExists(expected))
		return {
			state: "missing",
			expected,
			selected: selection?.mode === "single" ? selection.cellName : null,
			message: `The manifest top cell "${expected}" is not in this layout`,
		};
	if (!selection)
		return { state: "unknown", expected, selected: null, message: "No layout loaded" };
	if (selection.mode === "single") {
		return selection.cellName === expected
			? { state: "match", expected, selected: selection.cellName, message: "" }
			: {
					state: "mismatch",
					expected,
					selected: selection.cellName,
					message: `The manifest top cell "${expected}" does not match the selected top cell "${selection.cellName}"`,
				};
	}
	if (selection.mode === "all" && topCells.length === 1 && topCells[0] === expected)
		return { state: "match", expected, selected: expected, message: "" };
	return {
		state: "choose",
		expected,
		selected: null,
		message: `Select the top cell "${expected}" to use this manifest`,
	};
}

/** `.lvs.json` or `.lvs.json.gz` (case-insensitive). */
export function isLvsFileName(name: string): boolean {
	return /\.lvs\.json(\.gz)?$/i.test(name);
}

/** Query parameter naming a file: an absolute http(s) URL or a same-origin path, else null. */
export function linkedFileParam(search: string, name: string): string | null {
	const raw = new URLSearchParams(search).get(name);
	if (!raw) return null;
	const v = raw.trim();
	if (/^https?:\/\//i.test(v) || (v.startsWith("/") && !v.startsWith("//"))) return v;
	return null;
}

/** The `lvs` query parameter: an absolute http(s) URL or a same-origin path, else null. */
export function lvsParamFromSearch(search: string): string | null {
	return linkedFileParam(search, "lvs");
}
