<script lang="ts">
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import type { Snippet } from 'svelte';
	import type { SettingsSectionID } from './settings-sections';
	import { companySettingsText } from './text';

	let { section, children }: { section: SettingsSectionID; children: Snippet } = $props();

	const text = createPageText(companySettingsText);
</script>

<main data-page-scroll class="h-full min-h-0 w-full flex-1 overflow-y-auto bg-background text-foreground">
	<div class="mx-auto grid max-w-3xl gap-8 px-4 pt-7 pb-12 max-sm:pt-[calc(var(--app-safe-top)+1.5rem)] sm:px-8">
		<header data-page-header>
			<h1 class="text-2xl font-semibold">{text.sections[section]}</h1>
		</header>
		{@render children()}
	</div>
</main>
