/**
 * Hand-written validation for `gdsjam.lvs/1` manifests.
 *
 * Errors make the manifest unusable (wrong types, duplicate ids, bad path syntax, cycles).
 * Warnings keep it usable (dangling references, inconsistent match fields, unknown enum values
 * that have a safe fallback). Every issue carries a location such as `components[3].layout.match`.
 */

import { normalizePath, pathError } from "./paths";
import {
	LVS_ITEM_KINDS,
	LVS_SCHEMA,
	type LvsBBox,
	type LvsCategory,
	type LvsComponent,
	type LvsConfidence,
	type LvsConnection,
	type LvsDesign,
	type LvsHierarchyKind,
	type LvsHierarchyNode,
	type LvsIssue,
	type LvsItemKind,
	type LvsLayoutOnly,
	type LvsLayoutOnlyKind,
	type LvsLayoutRef,
	type LvsManifest,
	type LvsMatchType,
	type LvsNet,
	type LvsNetLabel,
	type LvsProvenance,
	type LvsSchematic,
	type LvsSchematicGroup,
	type LvsSchematicItem,
	type LvsSchematicView,
} from "./types";

export const MAX_ID_LENGTH = 256;
export const MAX_TEXT_LENGTH = 20_000;
export const MAX_FRAGMENT_LENGTH = 256 * 1024;

const HIER_KINDS: readonly LvsHierarchyKind[] = ["die", "subsystem", "component", "part"];
const MATCH_TYPES: readonly LvsMatchType[] = ["exact", "alias", "geometry", "none"];
const LAYOUT_ONLY_KINDS: readonly LvsLayoutOnlyKind[] = [
	"routing",
	"fill",
	"label",
	"frame",
	"other",
];
const COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

export interface ValidationResult {
	manifest: LvsManifest | null;
	issues: LvsIssue[];
}

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

function typeName(v: unknown): string {
	if (v === null) return "null";
	if (Array.isArray(v)) return "array";
	return typeof v;
}

class Ctx {
	issues: LvsIssue[] = [];
	error(at: string, message: string): void {
		this.issues.push({ severity: "error", at, message });
	}
	warn(at: string, message: string): void {
		this.issues.push({ severity: "warning", at, message });
	}
	get hasErrors(): boolean {
		return this.issues.some((i) => i.severity === "error");
	}

	str(
		o: Obj,
		key: string,
		at: string,
		required: boolean,
		max = MAX_TEXT_LENGTH,
	): string | undefined {
		const v = o[key];
		if (v === undefined || v === null) {
			if (required) this.error(`${at}.${key}`, "required string is missing");
			return undefined;
		}
		if (typeof v !== "string") {
			this.error(`${at}.${key}`, `expected string, got ${typeName(v)}`);
			return undefined;
		}
		if (v.length > max) {
			this.error(`${at}.${key}`, `string longer than ${max} characters`);
			return undefined;
		}
		return v;
	}

	id(o: Obj, key: string, at: string): string | undefined {
		const v = this.str(o, key, at, true, MAX_ID_LENGTH);
		if (v !== undefined && v.trim().length === 0) {
			this.error(`${at}.${key}`, "id must not be empty");
			return undefined;
		}
		return v;
	}

	nullableId(o: Obj, key: string, at: string): string | null {
		const v = o[key];
		if (v === undefined || v === null) return null;
		if (typeof v !== "string" || v.length === 0 || v.length > MAX_ID_LENGTH) {
			this.error(`${at}.${key}`, `expected id string or null, got ${typeName(v)}`);
			return null;
		}
		return v;
	}

	numbers(v: unknown, n: number, at: string): number[] | undefined {
		if (!Array.isArray(v) || v.length !== n) {
			this.error(
				at,
				`expected array of ${n} numbers, got ${typeName(v)}${Array.isArray(v) ? ` of length ${v.length}` : ""}`,
			);
			return undefined;
		}
		for (let i = 0; i < n; i++) {
			const x = v[i];
			if (typeof x !== "number" || !Number.isFinite(x)) {
				this.error(`${at}[${i}]`, `expected finite number, got ${typeName(x)}`);
				return undefined;
			}
		}
		return v as number[];
	}

