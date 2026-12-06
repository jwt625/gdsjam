/**
 * Instance path helpers (contract C1 in DevLog-008-00).
 *
 * A path is a sequence of segments from the selected top cell, for example `/tx1/mod_te/mmi`.
 * A segment is an instance name, `@<ordinal>`, or `<name>@<ordinal>`, optionally followed by an
 * array element suffix `[<col>,<row>]`. Level = number of segments; the top cell is `/` (level 0).
 */

const ARRAY_SUFFIX = /\[(\d+),(\d+)\]$/;
const ORDINAL_ONLY = /^@\d+$/;
const NAME_ORDINAL = /^(.+)@(\d+)$/;

export const ROOT_PATH = "/";

/** Normalize to a leading `/`, no trailing `/`, no empty segments. Root is `/`. */
export function normalizePath(path: string): string {
	const segs = path.split("/").filter((s) => s.length > 0);
	return segs.length === 0 ? ROOT_PATH : `/${segs.join("/")}`;
}

export function pathSegments(path: string): string[] {
	return path.split("/").filter((s) => s.length > 0);
}

export function pathLevel(path: string): number {
	return pathSegments(path).length;
}

/**
 * Syntax check of a single segment. Returns an error message or null.
 * Names are opaque: any characters except `/`, whitespace-only names and a dangling `[` are allowed.
 */
export function segmentError(seg: string): string | null {
	if (seg.length === 0) return "empty segment";
	let body = seg;
	const arr = ARRAY_SUFFIX.exec(body);
	if (arr) body = body.slice(0, arr.index);
	if (body.length === 0) return "array suffix without an instance";
	if (body.includes("[") || body.includes("]")) return `malformed array suffix in "${seg}"`;
	if (body.trim().length === 0) return "blank instance name";
	if (body.startsWith("@") && !ORDINAL_ONLY.test(body)) return `malformed ordinal in "${seg}"`;
	if (body.endsWith("@")) return `missing ordinal after "@" in "${seg}"`;
	return null;
}

/** Syntax check of a full path. Returns an error message or null. */
export function pathError(path: string): string | null {
	if (typeof path !== "string") return "path is not a string";
	if (!path.startsWith("/")) return `path must start with "/": "${path}"`;
	if (path.length > 1 && path.endsWith("/")) return `trailing "/" in "${path}"`;
	if (path.includes("//")) return `empty segment in "${path}"`;
	for (const seg of pathSegments(path)) {
		const err = segmentError(seg);
		if (err) return `${err} (path "${path}")`;
	}
	return null;
}

export interface ParsedSegment {
	name: string | null;
	ordinal: number | null;
	element: [number, number] | null;
}

export function parseSegment(seg: string): ParsedSegment {
	let body = seg;
	let element: [number, number] | null = null;
	const arr = ARRAY_SUFFIX.exec(body);
	if (arr) {
		element = [Number(arr[1]), Number(arr[2])];
		body = body.slice(0, arr.index);
	}
	if (ORDINAL_ONLY.test(body)) return { name: null, ordinal: Number(body.slice(1)), element };
	const m = NAME_ORDINAL.exec(body);
	if (m?.[1] !== undefined && m[2] !== undefined)
		return { name: m[1], ordinal: Number(m[2]), element };
	return { name: body, ordinal: null, element };
}

/**
 * The path itself, then its ancestors up to the root, nearest first.
 * An array element `/a/b@0[1,2]` yields `/a/b@0[1,2]`, `/a/b@0` (whole array), `/a`, `/`.
 */
export function pathAncestors(path: string): string[] {
	const segs = pathSegments(path);
	const out: string[] = [];
	for (let n = segs.length; n >= 1; n--) {
		const prefix = segs.slice(0, n);
		out.push(`/${prefix.join("/")}`);
		const last = prefix[n - 1] as string;
		const arr = ARRAY_SUFFIX.exec(last);
		if (arr && arr.index > 0) {
			prefix[n - 1] = last.slice(0, arr.index);
			out.push(`/${prefix.join("/")}`);
		}
	}
	out.push(ROOT_PATH);
	return out;
}

/** True when `ancestor` equals `path` or is one of its ancestors (C1 semantics, array-aware). */
export function isPathPrefix(ancestor: string, path: string): boolean {
	const a = normalizePath(ancestor);
	return pathAncestors(normalizePath(path)).includes(a);
}
