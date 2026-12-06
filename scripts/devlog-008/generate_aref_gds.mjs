#!/usr/bin/env node
/**
 * Write a deterministic synthetic GDSII file holding one large rectangular AREF.
 *
 * Default: 1000 columns x 100 rows (100,000 placements) of a two-polygon leaf cell,
 * 1 nm DBU, 1 um user unit, 2 um column and row pitch. No third-party dependencies.
 *
 * Usage: node scripts/devlog-008/generate_aref_gds.mjs --out <file.gds> [--columns 1000] [--rows 100]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

function argument(name, fallback) {
	const index = process.argv.indexOf(name);
	return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

/** GDSII 8-byte real: sign bit, excess-64 base-16 exponent, 56-bit mantissa. */
function real8(value) {
	const bytes = new Uint8Array(8);
	if (value === 0) return bytes;
	let mantissa = Math.abs(value);
	let exponent = 64;
	while (mantissa >= 1) {
		mantissa /= 16;
		exponent++;
	}
	while (mantissa < 1 / 16) {
		mantissa *= 16;
		exponent--;
	}
	let bits = BigInt(Math.round(mantissa * 2 ** 56));
	bytes[0] = (value < 0 ? 0x80 : 0) | exponent;
	for (let i = 7; i >= 1; i--) {
		bytes[i] = Number(bits & 0xffn);
		bits >>= 8n;
	}
	return bytes;
}

const chunks = [];
function record(type, dataType, payload = new Uint8Array(0)) {
	const header = new Uint8Array(4);
	const view = new DataView(header.buffer);
	view.setUint16(0, 4 + payload.length, false);
	header[2] = type;
	header[3] = dataType;
	chunks.push(header, payload);
}
function int16s(...values) {
	const out = new Uint8Array(values.length * 2);
	const view = new DataView(out.buffer);
	values.forEach((v, i) => {
		view.setInt16(i * 2, v, false);
	});
	return out;
}
function int32s(...values) {
	const out = new Uint8Array(values.length * 4);
	const view = new DataView(out.buffer);
	values.forEach((v, i) => {
		view.setInt32(i * 4, v, false);
	});
	return out;
}
function ascii(text) {
	const padded = text.length % 2 === 0 ? text : `${text}\0`;
	return new TextEncoder().encode(padded);
}
const date = [2026, 12, 5, 0, 0, 0];

const columns = Number(argument("--columns", "1000"));
const rows = Number(argument("--rows", "100"));
const pitch = Number(argument("--pitch-dbu", "2000"));
const out = argument("--out", "");
if (!out || !Number.isInteger(columns) || !Number.isInteger(rows) || columns < 1 || rows < 1) {
	console.error("usage: generate_aref_gds.mjs --out <file.gds> [--columns N] [--rows N]");
	process.exit(2);
}
if (columns > 32767 || rows > 32767) throw new Error("COLROW is a signed 16-bit record");

record(0x00, 0x02, int16s(600)); // HEADER
record(0x01, 0x02, int16s(...date, ...date)); // BGNLIB
record(0x02, 0x06, ascii("SYNTH_AREF")); // LIBNAME
const units = new Uint8Array(16);
units.set(real8(1e-3), 0); // DBU in user units (1 nm / 1 um)
units.set(real8(1e-9), 8); // DBU in meters
record(0x03, 0x05, units); // UNITS

// Leaf cell: a 1 x 1 um square on 1/0 and a 1.6 x 0.2 um bar on 2/0.
record(0x05, 0x02, int16s(...date, ...date)); // BGNSTR
record(0x06, 0x06, ascii("LEAF")); // STRNAME
for (const [layer, box] of [
	[1, [0, 0, 1000, 1000]],
	[2, [-300, 400, 1300, 600]],
]) {
	const [x0, y0, x1, y1] = box;
	record(0x08, 0x00); // BOUNDARY
	record(0x0d, 0x02, int16s(layer)); // LAYER
	record(0x0e, 0x02, int16s(0)); // DATATYPE
	record(0x10, 0x03, int32s(x0, y0, x1, y0, x1, y1, x0, y1, x0, y0)); // XY
	record(0x11, 0x00); // ENDEL
}
record(0x07, 0x00); // ENDSTR

// Top cell: one AREF. XY = origin, origin + columns * column pitch, origin + rows * row pitch.
const topName = `TOP_AREF_${columns}X${rows}`;
record(0x05, 0x02, int16s(...date, ...date));
record(0x06, 0x06, ascii(topName));
record(0x0b, 0x00); // AREF
record(0x12, 0x06, ascii("LEAF")); // SNAME
record(0x13, 0x02, int16s(columns, rows)); // COLROW
record(0x10, 0x03, int32s(0, 0, columns * pitch, 0, 0, rows * pitch));
record(0x11, 0x00);
record(0x07, 0x00);
record(0x04, 0x00); // ENDLIB

const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
const bytes = new Uint8Array(total);
let offset = 0;
for (const chunk of chunks) {
	bytes.set(chunk, offset);
	offset += chunk.length;
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, bytes);
console.log(
	JSON.stringify({ out, bytes: total, topCell: topName, columns, rows, pitchDbu: pitch }),
);