	array(o: Obj, key: string, at: string, required: boolean): unknown[] | undefined {
		const v = o[key];
		if (v === undefined || v === null) {
			if (required) this.error(`${at}${at ? "." : ""}${key}`, "required array is missing");
			return undefined;
		}
		if (!Array.isArray(v)) {
			this.error(`${at}${at ? "." : ""}${key}`, `expected array, got ${typeName(v)}`);
			return undefined;
		}
		return v;
	}

	color(o: Obj, key: string, at: string, required: boolean): string | undefined {
		const v = this.str(o, key, at, required, 16);
		if (v === undefined) return undefined;
		if (!COLOR_RE.test(v)) {
			this.error(`${at}.${key}`, `expected #rgb, #rrggbb or #rrggbbaa color, got "${v}"`);
			return undefined;
		}
		return v;
	}

	path(v: unknown, at: string): string | undefined {
		if (typeof v !== "string") {
			this.error(at, `expected path string, got ${typeName(v)}`);
			return undefined;
		}
		const err = pathError(v);
		if (err) {
			this.error(at, err);
			return undefined;
		}
		return normalizePath(v);
	}

	stringList(v: unknown, at: string): string[] {
		if (v === undefined || v === null) return [];
		if (!Array.isArray(v)) {
			this.error(at, `expected array of strings, got ${typeName(v)}`);
			return [];
		}
		const out: string[] = [];
		v.forEach((s, i) => {
			if (typeof s !== "string") this.error(`${at}[${i}]`, `expected string, got ${typeName(s)}`);
			else out.push(s);
		});
		return out;
	}
}

function validateDesign(c: Ctx, v: unknown): LvsDesign | undefined {
	if (!isObj(v)) {
		c.error("design", `expected object, got ${typeName(v)}`);
		return undefined;
	}
	const name = c.str(v, "name", "design", true);
	const topCell = c.str(v, "topCell", "design", true);
	const gdsFile = c.str(v, "gdsFile", "design", false) ?? "";
	const units = c.str(v, "units", "design", false) ?? "um";
	if (!gdsFile) c.warn("design.gdsFile", "missing; cannot check the manifest against a file name");
	if (name === undefined || topCell === undefined) return undefined;
	return { name, topCell, gdsFile, units };
}

function validateProvenance(c: Ctx, v: unknown): LvsProvenance {
	if (v === undefined || v === null) return {};
	if (!isObj(v)) {
		c.error("provenance", `expected object, got ${typeName(v)}`);
		return {};
	}
	const out: LvsProvenance = {};
	for (const key of ["source", "generator", "generatedAt", "credit"] as const) {
		const s = c.str(v, key, "provenance", false);
		if (s !== undefined) out[key] = s;
	}
	return out;
}

function validateCategories(c: Ctx, v: unknown): Record<string, LvsCategory> {
	const out: Record<string, LvsCategory> = {};
	if (!isObj(v)) {
		c.error("categories", `expected object keyed by category id, got ${typeName(v)}`);
		return out;
	}
	for (const [id, raw] of Object.entries(v)) {
		const at = `categories.${id}`;
		if (id.length === 0 || id.length > MAX_ID_LENGTH) {
			c.error(at, "category id must be 1..256 characters");
			continue;
		}
		if (!isObj(raw)) {
			c.error(at, `expected object, got ${typeName(raw)}`);
			continue;
		}
		const name = c.str(raw, "name", at, true);
		const color = c.color(raw, "color", at, true);
		const desc = c.str(raw, "desc", at, false);
		if (name !== undefined && color !== undefined)
			out[id] = { name, color, ...(desc ? { desc } : {}) };
	}
	return out;
}

