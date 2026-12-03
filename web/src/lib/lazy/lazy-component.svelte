<!-- eslint-disable @typescript-eslint/no-explicit-any -->
<script lang="ts" generics="Props extends Record<string, any> = Record<string, never>">
	import type { Component, Snippet } from 'svelte';
	import type { LazyComponent } from './lazy-module';

	let {
		loader,
		props,
		fallback,
		failed,
		onLoad,
		onError
	}: {
		loader: LazyComponent<Props>;
		props: Props;
		fallback?: Snippet;
		failed?: Snippet<[unknown, () => void]>;
		onLoad?: () => void;
		onError?: (error: unknown) => void;
	} = $props();

	let Loaded = $state.raw<Component<Props> | undefined>(undefined);
	let failure = $state<unknown>(null);
	let attempt = $state(0);

	function retry(): void {
		failure = null;
		attempt += 1;
	}

	$effect(() => {
		const activeLoader = loader;
		void attempt;
		const cached = activeLoader.current();
		if (cached) {
			Loaded = cached;
			failure = null;
			onLoad?.();
			return;
		}
		Loaded = undefined;
		failure = null;
		let cancelled = false;
		activeLoader.load().then(
			(component) => {
				if (cancelled) return;
				Loaded = component;
				failure = null;
				onLoad?.();
			},
			(error) => {
				if (cancelled) return;
				failure = error;
				onError?.(error);
			}
		);
		return () => {
			cancelled = true;
		};
	});
</script>

{#if Loaded}
	<Loaded {...props} />
{:else if failure !== null}
	{#if failed}
		{@render failed(failure, retry)}
	{/if}
{:else if fallback}
	{@render fallback()}
{/if}
