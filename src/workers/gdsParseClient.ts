/**
 * Client for the GDSII parse worker: progress, cancellation (AbortSignal ->
 * worker.terminate()), transferables. Falls back to the main thread where
 * Worker is unavailable (Vitest/jsdom, Node) or when `mode: "main"`.
 */
import { readGDSGeometry } from "../lib/geometry/binaryReader";
import type { LayoutGeometry } from "../lib/geometry/types";
import type { ParseWorkerRequest, ParseWorkerResponse } from "./gdsParseProtocol";

export interface ParseGeometryOptions {
	onProgress?: (progress: number, message: string) => void;
	signal?: AbortSignal;
	/** Transfer (detach) the input buffer to the worker instead of copying it. Default false. */
	transferInput?: boolean;
	/** "auto" uses a worker when available. */
	mode?: "auto" | "worker" | "main";
}

/** The worker itself could not start or crashed (not a GDS parse error); callers may retry on the main thread. */
export const WORKER_ERROR = "GDSParseWorkerError";

function workerError(message: string): Error {
	const error = new Error(`GDS parse worker failed: ${message}`);
	error.name = WORKER_ERROR;
	return error;
}

function abortError(): Error {
	const error = new Error("GDS parse cancelled");
	error.name = "AbortError";
	return error;
}

export function workerAvailable(): boolean {
	return (
		typeof Worker !== "undefined" &&
		typeof window !== "undefined" &&
		import.meta.env.MODE !== "test"
	);
}

let nextRequestId = 1;

export async function parseGeometry(
	buffer: ArrayBuffer,
	options: ParseGeometryOptions = {},
): Promise<LayoutGeometry> {
	const { onProgress, signal } = options;
	if (signal?.aborted) throw abortError();
	const mode = options.mode ?? "auto";
	if (mode === "main" || (mode === "auto" && !workerAvailable())) {
		// Yield once so callers can paint a loading state before the synchronous read.
		await new Promise((resolve) => setTimeout(resolve, 0));
		if (signal?.aborted) throw abortError();
		return readGDSGeometry(buffer, { onProgress, shouldAbort: () => signal?.aborted ?? false });
	}

	let worker: Worker;
	try {
		worker = new Worker(new URL("./gdsParse.worker.ts", import.meta.url), {
			type: "module",
			name: "gds-parse",
		});
	} catch (error) {
		throw workerError(error instanceof Error ? error.message : String(error));
	}
	const id = nextRequestId++;
	return new Promise<LayoutGeometry>((resolve, reject) => {
		const finish = () => {
			signal?.removeEventListener("abort", onAbort);
			worker.terminate();
		};
		const onAbort = () => {
			finish();
			reject(abortError());
		};
		signal?.addEventListener("abort", onAbort, { once: true });
		worker.onmessage = (event: MessageEvent<ParseWorkerResponse>) => {
			const message = event.data;
			if (message.id !== id) return;
			if (message.type === "progress") {
				onProgress?.(message.progress, message.message);
			} else if (message.type === "result") {
				finish();
				resolve(message.geometry);
			} else {
				finish();
				const error = new Error(message.message);
				error.name = message.name;
				reject(error);
			}
		};
		worker.onerror = (event) => {
			finish();
			reject(workerError(event.message || "unknown error"));
		};
		const request: ParseWorkerRequest = { id, buffer };
		worker.postMessage(request, options.transferInput ? [buffer] : []);
	});
}
