/**
 * Library metadata cells written by KLayout/kfactory (`$$$CONTEXT_INFO$$$`). Their references
 * do not make a cell non-top, and they are never top cells themselves unless the library has no
 * other unreferenced cell. Shared by the legacy parser and the geometry store.
 */
export function isContextCellName(name: string): boolean {
	return name.includes("CONTEXT_INFO") || name.startsWith("$$$");
}
