<script lang="ts">
	import { appNavigation } from '$lib/components/app-navigation.svelte';
	import { pageActions } from '$lib/components/app-page-actions.svelte';
	import UnreadBadge from '$lib/components/unread-badge.svelte';
	import { Button } from '$lib/components/ui/button';
	import { LanguageSwitcher } from '$lib/components/ui/language-switcher';
	import { LightSwitch } from '$lib/components/ui/light-switch';
	import { appShellText } from '$lib/i18n/app-shell-text';
	import { currentLocale, localeOptions, setLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { unreadBadgeLabel } from '$lib/messenger/unread-badge';
	import RefreshCwIcon from '@lucide/svelte/icons/refresh-cw';
	import SettingsIcon from '@lucide/svelte/icons/settings';
	import PageFloatingAction from '$lib/components/page-floating-action.svelte';
	import { goto } from '$app/navigation';
	import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
	import { revalidateOnReturn } from '$lib/revalidate-on-return';
	import { onMount } from 'svelte';
	import OwnAttendanceCard from '../attendance/team/own-attendance-card.svelte';

	const text = createPageText(appShellText);
	const attendanceHref = $derived(appNavigation.link('/attendance/'));
	const settingsHref = $derived(appNavigation.link('/settings/'));
	const gridItems = $derived(appNavigation.mobileMoreItems.filter((item) => item.href !== settingsHref));
	const settingsItem = $derived(appNavigation.mobileMoreItems.find((item) => item.href === settingsHref));

	onMount(() => {
		void myAttendanceToday.load();
		return revalidateOnReturn(window, document, () => void myAttendanceToday.refresh());
	});
	const languages = localeOptions.map((option) => ({ code: option.value, label: option.label }));

	function selectLocale(code: string) {
		if (code === 'ko' || code === 'en') setLocale(code);
	}
</script>

<svelte:head>
	<title>{text.more}</title>
</svelte:head>

<main class="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-4">
	<OwnAttendanceCard openRecord={() => void goto(attendanceHref)} isCompact />
	<nav aria-label={text.more} class="grid grid-cols-2 gap-3">
		{#each gridItems as item (item.href)}
			{@const Icon = item.icon}
			<a
				href={item.href}
				data-sveltekit-preload-data="hover"
				class="flex min-h-28 flex-col justify-between rounded-3xl border bg-muted/50 p-4 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
			>
				<span class="flex items-start justify-between gap-2">
					<span class="text-base font-semibold">{item.label}</span>
					<UnreadBadge label={unreadBadgeLabel({ status: 'exact', value: item.badgeCount ?? 0 })} srLabel={item.badgeCountLabel} />
				</span>
				<Icon class="size-6 text-muted-foreground" />
			</a>
		{/each}
	</nav>
	<div class="flex items-center justify-center gap-2">
		<Button variant="ghost" size="icon" aria-label={text.refresh} onclick={() => void pageActions.refresh()}>
			<RefreshCwIcon class={pageActions.isRefreshing ? 'animate-spin' : ''} />
		</Button>
		<LanguageSwitcher variant="ghost" {languages} value={currentLocale.value} ariaLabel={text.changeLanguage} onChange={selectLocale} />
		<LightSwitch variant="ghost" labels={text.themeLabels} />
	</div>
</main>

{#if settingsItem}
	<PageFloatingAction label={settingsItem.label} icon={SettingsIcon} onclick={() => void goto(settingsHref)} />
{/if}
