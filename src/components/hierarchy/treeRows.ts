/**
 * Visible rows of the lazy hierarchy tree (DevLog-008-06): depth-first over
 * expanded nodes only.
 */

import type { HierarchyModel, TreeNode } from "../../lib/picking/hierarchyModel";

/** Hard cap on materialized rows (a guard; paging keeps real trees far below it). */
export const MAX_ROWS = 200_000;

export function flattenTree(model: HierarchyModel, expanded: ReadonlySet<string>): TreeNode[] {
	const rows: TreeNode[] = [];
	const stack: TreeNode[] = [...model.roots()].reverse();
	while (stack.length > 0 && rows.length < MAX_ROWS) {
		const node = stack.pop() as TreeNode;
		rows.push(node);
		if (node.expandable && expanded.has(node.key)) {
			const children = model.children(node);
			for (let i = children.length - 1; i >= 0; i--) stack.push(children[i] as TreeNode);
		}
	}
	return rows;
}

/** Row key of a selection entry (polygon entries map to their occurrence row). */
export function rowKeyOf(entry: { rootCellName: string; path: string }): string {
	return `${entry.rootCellName}|${entry.path}`;
}
