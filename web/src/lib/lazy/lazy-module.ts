import type { Component } from 'svelte';

export type LazyModule<T> = {
	load: () => Promise<T>;
	preload: () => void;
	current: () => T | undefined;
	isLoaded: () => boolean;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type LazyComponent<Props extends Record<string, any> = Record<string, never>> = LazyModule<Component<Props>>;

export function createLazyModule<T>(loadModule: () => Promise<T>): LazyModule<T> {
	let resolved: T | undefined;
	let hasResolved = false;
	let pending: Promise<T> | null = null;

	function load(): Promise<T> {
		if (hasResolved) return Promise.resolve(resolved as T);
		if (!pending) {
			pending = loadModule().then(
				(value) => {
					resolved = value;
					hasResolved = true;
					pending = null;
					return value;
				},
				(failure) => {
					pending = null;
					throw failure;
				}
			);
		}
		return pending;
	}

	function preload(): void {
		if (hasResolved || pending) return;
		void load().catch(() => {});
	}

	return {
		load,
		preload,
		current: () => resolved,
		isLoaded: () => hasResolved
	};
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createLazyComponent<Props extends Record<string, any>>(
	loadComponent: () => Promise<{ default: Component<Props> }>
): LazyComponent<Props> {
	return createLazyModule(() => loadComponent().then((module) => module.default));
}
