/**
 * KLayout layer-properties (`.lyp`) parser (DevLog-008-09, contract C5).
 *
 * Reads the XML KLayout writes (`<layer-properties>` with `<properties>` entries, nested
 * `<group-members>`, `<custom-dither-pattern>`), flattens groups and validates each field by hand.
 * File-level problems throw `LypParseError`; field-level problems become located warnings and
 * the entry is kept with that field unset.
 */

/** Largest accepted file, in bytes (UTF-8). */
export const LYP_MAX_BYTES = 2 * 1024 * 1024;
/** Largest accepted number of entries (groups included). */
export const LYP_MAX_ENTRIES = 20_000;
/** Largest custom pattern edge, in pattern cells. */
export const LYP_MAX_PATTERN_SIZE = 32;

export class LypParseError extends Error {
	readonly line: number | null;
	constructor(message: string, line: number | null = null) {
		super(line !== null ? `line ${line}: ${message}` : message);
		this.name = "LypParseError";
		this.line = line;
	}
}

export interface LypIssue {
	/** 1-based line of the entry or pattern the issue belongs to, when known. */
	line: number | null;
	message: string;
}

export interface LypSource {
	/** Source text as written in the file. */
	raw: string;
	/** Layer number, or null for the `*` wildcard. */
	layer: number | null;
	/** Datatype, or null for the `*` wildcard. */
	datatype: number | null;
	/** Cell-view index as written (`@1` = first layout), `"*"` for `@*`, null when absent. */
	cellView: number | "*" | null;
	/** False when the form cannot be matched to a GDS layer (see `reason`). */
	supported: boolean;
	/** Plain-words reason when not supported. */
	reason?: string;
}

export interface LypEntry {
	/** Position among leaf entries, in file order. */
	index: number;
	/** 1-based line of the entry's opening tag. */
	line: number | null;
	source: LypSource;
	/** Display name, or null when empty. */
	name: string | null;
	/** 0xRRGGBB, or null for "auto". */
	fillColor: number | null;
	/** 0xRRGGBB, or null for "auto". */
	frameColor: number | null;
	/** `I<n>` (built-in) or `C<n>` (custom), or null for "auto". */
	pattern: string | null;
	visible: boolean;
	valid: boolean;
	transparent: boolean;
	/** Frame width in pixels, or null for the default. */
	width: number | null;
	/** Group path, outermost first, joined with " / "; null at the top level. */
	group: string | null;
}

export interface LypCustomPattern {
	/** `C<n>`, the id entries use. */
	id: string;
	/** KLayout order (1-based; `C0` has order 1). */
	order: number;
	name: string | null;
	/** Rows top first; `*` = set, `.` = clear; all rows the same length. */
	rows: string[];
	width: number;
	height: number;
	line: number | null;
}

export interface LypDiagnostics {
	/** Count per unknown tag name. */
	unknownFields: Record<string, number>;
	unknownCount: number;
	/** Count per known tag that the viewer does not use (brightness, line style, ...). */
	ignoredFields: Record<string, number>;
	warnings: LypIssue[];
	/** Layer-property tabs after the first (ignored). */
	extraTabs: number;
	/** Group nodes seen. */
	groupCount: number;
}

export interface LypDocument {
	entries: LypEntry[];
	customPatterns: LypCustomPattern[];
	diagnostics: LypDiagnostics;
}

export interface ParseLypOptions {
	maxBytes?: number;
}

/** Fields the viewer reads from an entry. */
const ENTRY_FIELDS = new Set([
	"source",
	"name",
	"fill-color",
	"frame-color",
	"dither-pattern",
	"visible",
	"valid",
	"transparent",
	"width",
	"group-members",
]);
/** Fields KLayout writes that the viewer does not use. */
const IGNORED_FIELDS = new Set([
	"frame-brightness",
	"fill-brightness",
	"line-style",
	"marked",
	"xfill",
	"animation",
	"expanded",
]);
const CUSTOM_PATTERN_FIELDS = new Set(["pattern", "order", "name"]);
/** Top-level children of `<layer-properties>` besides entries and custom patterns. */
const ROOT_IGNORED = new Set(["name", "custom-line-style"]);

/** UTF-8 byte length without allocating a buffer. */
export function utf8ByteLength(text: string): number {
	let n = 0;
	for (let i = 0; i < text.length; i++) {
		const c = text.charCodeAt(i);
		if (c < 0x80) n += 1;
		else if (c < 0x800) n += 2;
		else if (c >= 0xd800 && c <= 0xdbff) {
			n += 4;
			i++;
		} else n += 3;
	}
	return n;
}

/** `#rrggbb` (or `#aarrggbb`, alpha dropped) to 0xRRGGBB; null for anything else. */
export function parseLypColor(text: string): number | null {
	const m = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.exec(text.trim());
	if (!m) return null;
	const hex = m[1] as string;
	return Number.parseInt(hex.length === 8 ? hex.slice(2) : hex, 16);
}

