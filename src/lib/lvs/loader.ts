/**
 * Load an LVS manifest from a URL, a File/Blob, or raw bytes.
 *
 * - Gzip is detected by magic bytes (1f 8b) and decoded with DecompressionStream, so both
 *   `.lvs.json.gz` and servers that already applied Content-Encoding work.
 * - A size cap is enforced on the compressed download and again while decompressing.
 * - The parsed JSON is validated; errors abort, warnings are returned.
 */

import { sanitizeManifestSchematic } from "./sanitize";
import type { LvsIssue, LvsManifest } from "./types";
import { formatIssue, validateManifest } from "./validate";

export const DEFAULT_MAX_BYTES = 32 * 1024 * 1024;

export interface LoadOptions {
	/** Maximum size in bytes, applied to the download and to the decompressed JSON. */
	maxBytes?: number;
	signal?: AbortSignal;
	fetchImpl?: typeof fetch;
}

export interface LoadedManifest {
	manifest: LvsManifest;
	/** Validation and sanitizer warnings. */
	issues: LvsIssue[];
	byteLength: number;
	compressed: boolean;
}

export class LvsLoadError extends Error {
	readonly issues: LvsIssue[];
	constructor(message: string, issues: LvsIssue[] = []) {
		const errs = issues.filter((i) => i.severity === "error");
		const shown = errs.slice(0, 8).map(formatIssue);
		const more = errs.length > shown.length ? `\n... and ${errs.length - shown.length} more` : "";
		super(shown.length ? `${message}\n${shown.join("\n")}${more}` : message);
		this.name = "LvsLoadError";
		this.issues = issues;
	}
}

export function isGzip(bytes: Uint8Array): boolean {
	return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

async function readCapped(
	stream: ReadableStream<Uint8Array>,
	maxBytes: number,
	what: string,
): Promise<Uint8Array> {
	const reader = stream.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > maxBytes) {
			await reader.cancel().catch(() => {});
			throw new LvsLoadError(`LVS manifest ${what} exceeds the size limit of ${maxBytes} bytes`);
		}
		chunks.push(value);
	}
	const out = new Uint8Array(total);
	let off = 0;
	for (const ch of chunks) {
		out.set(ch, off);
		off += ch.byteLength;
	}
	return out;
}

export async function gunzipCapped(bytes: Uint8Array, maxBytes: number): Promise<Uint8Array> {
	if (typeof DecompressionStream === "undefined")
		throw new LvsLoadError(
			"This browser cannot decompress gzip (DecompressionStream is unavailable)",
		);
	const ds = new DecompressionStream("gzip");
	const input = new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(bytes);
			controller.close();
		},
	});
	const src = input.pipeThrough(ds as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
	try {
		return await readCapped(src, maxBytes, "after decompression");
	} catch (e) {
		if (e instanceof LvsLoadError) throw e;
		throw new LvsLoadError(`LVS manifest gzip data is corrupt: ${(e as Error).message}`);
	}
}

/** Decode (gunzip if needed), parse, validate and sanitize. */
export async function parseManifestBytes(
	bytes: Uint8Array,
	opts: LoadOptions = {},
): Promise<LoadedManifest> {
	const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
	if (bytes.byteLength > maxBytes)
		throw new LvsLoadError(`LVS manifest exceeds the size limit of ${maxBytes} bytes`);
	const compressed = isGzip(bytes);
	const raw = compressed ? await gunzipCapped(bytes, maxBytes) : bytes;
	let text: string;
	try {
		text = new TextDecoder("utf-8", { fatal: true }).decode(raw);
	} catch {
		throw new LvsLoadError("LVS manifest is not valid UTF-8 text");
	}
	return parseManifestText(text, { compressed, byteLength: raw.byteLength });
}

export function parseManifestText(
	text: string,
	meta: { compressed?: boolean; byteLength?: number } = {},
): LoadedManifest {
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch (e) {
		throw new LvsLoadError(`LVS manifest is not valid JSON: ${(e as Error).message}`);
	}
	const { manifest, issues } = validateManifest(json);
	if (!manifest) throw new LvsLoadError("LVS manifest failed validation", issues);
	const sanitizeIssues = sanitizeManifestSchematic(manifest);
	return {
		manifest,
		issues: [...issues, ...sanitizeIssues],
		byteLength: meta.byteLength ?? text.length,
		compressed: meta.compressed ?? false,
	};
}

export async function loadManifestFromUrl(
	url: string,
	opts: LoadOptions = {},
): Promise<LoadedManifest> {
	const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
	const f = opts.fetchImpl ?? fetch;
	let res: Response;
	try {
		res = await f(url, opts.signal ? { signal: opts.signal } : undefined);
	} catch (e) {
		throw new LvsLoadError(`Could not fetch LVS manifest: ${(e as Error).message}`);
	}
	if (!res.ok)
		throw new LvsLoadError(
			`Could not fetch LVS manifest: HTTP ${res.status} ${res.statusText}`.trim(),
		);
	const len = Number(res.headers.get("content-length"));
	if (Number.isFinite(len) && len > maxBytes)
		throw new LvsLoadError(
			`LVS manifest exceeds the size limit of ${maxBytes} bytes (Content-Length ${len})`,
		);
	const bytes = res.body
		? await readCapped(res.body, maxBytes, "download")
		: new Uint8Array(await res.arrayBuffer());
	return parseManifestBytes(bytes, opts);
}

export async function loadManifestFromBlob(
	blob: Blob,
	opts: LoadOptions = {},
): Promise<LoadedManifest> {
	const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
	if (blob.size > maxBytes)
		throw new LvsLoadError(`LVS manifest exceeds the size limit of ${maxBytes} bytes`);
	return parseManifestBytes(new Uint8Array(await blob.arrayBuffer()), opts);
}
