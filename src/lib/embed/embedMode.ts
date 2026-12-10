/**
 * Embed mode: `?embed=true`, or the page runs inside an iframe (a cross-origin parent makes
 * `window.top` unreadable, which also counts). Same rule as App's embed detection.
 */
export function isEmbeddedPage(): boolean {
	if (typeof window === "undefined") return false;
	if (new URLSearchParams(window.location.search).get("embed") === "true") return true;
	try {
		return window.self !== window.top;
	} catch {
		return true;
	}
}