function validateLayoutRef(c: Ctx, lay: unknown, at: string): LvsLayoutRef | undefined {
	if (!isObj(lay)) {
		c.error(at, `expected object, got ${typeName(lay)}`);
		return undefined;
	}
	const paths: string[] = [];
	const praw = lay.paths;
	if (praw !== undefined && !Array.isArray(praw))
		c.error(`${at}.paths`, `expected array, got ${typeName(praw)}`);
	if (Array.isArray(praw))
		praw.forEach((p, j) => {
			const np = c.path(p, `${at}.paths[${j}]`);
			if (np !== undefined && !paths.includes(np)) paths.push(np);
		});
	const m = lay.match;
	let match: LvsMatchType | undefined;
	if (typeof m === "string" && (MATCH_TYPES as readonly string[]).includes(m))
		match = m as LvsMatchType;
	else c.error(`${at}.match`, `expected one of ${MATCH_TYPES.join("|")}, got ${JSON.stringify(m)}`);
	const note = c.str(lay, "note", at, false);
	if (match === undefined) return undefined;
	if (match === "none" && paths.length > 0)
		c.warn(at, `match is "none" but ${paths.length} path(s) are given; treated as schematic-only`);
	if (match !== "none" && paths.length === 0)
		c.warn(at, `match is "${match}" but no paths are given; treated as schematic-only`);
	return { paths, match, ...(note ? { note } : {}) };
}

function validateHierarchy(c: Ctx, v: unknown[]): LvsHierarchyNode[] {
	const out: LvsHierarchyNode[] = [];
	const seen = new Set<string>();
	v.forEach((raw, i) => {
		const at = `hierarchy[${i}]`;
		if (!isObj(raw)) {
			c.error(at, `expected object, got ${typeName(raw)}`);
			return;
		}
		const id = c.id(raw, "id", at);
		const name = c.str(raw, "name", at, true);
		const kindRaw = raw.kind;
		let kind: LvsHierarchyKind | undefined;
		if (typeof kindRaw === "string" && (HIER_KINDS as readonly string[]).includes(kindRaw))
			kind = kindRaw as LvsHierarchyKind;
		else
			c.error(
				`${at}.kind`,
				`expected one of ${HIER_KINDS.join("|")}, got ${JSON.stringify(kindRaw)}`,
			);
		const parent = c.nullableId(raw, "parent", at);
		const category = c.nullableId(raw, "category", at);
		const color = raw.color === undefined ? undefined : c.color(raw, "color", at, false);
		const desc = c.str(raw, "desc", at, false);
		// Additive extension: a hierarchy node may claim its own layout block (for example a subsystem cell).
		const layout =
			raw.layout === undefined || raw.layout === null
				? undefined
				: validateLayoutRef(c, raw.layout, `${at}.layout`);
		if (id === undefined || name === undefined || kind === undefined) return;
		if (seen.has(id)) {
			c.error(`${at}.id`, `duplicate hierarchy id "${id}"`);
			return;
		}
		seen.add(id);
		out.push({
			id,
			name,
			kind,
			parent,
			category,
			...(color ? { color } : {}),
			...(desc ? { desc } : {}),
			...(layout ? { layout } : {}),
		});
	});
	// dangling parents, cycles
	const byId = new Map(out.map((n) => [n.id, n]));
	out.forEach((n) => {
		const i = v.findIndex((r) => isObj(r) && r.id === n.id);
		if (n.parent !== null && !byId.has(n.parent)) {
			c.warn(`hierarchy[${i}].parent`, `unknown hierarchy parent "${n.parent}"; treated as a root`);
			n.parent = null;
		}
	});
	for (const n of out) {
		const visited = new Set<string>();
		let cur: LvsHierarchyNode | undefined = n;
		while (cur && cur.parent !== null) {
			if (visited.has(cur.id)) {
				c.error("hierarchy", `parent cycle through "${n.id}"`);
				return out;
			}
			visited.add(cur.id);
			cur = byId.get(cur.parent);
		}
	}
	return out;
}