/** Parse a KLayout `source` string. Never throws. */
export function parseLypSource(raw: string): LypSource {
	const text = raw.trim();
	const base = { raw, layer: null, datatype: null, cellView: null } as const;
	if (!text) return { ...base, supported: false, reason: "empty source" };
	if (/[({#]/.test(text))
		return {
			...base,
			supported: false,
			reason: "transformations, hierarchy levels and cell filters are not supported",
		};
	// optional leading layer name, then L/D, then optional @cv
	const m = /^(?:(.*?)\s+)?(\*|\d+)\/(\*|\d+)(?:\s*@\s*(\*|\d+))?$/.exec(text);
	if (!m) {
		const cvOnly = /^@\s*(\*|\d+)$/.exec(text);
		if (cvOnly)
			return {
				...base,
				cellView: cvOnly[1] === "*" ? "*" : Number(cvOnly[1]),
				supported: true,
			};
		if (/\d+\s*-\s*\d+/.test(text))
			return { ...base, supported: false, reason: "layer or datatype ranges are not supported" };
		return {
			...base,
			supported: false,
			reason: "no layer/datatype (layers matched by name are not supported for GDS)",
		};
	}
	const layer = m[2] === "*" ? null : Number(m[2]);
	const datatype = m[3] === "*" ? null : Number(m[3]);
	const cellView = m[4] === undefined ? null : m[4] === "*" ? "*" : Number(m[4]);
	if (typeof cellView === "number" && cellView !== 1)
		return {
			raw,
			layer,
			datatype,
			cellView,
			supported: false,
			reason: `refers to layout @${cellView}; only the first layout (@1) is open`,
		};
	return { raw, layer, datatype, cellView, supported: true };
}

/** Line (1-based) of each opening tag with one of `names`, in document order. */
function openingTagLines(text: string, names: readonly string[]): number[] {
	const lines: number[] = [];
	const re = new RegExp(`<(?:${names.join("|")})(?=[\\s>/])`, "g");
	let line = 1;
	let last = 0;
	for (let m = re.exec(text); m; m = re.exec(text)) {
		for (let i = last; i < m.index; i++) if (text.charCodeAt(i) === 10) line++;
		last = m.index;
		lines.push(line);
	}
	return lines;
}

function childElements(el: Element): Element[] {
	const out: Element[] = [];
	for (let c = el.firstElementChild; c; c = c.nextElementSibling) out.push(c);
	return out;
}

function textOf(el: Element | undefined): string {
	return el?.textContent?.trim() ?? "";
}

/** Line and a short reason from a browser's `<parsererror>` text (Chromium, Firefox, jsdom). */
export function describeXmlError(raw: string): { line: number | null; detail: string } {
	const msg = raw.replace(/\s+/g, " ").trim();
	// Chromium: "This page contains the following errors:error on line 1 at column 31: <reason> Below is a rendering ..."
	const chromium =
		/error on line (\d+) at column (\d+):\s*(.*?)(?:\s*Below is a rendering.*)?$/i.exec(msg);
	if (chromium)
		return {
			line: Number(chromium[1]),
			detail: `column ${chromium[2]}: ${(chromium[3] ?? "").trim()}`.slice(0, 160),
		};
	// Firefox: "XML Parsing Error: <reason> Location: ... Line Number 1, Column 31: ..."
	const firefox = /XML Parsing Error:\s*(.*?)\s*Location:.*?Line Number (\d+), Column (\d+)/i.exec(
		msg,
	);
	if (firefox)
		return {
			line: Number(firefox[2]),
			detail: `column ${firefox[3]}: ${(firefox[1] ?? "").trim()}`.slice(0, 160),
		};
	const line = /line\s+(\d+)/i.exec(msg);
	return { line: line ? Number(line[1]) : null, detail: msg.slice(0, 160) };
}

function parseXml(text: string): Document {
	let doc: Document;
	try {
		doc = new DOMParser().parseFromString(text, "application/xml");
	} catch (error) {
		throw new LypParseError(
			`not a valid XML file (${error instanceof Error ? error.message : String(error)})`,
		);
	}
	const err = doc.getElementsByTagName("parsererror")[0];
	if (err) {
		const { line, detail } = describeXmlError(err.textContent ?? "");
		throw new LypParseError(`not a valid XML file${detail ? ` (${detail})` : ""}`, line);
	}
	return doc;
}

interface Inherited {
	fillColor: number | null;
	frameColor: number | null;
	pattern: string | null;
	visible: boolean;
	valid: boolean;
	group: string[];
}

/**
 * Parse `.lyp` text. Throws `LypParseError` for file-level problems (size, XML, root element,
 * entry count); returns located warnings for field-level ones.
 */
export function parseLyp(text: string, options: ParseLypOptions = {}): LypDocument {
	const maxBytes = options.maxBytes ?? LYP_MAX_BYTES;
	const bytes = utf8ByteLength(text);
	if (bytes > maxBytes)
		throw new LypParseError(
			`file is ${bytes.toLocaleString("en-US")} bytes, above the ${maxBytes.toLocaleString("en-US")} byte limit`,
		);
	if (!text.trim()) throw new LypParseError("file is empty");

	const doc = parseXml(text);
	const root = doc.documentElement;
	const diagnostics: LypDiagnostics = {
		unknownFields: {},
		unknownCount: 0,
		ignoredFields: {},
		warnings: [],
		extraTabs: 0,
		groupCount: 0,
	};

	let props: Element;
	if (root.tagName === "layer-properties") props = root;
	else if (root.tagName === "layer-properties-tabs") {
		const tabs = childElements(root).filter((c) => c.tagName === "layer-properties");
		if (tabs.length === 0) throw new LypParseError("layer-properties-tabs holds no tab", 1);
		props = tabs[0] as Element;
		diagnostics.extraTabs = tabs.length - 1;
		if (tabs.length > 1)
			diagnostics.warnings.push({
				line: null,
				message: `only the first of ${tabs.length} layer tabs is used`,
			});
	} else
		throw new LypParseError(
			`root element is <${root.tagName}>, expected <layer-properties> (a KLayout layer properties file)`,
		);

	const entryLines = openingTagLines(text, ["properties", "group-members"]);
	const patternLines = openingTagLines(text, ["custom-dither-pattern"]);
	// DOM elements of the same tags in document order, to pair with the lines
	const entryOrder = new Map<Element, number>();
	{
		let i = 0;
		const all = doc.getElementsByTagName("*");
		for (let k = 0; k < all.length; k++) {
			const el = all[k] as Element;
			if (el.tagName === "properties" || el.tagName === "group-members") entryOrder.set(el, i++);
		}
		if (i > LYP_MAX_ENTRIES)
			throw new LypParseError(`${i} entries, above the limit of ${LYP_MAX_ENTRIES}`);
	}
	const lineOf = (el: Element): number | null => {
		const i = entryOrder.get(el);
		return i === undefined ? null : (entryLines[i] ?? null);
	};
	const warn = (line: number | null, message: string) =>
		diagnostics.warnings.push({ line, message });
	const countUnknown = (tag: string) => {
		diagnostics.unknownFields[tag] = (diagnostics.unknownFields[tag] ?? 0) + 1;
		diagnostics.unknownCount++;
	};
	const countIgnored = (tag: string) => {
		diagnostics.ignoredFields[tag] = (diagnostics.ignoredFields[tag] ?? 0) + 1;
	};

	const entries: LypEntry[] = [];
	const patternRefs: { entry: LypEntry; line: number | null }[] = [];

	const readBool = (el: Element | undefined, fallback: boolean, line: number | null): boolean => {
		const t = textOf(el).toLowerCase();
		if (!t) return fallback;
		if (t === "true" || t === "1") return true;
		if (t === "false" || t === "0") return false;
		warn(line, `<${el?.tagName}> "${t}" is not true or false; using ${fallback}`);
		return fallback;
	};

	const visit = (el: Element, inherited: Inherited) => {
		const line = lineOf(el);
		const fields = new Map<string, Element>();
		const members: Element[] = [];
		for (const c of childElements(el)) {
			if (c.tagName === "group-members") members.push(c);
			else if (ENTRY_FIELDS.has(c.tagName)) fields.set(c.tagName, c);
			else if (IGNORED_FIELDS.has(c.tagName)) countIgnored(c.tagName);
			else countUnknown(c.tagName);
		}

		const colorField = (tag: string): number | null => {
			const t = textOf(fields.get(tag));
			if (!t) return null;
			const c = parseLypColor(t);
			if (c === null) warn(line, `<${tag}> "${t}" is not a #rrggbb color; using auto`);
			return c;
		};
		const fillColor = colorField("fill-color");
		const frameColor = colorField("frame-color");
		let pattern: string | null = null;
		{
			const t = textOf(fields.get("dither-pattern"));
			if (t) {
				if (/^[IC]\d+$/.test(t)) pattern = t;
				else warn(line, `<dither-pattern> "${t}" is not I<n> or C<n>; using auto`);
			}
		}
		const visible = readBool(fields.get("visible"), true, line);
		const valid = readBool(fields.get("valid"), true, line);
		const transparent = readBool(fields.get("transparent"), false, line);
		let width: number | null = null;
		{
			const t = textOf(fields.get("width"));
			if (t) {
				const n = Number(t);
				if (Number.isInteger(n) && n >= 0 && n <= 64) width = n;
				else warn(line, `<width> "${t}" is not a whole number of pixels (0-64); using the default`);
			}
		}
		const name = textOf(fields.get("name")) || null;

		if (members.length > 0) {
			// group node: its name becomes the section, its settings flow to the members
			diagnostics.groupCount++;
			const label = name || textOf(fields.get("source")) || "Group";
			const next: Inherited = {
				fillColor: fillColor ?? inherited.fillColor,
				frameColor: frameColor ?? inherited.frameColor,
				pattern: pattern ?? inherited.pattern,
				visible: inherited.visible && visible,
				valid: inherited.valid && valid,
				group: [...inherited.group, label],
			};
			for (const m of members) visit(m, next);
			return;
		}

		const sourceText = fields.get("source")?.textContent ?? "";
		const source = parseLypSource(sourceText);
		if (!source.supported) warn(line, `source "${sourceText.trim()}": ${source.reason}`);
		const entry: LypEntry = {
			index: entries.length,
			line,
			source,
			name,
			fillColor: fillColor ?? inherited.fillColor,
			frameColor: frameColor ?? inherited.frameColor,
			pattern: pattern ?? inherited.pattern,
			visible: inherited.visible && visible,
			valid: inherited.valid && valid,
			transparent,
			width,
			group: inherited.group.length > 0 ? inherited.group.join(" / ") : null,
		};
		entries.push(entry);
		if (entry.pattern?.startsWith("C")) patternRefs.push({ entry, line });
	};

	const customPatterns: LypCustomPattern[] = [];
	let patternIndex = 0;
	const top: Inherited = {
		fillColor: null,
		frameColor: null,
		pattern: null,
		visible: true,
		valid: true,
		group: [],
	};
	for (const c of childElements(props)) {
		if (c.tagName === "properties") visit(c, top);
		else if (c.tagName === "custom-dither-pattern") {
			const line = patternLines[patternIndex++] ?? null;
			const p = readCustomPattern(c, line, warn, countUnknown);
			if (p) customPatterns.push(p);
		} else if (ROOT_IGNORED.has(c.tagName)) countIgnored(c.tagName);
		else countUnknown(c.tagName);
	}

	// C<n> references must name a defined custom pattern
	const ids = new Set(customPatterns.map((p) => p.id));
	for (const { entry, line } of patternRefs) {
		if (entry.pattern && !ids.has(entry.pattern)) {
			warn(
				line,
				`<dither-pattern> ${entry.pattern} has no custom pattern in this file; using auto`,
			);
			entry.pattern = null;
		}
	}

	return { entries, customPatterns, diagnostics };
}

function readCustomPattern(
	el: Element,
	line: number | null,
	warn: (line: number | null, message: string) => void,
	countUnknown: (tag: string) => void,
): LypCustomPattern | null {
	let order: number | null = null;
	let name: string | null = null;
	let rows: string[] | null = null;
	for (const c of childElements(el)) {
		if (!CUSTOM_PATTERN_FIELDS.has(c.tagName)) {
			countUnknown(`custom-dither-pattern/${c.tagName}`);
			continue;
		}
		if (c.tagName === "order") {
			const n = Number(textOf(c));
			if (Number.isInteger(n) && n >= 1) order = n;
		} else if (c.tagName === "name") name = textOf(c) || null;
		else
			rows = childElements(c)
				.filter((l) => l.tagName === "line")
				.map((l) => textOf(l));
	}
	if (order === null) {
		warn(line, "custom pattern without a valid <order> (1 or more); skipped");
		return null;
	}
	if (!rows || rows.length === 0) {
		warn(line, `custom pattern ${order} has no <line> rows; skipped`);
		return null;
	}
	const width = rows[0]?.length ?? 0;
	if (
		width === 0 ||
		width > LYP_MAX_PATTERN_SIZE ||
		rows.length > LYP_MAX_PATTERN_SIZE ||
		rows.some((r) => r.length !== width || /[^*.]/.test(r))
	) {
		warn(
			line,
			`custom pattern ${order}: rows must be 1-${LYP_MAX_PATTERN_SIZE} equal-length strings of * and . (at most ${LYP_MAX_PATTERN_SIZE} rows); skipped`,
		);
		return null;
	}
	return { id: `C${order - 1}`, order, name, rows, width, height: rows.length, line };
}

/** True for `.lyp` file names (case-insensitive). */
export function isLypFileName(name: string): boolean {
	return /\.lyp$/i.test(name);
}

/** The `lyp` query parameter: an absolute http(s) URL or a same-origin path, else null. */
export function lypParamFromSearch(search: string): string | null {
	const raw = new URLSearchParams(search).get("lyp");
	if (!raw) return null;
	const v = raw.trim();
	if (/^https?:\/\//i.test(v) || (v.startsWith("/") && !v.startsWith("//"))) return v;
	return null;
}
