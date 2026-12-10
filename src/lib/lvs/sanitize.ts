/**
 * Allowlist sanitizer for SVG fragments in LVS manifests.
 *
 * Fragments are parsed as XML (never as HTML), rebuilt into a neutral node tree that keeps only
 * allowlisted elements and attributes with validated values, and turned back into DOM with
 * createElementNS/setAttribute/createTextNode. No markup string from a manifest reaches innerHTML.
 *
 * Dropped: script, foreignObject, use, image, a, style, animation elements and any other element
 * outside the allowlist (with its subtree); on* handlers, href/xlink:href, style, id, class and any
 * namespaced attribute; values containing url(, javascript:, data:, expression(, backslash escapes,
 * angle brackets or control characters.
 */

import type { LvsIssue, LvsManifest, LvsSchematicItem } from "./types";

export const SVG_NS = "http://www.w3.org/2000/svg";

export type SvgNode =
	| { tag: string; attrs: [string, string][]; children: SvgNode[] }
	| { text: string };

export interface SanitizeResult {
	nodes: SvgNode[];
	/** Human-readable notes about what was removed. Empty when the input was clean. */
	dropped: string[];
	/** True when the fragment could not be parsed and was dropped entirely. */
	failed: boolean;
}

const MAX_DEPTH = 32;
const MAX_NODES = 5000;
const MAX_VALUE = 256;
const MAX_GEOMETRY_VALUE = 200_000;

const ELEMENTS = new Set([
	"g",
	"path",
	"rect",
	"circle",
	"ellipse",
	"line",
	"polyline",
	"polygon",
	"text",
	"tspan",
	"title",
]);
const TEXT_PARENTS = new Set(["text", "tspan", "title"]);

