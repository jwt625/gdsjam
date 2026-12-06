/**
 * GDSII parse through the typed-array geometry store (DevLog-008-01): worker parse, then the
 * legacy-document adapter for consumers that still read `GDSDocument`. Same validation, error
 * messages, statistics and diagnostics as `parseGDSII`.
 */
import type { FileStatistics, GDSDocument } from "../../types/gds";
import { parseGeometry, WORKER_ERROR } from "../../workers/gdsParseClient";
import { toLegacyDocument } from "../geometry/legacyAdapter";
import type { LayoutGeometry } from "../geometry/types";
import { buildFileStatistics } from "./fileStatistics";
import { validateGDSIIFormat } from "./GDSParser";

export interface GeometryParseResult {
	document: GDSDocument;
	geometry: LayoutGeometry;
	statistics: FileStatistics;
}

export interface GeometryParseOptions {
	onProgress?: (progress: number, message: string) => void;
	signal?: AbortSignal;
}

const MAX_FILE_BYTES = 1024 * 1024 * 1024;

export async function parseGDSIIGeometry(
	fileBuffer: ArrayBuffer,
	fileName: string,
	{ onProgress, signal }: GeometryParseOptions = {},
): Promise<GeometryParseResult> {
	const startTime = performance.now();
	try {
		if (fileBuffer.byteLength > MAX_FILE_BYTES) {
			const fileSizeMB = fileBuffer.byteLength / 1024 / 1024;
			throw new Error(`File too large (${fileSizeMB.toFixed(0)} MB). Maximum: 1GB.`);
		}
		validateGDSIIFormat(new Uint8Array(fileBuffer));

		// The input is copied to the worker, not transferred: callers (collaboration upload,
		// examples) may still use the buffer after loading.
		const progress = (value: number, message: string) =>
			onProgress?.(5 + Math.round(value * 0.85), message);
		let geometry: LayoutGeometry;
		try {
			geometry = await parseGeometry(fileBuffer, { onProgress: progress, signal });
		} catch (error) {
			if (!(error instanceof Error) || error.name !== WORKER_ERROR) throw error;
			console.warn(`[geometryParse] ${error.message}; parsing on the main thread`);
			geometry = await parseGeometry(fileBuffer, { onProgress: progress, signal, mode: "main" });
		}

		onProgress?.(92, "Preparing document...");
		// The adapter expands AREFs into `instances` (still counted by diagnostics and statistics).
		const document = toLegacyDocument(geometry);
		const parseTime = performance.now() - startTime;
		const statistics = buildFileStatistics(document, fileName, fileBuffer.byteLength, parseTime);
		onProgress?.(100, "Parsing complete!");
		return { document, geometry, statistics };
	} catch (error) {
		if (error instanceof Error && error.name === "AbortError") throw error;
		console.error("[geometryParse] Parsing failed:", error);
		if (error instanceof Error && error.message.includes("memory")) {
			throw new Error("Out of memory. Try closing other tabs or use a smaller file.");
		}
		throw error instanceof Error ? error : new Error(`Parse failed: ${String(error)}`);
	}
}
