<script lang="ts">
	import UnreadBadge from './unread-badge.svelte';

	let { label }: { label: string } = $props();
</script>

<UnreadBadge dot role="img" aria-label={label} />