const NUM = /^[-+0-9.eE%\s,a-z]*$/;
const PAINT =
	/^(?:none|currentColor|transparent|inherit|#[0-9a-fA-F]{3,8}|[a-zA-Z]{1,32}|rgba?\([0-9.,%\s]{1,64}\)|hsla?\([0-9.,%\sdeg]{1,64}\))$/;
const KEYWORD = /^[a-zA-Z-]{1,32}$/;
const PATH_D = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]*$/;
const POINTS = /^[0-9eE.,+\-\s]*$/;
const TRANSFORM_CHARS = /^[a-zA-Z0-9eE.,+\-\s()]*$/;
const TRANSFORM_FN = /([a-zA-Z]+)\s*\(/g;
const TRANSFORM_NAMES = new Set(["matrix", "translate", "scale", "rotate", "skewX", "skewY"]);
const DASH = /^(?:none|[0-9.,\s%a-z]*)$/;
const FONT_FAMILY = /^[a-zA-Z0-9 ,'"-]{1,128}$/;

type Check = (v: string) => boolean;
const num: Check = (v) => v.length <= MAX_VALUE && NUM.test(v);
const paint: Check = (v) => v.length <= MAX_VALUE && PAINT.test(v.trim());
const keyword: Check = (v) => KEYWORD.test(v.trim());
const transform: Check = (v) => {
	if (v.length > 4096 || !TRANSFORM_CHARS.test(v)) return false;
	for (const m of v.matchAll(TRANSFORM_FN)) if (!TRANSFORM_NAMES.has(m[1] as string)) return false;
	return true;
};

const ATTRS: Record<string, Check> = {
	x: num,
	y: num,
	x1: num,
	y1: num,
	x2: num,
	y2: num,
	cx: num,
	cy: num,
	r: num,
	rx: num,
	ry: num,
	width: num,
	height: num,
	dx: num,
	dy: num,
	"font-size": num,
	"stroke-width": num,
	"stroke-miterlimit": num,
	"stroke-dashoffset": num,
	opacity: num,
	"fill-opacity": num,
	"stroke-opacity": num,
	"letter-spacing": num,
	pathLength: num,
	d: (v) => v.length <= MAX_GEOMETRY_VALUE && PATH_D.test(v),
	points: (v) => v.length <= MAX_GEOMETRY_VALUE && POINTS.test(v),
	transform,
	fill: paint,
	stroke: paint,
	color: paint,
	"stroke-dasharray": (v) => v.length <= MAX_VALUE && DASH.test(v),
	"stroke-linecap": keyword,
	"stroke-linejoin": keyword,
	"fill-rule": keyword,
	"text-anchor": keyword,
	"dominant-baseline": keyword,
	"alignment-baseline": keyword,
	"font-weight": (v) => /^[a-zA-Z0-9]{1,16}$/.test(v.trim()),
	"font-style": keyword,
	"font-family": (v) => FONT_FAMILY.test(v),
	"vector-effect": keyword,
	"pointer-events": keyword,
	"shape-rendering": keyword,
	"paint-order": (v) => /^[a-zA-Z\s]{1,64}$/.test(v),
	display: keyword,
	visibility: keyword,
};

/** Reject anything that can reference external content or smuggle script regardless of attribute. */
const FORBIDDEN_VALUE = /url\s*\(|javascript:|vbscript:|data:|expression\s*\(|[\\<>]/i;

function hasControlChars(v: string): boolean {
	for (let i = 0; i < v.length; i++) {
		const c = v.charCodeAt(i);
		if (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) return true;
		if (c === 0x7f) return true;
	}
	return false;
}

function sanitizeAttr(name: string, value: string): string | null {
	if (/^on/i.test(name)) return `event handler attribute "${name}"`;
	const check = ATTRS[name];
	if (!check) return `attribute "${name}"`;
	if (FORBIDDEN_VALUE.test(value) || hasControlChars(value)) return `unsafe value in "${name}"`;
	if (!check(value)) return `invalid value in "${name}"`;
	return null;
}

interface WalkState {
	count: number;
	dropped: string[];
}

function noteDrop(st: WalkState, what: string): void {
	if (st.dropped.length < 50 && !st.dropped.includes(what)) st.dropped.push(what);
}

function walk(el: Element, depth: number, st: WalkState): SvgNode | null {
	const tag = el.localName;
	if (el.namespaceURI !== SVG_NS || !ELEMENTS.has(tag)) {
		noteDrop(st, `element <${el.nodeName}>`);
		return null;
	}
	if (depth > MAX_DEPTH) {
		noteDrop(st, "content nested too deeply");
		return null;
	}
	if (++st.count > MAX_NODES) {
		noteDrop(st, "too many nodes");
		return null;
	}
	const attrs: [string, string][] = [];
	for (const a of Array.from(el.attributes)) {
		if (a.namespaceURI !== null || a.prefix) {
			noteDrop(st, `attribute "${a.name}"`);
			continue;
		}
		const why = sanitizeAttr(a.localName, a.value);
		if (why) noteDrop(st, why);
		else attrs.push([a.localName, a.value]);
	}
	const children: SvgNode[] = [];
	for (const ch of Array.from(el.childNodes)) {
		if (ch.nodeType === 1) {
			const n = walk(ch as Element, depth + 1, st);
			if (n) children.push(n);
		} else if (ch.nodeType === 3 || ch.nodeType === 4) {
			const t = ch.nodeValue ?? "";
			if (TEXT_PARENTS.has(tag)) {
				if (t.length) children.push({ text: t.slice(0, 1000) });
			} else if (t.trim().length) noteDrop(st, `text outside <text> in <${tag}>`);
		}
		// comments and processing instructions are dropped silently
	}
	return { tag, attrs, children };
}

let parser: DOMParser | null = null;

export function sanitizeSvgFragment(src: string): SanitizeResult {
	const dropped: string[] = [];
	if (src.trim().length === 0) return { nodes: [], dropped, failed: false };
	if (/<!DOCTYPE|<!ENTITY/i.test(src))
		return { nodes: [], dropped: ["document type declaration"], failed: true };
	if (typeof DOMParser === "undefined")
		return { nodes: [], dropped: ["no XML parser available"], failed: true };
	parser ??= new DOMParser();
	const doc = parser.parseFromString(`<svg xmlns="${SVG_NS}">${src}</svg>`, "image/svg+xml");
	const root = doc.documentElement;
	if (
		!root ||
		root.localName !== "svg" ||
		root.namespaceURI !== SVG_NS ||
		doc.getElementsByTagName("parsererror").length > 0
	)
		return { nodes: [], dropped: ["fragment is not well-formed XML"], failed: true };
	const st: WalkState = { count: 0, dropped };
	const nodes: SvgNode[] = [];
	for (const ch of Array.from(root.childNodes)) {
		if (ch.nodeType === 1) {
			const n = walk(ch as Element, 1, st);
			if (n) nodes.push(n);
		} else if ((ch.nodeType === 3 || ch.nodeType === 4) && (ch.nodeValue ?? "").trim().length)
			noteDrop(st, "text outside <text>");
	}
	return { nodes, dropped, failed: false };
}

function escAttr(s: string): string {
	return s
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}
function escText(s: string): string {
	return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Canonical, escaped markup for sanitized nodes (for tests and storage, not for innerHTML). */
export function svgNodesToString(nodes: SvgNode[]): string {
	let out = "";
	for (const n of nodes) {
		if ("text" in n) {
			out += escText(n.text);
			continue;
		}
		out += `<${n.tag}`;
		for (const [k, v] of n.attrs) out += ` ${k}="${escAttr(v)}"`;
		out += n.children.length ? `>${svgNodesToString(n.children)}</${n.tag}>` : "/>";
	}
	return out;
}

/** Build SVG DOM nodes from sanitized nodes. */
export function svgNodesToDom(nodes: SvgNode[], parent: Element): void {
	const doc = parent.ownerDocument;
	for (const n of nodes) {
		if ("text" in n) {
			parent.appendChild(doc.createTextNode(n.text));
			continue;
		}
		const el = doc.createElementNS(SVG_NS, n.tag);
		for (const [k, v] of n.attrs) el.setAttribute(k, v);
		svgNodesToDom(n.children, el);
		parent.appendChild(el);
	}
}

export interface SanitizedItemNodes {
	draw: SvgNode[];
	hit: SvgNode[] | null;
	highlight: SvgNode[] | null;
}

const itemCache = new WeakMap<LvsSchematicItem, SanitizedItemNodes>();

/** Sanitized node trees for a schematic item (cached per item object). */
export function sanitizedItem(item: LvsSchematicItem): SanitizedItemNodes {
	let s = itemCache.get(item);
	if (!s) {
		s = {
			draw: sanitizeSvgFragment(item.draw).nodes,
			hit: item.hit !== undefined ? sanitizeSvgFragment(item.hit).nodes : null,
			highlight: item.highlight !== undefined ? sanitizeSvgFragment(item.highlight).nodes : null,
		};
		itemCache.set(item, s);
	}
	return s;
}

/**
 * Sanitize every schematic fragment (root and nested views) in place: strings are replaced by their canonical sanitized
 * markup and the node trees are cached. Returns one warning per item with removed content.
 */
export function sanitizeManifestSchematic(manifest: LvsManifest): LvsIssue[] {
	const issues: LvsIssue[] = [];
	const sch = manifest.schematic;
	if (!sch) return issues;
	sanitizeItems(sch.items, "schematic", issues);
	// nested views (C4 amendment "schematic views"): same rules as the root view
	sch.views?.forEach((v, i) => {
		sanitizeItems(v.items, `schematic.views[${i}]`, issues);
	});
	return issues;
}

function sanitizeItems(items: LvsSchematicItem[], at: string, issues: LvsIssue[]): void {
	items.forEach((item, i) => {
		const res: Partial<Record<"draw" | "hit" | "highlight", SanitizeResult>> = {};
		for (const key of ["draw", "hit", "highlight"] as const) {
			const src = item[key];
			if (src === undefined) continue;
			const r = sanitizeSvgFragment(src);
			res[key] = r;
			if (r.dropped.length)
				issues.push({
					severity: "warning",
					at: `${at}.items[${i}].${key}`,
					message: `${r.failed ? "fragment dropped" : "removed"}: ${r.dropped.join("; ")}`,
				});
			item[key] = svgNodesToString(r.nodes);
		}
		itemCache.set(item, {
			draw: res.draw?.nodes ?? [],
			hit: res.hit ? res.hit.nodes : null,
			highlight: res.highlight ? res.highlight.nodes : null,
		});
	});
}
