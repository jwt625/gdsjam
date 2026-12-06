import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseManifestText } from "../../src/lib/lvs/loader";
import { buildIndex } from "../../src/lib/lvs/lvsIndex";

export const MINI_PATH = resolve(process.cwd(), "tests/fixtures/devlog-008/lvs-mini.lvs.json");

export function miniText(): string {
	return readFileSync(MINI_PATH, "utf8");
}

/** Fresh deep copy of the raw mini fixture JSON. */
export function miniRaw(): Record<string, unknown> {
	return JSON.parse(miniText()) as Record<string, unknown>;
}

export function miniIndex() {
	const loaded = parseManifestText(miniText());
	return { loaded, index: buildIndex(loaded.manifest) };
}
