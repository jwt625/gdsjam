import { Blob as NodeBlob } from "node:buffer";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { isLvsFileName } from "../../src/lib/lvs/activation";
import { searchForLayoutSource } from "../../src/lib/lvs/deepLink";
import {
	isReviewFileName,
	loadReviewFromUrl,
	MAX_REVIEW_BYTES,
	parseReviewBytes,
	reviewParamFromSearch,
	validateReview,
} from "../../src/lib/review/parse";

// jsdom's Blob has no arrayBuffer()
beforeAll(() => vi.stubGlobal("Blob", NodeBlob));
afterAll(() => vi.unstubAllGlobals());

const item = (over: object = {}) => ({
	id: "a",
	title: "Coupler",
	bbox: [0, 0, 10, 5],
	uncertain: "Gap",
	check: "Is the gap right?",
	...over,
});
const list = (over: object = {}) => ({
	schema: "gdsjam-review/1",
	title: "List",
	units: "um",
	items: [item()],
	...over,
});

describe("review list file", () => {
	it("reads required and optional fields", () => {
		const r = validateReview(
			list({
				layout: "chip.gds",
				created: "2027-01-01",
				items: [item({ layers: ["1/10", "1/10", "2/0"], repeats: "twice" }), item({ id: "b" })],
			}),
		);
		expect(r).toMatchObject({ title: "List", layout: "chip.gds", created: "2027-01-01" });
		expect(r.items[0]).toMatchObject({ layers: ["1/10", "2/0"], repeats: "twice" });
		expect(r.items[1]).toMatchObject({ id: "b", layers: [], repeats: null });
	});

	it("names what is wrong", () => {
		const message = (json: unknown) => {
			try {
				validateReview(json);
			} catch (error) {
				return (error as Error).message;
			}
			return "";
		};
		expect(message([])).toContain("JSON object");
		expect(message(list({ schema: "gdsjam-review/2" }))).toContain('"gdsjam-review/1"');
		expect(message(list({ units: "nm" }))).toContain('"um"');
		expect(message(list({ items: [] }))).toContain("non-empty");
		expect(message(list({ items: Array(501).fill(item()) }))).toContain("at most 500");
		expect(message(list({ items: [item(), item()] }))).toContain('item 2: id "a" is used twice');
		expect(message(list({ items: [item({ bbox: [0, 0, 1] })] }))).toContain("item 1: bbox");
		expect(message(list({ items: [item({ bbox: [5, 0, 1, 1] })] }))).toContain("x0 < x1");
		expect(message(list({ items: [item({ bbox: [0, 0, 1e9, 1] })] }))).toContain("bbox");
		expect(message(list({ items: [item({ check: 3 })] }))).toContain("item 1: check");
		expect(message(list({ items: [item({ layers: ["M1"] })] }))).toContain("layers");
		expect(message(list({ items: [item({ uncertain: "x".repeat(4001) })] }))).toContain("4000");
		expect(message(list({ items: Array.from({ length: 9 }, () => ({})) }))).toContain("more");
	});

	it("keeps markup as plain text and removes control and direction characters", () => {
		const r = validateReview(list({ items: [item({ title: "<b>a</b>\u0000\u202e\nb" })] }));
		expect(r.items[0]?.title).toBe("<b>a</b>\nb");
	});

	it("bounds the size and rejects broken JSON", async () => {
		expect(() => parseReviewBytes(new Uint8Array(MAX_REVIEW_BYTES + 1))).toThrow("2 MB");
		expect(() => parseReviewBytes(new TextEncoder().encode("{"))).toThrow("not valid JSON");
		const fetchOf = (response: Response) => (async () => response) as typeof fetch;
		await expect(
			loadReviewFromUrl("/x", undefined, fetchOf(new Response(new Uint8Array(3 * 1024 * 1024)))),
		).rejects.toThrow("2 MB");
		await expect(
			loadReviewFromUrl("/x", undefined, fetchOf(new Response("", { status: 404 }))),
		).rejects.toThrow("HTTP 404");
		const ok = await loadReviewFromUrl(
			"/x",
			undefined,
			fetchOf(new Response(JSON.stringify(list()))),
		);
		expect(ok.items).toHaveLength(1);
	});

	it("file names and the link parameter", () => {
		expect(isReviewFileName("chip.review.json")).toBe(true);
		expect(isReviewFileName("chip.review-result_20270101_120000.json")).toBe(false);
		expect(isLvsFileName("chip.review.json")).toBe(false);
		expect(reviewParamFromSearch("?review=https%3A%2F%2Fa%2Fx.review.json")).toBe(
			"https://a/x.review.json",
		);
		expect(reviewParamFromSearch("?review=/x.review.json")).toBe("/x.review.json");
		expect(reviewParamFromSearch("?review=//a/x")).toBeNull();
		expect(reviewParamFromSearch("?review=javascript:alert(1)")).toBeNull();
	});

	it("leaves the URL with the layout it was made for", () => {
		const search = "?url=https%3A%2F%2Fa%2Fx.gds&review=https%3A%2F%2Fa%2Fx.review.json";
		expect(searchForLayoutSource(search, { kind: "url", url: "https://a/x.gds" })).toBeNull();
		expect(searchForLayoutSource(search, { kind: "local" })).toBe("");
		expect(searchForLayoutSource(search, { kind: "example", id: "e" })).toBe("example=e");
		expect(searchForLayoutSource(search, { kind: "example", id: "e", review: true })).toContain(
			"review=",
		);
	});
});
