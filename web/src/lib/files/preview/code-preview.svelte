<script lang="ts">
	import * as Code from '$lib/components/ui/code';
	import type { SupportedLanguage } from '$lib/components/ui/code/shiki';

	let { code, lang }: { code: string; lang: SupportedLanguage } = $props();
</script>

<Code.Root {code} {lang} class="text-xs" />
