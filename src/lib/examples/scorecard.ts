/**
 * Scorecard lookup for a loaded LVS manifest. The manifest file is matched to an example by file name, so a
 * reconstruction opened from the gallery and the same files opened by URL (`?url=&lvs=`, e.g. the photonics-atlas
 * Chips tab) show the same scorecard.
 */

import { EXAMPLES } from "./examples";
import { SCORECARDS } from "./scorecards";
import type { Example, ExampleScorecard } from "./types";

function fileName(url: string): string {
	const path = url.split(/[?#]/)[0] ?? "";
	return path.slice(path.lastIndexOf("/") + 1);
}

/** Scorecard of the example whose manifest has this URL's file name, or null. */
export function scorecardForManifestUrl(
	url: string | null | undefined,
	examples: readonly Example[] = EXAMPLES,
	cards: Readonly<Record<string, ExampleScorecard>> = SCORECARDS,
): ExampleScorecard | null {
	if (!url) return null;
	const name = fileName(url);
	if (!name) return null;
	const ex = examples.find((e) => e.lvsUrl && fileName(e.lvsUrl) === name);
	return (ex && cards[ex.id]) || null;
}

const ORDINALS = [
	"first",
	"second",
	"third",
	"fourth",
	"fifth",
	"sixth",
	"seventh",
	"eighth",
	"ninth",
	"tenth",
];

function ordinal(n: number): string {
	const word = ORDINALS[n - 1];
	if (word) return word;
	const tens = n % 100;
	const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
	return `${n}${suffix}`;
}

/** A date with non-breaking hyphens, so a hover tooltip never wraps inside it. */
function unbroken(date: string): string {
	return date.replaceAll("-", "\u2011");
}

/** Hover text of the `v<N>` label, e.g. "Version 3: the third published layout (2026-12-12)". */
export function versionTitle(version: number, date: string | null = null): string {
	const base = `Version ${version}: the ${ordinal(version)} published layout`;
	return date ? `${base} (${unbroken(date)})` : base;
}

/** Short label of the model that did the reconstruction, e.g. "Opus 5.6". */
export function builderLabel(builtBy: string): string {
	return builtBy.replace(/^Claude /, "");
}

/** Hover text of the builder tag. */
export function builderTitle(builtBy: string): string {
	return `Reconstructed by ${builtBy}`;
}

/** Hover text of the `reviewed` tag. */
export function reviewedTitle(reviewed: string): string {
	return `Checked by hand by Wentao Jiang against the source, last on ${unbroken(reviewed)}`;
}
