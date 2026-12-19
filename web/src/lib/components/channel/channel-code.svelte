<script lang="ts">
	import { getContext } from 'svelte';
	import Code from '$lib/components/ui/code/code.svelte';
	import type { SupportedLanguage } from '$lib/components/ui/code/shiki';
	import { foldContext } from './channel-fold.svelte';

	let { text = '', lang = '' }: { text?: string; lang?: string } = $props();

	const isInsideFold = getContext(foldContext) === true;
	const known: SupportedLanguage[] = [
		'bash', 'c', 'css', 'diff', 'go', 'html', 'javascript', 'json',
		'markdown', 'python', 'rust', 'sql', 'svelte', 'typescript', 'yaml'
	];
	const aliases: Record<string, SupportedLanguage> = { js: 'javascript', ts: 'typescript', sh: 'bash', shell: 'bash', py: 'python', yml: 'yaml', md: 'markdown' };
	const asked = $derived(lang.trim().toLowerCase());
	const spoken = $derived(
		known.includes(asked as SupportedLanguage) ? (asked as SupportedLanguage) : (aliases[asked] ?? 'typescript')
	);
</script>

{#if isInsideFold}
	<pre
		class="not-prose mx-0 mt-1.5 mb-0 max-h-60 w-0 min-w-full overflow-y-auto rounded-md bg-current/6 px-2.5 py-2 font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere opacity-80">{text}</pre>
{:else}
	<Code code={text} lang={spoken} hideLines class="my-2 text-xs" />
{/if}
