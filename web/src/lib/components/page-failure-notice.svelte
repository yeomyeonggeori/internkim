<script lang="ts">
	import { page } from '$app/state';
	import NoticeStrip from '$lib/components/notice-strip.svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import { usesAppShell } from '$lib/app-shell';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';

	const text = createPageText(appShellText);
	const notice = $derived({ icon: TriangleAlertIcon, title: text.pageFailed, action: { run: () => location.reload() } });
</script>

{#if usesAppShell(page.url.pathname)}
	<PageNotice {...notice} />
{:else}
	<div class="w-full"><NoticeStrip {...notice} /></div>
{/if}
