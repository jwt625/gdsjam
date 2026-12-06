/**
 * Gzip decompression with the native Compression Streams API.
 *
 * Support: Chrome/Edge/WebView2 80+, Firefox 113+, Safari/WKWebView 16.4+.
 */

/** True when the runtime provides `DecompressionStream("gzip")`. */
export function hasNativeGunzip(): boolean {
	return typeof DecompressionStream !== "undefined";
}

/** True when the bytes start with the gzip magic number (1f 8b). */
export function isGzipData(data: ArrayBuffer | Uint8Array): boolean {
	const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
	return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/**
 * Decompress a gzip buffer. Rejects on corrupt or truncated input, or when the
 * runtime has no DecompressionStream.
 */
export async function gunzip(data: ArrayBuffer | Uint8Array): Promise<ArrayBuffer> {
	if (!hasNativeGunzip()) {
		throw new Error(
			"This browser cannot decompress .gz files (DecompressionStream is not available). Use a current browser or an uncompressed file.",
		);
	}
	const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
	const source = new Response(bytes as BodyInit).body;
	if (!source) throw new Error("Failed to read gzip data");
	return await new Response(source.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}
