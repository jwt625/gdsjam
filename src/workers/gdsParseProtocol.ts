import type { LayoutGeometry } from "../lib/geometry/types";

export interface ParseWorkerRequest {
	id: number;
	buffer: ArrayBuffer;
}

export type ParseWorkerResponse =
	| { type: "progress"; id: number; progress: number; message: string }
	| { type: "result"; id: number; geometry: LayoutGeometry }
	| { type: "error"; id: number; name: string; message: string };
