<script lang="ts">
	import { goto } from '$app/navigation';
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import PageFloatingAction from '$lib/components/page-floating-action.svelte';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import SettingsIcon from '@lucide/svelte/icons/settings';
	import MoreMenu from './more-menu.svelte';

	const text = createPageText(appShellText);
	const settingsHref = $derived(appNavigation.link('/settings/'));
	const settingsItem = $derived(appNavigation.mobileMoreItems.find((item) => item.href === settingsHref));
</script>

<svelte:head>
	<title>{text.more}</title>
</svelte:head>

<MoreMenu />


{#if settingsItem}
	<PageFloatingAction label={settingsItem.label} icon={SettingsIcon} onclick={() => void goto(settingsHref)} />
{/if}
