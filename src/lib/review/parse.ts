/**
 * Read and check a review list. Files come from other people: size and counts are bounded, every
 * field is type-checked, control characters are removed, and the texts are only ever shown as text.
 */

import { linkedFileParam } from "../lvs/activation";
import { REVIEW_SCHEMA, type ReviewBBox, type ReviewItem, type ReviewList } from "./types";

export const MAX_REVIEW_BYTES = 2 * 1024 * 1024;
const MAX_ITEMS = 500;
const MAX_LAYERS = 256;
const MAX_ID = 128;
const MAX_TITLE = 300;
const MAX_TEXT = 4000;
/** 10 m: beyond any layout, keeps the view arithmetic finite. */
const MAX_COORDINATE_UM = 1e7;
const MAX_SHOWN_ERRORS = 5;

/** `.review.json` (case-insensitive). */
export function isReviewFileName(name: string): boolean {
	return /\.review\.json$/i.test(name);
}

/** The `review` query parameter: an absolute http(s) URL or a same-origin path, else null. */
export function reviewParamFromSearch(search: string): string | null {
	return linkedFileParam(search, "review");
}

export class ReviewFileError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ReviewFileError";
	}
}

/** Control characters (except tab and newline) and text-direction overrides. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is removed
const UNSAFE_CHARS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;

const clean = (text: string) => text.replace(/\r\n?/g, "\n").replace(UNSAFE_CHARS, "").trim();
const isObject = (v: unknown): v is Record<string, unknown> =>
	typeof v === "object" && v !== null && !Array.isArray(v);

/** Validate parsed JSON. Throws a ReviewFileError naming the fields that are wrong. */
export function validateReview(json: unknown): ReviewList {
	if (!isObject(json)) throw new ReviewFileError("the file must contain a JSON object");
	if (json.schema !== REVIEW_SCHEMA)
		throw new ReviewFileError(`"schema" must be "${REVIEW_SCHEMA}"`);
	if (json.units !== "um") throw new ReviewFileError('"units" must be "um"');
	if (!Array.isArray(json.items) || json.items.length === 0)
		throw new ReviewFileError('"items" must be a non-empty list');
	if (json.items.length > MAX_ITEMS)
		throw new ReviewFileError(`"items" has ${json.items.length} entries (at most ${MAX_ITEMS})`);

	const errors: string[] = [];
	const text = (owner: Record<string, unknown>, key: string, where: string, max: number) => {
		const value = owner[key];
		if (typeof value !== "string" || !clean(value)) {
			errors.push(`${where}${key}: text is missing`);
			return "";
		}
		if (value.length > max) errors.push(`${where}${key}: longer than ${max} characters`);
		return clean(value);
	};
	const optionalText = (
		owner: Record<string, unknown>,
		key: string,
		where: string,
		max: number,
	): string | null =>
		owner[key] === undefined || owner[key] === null || owner[key] === ""
			? null
			: text(owner, key, where, max);

	const title = text(json, "title", "", MAX_TITLE);
	const layout = optionalText(json, "layout", "", MAX_TITLE);
	const created = optionalText(json, "created", "", MAX_TITLE);
	const ids = new Set<string>();
	const items: ReviewItem[] = [];
	for (const [index, raw] of json.items.entries()) {
		const where = `item ${index + 1}: `;
		if (!isObject(raw)) {
			errors.push(`${where}must be an object`);
			continue;
		}
		const id = text(raw, "id", where, MAX_ID);
		if (id && ids.has(id)) errors.push(`${where}id "${id}" is used twice`);
		ids.add(id);
		const bbox = raw.bbox;
		if (
			!Array.isArray(bbox) ||
			bbox.length !== 4 ||
			!bbox.every((n) => Number.isFinite(n) && Math.abs(n) <= MAX_COORDINATE_UM)
		)
			errors.push(`${where}bbox must be four numbers [x0, y0, x1, y1] in um`);
		else if (!(bbox[0] < bbox[2] && bbox[1] < bbox[3]))
			errors.push(`${where}bbox needs x0 < x1 and y0 < y1`);
		const layers = raw.layers ?? [];
		const layersOk =
			Array.isArray(layers) &&
			layers.length <= MAX_LAYERS &&
			layers.every((l) => typeof l === "string" && /^\d{1,5}\/\d{1,5}$/.test(l));
		if (!layersOk) errors.push(`${where}layers must be a list like ["1/0", "3/10"]`);
		items.push({
			id,
			title: text(raw, "title", where, MAX_TITLE),
			bbox: bbox as ReviewBBox,
			uncertain: text(raw, "uncertain", where, MAX_TEXT),
			check: text(raw, "check", where, MAX_TEXT),
			layers: layersOk ? [...new Set(layers as string[])] : [],
			repeats: optionalText(raw, "repeats", where, MAX_TEXT),
		});
	}
	if (errors.length > 0) {
		const more =
			errors.length > MAX_SHOWN_ERRORS ? `; and ${errors.length - MAX_SHOWN_ERRORS} more` : "";
		throw new ReviewFileError(errors.slice(0, MAX_SHOWN_ERRORS).join("; ") + more);
	}
	return { title, layout, created, items };
}

const tooLarge = () =>
	new ReviewFileError(`the file is larger than ${MAX_REVIEW_BYTES / 1024 / 1024} MB`);

export function parseReviewBytes(bytes: Uint8Array): ReviewList {
	if (bytes.byteLength > MAX_REVIEW_BYTES) throw tooLarge();
	let json: unknown;
	try {
		json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
	} catch (error) {
		throw new ReviewFileError(`not valid JSON (${(error as Error).message})`);
	}
	return validateReview(json);
}

export async function loadReviewFromBlob(blob: Blob): Promise<ReviewList> {
	if (blob.size > MAX_REVIEW_BYTES) throw tooLarge();
	return parseReviewBytes(new Uint8Array(await blob.arrayBuffer()));
}

export async function loadReviewFromUrl(
	url: string,
	signal?: AbortSignal,
	fetchImpl: typeof fetch = fetch,
): Promise<ReviewList> {
	let response: Response;
	try {
		response = await fetchImpl(url, signal ? { signal } : undefined);
	} catch (error) {
		throw new ReviewFileError(`could not be downloaded (${(error as Error).message})`);
	}
	if (!response.ok)
		throw new ReviewFileError(
			`could not be downloaded (HTTP ${[response.status, response.statusText].join(" ").trim()})`,
		);
	if (!response.body) return parseReviewBytes(new Uint8Array(await response.arrayBuffer()));
	// stop reading at the limit, whatever the server announced
	const reader = response.body.getReader();
	const chunks: Uint8Array<ArrayBuffer>[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > MAX_REVIEW_BYTES) {
			await reader.cancel().catch(() => {});
			throw tooLarge();
		}
		chunks.push(value);
	}
	return loadReviewFromBlob(new Blob(chunks));
}
