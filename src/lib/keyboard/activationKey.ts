/**
 * Enter and Space activate a focused button, link or summary (and ARIA button/tab/treeitem/option
 * roles). The viewer's own Enter (zoom) and Space (pan) shortcuts must not take those key presses.
 */
const ACTIVATABLE =
	"button, a[href], summary, select, [role='button'], [role='tab'], [role='treeitem'], [role='option'], [role='menuitem'], [role='checkbox'], [role='switch']";

export function isActivationKeyOnControl(event: KeyboardEvent): boolean {
	if (event.code !== "Enter" && event.code !== "NumpadEnter" && event.code !== "Space")
		return false;
	const target = event.target;
	return target instanceof Element && target.closest(ACTIVATABLE) !== null;
}
