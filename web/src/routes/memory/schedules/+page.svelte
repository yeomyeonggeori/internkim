<script lang="ts">
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import PageBackButton from '$lib/components/page-back-button.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import MemoryScheduleList from '../memory-schedule-list.svelte';
	import { memoryText } from '../text';

	const text = createPageText(memoryText);
</script>

<svelte:head><title>{text.scheduleTab} · {text.pageTitle}</title></svelte:head>

<main class="mx-auto flex w-full min-w-0 max-w-6xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8">
	<header data-page-header class="flex flex-col items-start gap-3">
		<PageBackButton label={text.factListTab} href={appNavigation.link('/memory/')} />
		<h1 class="text-xl font-semibold tracking-tight">{text.scheduleTab}</h1>
	</header>
	<section aria-label={text.scheduleTab}><MemoryScheduleList {text} /></section>
</main>
