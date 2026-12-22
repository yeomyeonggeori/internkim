<script lang="ts">
	import NoticeStrip from '$lib/components/notice-strip.svelte';
	import { pageNotices } from '$lib/components/page-notices.svelte';
	import CalendarPage from './calendar-page.svelte';
</script>

<div class="flex h-svh min-h-0 flex-col">
	{#each pageNotices.shown as notice (notice)}<NoticeStrip {...notice} />{/each}
	<CalendarPage embedded />
</div>
