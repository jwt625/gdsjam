/**
 * Instance path helpers (contract C1 in DevLog-008-00).
 *
 * A path is a sequence of segments from the selected top cell, for example `/tx1/mod_te/mmi`.
 * A segment is an instance name, `@<ordinal>`, or `<name>@<ordinal>`, optionally followed by an
 * array element suffix `[<col>,<row>]`. Level = number of segments; the top cell is `/` (level 0).
 */

import { parseInstancePath } from "../geometry/instancePath";

const ARRAY_SUFFIX = /\[(\d+),(\d+)\]$/;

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
 * Syntax check of a full path. Returns an error message or null.
 * Segment syntax (names, `@ordinal`, `[col,row]`, percent-escapes) is the geometry module's
 * `parseInstancePath`; this only adds located messages.
 */
export function pathError(path: string): string | null {
	if (typeof path !== "string") return "path is not a string";
	if (!path.startsWith("/")) return `path must start with "/": "${path}"`;
	if (path.length > 1 && path.endsWith("/")) return `trailing "/" in "${path}"`;
	if (path.includes("//")) return `empty segment in "${path}"`;
	if (parseInstancePath(path) !== null) return null;
	for (const seg of pathSegments(path))
		if (parseInstancePath(`/${seg}`) === null)
			return `malformed segment "${seg}" (expected name, name@ordinal or @ordinal, optionally [col,row]) in "${path}"`;
	return `malformed path "${path}"`;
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
