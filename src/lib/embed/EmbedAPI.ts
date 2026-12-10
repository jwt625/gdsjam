import { LVS_MODES, type LvsMode, type LvsSel, parseSelKey } from "../lvs/selection";

export type EmbedViewerState = {
	fileName: string | null;
	isLoading: boolean;
	progress: number;
	message: string;
	error: string | null;
};

/** Side files for `loadFile`: applied to that layout as `?lvs=` / `?lyp=` are. */
export type EmbedSideFiles = { lvsUrl?: string; lypUrl?: string };

/** A validated `lvsSelect` request: `sel` null clears the selection; `mode` absent keeps it. */
export type EmbedLvsSelectRequest = { sel?: LvsSel | null; mode?: LvsMode };

export type EmbedAPIInitOptions = {
	loadUrl: (url: string, side?: EmbedSideFiles) => Promise<void>;
	getState: () => EmbedViewerState;
	openExample?: (id: string) => Promise<void>;
	lvsSelect?: (request: EmbedLvsSelectRequest) => void;
};

type IncomingMessage =
	| { type: "gdsjam:loadFile"; url: string; lvsUrl?: unknown; lypUrl?: unknown }
	| { type: "gdsjam:getState" }
	| { type: "gdsjam:openExample"; id: unknown }
	| { type: "gdsjam:lvsSelect"; sel?: unknown; mode?: unknown };

type OutgoingMessage =
	| { type: "gdsjam:ready" }
	| { type: "gdsjam:fileLoaded"; url: string; fileName?: string }
	| { type: "gdsjam:rendered"; fileName?: string }
	| { type: "gdsjam:error"; message: string }
	| { type: "gdsjam:state"; state: EmbedViewerState }
	| { type: "gdsjam:lvsSelection"; sel: string | null; mode: LvsMode };

/** Absent: undefined; a non-empty string: itself; anything else: null (invalid). */
function optionalUrl(value: unknown): string | undefined | null {
	if (value === undefined) return undefined;
	return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Validate a `lvsSelect` message: `sel` is an `lvssel` value (`comp:<id>`, `cat:<id>`,
 * `hier:<id>`, `subcat:<hier>|<cat>`), or null / "" to clear; `mode` one of the LVS modes.
 * Returns an error message for an invalid request.
 */
export function parseLvsSelectMessage(data: {
	sel?: unknown;
	mode?: unknown;
}): EmbedLvsSelectRequest | string {
	const out: EmbedLvsSelectRequest = {};
	if (data.mode !== undefined) {
		if (typeof data.mode !== "string" || !(LVS_MODES as readonly string[]).includes(data.mode))
			return `Invalid lvsSelect request: mode must be one of ${LVS_MODES.join(", ")}`;
		out.mode = data.mode as LvsMode;
	}
	if (data.sel !== undefined) {
		if (data.sel === null || data.sel === "") out.sel = null;
		else {
			const sel = typeof data.sel === "string" ? parseSelKey(data.sel) : null;
			if (!sel) return "Invalid lvsSelect request: sel must look like comp:<id>";
			out.sel = sel;
		}
	}
	if (out.mode === undefined && out.sel === undefined)
		return "Invalid lvsSelect request: give sel, mode or both";
	return out;
}

/**
 * EmbedAPI - optional postMessage bridge for iframe embedding.
 *
 * Incoming (parent -> iframe):
 * - { type: "gdsjam:loadFile", url, lvsUrl?, lypUrl? }
 * - { type: "gdsjam:getState" }
 * - { type: "gdsjam:openExample", id }
 * - { type: "gdsjam:lvsSelect", sel?, mode? }
 *
 * Outgoing (iframe -> parent):
 * - { type: "gdsjam:ready" }
 * - { type: "gdsjam:fileLoaded", url, fileName? }
 * - { type: "gdsjam:rendered", fileName? } (first frame of a loaded layout on screen)
 * - { type: "gdsjam:error", message }
 * - { type: "gdsjam:state", state }
 * - { type: "gdsjam:lvsSelection", sel, mode }
 */
export class EmbedAPI {
	private opts: EmbedAPIInitOptions | null = null;
	private boundOnMessage: ((event: MessageEvent) => void) | null = null;

	init(opts: EmbedAPIInitOptions): void {
		this.opts = opts;
		this.boundOnMessage = (event: MessageEvent) => {
			this.handleMessage(event);
		};
		window.addEventListener("message", this.boundOnMessage);
	}

	destroy(): void {
		if (this.boundOnMessage) {
			window.removeEventListener("message", this.boundOnMessage);
		}
		this.boundOnMessage = null;
		this.opts = null;
	}

	notifyReady(): void {
		this.post({ type: "gdsjam:ready" });
	}

	notifyFileLoaded(payload: { url: string; fileName?: string }): void {
		this.post({ type: "gdsjam:fileLoaded", url: payload.url, fileName: payload.fileName });
	}

	/** The first frame of a loaded layout is on screen (loading overlay gone). Once per layout. */
	notifyRendered(fileName?: string): void {
		this.post({ type: "gdsjam:rendered", fileName });
	}

	notifyError(message: string): void {
		this.post({ type: "gdsjam:error", message });
	}

	/** The user selected in the LVS view (`sel` as in `lvssel`, null when cleared). */
	notifyLvsSelection(sel: string | null, mode: LvsMode): void {
		this.post({ type: "gdsjam:lvsSelection", sel, mode });
	}

	private post(msg: OutgoingMessage): void {
		// Intentionally use "*" so embed works on arbitrary parent sites.
		// If you want stricter security, provide an allowlist and validate event.origin.
		window.parent?.postMessage(msg, "*");
	}

	private async handleMessage(event: MessageEvent): Promise<void> {
		const data = event.data as IncomingMessage | unknown;
		if (!data || typeof data !== "object") return;
		if (!("type" in (data as any))) return;

		const message = data as IncomingMessage;
		if (!this.opts) return;

		if (message.type === "gdsjam:loadFile") {
			if (typeof message.url !== "string" || message.url.length === 0) {
				this.notifyError("Invalid loadFile request: missing url");
				return;
			}
			const lvsUrl = optionalUrl(message.lvsUrl);
			const lypUrl = optionalUrl(message.lypUrl);
			if (lvsUrl === null || lypUrl === null) {
				this.notifyError("Invalid loadFile request: lvsUrl and lypUrl must be non-empty strings");
				return;
			}
			if (lvsUrl === undefined && lypUrl === undefined) {
				// the original call shape
				await this.opts.loadUrl(message.url);
				return;
			}
			await this.opts.loadUrl(message.url, {
				...(lvsUrl ? { lvsUrl } : {}),
				...(lypUrl ? { lypUrl } : {}),
			});
			return;
		}

		if (message.type === "gdsjam:getState") {
			this.post({ type: "gdsjam:state", state: this.opts.getState() });
			return;
		}

		if (message.type === "gdsjam:openExample") {
			if (!this.opts.openExample) return;
			if (typeof message.id !== "string" || message.id.length === 0) {
				this.notifyError("Invalid openExample request: missing id");
				return;
			}
			await this.opts.openExample(message.id);
			return;
		}

		if (message.type === "gdsjam:lvsSelect") {
			if (!this.opts.lvsSelect) return;
			const request = parseLvsSelectMessage(message);
			if (typeof request === "string") {
				this.notifyError(request);
				return;
			}
			this.opts.lvsSelect(request);
		}
	}
}
