<script lang="ts">
import {
	canOpenFiles,
	isLayoutFileName,
	openLayoutBuffer,
} from "../../../lib/examples/openInViewer";
import { gdsStore } from "../../../stores/gdsStore";
import { fileHandlers, findFileHandler } from "../fileHandlers";
import { ICONS } from "../icons";
import type { SidePanelTabProps } from "../sidePanelRegistry";
import {
	detectDirectorySource,
	pickDirectoryOnDesktop,
	pickDirectoryWithFileSystemAccess,
} from "./directorySources";
import {
	buildTreeFromRelativeFiles,
	type FileTreeDirectory,
	type FileTreeFile,
	type FileTreeNode,
	formatBytes,
	type RelativeFile,
} from "./fileTree";
import { addRecentFile, recentFiles } from "./recentFiles";

let { active: _active }: SidePanelTabProps = $props();

const source = detectDirectorySource();
let directoryInput = $state<HTMLInputElement>();
let root = $state<FileTreeDirectory | null>(null);
let expanded = $state(new Set<string>());
let childrenByPath = $state(new Map<string, FileTreeNode[]>());
let loadingPaths = $state(new Set<string>());
let openingPath = $state<string | null>(null);
let errorMessage = $state<string | null>(null);

interface Row {
	node: FileTreeNode;
	depth: number;
}

function childrenOf(directory: FileTreeDirectory): FileTreeNode[] | undefined {
	return directory.children ?? childrenByPath.get(directory.path);
}

const rows = $derived.by(() => {
	const result: Row[] = [];
	if (!root) return result;
	const visit = (directory: FileTreeDirectory, depth: number) => {
		for (const child of childrenOf(directory) ?? []) {
			result.push({ node: child, depth });
			if (child.kind === "dir" && expanded.has(child.path)) visit(child, depth + 1);
		}
	};
	visit(root, 0);
	return result;
});

async function ensureChildren(directory: FileTreeDirectory): Promise<void> {
	if (directory.children || childrenByPath.has(directory.path) || !directory.loadChildren) return;
	loadingPaths = new Set(loadingPaths).add(directory.path);
	try {
		const children = await directory.loadChildren();
		childrenByPath = new Map(childrenByPath).set(directory.path, children);
	} catch (error) {
		errorMessage = `Could not list ${directory.name}: ${error instanceof Error ? error.message : String(error)}`;
	} finally {
		const next = new Set(loadingPaths);
		next.delete(directory.path);
		loadingPaths = next;
	}
}

async function setRoot(directory: FileTreeDirectory | null) {
	if (!directory) return;
	errorMessage = null;
	root = directory;
	expanded = new Set();
	childrenByPath = new Map();
	await ensureChildren(directory);
}

async function handleOpenFolder() {
	errorMessage = null;
	try {
		if (source === "file-system-access") {
			await setRoot(await pickDirectoryWithFileSystemAccess());
		} else if (source === "desktop") {
			await setRoot(await pickDirectoryOnDesktop());
		} else {
			directoryInput?.click();
		}
	} catch (error) {
		errorMessage = `Could not open folder: ${error instanceof Error ? error.message : String(error)}`;
	}
}

function handleDirectoryInput(event: Event) {
	const input = event.target as HTMLInputElement;
	const files = input.files ? (Array.from(input.files) as RelativeFile[]) : [];
	void setRoot(buildTreeFromRelativeFiles(files));
	input.value = "";
}

function closeFolder() {
	root = null;
	expanded = new Set();
	childrenByPath = new Map();
	errorMessage = null;
}

async function toggleDirectory(directory: FileTreeDirectory) {
	const next = new Set(expanded);
	if (next.has(directory.path)) {
		next.delete(directory.path);
	} else {
		next.add(directory.path);
		await ensureChildren(directory);
	}
	expanded = next;
}

function handlerLabel(file: FileTreeFile): string | null {
	if (isLayoutFileName(file.name)) return "Open in viewer";
	return findFileHandler($fileHandlers, file.name)?.label ?? null;
}

