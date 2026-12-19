<script lang="ts" module>
	export const foldContext = Symbol('fold');
</script>

<script lang="ts">
	import { setContext, type Snippet } from 'svelte';
	import type { HTMLDetailsAttributes } from 'svelte/elements';

	let { children, attributes }: { children?: Snippet; attributes?: HTMLDetailsAttributes } = $props();

	setContext(foldContext, true);
</script>

<details {...attributes} class="mt-2">{@render children?.()}</details>
