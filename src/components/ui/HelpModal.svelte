<script lang="ts">
/**
 * HelpModal - help and first-visit welcome
 *
 * Features:
 * - Shows on first page load only (tracked via localStorage in App)
 * - H toggles it; any key or a click on the backdrop closes it
 * - Keyboard shortcuts grid plus collapsible feature sections
 * - No animations (instant display)
 */

interface Props {
	visible: boolean;
	onClose: () => void;
}

const { visible, onClose }: Props = $props();

const SHORTCUTS: ReadonlyArray<readonly [string, string]> = [
	["Ctrl/Cmd+O", "Open file"],
	["F", "Fit to view (hold for fullscreen)"],
	["G", "Toggle grid"],
	["O", "Cycle fill: solid, pattern, outline"],
	["P", "Toggle performance and file info panel"],
	["L", "Toggle layer panel"],
	["M", "Toggle minimap (hold for measurement mode)"],
	["C", "Comment mode (double-tap for panel, hold to show or hide comments)"],
	["Hold E", "Toggle the Python code editor"],
	["Ctrl/Cmd+K", "Clear all measurements"],
	["H", "Toggle this help"],
	["Arrow Keys", "Pan view"],
	["Enter", "Zoom in"],
	["Shift+Enter", "Zoom out"],
	["Esc", "Exit fullscreen, cancel comment or measurement mode, clear the selection"],
];

// Collapsible section state, keyed by section id
let expanded = $state<Record<string, boolean>>({});

function toggleSection(id: string) {
	expanded[id] = !expanded[id];
}

/**
 * Handle backdrop click (close modal)
 */
function handleBackdropClick(event: MouseEvent) {
	if (event.target === event.currentTarget) {
		onClose();
	}
}

/**
 * Handle keyboard events - any key closes the modal
 */
function handleKeyDown(event: KeyboardEvent) {
	event.preventDefault();
	onClose();
}

/**
 * Attach/detach global keyboard listener when modal visibility changes
 */
$effect(() => {
	if (visible) {
		window.addEventListener("keydown", handleKeyDown);
		return () => {
			window.removeEventListener("keydown", handleKeyDown);
		};
	}
});
</script>

