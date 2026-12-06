/**
 * Side panel public API. See DevLog-008-04 for the tab registration contract.
 */

export type { FileHandler, SidePanelFile } from "./fileHandlers";
export { fileHandlers, findFileHandler, registerFileHandler } from "./fileHandlers";
export { default as SidePanel } from "./SidePanel.svelte";
export type { SidePanelState, SidePanelTab, SidePanelTabProps } from "./sidePanelRegistry";
export {
	activeSidePanelTab,
	registerSidePanelTab,
	sidePanel,
	sidePanelTabs,
	unregisterSidePanelTab,
} from "./sidePanelRegistry";
