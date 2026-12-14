<script lang="ts">
	import type { Snippet } from 'svelte';
	import RefreshButton from '$lib/components/refresh-button.svelte';
	import { LanguageSwitcher } from '$lib/components/ui/language-switcher';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { currentLocale, localeOptions, setLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { cn } from '$lib/utils';
	import { dataRoomText } from './text';

	let {
		title,
		logo,
		accessLine = '',
		fillsViewport = true,
		onRefresh,
		children
	}: {
		title?: string;
		logo?: string;
		accessLine?: string;
		fillsViewport?: boolean;
		onRefresh: () => void;
		children: Snippet;
	} = $props();

	const text = createPageText(dataRoomText);
	const shellText = createPageText(appShellText);
</script>

<div class={cn('bg-muted/40 flex flex-1 flex-col', fillsViewport && 'min-h-dvh')}>
	<header class="bg-background sticky top-0 z-10 border-b">
		<div class="mx-auto flex w-full max-w-5xl items-center gap-3 px-4 py-3">
			{#if logo}<img src={logo} alt="" class="size-8 shrink-0 object-contain" />{:else}<Skeleton aria-hidden="true" class="size-8 shrink-0" />{/if}
			<div class="min-w-0 flex-1">
				{#if title}<h1 class="truncate text-base leading-tight font-semibold">{title}</h1>{:else}<div aria-hidden="true" class="flex h-[1lh] items-center text-base leading-tight"><Skeleton class="h-4 w-32" /></div>{/if}
				{#if accessLine}<p class="text-muted-foreground mt-0.5 truncate text-xs">{accessLine}</p>{/if}
			</div>
			<RefreshButton label={text.refresh} variant="ghost" size="icon-sm" refresh={onRefresh} disabled={!title} />
			<LanguageSwitcher
				variant="ghost"
				languages={localeOptions.map((option) => ({ code: option.value, label: option.label }))}
				value={currentLocale.value}
				ariaLabel={shellText.changeLanguage}
				onChange={(code) => (code === 'ko' || code === 'en') && setLocale(code)}
			/>
		</div>
	</header>
	{@render children()}
</div>
