<script lang="ts">
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import { Button } from '$lib/components/ui/button';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';

	let { title }: { title: string } = $props();

	const text = createPageText(appShellText);
</script>

<div class="flex shrink-0 items-center gap-2 px-3 pt-2 sm:hidden">
	<Button href={appNavigation.morePath} variant="ghost" size="icon" aria-label={text.backToMore}>
		<ArrowLeftIcon />
	</Button>
	<h1 class="truncate text-base font-semibold">{title}</h1>
</div>
