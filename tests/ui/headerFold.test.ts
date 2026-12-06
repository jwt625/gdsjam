import { beforeEach, describe, expect, it } from "vitest";
import {
	HEADER_FOLDED_KEY,
	readHeaderFolded,
	writeHeaderFolded,
} from "../../src/components/ui/headerFold";

describe("header fold state", () => {
	beforeEach(() => {
		localStorage.clear();
	});

	it("defaults to expanded", () => {
		expect(readHeaderFolded()).toBe(false);
	});

	it("round-trips through localStorage under the gdsjam_ key", () => {
		writeHeaderFolded(true);
		expect(localStorage.getItem(HEADER_FOLDED_KEY)).toBe("true");
		expect(HEADER_FOLDED_KEY).toBe("gdsjam_header_folded");
		expect(readHeaderFolded()).toBe(true);
		writeHeaderFolded(false);
		expect(localStorage.getItem(HEADER_FOLDED_KEY)).toBe("false");
		expect(readHeaderFolded()).toBe(false);
	});

	it("treats unknown stored values as expanded", () => {
		localStorage.setItem(HEADER_FOLDED_KEY, "yes");
		expect(readHeaderFolded()).toBe(false);
	});

	it("falls back to expanded when storage throws", () => {
		const broken = {
			getItem: () => {
				throw new Error("denied");
			},
			setItem: () => {
				throw new Error("quota");
			},
		};
		expect(readHeaderFolded(broken)).toBe(false);
		expect(() => writeHeaderFolded(true, broken)).not.toThrow();
		expect(readHeaderFolded(null)).toBe(false);
	});
});
