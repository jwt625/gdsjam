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
