/**
 * App wiring for the LVS view (DevLog-008-05, Wave 2): the session singleton, the renderer handle,
 * the "LVS" side-panel tab, the Files-tab handler for `.lvs.json` and drag-drop onto the viewer.
 */

import { get, writable } from "svelte/store";
import { EXAMPLES } from "../../lib/examples/examples";
import { exampleLoadingId } from "../../lib/examples/openInViewer";
import { isLvsFileName, lvsParamFromSearch } from "../../lib/lvs/activation";
import type { ViewportRendererLike } from "../../lib/lvs/rendererProbe";
import { LvsSession } from "../../lib/lvs/session";
import { gdsStore } from "../../stores/gdsStore";
import { registerFileHandler, registerSidePanelTab, sidePanel } from "../sidepanel";
import LvsPanelTab from "./LvsPanelTab.svelte";

export const LVS_TAB_ID = "lvs";
/** Circuit-like stroke icon (24x24, square caps). */
const LVS_ICON = "M3 6h6v4H3zM15 14h6v4h-6zM9 8h3v8h3M3 18h6M6 10v8";

/** The live viewer renderer (set by App when the viewer is ready; null otherwise). */
export const lvsRenderer = writable<ViewportRendererLike | null>(null);

let session: LvsSession | null = null;

/** The app-wide LVS session (created on first use). */
export function lvsSession(): LvsSession {
	if (!session) {
		session = new LvsSession({
			layout: gdsStore,
			exampleLoadingId,
			examples: EXAMPLES,
			// setError also ends the loading state; while another layout is loading, the stale
			// session is about to be reset, so only log.
			reportError: (message) => {
				if (get(gdsStore).isLoading) console.warn(`[lvs] ${message}`);
				else gdsStore.setError(message);
			},
			initialLvsUrl: typeof location !== "undefined" ? lvsParamFromSearch(location.search) : null,
		});
	}
	return session;
}

/** Apply a manifest file to the current layout and show the LVS tab. */
export async function applyLvsFile(file: Blob, name: string): Promise<boolean> {
	const ok = await lvsSession().loadFromFile(file, name);
	if (ok) sidePanel.open(LVS_TAB_ID);
	return ok;
}

function lvsFileFrom(dt: DataTransfer | null): File | null {
	if (!dt) return null;
	for (const f of Array.from(dt.files)) if (isLvsFileName(f.name)) return f;
	return null;
}

function overViewer(target: EventTarget | null): boolean {
	const el = target instanceof Element ? target : null;
	return !!el?.closest(".viewer-wrapper, [data-testid='lvs-dock']");
}

let installed = 0;
let teardown: (() => void) | null = null;

/** Register the tab, the file handler and drag-drop. Reference-counted; returns an uninstall function. */
export function installLvsIntegration(): () => void {
	installed++;
	if (installed === 1) {
		lvsSession();
		const offTab = registerSidePanelTab({
			id: LVS_TAB_ID,
			title: "LVS",
			icon: LVS_ICON,
			order: 40,
			component: LvsPanelTab,
		});
		const offHandler = registerFileHandler({
			id: "lvs-manifest",
			label: "Apply LVS manifest to the open layout",
			test: isLvsFileName,
			open: async (file) => {
				await applyLvsFile(new Blob([await file.read()]), file.name);
			},
		});
		const onDragOver = (ev: DragEvent) => {
			if (!get(gdsStore).document || !overViewer(ev.target)) return;
			if (!ev.dataTransfer?.types.includes("Files")) return;
			// allow the drop; the drop handler decides whether it is a manifest
			ev.preventDefault();
		};
		const onDrop = (ev: DragEvent) => {
			if (!get(gdsStore).document || !overViewer(ev.target)) return;
			const f = lvsFileFrom(ev.dataTransfer);
			if (!f) return;
			ev.preventDefault();
			ev.stopPropagation();
			void applyLvsFile(f, f.name);
		};
		window.addEventListener("dragover", onDragOver, true);
		window.addEventListener("drop", onDrop, true);
		teardown = () => {
			offTab();
			offHandler();
			window.removeEventListener("dragover", onDragOver, true);
			window.removeEventListener("drop", onDrop, true);
		};
	}
	return () => {
		installed = Math.max(0, installed - 1);
		if (installed === 0) {
			teardown?.();
			teardown = null;
		}
	};
}