function validateComponents(
	c: Ctx,
	v: unknown[],
	cats: Record<string, LvsCategory>,
	hier: Map<string, LvsHierarchyNode>,
): LvsComponent[] {
	const out: LvsComponent[] = [];
	const seen = new Set<string>();
	const rawIndex = new Map<string, number>();
	v.forEach((raw, i) => {
		const at = `components[${i}]`;
		if (!isObj(raw)) {
			c.error(at, `expected object, got ${typeName(raw)}`);
			return;
		}
		const id = c.id(raw, "id", at);
		const name = c.str(raw, "name", at, true);
		const short = c.str(raw, "short", at, false);
		const category = c.str(raw, "category", at, true, MAX_ID_LENGTH);
		const subsystem = c.nullableId(raw, "subsystem", at);
		const parent = c.nullableId(raw, "parent", at);
		const desc = c.str(raw, "desc", at, false);
		const labels = c.stringList(raw.labels, `${at}.labels`);
		let conf: LvsConfidence | undefined;
		if (raw.conf !== undefined && raw.conf !== null) {
			if (raw.conf === "L" || raw.conf === "I") conf = raw.conf;
			else c.warn(`${at}.conf`, `expected "L" or "I", got ${JSON.stringify(raw.conf)}; ignored`);
		}
		const layout = validateLayoutRef(c, raw.layout, `${at}.layout`);
		if (id === undefined || name === undefined || category === undefined || layout === undefined)
			return;
		if (seen.has(id)) {
			c.error(`${at}.id`, `duplicate component id "${id}"`);
			return;
		}
		seen.add(id);
		rawIndex.set(id, i);
		if (!cats[category]) c.warn(`${at}.category`, `unknown category "${category}"`);
		let sub = subsystem;
		if (sub !== null && !hier.has(sub)) {
			c.warn(`${at}.subsystem`, `unknown hierarchy node "${sub}"; component placed at the root`);
			sub = null;
		}
		const mirror = hier.get(id);
		if (mirror && (mirror.kind === "die" || mirror.kind === "subsystem"))
			c.warn(`${at}.id`, `component id "${id}" also names a hierarchy node`);
		out.push({
			id,
			name,
			category,
			subsystem: sub,
			parent,
			layout,
			...(short ? { short } : {}),
			...(conf ? { conf } : {}),
			...(desc ? { desc } : {}),
			...(labels.length ? { labels } : {}),
		});
	});
	const byId = new Map(out.map((x) => [x.id, x]));
	for (const comp of out) {
		if (comp.parent !== null && !byId.has(comp.parent)) {
			c.warn(
				`components[${rawIndex.get(comp.id)}].parent`,
				`unknown parent component "${comp.parent}"; treated as top-level`,
			);
			comp.parent = null;
		}
	}
	for (const comp of out) {
		const visited = new Set<string>();
		let cur: LvsComponent | undefined = comp;
		while (cur && cur.parent !== null) {
			if (visited.has(cur.id)) {
				c.error("components", `parent cycle through "${comp.id}"`);
				return out;
			}
			visited.add(cur.id);
			cur = byId.get(cur.parent);
		}
	}
	return out;
}

function validateConnections(c: Ctx, v: unknown[], comps: Set<string>): LvsConnection[] {
	const out: LvsConnection[] = [];
	v.forEach((raw, i) => {
		const at = `connections[${i}]`;
		if (!isObj(raw)) {
			c.error(at, `expected object, got ${typeName(raw)}`);
			return;
		}
		const from = c.id(raw, "from", at);
		const to = c.id(raw, "to", at);
		const note = c.str(raw, "note", at, false);
		if (from === undefined || to === undefined) return;
		if (!comps.has(from)) c.warn(`${at}.from`, `unknown component "${from}"`);
		if (!comps.has(to)) c.warn(`${at}.to`, `unknown component "${to}"`);
		out.push({ from, to, ...(note ? { note } : {}) });
	});
	return out;
}

interface ViewBody {
	viewBox: [number, number, number, number];
	groups: LvsSchematicGroup[];
	items: LvsSchematicItem[];
}

