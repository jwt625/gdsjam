/**
 * LvsView with embed state (DevLog-008-23): the initial state pins the selection and sets the
 * mode without URL sync; `applyState` changes them without reporting a user selection; user
 * selections are reported through `onSelectionChange`.
 */
import { flushSync, mount, unmount } from "svelte";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import LvsView from "../../src/components/lvs/LvsView.svelte";
import { miniIndex } from "./helpers";

beforeAll(() => {
	// jsdom lacks ResizeObserver (schematic pane)
	if (!("ResizeObserver" in globalThis))
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe(): void {}
				unobserve(): void {}
				disconnect(): void {}
			},
		);
});

let view: ReturnType<typeof mount> | null = null;
let target: HTMLDivElement | null = null;
afterEach(() => {
	if (view) unmount(view);
	view = null;
	target?.remove();
	target = null;
});

function mountView(props: Record<string, unknown>) {
	target = document.createElement("div");
	document.body.appendChild(target);
	const { index } = miniIndex();
	const before = location.search;
	view = mount(LvsView, { target, props: { index, docked: true, ...props } });
	flushSync();
	const root = target.querySelector<HTMLElement>("[data-testid='lvs-view']");
	if (!root) throw new Error("LVS view did not render");
	return { root, before, api: view as unknown as { applyState(s: unknown): void } };
}

describe("LvsView initial and applied state", () => {
	it("starts from the initial state and writes no URL", async () => {
		history.replaceState(null, "", "/?embed=true");
		const { root, before } = mountView({
			initialState: { mode: "category", sel: { type: "comp", key: "mzm" } },
		});
		expect(root.dataset.pin).toBe("comp:mzm");
		expect(root.dataset.mode).toBe("category");
		await new Promise((r) => setTimeout(r, 300));
		expect(location.search).toBe(before);
	});

	it("drops an initial selection the manifest does not have", () => {
		const { root } = mountView({ initialState: { sel: { type: "comp", key: "no_such" } } });
		expect(root.dataset.pin).toBe("");
	});

	it("applyState changes mode and selection without reporting a user selection", () => {
		const onSelectionChange = vi.fn();
		const { root, api } = mountView({ onSelectionChange });
		api.applyState({ mode: "subsystem", sel: { type: "hier", key: "tx_mod" } });
		flushSync();
		expect(root.dataset.mode).toBe("subsystem");
		expect(root.dataset.pin).toBe("hier:tx_mod");
		// unknown selection: kept as is
		api.applyState({ sel: { type: "comp", key: "no_such" } });
		flushSync();
		expect(root.dataset.pin).toBe("hier:tx_mod");
		api.applyState({ sel: null });
		flushSync();
		expect(root.dataset.pin).toBe("");
		expect(onSelectionChange).not.toHaveBeenCalled();
	});
});