async function openFile(file: FileTreeFile, folder: string) {
	if (openingPath || !$canOpenFiles) return;
	const handler = isLayoutFileName(file.name) ? null : findFileHandler($fileHandlers, file.name);
	if (!isLayoutFileName(file.name) && !handler) return;
	openingPath = `${folder}::${file.path}`;
	try {
		if (handler) {
			await handler.open({ name: file.name, path: file.path, read: file.read });
			addRecentFile(folder, file);
		} else {
			const buffer = await file.read();
			if (await openLayoutBuffer(buffer, file.name)) addRecentFile(folder, file);
		}
	} catch (error) {
		gdsStore.setError(
			`Failed to open ${file.name}: ${error instanceof Error ? error.message : String(error)}`,
		);
	} finally {
		openingPath = null;
	}
}

function fileIcon(file: FileTreeFile): string {
	if (file.fileKind === "lvs") return ICONS.schematic;
	if (file.fileKind === "review") return ICONS.review;
	if (file.fileKind === "dxf") return ICONS.dxf;
	return ICONS.layout;
}

function fileTitle(file: FileTreeFile): string {
	if (!$canOpenFiles) return "Only the session host can open files";
	const label = handlerLabel(file);
	if (!label) return `${file.path}\nNo viewer for this file type yet`;
	return `${file.path}\n${label}`;
}
</script>