/** viewBox, groups and items of one schematic view (the root at `schematic`, or a nested view). */
function validateViewBody(
	c: Ctx,
	v: Obj,
	at: string,
	comps: Set<string>,
	hier: Set<string>,
): ViewBody | null {
	const vb = c.numbers(v.viewBox, 4, `${at}.viewBox`);
	if (vb && (vb[2] as number) <= 0) c.error(`${at}.viewBox[2]`, "width must be positive");
	if (vb && (vb[3] as number) <= 0) c.error(`${at}.viewBox[3]`, "height must be positive");
	const groups: LvsSchematicGroup[] = [];
	(c.array(v, "groups", at, false) ?? []).forEach((raw, i) => {
		const gat = `${at}.groups[${i}]`;
		if (!isObj(raw)) {
			c.error(gat, `expected object, got ${typeName(raw)}`);
			return;
		}
		const id = c.id(raw, "id", gat);
		const bb = c.numbers(raw.bbox, 4, `${gat}.bbox`);
		if (id === undefined || !bb) return;
		const [x0, y0, x1, y1] = bb as LvsBBox;
		if (x1 < x0 || y1 < y0) {
			c.error(
				`${gat}.bbox`,
				`expected [x0, y0, x1, y1] with x1 >= x0 and y1 >= y0, got [${bb.join(", ")}]`,
			);
			return;
		}
		if (!hier.has(id) && !comps.has(id))
			c.warn(`${gat}.id`, `"${id}" is neither a hierarchy node nor a component`);
		groups.push({ id, bbox: [x0, y0, x1, y1] });
	});
	const items: LvsSchematicItem[] = [];
	(c.array(v, "items", at, true) ?? []).forEach((raw, i) => {
		const iat = `${at}.items[${i}]`;
		if (!isObj(raw)) {
			c.error(iat, `expected object, got ${typeName(raw)}`);
			return;
		}
		const ids = c.stringList(raw.comps, `${iat}.comps`);
		const known = ids.filter((id) => {
			if (comps.has(id)) return true;
			c.warn(`${iat}.comps`, `unknown component "${id}"; dropped from the item`);
			return false;
		});
		let anchor: [number, number] | undefined;
		if (raw.anchor !== undefined && raw.anchor !== null) {
			const a = c.numbers(raw.anchor, 2, `${iat}.anchor`);
			if (a) anchor = [a[0] as number, a[1] as number];
		}
		let kind: LvsItemKind | undefined;
		if (raw.kind !== undefined && raw.kind !== null) {
			if (typeof raw.kind === "string" && (LVS_ITEM_KINDS as readonly string[]).includes(raw.kind))
				kind = raw.kind as LvsItemKind;
			else
				c.warn(
					`${iat}.kind`,
					`expected one of ${LVS_ITEM_KINDS.join("|")}, got ${JSON.stringify(raw.kind)}; ignored`,
				);
		}
		const draw = c.str(raw, "draw", iat, true, MAX_FRAGMENT_LENGTH);
		const hit = c.str(raw, "hit", iat, false, MAX_FRAGMENT_LENGTH);
		const highlight = c.str(raw, "highlight", iat, false, MAX_FRAGMENT_LENGTH);
		// block / port fields (C4 amendment "schematic views")
		let hierId = c.nullableId(raw, "hier", iat) ?? undefined;
		const open = c.nullableId(raw, "open", iat) ?? undefined;
		const label = c.str(raw, "label", iat, false);
		if (kind === "block") {
			if (hierId === undefined)
				c.warn(`${iat}.hier`, "block without a hierarchy node; it cannot be selected");
			else if (!hier.has(hierId)) {
				c.warn(`${iat}.hier`, `unknown hierarchy node "${hierId}"; the block cannot be selected`);
				hierId = undefined;
			}
		} else {
			if (hierId !== undefined) c.warn(`${iat}.hier`, "only block items carry hier; ignored");
			if (open !== undefined) c.warn(`${iat}.open`, "only block items open a view; ignored");
		}
		if (draw === undefined) return;
		const isBlock = kind === "block";
		items.push({
			comps: known,
			...(kind ? { kind } : {}),
			draw,
			...(anchor ? { anchor } : {}),
			...(hit ? { hit } : {}),
			...(highlight ? { highlight } : {}),
			...(isBlock && hierId !== undefined ? { hier: hierId } : {}),
			...(isBlock && open !== undefined ? { open } : {}),
			...(label !== undefined && kind === "port" ? { label } : {}),
		});
	});
	if (!vb) return null;
	return {
		viewBox: [vb[0] as number, vb[1] as number, vb[2] as number, vb[3] as number],
		groups,
		items,
	};
}

