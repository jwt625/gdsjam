import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../../src/lib/examples/examples";

describe("example layer properties", () => {
	it("the Infinera example loads its layer properties file by default", () => {
		const infinera = EXAMPLES.find((e) => e.id === "infinera-pic");
		expect(infinera?.lypUrl).toBe(
			"https://huggingface.co/datasets/jwt625/gdsii/resolve/main/infinera_pic_layout_20261205.lyp",
		);
	});
	it("every lypUrl is an https .lyp URL", () => {
		for (const e of EXAMPLES) if (e.lypUrl) expect(e.lypUrl, e.id).toMatch(/^https:\/\/.+\.lyp$/);
	});
});