<div class="files-tab" data-testid="side-panel-files">
	<div class="toolbar">
		<button
			type="button"
			class="tool-button"
			onclick={handleOpenFolder}
			title="Open a local folder and list its .gds, .gds.gz, .dxf, .lvs.json, .review.json and .lyp files"
			data-testid="side-panel-open-folder"
		>
			<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
				<path d={ICONS.folder} stroke-linecap="square" />
			</svg>
			Open folder
		</button>
		{#if root}
			<span class="root-name" title={root.path}>{root.name}</span>
			<button type="button" class="icon-button" title="Close folder" aria-label="Close folder" onclick={closeFolder}>
				<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
					<path d={ICONS.close} stroke-linecap="square" />
				</svg>
			</button>
		{/if}
		<input
			type="file"
			webkitdirectory
			multiple
			bind:this={directoryInput}
			onchange={handleDirectoryInput}
			style="display: none;"
			data-testid="side-panel-directory-input"
		/>
	</div>

	{#if errorMessage}
		<p class="error" role="alert">{errorMessage}</p>
	{/if}

	<div class="tree" role="tree" aria-label="Folder contents">
		{#if root}
			{#if loadingPaths.has(root.path)}
				<p class="hint">Reading folder...</p>
			{/if}
			{#each rows as row (row.node.path)}
				{#if row.node.kind === "dir"}
					{@const directory = row.node}
					{@const isOpen = expanded.has(directory.path)}
					<button
						type="button"
						class="row dir"
						role="treeitem"
						aria-expanded={isOpen}
						aria-selected="false"
						style="padding-left: {6 + row.depth * 12}px"
						title={directory.path}
						onclick={() => toggleDirectory(directory)}
					>
						<svg class="chevron" class:open={isOpen} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
							<path d={ICONS.chevronRight} stroke-linecap="square" />
						</svg>
						<span class="name">{directory.name}</span>
						{#if loadingPaths.has(directory.path)}<span class="meta">...</span>{/if}
					</button>
				{:else}
					{@const file = row.node}
					{@const folderName = root.name}
					<button
						type="button"
						class="row file"
						class:loading={openingPath === `${folderName}::${file.path}`}
						role="treeitem"
						aria-selected="false"
						style="padding-left: {6 + row.depth * 12 + 14}px"
						disabled={!$canOpenFiles || handlerLabel(file) === null || openingPath !== null}
						title={fileTitle(file)}
						data-testid="side-panel-file"
						data-path={file.path}
						onclick={() => openFile(file, folderName)}
					>
						<svg class="type-icon {file.fileKind}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
							<path d={fileIcon(file)} stroke-linecap="square" />
						</svg>
						<span class="name">{file.name}</span>
						{#if file.fileKind === "gds-gz"}
							<span class="badge" title="Gzip compressed">GZ</span>
						{/if}
						<span class="meta">{formatBytes(file.size)}</span>
					</button>
				{/if}
			{:else}
				{#if !loadingPaths.has(root.path)}
					<p class="hint">No .gds, .gds.gz, .dxf or .lvs.json files here.</p>
				{/if}
			{/each}
		{:else}
			<p class="hint">Open a folder to browse its layout files. Files are read locally; nothing is uploaded.</p>
		{/if}
	</div>

	{#if $recentFiles.length > 0}
		<div class="recent" data-testid="side-panel-recent">
			<div class="section-title" title="Files opened in this tab during this visit">Recent</div>
			{#each $recentFiles as entry (`${entry.folder}::${entry.file.path}`)}
				<button
					type="button"
					class="row file"
					style="padding-left: 6px"
					disabled={!$canOpenFiles || openingPath !== null}
					title="{entry.folder}/{entry.file.path}"
					onclick={() => openFile(entry.file, entry.folder)}
				>
					<svg class="type-icon {entry.file.fileKind}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
						<path d={fileIcon(entry.file)} stroke-linecap="square" />
					</svg>
					<span class="name">{entry.file.name}</span>
					<span class="meta">{entry.folder}</span>
				</button>
			{/each}
		</div>
	{/if}
</div>

<style>
	.files-tab {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}

	.toolbar {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: 6px;
		border-bottom: 1px solid #2a2a2a;
	}

	.tool-button {
		display: flex;
		align-items: center;
		gap: 6px;
		height: 24px;
		padding: 0 8px;
		background: #2a2a2a;
		border: 1px solid #444;
		color: #ccc;
		font-size: 11px;
		cursor: pointer;
		flex-shrink: 0;
	}

	.tool-button:hover {
		background: #333;
		border-color: #4a9eff;
		color: #fff;
	}

	.tool-button svg,
	.icon-button svg {
		width: 12px;
		height: 12px;
	}

	.root-name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: #ddd;
	}

	.icon-button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 20px;
		color: #888;
		cursor: pointer;
	}

	.icon-button:hover {
		color: #fff;
		background: rgba(255, 255, 255, 0.08);
	}

	.tree {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 2px 0 8px;
	}

	.row {
		display: flex;
		align-items: center;
		gap: 6px;
		width: 100%;
		height: 24px;
		padding-right: 8px;
		text-align: left;
		cursor: pointer;
		color: #bbb;
		white-space: nowrap;
	}

	.row:hover:not(:disabled) {
		background: rgba(255, 255, 255, 0.06);
		color: #fff;
	}

	.row:focus-visible {
		outline: 1px solid #4a9eff;
		outline-offset: -1px;
	}

	.row:disabled {
		cursor: not-allowed;
		opacity: 0.5;
	}

	.row.loading {
		opacity: 1;
		color: #4a9eff;
		background: rgba(74, 158, 255, 0.1);
	}

	.dir {
		color: #999;
	}

	.chevron {
		width: 10px;
		height: 10px;
		flex-shrink: 0;
		transition: transform 0.1s;
	}

	.chevron.open {
		transform: rotate(90deg);
	}

	.type-icon {
		width: 13px;
		height: 13px;
		flex-shrink: 0;
		color: #4ade80;
	}

	.type-icon.dxf {
		color: #60a5fa;
	}

	.type-icon.lvs {
		color: #fbbf24;
	}

	.name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.meta {
		color: #666;
		font-size: 11px;
		flex-shrink: 0;
		max-width: 40%;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.badge {
		flex-shrink: 0;
		padding: 0 3px;
		font-size: 9px;
		line-height: 13px;
		letter-spacing: 0.04em;
		color: #999;
		border: 1px solid #444;
	}

	.hint {
		padding: 8px 10px;
		color: #666;
		line-height: 1.5;
	}

	.error {
		margin: 6px;
		padding: 4px 6px;
		color: #fca5a5;
		border: 1px solid #7f1d1d;
		background: rgba(127, 29, 29, 0.25);
	}

	.recent {
		flex-shrink: 0;
		max-height: 35%;
		overflow-y: auto;
		border-top: 1px solid #333;
		padding-bottom: 4px;
	}

	.section-title {
		padding: 6px 8px 2px;
		color: #777;
		font-size: 10px;
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}
</style>
