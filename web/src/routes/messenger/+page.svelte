<script lang="ts">
	import type { Snapshot } from './$types';
	import type { ReturnPlace } from './messenger-return-place';
	import Messenger from './messenger.svelte';

	let messenger = $state<ReturnType<typeof Messenger>>();

	export const snapshot: Snapshot<ReturnPlace | undefined> = {
		capture: () => messenger?.returnPlace(),
		restore: (place) => {
			if (place) messenger?.returnTo(place);
		}
	};
</script>

<Messenger bind:this={messenger} />
