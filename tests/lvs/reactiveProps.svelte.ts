/** Reactive props for component tests: assigning a field updates the mounted component. */
export function reactiveProps<T extends Record<string, unknown>>(init: T): T {
	const props = $state(init);
	return props;
}
