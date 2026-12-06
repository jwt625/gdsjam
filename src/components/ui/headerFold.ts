/**
 * Folded state of the app header, persisted in localStorage.
 * Default (no stored value, or storage unavailable): expanded.
 */
export const HEADER_FOLDED_KEY = "gdsjam_header_folded";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
	try {
		return typeof localStorage !== "undefined" ? localStorage : null;
	} catch {
		// Access can throw when storage is disabled.
		return null;
	}
}

export function readHeaderFolded(storage: StorageLike | null = defaultStorage()): boolean {
	try {
		return storage?.getItem(HEADER_FOLDED_KEY) === "true";
	} catch {
		return false;
	}
}

export function writeHeaderFolded(
	folded: boolean,
	storage: StorageLike | null = defaultStorage(),
): void {
	try {
		storage?.setItem(HEADER_FOLDED_KEY, folded ? "true" : "false");
	} catch {
		// Quota or private mode: the state still applies for this page.
	}
}