{#snippet sectionHeader(id: string, title: string)}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<h3 class="collapsible-header" onclick={() => toggleSection(id)} data-testid="help-section-{id}">
		<svg class="chevron-icon" class:rotated={!expanded[id]} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
			<polyline points="6 9 12 15 18 9"></polyline>
		</svg>
		{title}
	</h3>
{/snippet}

{#if visible}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div class="modal-backdrop" onclick={handleBackdropClick}>
		<div class="modal-content" data-testid="help-modal">
			<div class="modal-header">
				<h2>Welcome to GDSJam!</h2>
				<button type="button" class="close-btn" onclick={onClose} aria-label="Close">×</button>
			</div>

			<div class="modal-body">
				<section>
					<h3>Quick Start</h3>
					<ul>
						<li>Drag and drop a .gds or .dxf file, click to browse, or open one from the Examples tab in the side panel</li>
						<li>Your file stays local - nothing is uploaded (unless you create a session)</li>
						<li>Mouse wheel to zoom, middle-click or Space+Drag to pan</li>
						<li>Click a shape to select its instance; the Hierarchy tab shows where it sits</li>
						<li>The chevron button at the right end of the header folds it to a slim bar; the same button on the bar expands it again</li>
						<li>Drag the menu button (bottom right) to move it; Reset Position in its menu puts it back</li>
					</ul>
				</section>

				<section>
					<h3>Keyboard Shortcuts</h3>
					<div class="shortcuts-grid">
						{#each SHORTCUTS as [key, action] (key)}
							<div class="shortcut-item">
								<kbd>{key}</kbd>
								<span>{action}</span>
							</div>
						{/each}
					</div>
				</section>

				<section class="collapsible-section">
					{@render sectionHeader("side-panel", "Side Panel")}
					{#if expanded["side-panel"]}
						<ul>
							<li>The icon rail on the left holds the tabs: Files, Examples, Hierarchy (once a layout is open) and LVS</li>
							<li>Click the active tab's icon to collapse the panel; click another icon to switch tabs</li>
							<li>Drag the panel's right edge to resize it; double-click the edge to reset the width</li>
							<li><strong>Files:</strong> open a local folder and browse its .gds, .gds.gz, .dxf, .lvs.json and .lyp files; Recent lists the files opened during this visit</li>
							<li><strong>Examples:</strong> example layouts in folders, with search; hover a row for a preview and details (GZ: compressed, SCH: schematic available)</li>
						</ul>
					{/if}
				</section>

				<section class="collapsible-section">
					{@render sectionHeader("selection", "Selection and Hierarchy")}
					{#if expanded["selection"]}
						<ul>
							<li>Click a shape to select an instance; hovering highlights what a click would select</li>
							<li><strong>Pick level</strong> (Hierarchy tab): Auto selects the deepest named instance, a number selects that hierarchy level (0 is the top), Polygon selects the polygon under the cursor</li>
							<li><kbd>Alt</kbd>+click or <kbd>Ctrl</kbd>+click goes up one level</li>
							<li><kbd>Shift</kbd>+click adds or removes an instance from the selection</li>
							<li>Click again on the same spot to cycle through overlapping instances</li>
							<li>Click empty space or press <kbd>Esc</kbd> to clear the selection</li>
							<li><strong>Hierarchy tab:</strong> instance tree with search by instance or cell name; arrays expand in index ranges; double-click a row or use the fly button to zoom to it</li>
							<li>Spotlight dims everything outside the selection; the breadcrumb selects a parent level; the info section shows the path (copyable), cell, bounding box, size and placement</li>
						</ul>
					{/if}
				</section>

				<section class="collapsible-section">
					{@render sectionHeader("layers", "Layers and Fill Styles")}
					{#if expanded["layers"]}
						<ul>
							<li>Press <kbd>L</kbd> for the layer panel: check boxes show or hide layers, Show All / Hide All, search by name or layer number (1/0 or 1:0)</li>
							<li>Fill style: Solid, Pattern or Outline in the layer panel, or press <kbd>O</kbd> to cycle; click a layer's swatch to choose its fill pattern</li>
							<li><strong>Layer properties (KLayout .lyp):</strong> "Load layer properties..." in the layer panel, open one from the Files tab, drop it on the viewer, or use <code>?lyp=</code>; applies display names, colors, fill patterns, groups and hidden layers</li>
							<li>Examples that come with a layer properties file load it automatically</li>
							<li>Reset returns to automatic colors and patterns, no names, all layers shown and solid fill</li>
							<li>The layer panel and minimap start docked at the right edge on wide windows; their dock buttons float or dock them</li>
							<li>Drag the docked column's left edge to resize it (arrow keys too; double-click resets); it folds to a rail when there is no room</li>
							<li>Drag the floating minimap to the bottom-right corner to dock it; it sits there or at the bottom of the layer column</li>
							<li>The docked minimap's minimize button puts it on the right rail as an icon; click the icon to show it again</li>
							<li>In a session, the host can broadcast layer visibility ("Broadcast layers") and viewers can follow it ("Follow host")</li>
						</ul>
					{/if}
				</section>

				<section class="collapsible-section">
					{@render sectionHeader("lvs", "LVS View (Schematic and Layout)")}
					{#if expanded["lvs"]}
						<ul>
							<li>Examples with a schematic (SCH) load it with the layout; the LVS tab in the rail is the LVS view (one click)</li>
							<li>Apply a .lvs.json manifest with the upload icon in the LVS toolbar, the Files tab, by dropping it on the viewer, or with <code>?lvs=</code></li>
							<li>Hover the match count (for example 486/489) for the correspondence counts and the info icon for the source and credits</li>
							<li>The view opens beside the layout: Hierarchy or Report (correspondence of schematic components and layout instances) on the left, the schematic and an info card in the middle</li>
							<li>In the LVS view, drag the divider between the Hierarchy/Report column and the schematic to resize it.</li>
							<li>Drag the splitter between the LVS view and the layout to change their widths (double-click resets)</li>
							<li>Hover to highlight, click to pin; clicking an instance in the layout selects its component</li>
							<li>Nested schematics: click a block to select its subsystem, double-click it (or <kbd>Enter</kbd>) to open it; the view path above the schematic goes back up. A selection elsewhere opens the view that holds it</li>
							<li><strong>Mode:</strong> Component, Category, Subsystem (<kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> while the view has focus)</li>
							<li><strong>Show:</strong> Outlines (<kbd>O</kbd>), Spotlight, Fly; Fit (<kbd>F</kbd>); <kbd>Esc</kbd> clears the pinned selection</li>
							<li>Another rail tab or collapsing the panel closes the view; the layout keeps its view</li>
						</ul>
					{/if}
				</section>

				<section class="collapsible-section">
					{@render sectionHeader("review", "Review Lists")}
					{#if expanded["review"]}
						<ul>
							<li>Open a .review.json list from the Files tab, drop it on the viewer, or use <code>?review=</code>; the Review tab appears in the rail</li>
							<li>Click an item to zoom to its region, or press <kbd>[</kbd> and <kbd>]</kbd> for the previous and next item</li>
							<li>Give a verdict (OK, Wrong, Unsure; click again to clear) and add comments; press <kbd>C</kbd> and click on the layout to comment on an exact spot of the selected item</li>
							<li>Answers are kept in this browser; Export JSON downloads them, also text not added yet</li>
						</ul>
					{/if}
				</section>

				<section class="collapsible-section">
					{@render sectionHeader("measurement", "Measurement Mode")}
					{#if expanded["measurement"]}
						<ul>
							<li><strong>Desktop:</strong> Hold M (500ms) to enter/exit measurement mode; <kbd>Esc</kbd> also exits</li>
							<li>Click first point, then click second point to measure distance</li>
							<li>Hold <kbd>Shift</kbd> after the first click to snap to horizontal, vertical, or ±45°</li>
							<li>Press <kbd>Ctrl/Cmd+K</kbd> to clear all measurements</li>
							<li>Maximum 50 measurements (oldest auto-deleted when limit reached)</li>
							<li><strong>Mobile:</strong> Use FAB menu to toggle, touch-and-drag to measure, two-finger touch to exit</li>
						</ul>
					{/if}
				</section>

				<section class="collapsible-section">
					{@render sectionHeader("comments", "Comments")}
					{#if expanded["comments"]}
						<ul>
							<li><strong>Single tap C:</strong> Enter comment mode, click/tap to place comment</li>
							<li><strong>Double tap C:</strong> Toggle comment panel (view all comments)</li>
							<li><strong>Hold C (500ms):</strong> Toggle visibility of all comments</li>
							<li>Comments are synced in collaboration sessions</li>
							<li>Host can control viewer comment permissions</li>
							<li><strong>Mobile:</strong> Use FAB menu to add comments</li>
						</ul>
					{/if}
				</section>

				<section class="collapsible-section">
					{@render sectionHeader("mobile", "Mobile/Touch")}
					{#if expanded["mobile"]}
						<ul>
							<li>One finger to pan</li>
							<li>Two fingers to zoom (pinch)</li>
							<li>Tap a shape to select it</li>
							<li>Use the floating action button (FAB) for controls</li>
						</ul>
					{/if}
				</section>

				<section class="collapsible-section">
					{@render sectionHeader("collaboration", "Collaboration")}
					{#if expanded["collaboration"]}
						<ul>
							<li>Click "Create Session" to start a collaborative session</li>
							<li>Share the link or QR code with others</li>
							<li>Host controls file loading, viewers can follow along</li>
							<li>Host: "Broadcast viewport" in the participant list; viewers: "Follow host"</li>
							<li>Selections, the LVS view, and layer names, colors and patterns stay local to each person</li>
							<li>With the header folded, the bar shows your role and the user count; expand it to copy the link, show the QR code or leave</li>
						</ul>
					{/if}
				</section>

				<section class="collapsible-section">
					{@render sectionHeader("url", "URL Parameters")}
					{#if expanded["url"]}
						<ul>
							<li><code>?url=&lt;link&gt;</code> opens a layout from a URL</li>
							<li><code>?room=&lt;id&gt;</code> joins a session (the shared session link)</li>
							<li><code>?example=&lt;id&gt;</code> opens a built-in example; with the LVS view open the address bar links to its selection</li>
							<li><code>?lyp=&lt;link&gt;</code> applies a layer properties file to the first layout</li>
							<li><code>?lvs=&lt;link&gt;</code> applies an LVS manifest to the first layout</li>
							<li><code>?review=&lt;link&gt;</code> loads a review list for the first layout</li>
							<li><code>?embed=true</code> viewer only, for iframes (add <code>&amp;sidepanel=1</code> to keep the side panel)</li>
						</ul>
					{/if}
				</section>
			</div>

			<div class="modal-footer">
				<button type="button" class="primary-btn" onclick={onClose}>Got it!</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.modal-backdrop {
		position: fixed;
		top: 0;
		left: 0;
		width: 100vw;
		height: 100vh;
		background-color: rgba(0, 0, 0, 0.7);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 10000;
		padding: 1rem;
	}

	.modal-content {
		background-color: #2a2a2a;
		border-radius: 0;
		max-width: 700px;
		max-height: 90vh;
		width: 100%;
		display: flex;
		flex-direction: column;
		box-shadow: 0 4px 20px rgba(0, 0, 0, 0.5);
		overflow: hidden;
	}

	.modal-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 1.5rem;
		border-bottom: 1px solid #3a3a3a;
	}

	.modal-header h2 {
		margin: 0;
		font-size: 1.5rem;
		color: #ffffff;
	}

	.close-btn {
		background: none;
		border: none;
		color: #999;
		font-size: 2rem;
		cursor: pointer;
		padding: 0;
		width: 2rem;
		height: 2rem;
		display: flex;
		align-items: center;
		justify-content: center;
		line-height: 1;
		transition: color 0.2s;
	}

	.close-btn:hover {
		color: #fff;
	}

	.modal-body {
		padding: 1.5rem;
		overflow-y: auto;
		flex: 1;
	}

	.modal-body section {
		margin-bottom: 1.5rem;
	}

	.modal-body section:last-child {
		margin-bottom: 0;
	}

	.modal-body h3 {
		margin: 0 0 0.75rem 0;
		font-size: 1.1rem;
		color: #e0e0e0;
		font-weight: 600;
	}

	.collapsible-section {
		margin-bottom: 1rem;
	}

	.collapsible-header {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		cursor: pointer;
		user-select: none;
		padding: 0.5rem;
		margin: 0 -0.5rem 0.5rem -0.5rem;
		border-radius: 0;
		transition: background-color 0.2s;
	}

	.collapsible-header:hover {
		background-color: #3a3a3a;
	}

	.chevron-icon {
		width: 1rem;
		height: 1rem;
		transition: transform 0.2s;
		flex-shrink: 0;
	}

	.chevron-icon.rotated {
		transform: rotate(-90deg);
	}

	.modal-body ul {
		margin: 0;
		padding-left: 1.5rem;
		color: #ccc;
	}

	.modal-body li {
		margin-bottom: 0.5rem;
	}

	.modal-body li kbd,
	.modal-body li code {
		background-color: #1a1a1a;
		border: 1px solid #4a4a4a;
		border-radius: 0;
		padding: 0 0.25rem;
		font-family: monospace;
		font-size: 0.85em;
		color: #e0e0e0;
	}

	.shortcuts-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
		gap: 0.75rem;
	}

	.shortcut-item {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.5rem;
		background-color: #1a1a1a;
		border-radius: 0;
	}

	.shortcut-item kbd {
		background-color: #3a3a3a;
		border: 1px solid #4a4a4a;
		border-radius: 0;
		padding: 0.25rem 0.5rem;
		font-family: monospace;
		font-size: 0.85rem;
		color: #e0e0e0;
		white-space: nowrap;
		min-width: fit-content;
	}

	.shortcut-item span {
		color: #ccc;
		font-size: 0.9rem;
	}

	.modal-footer {
		padding: 1rem 1.5rem;
		border-top: 1px solid #3a3a3a;
		display: flex;
		justify-content: flex-end;
	}

	.primary-btn {
		background-color: #4a4a4a;
		color: #e0e0e0;
		border: 1px solid #666;
		padding: 0.75rem 2rem;
		border-radius: 0;
		font-size: 1rem;
		font-weight: 600;
		cursor: pointer;
		transition: background-color 0.2s;
	}

	.primary-btn:hover {
		background-color: #5a5a5a;
		border-color: #777;
	}

	/* Mobile responsive */
	@media (max-width: 768px) {
		.modal-content {
			max-width: 100%;
			max-height: 95vh;
			margin: 0.5rem;
		}

		.shortcuts-grid {
			grid-template-columns: 1fr;
		}

		.modal-header h2 {
			font-size: 1.25rem;
		}

		.modal-body {
			padding: 1rem;
		}

		.modal-header {
			padding: 1rem;
		}
	}
</style>

