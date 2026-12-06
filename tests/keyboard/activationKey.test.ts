import { describe, expect, it } from "vitest";
import { isActivationKeyOnControl } from "../../src/lib/keyboard/activationKey";

function press(code: string, target: Element): KeyboardEvent {
	const event = new KeyboardEvent("keydown", { code, bubbles: true });
	Object.defineProperty(event, "target", { value: target });
	return event;
}

describe("isActivationKeyOnControl", () => {
	it("is true for Enter and Space on buttons and ARIA controls, including their children", () => {
		const button = document.createElement("button");
		const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
		button.appendChild(icon);
		const tab = document.createElement("div");
		tab.setAttribute("role", "tab");
		expect(isActivationKeyOnControl(press("Enter", button))).toBe(true);
		expect(isActivationKeyOnControl(press("Space", button))).toBe(true);
		expect(isActivationKeyOnControl(press("NumpadEnter", icon))).toBe(true);
		expect(isActivationKeyOnControl(press("Space", tab))).toBe(true);
	});

	it("is false for other keys and for non-control targets", () => {
		const button = document.createElement("button");
		expect(isActivationKeyOnControl(press("KeyF", button))).toBe(false);
		expect(isActivationKeyOnControl(press("ArrowUp", button))).toBe(false);
		expect(isActivationKeyOnControl(press("Enter", document.body))).toBe(false);
		expect(isActivationKeyOnControl(press("Space", document.createElement("canvas")))).toBe(false);
	});
});
