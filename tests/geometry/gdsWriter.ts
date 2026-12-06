/** Minimal GDSII binary writer for synthetic test layouts. */

export type XY = [number, number];

export function encodeReal8(value: number): Uint8Array {
	const out = new Uint8Array(8);
	if (value === 0) return out;
	let sign = 0;
	if (value < 0) {
		sign = 0x80;
		value = -value;
	}
	let exponent = 64;
	while (value >= 1) {
		value /= 16;
		exponent++;
	}
	while (value < 1 / 16) {
		value *= 16;
		exponent--;
	}
	// 56-bit mantissa: value * 2^56, split into high 24 bits and low 32 bits.
	let mantissa = value * 2 ** 24;
	const high = Math.floor(mantissa);
	mantissa = (mantissa - high) * 2 ** 32;
	const low = Math.round(mantissa);
	out[0] = sign | exponent;
	out[1] = (high >> 16) & 0xff;
	out[2] = (high >> 8) & 0xff;
	out[3] = high & 0xff;
	const view = new DataView(out.buffer);
	view.setUint32(4, low >>> 0);
	return out;
}

export class GDSWriter {
	private chunks: Uint8Array[] = [];

	record(type: number, dataType: number, data: Uint8Array = new Uint8Array(0)): this {
		const padded = data.length % 2 === 0 ? data : Uint8Array.of(...data, 0);
		const header = new Uint8Array(4);
		const view = new DataView(header.buffer);
		view.setUint16(0, 4 + padded.length);
		header[2] = type;
		header[3] = dataType;
		this.chunks.push(header, padded);
		return this;
	}

	int16(type: number, ...values: number[]): this {
		const data = new Uint8Array(2 * values.length);
		const view = new DataView(data.buffer);
		values.forEach((value, i) => {
			view.setInt16(2 * i, value);
		});
		return this.record(type, 0x02, data);
	}

	int32(type: number, ...values: number[]): this {
		const data = new Uint8Array(4 * values.length);
		const view = new DataView(data.buffer);
		values.forEach((value, i) => {
			view.setInt32(4 * i, value);
		});
		return this.record(type, 0x03, data);
	}

	real8(type: number, ...values: number[]): this {
		const data = new Uint8Array(8 * values.length);
		values.forEach((value, i) => {
			data.set(encodeReal8(value), 8 * i);
		});
		return this.record(type, 0x05, data);
	}

	string(type: number, value: string): this {
		return this.record(type, 0x06, new TextEncoder().encode(value));
	}

	empty(type: number): this {
		return this.record(type, 0x00);
	}

	beginLibrary(name = "LIB", userUnit = 0.001, metersPerUnit = 1e-9): this {
		this.int16(0x00, 600);
		this.int16(0x01, 2026, 12, 5, 0, 0, 0, 2026, 12, 5, 0, 0, 0);
		this.string(0x02, name);
		return this.real8(0x03, userUnit, metersPerUnit);
	}

	beginCell(name: string): this {
		this.int16(0x05, 2026, 12, 5, 0, 0, 0, 2026, 12, 5, 0, 0, 0);
		return this.string(0x06, name);
	}

	endCell(): this {
		return this.empty(0x07);
	}

	endLibrary(): this {
		return this.empty(0x04);
	}

	xy(points: XY[]): this {
		return this.int32(0x10, ...points.flat());
	}

	boundary(layer: number, datatype: number, points: XY[], close = true): this {
		this.empty(0x08).int16(0x0d, layer).int16(0x0e, datatype);
		const ring = close ? [...points, points[0] as XY] : points;
		return this.xy(ring).empty(0x11);
	}

	rect(layer: number, datatype: number, x0: number, y0: number, x1: number, y1: number): this {
		return this.boundary(layer, datatype, [
			[x0, y0],
			[x1, y0],
			[x1, y1],
			[x0, y1],
		]);
	}

	box(layer: number, boxType: number, x0: number, y0: number, x1: number, y1: number): this {
		return this.empty(0x2d)
			.int16(0x0d, layer)
			.int16(0x2e, boxType)
			.xy([
				[x0, y0],
				[x1, y0],
				[x1, y1],
				[x0, y1],
				[x0, y0],
			])
			.empty(0x11);
	}

	path(
		layer: number,
		datatype: number,
		points: XY[],
		width: number,
		pathType = 0,
		extensions?: { begin: number; end: number },
	): this {
		this.empty(0x09)
			.int16(0x0d, layer)
			.int16(0x0e, datatype)
			.int16(0x21, pathType)
			.int32(0x0f, width);
		if (extensions) this.int32(0x30, extensions.begin).int32(0x31, extensions.end);
		return this.xy(points).empty(0x11);
	}

	text(layer: number, textType: number, x: number, y: number, content: string): this {
		return this.empty(0x0c)
			.int16(0x0d, layer)
			.int16(0x16, textType)
			.xy([[x, y]])
			.string(0x19, content)
			.empty(0x11);
	}

	private strans(options: TransformOptions): void {
		const flags =
			(options.mirror ? 0x8000 : 0) |
			(options.absMag ? 0x0004 : 0) |
			(options.absAngle ? 0x0002 : 0);
		if (flags || options.mag !== undefined || options.angle !== undefined) {
			const data = new Uint8Array(2);
			new DataView(data.buffer).setUint16(0, flags);
			this.record(0x1a, 0x01, data);
			if (options.mag !== undefined) this.real8(0x1b, options.mag);
			if (options.angle !== undefined) this.real8(0x1c, options.angle);
		}
	}

	private properties(name?: string): void {
		if (name !== undefined) this.int16(0x2b, 0).string(0x2c, name);
	}

	sref(cell: string, x: number, y: number, options: TransformOptions = {}): this {
		this.empty(0x0a).string(0x12, cell);
		this.strans(options);
		this.xy([[x, y]]);
		this.properties(options.name);
		return this.empty(0x11);
	}

	aref(
		cell: string,
		cols: number,
		rows: number,
		origin: XY,
		colEnd: XY,
		rowEnd: XY,
		options: TransformOptions = {},
	): this {
		this.empty(0x0b).string(0x12, cell);
		this.strans(options);
		const colrow = new Uint8Array(4);
		const view = new DataView(colrow.buffer);
		view.setUint16(0, cols);
		view.setUint16(2, rows);
		this.record(0x13, 0x02, colrow);
		this.xy([origin, colEnd, rowEnd]);
		this.properties(options.name);
		return this.empty(0x11);
	}

	node(layer: number, points: XY[]): this {
		return this.empty(0x15).int16(0x0d, layer).int16(0x2a, 0).xy(points).empty(0x11);
	}

	bytes(): Uint8Array {
		const total = this.chunks.reduce((sum, chunk) => sum + chunk.length, 0);
		const out = new Uint8Array(total);
		let offset = 0;
		for (const chunk of this.chunks) {
			out.set(chunk, offset);
			offset += chunk.length;
		}
		return out;
	}

	/** A fresh ArrayBuffer (the legacy parser consumes its input buffer view). */
	buffer(): ArrayBuffer {
		return this.bytes().slice().buffer;
	}
}

export interface TransformOptions {
	mirror?: boolean;
	absMag?: boolean;
	absAngle?: boolean;
	mag?: number;
	angle?: number;
	name?: string;
}
