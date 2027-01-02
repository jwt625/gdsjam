import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript worker
import { exampleForLink, metaFor } from "../../edge/link-previews/worker.js";
import { EXAMPLES } from "../../src/lib/examples/examples";
import { LEGACY_LVS_EXAMPLE_ID, linkPreviewIndex } from "../../src/lib/examples/linkPreviews";

const index = linkPreviewIndex(EXAMPLES, LEGACY_LVS_EXAMPLE_ID);
const ID = "geravand2025a-si-oband-mrm-iq-tx";
const file = EXAMPLES.find((e) => e.id === ID)?.url ?? "";

describe("link previews", () => {
	it("has a card image for every example and a default one", () => {
		const missing = ["default", ...EXAMPLES.map((e) => e.id)].filter(
			(id) => !existsSync(`public/og/${id}.jpg`),
		);
		expect(missing).toEqual([]);
	});

	it("finds the example a link opens", () => {
		expect(exampleForLink(`?example=${ID}`, index)).toBe(ID);
		expect(exampleForLink(`?example=${ID}&lvssel=x`, index)).toBe(ID);
		expect(exampleForLink(`?url=${encodeURIComponent(file)}&lvs=x`, index)).toBe(ID);
		expect(exampleForLink(`?url=${file}`, index)).toBe(ID);
		expect(exampleForLink("?lvssel=i:x", index)).toBe(LEGACY_LVS_EXAMPLE_ID);
	});

	it("keeps the default for sessions, other files and unknown ids", () => {
		for (const q of [
			"",
			`?room=abc&example=${ID}`,
			`?url=https://example.org/a.gds&example=${ID}`,
			"?example=nope",
			"?example=constructor",
			"?url=toString",
		])
			expect(exampleForLink(q, index)).toBeNull();
	});

	it("covers every preview tag of the page that differs per example", () => {
		const page = `https://gdsjam.com/?example=${ID}`;
		const meta = metaFor(index.examples[ID], page);
		expect(meta["og:image"]).toBe(`https://gdsjam.com/og/${ID}.jpg`);
		const html = readFileSync("index.html", "utf-8");
		for (const key of Object.keys(meta))
			expect(html).toMatch(new RegExp(`(property|name)="${key}"`));
	});
});
