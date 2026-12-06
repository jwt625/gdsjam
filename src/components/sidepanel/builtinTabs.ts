/**
 * Built-in side panel tabs: Files (10) and Examples (20).
 */

import ExamplesTab from "./examples/ExamplesTab.svelte";
import FilesTab from "./files/FilesTab.svelte";
import { ICONS } from "./icons";
import { registerSidePanelTab } from "./sidePanelRegistry";

let registered = false;

/** Register the built-in tabs once (idempotent). */
export function registerBuiltinSidePanelTabs(): void {
	if (registered) return;
	registered = true;
	registerSidePanelTab({
		id: "files",
		title: "Files",
		icon: ICONS.files,
		order: 10,
		component: FilesTab,
	});
	registerSidePanelTab({
		id: "examples",
		title: "Examples",
		icon: ICONS.examples,
		order: 20,
		component: ExamplesTab,
	});
}
