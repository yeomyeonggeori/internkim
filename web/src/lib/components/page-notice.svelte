<script lang="ts">
	import { pageNotices, type Notice } from '$lib/components/page-notices.svelte';

	let { icon, title, detail = '', action }: Notice = $props();

	$effect(() => pageNotices.show({ icon, title, detail, action }));
</script>
