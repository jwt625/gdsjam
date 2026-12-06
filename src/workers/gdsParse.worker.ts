/// <reference lib="webworker" />
/**
 * GDSII parse worker: ArrayBuffer in (transferred or copied), LayoutGeometry
 * out with its typed-array buffers transferred back.
 */
import { readGDSGeometry } from "../lib/geometry/binaryReader";
import { collectTransferables } from "../lib/geometry/transfer";
import type { ParseWorkerRequest, ParseWorkerResponse } from "./gdsParseProtocol";

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<ParseWorkerRequest>) => {
	const { id, buffer } = event.data;
	const post = (message: ParseWorkerResponse, transfer: Transferable[] = []) =>
		scope.postMessage(message, transfer);
	try {
		let lastPost = 0;
		const geometry = readGDSGeometry(buffer, {
			onProgress: (progress, message) => {
				const now = performance.now();
				if (now - lastPost > 50 || progress >= 90) {
					lastPost = now;
					post({ type: "progress", id, progress, message });
				}
			},
		});
		post({ type: "result", id, geometry }, collectTransferables(geometry));
	} catch (error) {
		post({
			type: "error",
			id,
			name: error instanceof Error ? error.name : "Error",
			message: error instanceof Error ? error.message : String(error),
		});
	}
};
