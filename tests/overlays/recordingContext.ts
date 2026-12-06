/** Minimal CanvasRenderingContext2D stand-in that records drawing calls (jsdom has no canvas). */

export interface RecordedCall {
	op: string;
	args: unknown[];
	fillStyle?: unknown;
	strokeStyle?: unknown;
	lineWidth?: number;
	font?: string;
	globalAlpha?: number;
}

export interface RecordingContext {
	calls: RecordedCall[];
	fillStyle: string;
	strokeStyle: string;
	lineWidth: number;
	lineJoin: CanvasLineJoin;
	lineCap: CanvasLineCap;
	miterLimit: number;
	font: string;
	textAlign: CanvasTextAlign;
	textBaseline: CanvasTextBaseline;
	globalAlpha: number;
	[key: string]: unknown;
}

/** Character width 7 px, ascent 9 px, descent 3 px for every font. */
export function createRecordingContext(): RecordingContext {
	const ctx = {
		calls: [] as RecordedCall[],
		fillStyle: "#000",
		strokeStyle: "#000",
		lineWidth: 1,
		lineJoin: "miter" as CanvasLineJoin,
		lineCap: "butt" as CanvasLineCap,
		miterLimit: 10,
		font: "10px sans-serif",
		textAlign: "start" as CanvasTextAlign,
		textBaseline: "alphabetic" as CanvasTextBaseline,
		globalAlpha: 1,
	} as RecordingContext;
	const record =
		(op: string) =>
		(...args: unknown[]) => {
			ctx.calls.push({
				op,
				args,
				fillStyle: ctx.fillStyle,
				strokeStyle: ctx.strokeStyle,
				lineWidth: ctx.lineWidth,
				font: ctx.font,
				globalAlpha: ctx.globalAlpha,
			});
		};
	for (const op of [
		"beginPath",
		"moveTo",
		"lineTo",
		"closePath",
		"fill",
		"stroke",
		"fillRect",
		"strokeRect",
		"clearRect",
		"fillText",
		"strokeText",
		"setTransform",
		"save",
		"restore",
		"drawImage",
	]) {
		ctx[op] = record(op);
	}
	ctx.measureText = (text: string) => ({
		width: text.length * 7,
		actualBoundingBoxAscent: 9,
		actualBoundingBoxDescent: 3,
		fontBoundingBoxAscent: 10,
		fontBoundingBoxDescent: 3,
	});
	return ctx;
}

export function callsOf(ctx: RecordingContext, op: string): RecordedCall[] {
	return ctx.calls.filter((call) => call.op === op);
}