/**
 * Nested views (C4 amendment "schematic views", DevLog-008-24). Errors: ids missing, duplicate or
 * not hierarchy nodes; unknown parents; parent cycles; `open` targets that are not views.
 */
function validateViews(
	c: Ctx,
	raw: unknown[],
	root: ViewBody,
	comps: Set<string>,
	hier: Set<string>,
): LvsSchematicView[] {
	const out: LvsSchematicView[] = [];
	const rawAt = new Map<string, string>();
	raw.forEach((rv, i) => {
		const at = `schematic.views[${i}]`;
		if (!isObj(rv)) {
			c.error(at, `expected object, got ${typeName(rv)}`);
			return;
		}
		const id = c.id(rv, "id", at);
		const parent = c.nullableId(rv, "parent", at);
		const title = c.str(rv, "title", at, false);
		const body = validateViewBody(c, rv, at, comps, hier);
		if (id === undefined) return;
		if (!hier.has(id)) c.error(`${at}.id`, `view id "${id}" is not a hierarchy node`);
		if (rawAt.has(id)) {
			c.error(`${at}.id`, `duplicate view id "${id}"`);
			return;
		}
		rawAt.set(id, at);
		if (!body) return;
		out.push({ id, parent, ...(title !== undefined ? { title } : {}), ...body });
	});
	const byId = new Map(out.map((v) => [v.id, v]));
	for (const v of out)
		if (v.parent !== null && !byId.has(v.parent))
			c.error(`${rawAt.get(v.id)}.parent`, `unknown parent view "${v.parent}"`);
	for (const v of out) {
		const seen = new Set<string>();
		let cur: LvsSchematicView | undefined = v;
		while (cur && cur.parent !== null) {
			if (seen.has(cur.id)) {
				c.error("schematic.views", `parent cycle through "${v.id}"; views must form a tree`);
				break;
			}
			seen.add(cur.id);
			cur = byId.get(cur.parent);
		}
	}
	const checkOpens = (items: LvsSchematicItem[], viewId: string | null, at: string) =>
		items.forEach((it, i) => {
			if (it.open === undefined) return;
			const target = byId.get(it.open);
			if (!target) c.error(`${at}.items[${i}].open`, `unknown view "${it.open}"`);
			else if (target.parent !== viewId)
				c.warn(
					`${at}.items[${i}].open`,
					`view "${it.open}" has parent ${target.parent === null ? "root" : `"${target.parent}"`}, not this view`,
				);
		});
	checkOpens(root.items, null, "schematic");
	for (const v of out) checkOpens(v.items, v.id, rawAt.get(v.id) as string);
	return out;
}

function validateSchematic(
	c: Ctx,
	v: unknown,
	comps: Set<string>,
	hier: Set<string>,
): LvsSchematic | null {
	if (v === undefined || v === null) return null;
	if (!isObj(v)) {
		c.error("schematic", `expected object, got ${typeName(v)}`);
		return null;
	}
	const root = validateViewBody(c, v, "schematic", comps, hier);
	const title = c.str(v, "title", "schematic", false);
	const rawViews = c.array(v, "views", "schematic", false);
	if (!root) return null;
	const views = rawViews ? validateViews(c, rawViews, root, comps, hier) : undefined;
	if (!rawViews)
		root.items.forEach((it, i) => {
			if (it.open !== undefined)
				c.error(`schematic.items[${i}].open`, `unknown view "${it.open}" (no views)`);
		});
	return {
		...root,
		...(title !== undefined ? { title } : {}),
		...(views ? { views } : {}),
	};
}

