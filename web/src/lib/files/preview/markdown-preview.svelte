<script lang="ts">
	import SvelteMarkdown from '@humanspeak/svelte-markdown';

	let { source }: { source: string } = $props();
</script>

<article class="prose prose-sm dark:prose-invert mx-auto max-w-3xl break-words">
	<SvelteMarkdown {source} />
</article>
