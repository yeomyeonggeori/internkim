<script lang="ts">
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import ArrowLeftIcon from '@lucide/svelte/icons/arrow-left';

	const text = createPageText(appShellText);
</script>

<div class="flex shrink-0 px-3 pt-2 sm:hidden">
	<a
		href={appNavigation.morePath}
		aria-label={text.backToMore}
		class="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex size-9 items-center justify-center rounded-full outline-none focus-visible:ring-2 active:scale-95 transition-[color,scale] duration-100 ease-(--ease-out-strong)"
	>
		<ArrowLeftIcon class="size-5" />
	</a>
</div>