function validateLayoutOnly(c: Ctx, v: unknown[]): LvsLayoutOnly[] {
	const out: LvsLayoutOnly[] = [];
	v.forEach((raw, i) => {
		const at = `layoutOnly[${i}]`;
		if (!isObj(raw)) {
			c.error(at, `expected object, got ${typeName(raw)}`);
			return;
		}
		const path = c.path(raw.path, `${at}.path`);
		let kind: LvsLayoutOnlyKind = "other";
		if (typeof raw.kind === "string" && (LAYOUT_ONLY_KINDS as readonly string[]).includes(raw.kind))
			kind = raw.kind as LvsLayoutOnlyKind;
		else
			c.warn(
				`${at}.kind`,
				`expected one of ${LAYOUT_ONLY_KINDS.join("|")}, got ${JSON.stringify(raw.kind)}; using "other"`,
			);
		const note = c.str(raw, "note", at, false);
		if (path === undefined) return;
		out.push({ path, kind, ...(note ? { note } : {}) });
	});
	return out;
}

function validateNets(c: Ctx, v: unknown[]): LvsNet[] {
	const out: LvsNet[] = [];
	v.forEach((raw, i) => {
		const at = `nets[${i}]`;
		if (!isObj(raw)) {
			c.error(at, `expected object, got ${typeName(raw)}`);
			return;
		}
		const name = c.str(raw, "name", at, true);
		const kind = c.str(raw, "kind", at, false) ?? "";
		const labels: LvsNetLabel[] = [];
		(c.array(raw, "labels", at, false) ?? []).forEach((l, j) => {
			const lat = `${at}.labels[${j}]`;
			if (!isObj(l)) {
				c.error(lat, `expected object, got ${typeName(l)}`);
				return;
			}
			const path = c.path(l.path, `${lat}.path`);
			const xy = c.numbers(l.xy, 2, `${lat}.xy`);
			if (path !== undefined && xy) labels.push({ path, xy: [xy[0] as number, xy[1] as number] });
		});
		if (name !== undefined) out.push({ name, kind, labels });
	});
	return out;
}

/** Validate a parsed JSON value as a `gdsjam.lvs/1` manifest. */
export function validateManifest(raw: unknown): ValidationResult {
	const c = new Ctx();
	if (!isObj(raw)) {
		c.error("", `manifest must be a JSON object, got ${typeName(raw)}`);
		return { manifest: null, issues: c.issues };
	}
	if (raw.schema !== LVS_SCHEMA) {
		c.error("schema", `expected "${LVS_SCHEMA}", got ${JSON.stringify(raw.schema)}`);
		return { manifest: null, issues: c.issues };
	}
	const design = validateDesign(c, raw.design);
	const provenance = validateProvenance(c, raw.provenance);
	const categories = validateCategories(c, raw.categories);
	const hierarchy = validateHierarchy(c, c.array(raw, "hierarchy", "", true) ?? []);
	const hierMap = new Map(hierarchy.map((n) => [n.id, n]));
	hierarchy.forEach((n, i) => {
		if (n.category && !categories[n.category])
			c.warn(`hierarchy[${i}].category`, `unknown category "${n.category}"`);
	});
	const components = validateComponents(
		c,
		c.array(raw, "components", "", true) ?? [],
		categories,
		hierMap,
	);
	const compIds = new Set(components.map((x) => x.id));
	const connections = validateConnections(c, c.array(raw, "connections", "", false) ?? [], compIds);
	const schematic = validateSchematic(c, raw.schematic, compIds, new Set(hierMap.keys()));
	const layoutOnly = validateLayoutOnly(c, c.array(raw, "layoutOnly", "", false) ?? []);
	const nets = validateNets(c, c.array(raw, "nets", "", false) ?? []);
	if (c.hasErrors || !design) return { manifest: null, issues: c.issues };
	return {
		manifest: {
			schema: LVS_SCHEMA,
			design,
			provenance,
			categories,
			hierarchy,
			components,
			connections,
			schematic,
			layoutOnly,
			nets,
		},
		issues: c.issues,
	};
}

export function formatIssue(issue: LvsIssue): string {
	return `${issue.severity}: ${issue.at || "(root)"}: ${issue.message}`;
}
