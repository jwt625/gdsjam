/**
 * App wiring for review lists (DevLog-010-00): the session singleton, the "Review" side-panel tab
 * (registered while a list is loaded), the Files-tab handler and drag-drop for `*.review.json`,
 * and `?review=`.
 */

import { get } from "svelte/store";
import { hasLvsViewParams } from "../../lib/lvs/deepLink";
import { isReviewFileName, reviewParamFromSearch } from "../../lib/review/parse";
import { ReviewSession } from "../../lib/review/session";
import { gdsStore } from "../../stores/gdsStore";
import { registerFileHandler } from "../sidepanel/fileHandlers";
import { ICONS } from "../sidepanel/icons";
import { registerSidePanelTab, sidePanel } from "../sidepanel/sidePanelRegistry";
import ReviewTab from "./ReviewTab.svelte";

export const REVIEW_TAB_ID = "review";

let session: ReviewSession | null = null;

/** The app-wide review session (created on first use). */
export function reviewSession(): ReviewSession {
	if (!session) {
		const search = typeof location !== "undefined" ? location.search : "";
		// a link to an LVS selection shows that view; the review tab stays one click away
		const openTab = !hasLvsViewParams(search);
		session = new ReviewSession({
			layout: gdsStore,
			reportError: (message) => {
				// setError also ends the loading state; while another layout is loading, only log
				if (get(gdsStore).isLoading) console.warn(`[review] ${message}`);
				else gdsStore.setError(message);
			},
			initialUrl: reviewParamFromSearch(search),
			onLinkedList: () => {
				if (openTab) showTab();
			},
		});
	}
	return session;
}

function showTab(): void {
	// embed mode without the side panel has nowhere to show the tab
	if (document.querySelector("[data-testid='side-panel']")) sidePanel.open(REVIEW_TAB_ID);
}

async function applyReviewFile(file: Blob, name: string): Promise<void> {
	if (await reviewSession().loadFromFile(file, name)) showTab();
}

function overViewer(target: EventTarget | null): boolean {
	return target instanceof Element && !!target.closest(".viewer-wrapper");
}

/** Returns an uninstall function. */
export function installReviewIntegration(): () => void {
	let offTab: (() => void) | null = null;
	const offSession = reviewSession().subscribe((s) => {
		if (s.list && !offTab)
			offTab = registerSidePanelTab({
				id: REVIEW_TAB_ID,
				title: "Review",
				icon: ICONS.review,
				order: 50,
				component: ReviewTab,
			});
		else if (!s.list && offTab) {
			offTab();
			offTab = null;
		}
	});
	const offHandler = registerFileHandler({
		id: "review-list",
		label: "Review this list on the open layout",
		test: isReviewFileName,
		open: async (file) => applyReviewFile(new Blob([await file.read()]), file.name),
	});
	const onDragOver = (event: DragEvent) => {
		if (!get(gdsStore).document || !overViewer(event.target)) return;
		if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
	};
	const onDrop = (event: DragEvent) => {
		if (!get(gdsStore).document || !overViewer(event.target)) return;
		const file = Array.from(event.dataTransfer?.files ?? []).find((f) => isReviewFileName(f.name));
		if (!file) return;
		event.preventDefault();
		event.stopPropagation();
		void applyReviewFile(file, file.name);
	};
	window.addEventListener("dragover", onDragOver, true);
	window.addEventListener("drop", onDrop, true);
	return () => {
		offSession();
		offTab?.();
		offHandler();
		window.removeEventListener("dragover", onDragOver, true);
		window.removeEventListener("drop", onDrop, true);
	};
}
