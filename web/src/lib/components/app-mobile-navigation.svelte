<script lang="ts" module>
	import type { AppRailItem } from '$lib/components/app-rail-types';

	export type AppMobileNavigationItem = AppRailItem;
</script>

<script lang="ts">
	import UnreadBadge from '$lib/components/unread-badge.svelte';
	import { unreadBadgeLabel } from '$lib/messenger/unread-badge';
	import { feelHaptic } from '$lib/native-shell/haptics';
	import MoreHorizontalIcon from '@lucide/svelte/icons/more-horizontal';

	type AppMobileNavigationText = {
		apps: string;
		more: string;
	};

	let {
		isActive,
		moreHref,
		moreItems,
		primaryItems,
		text
	}: {
		isActive: (href: string) => boolean;
		moreHref: string;
		moreItems: AppMobileNavigationItem[];
		primaryItems: AppMobileNavigationItem[];
		text: AppMobileNavigationText;
	} = $props();

	const moreItem: AppMobileNavigationItem = $derived({ href: moreHref, label: text.more, icon: MoreHorizontalIcon });
	const isMoreActive = $derived(isActive(moreHref) || moreItems.some((item) => isActive(item.href)));
</script>

{#snippet mobileNavigationLink(item: AppMobileNavigationItem, isCurrent: boolean)}
	{@const Icon = item.icon}
	<a
		href={item.href}
		aria-label={item.label}
		aria-current={isCurrent ? 'page' : undefined}
		data-active={isCurrent}
		data-sveltekit-preload-data="hover"
		data-sveltekit-replacestate
		onclick={() => feelHaptic('selection')}
		class="flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-md px-1 text-[11px] font-medium leading-none text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[active=true]:text-foreground data-[active=true]:font-semibold"
	>
		<span class="relative">
			<Icon class="size-5 shrink-0" />
			<UnreadBadge label={unreadBadgeLabel({ status: 'exact', value: item.badgeCount ?? 0 })} srLabel={item.badgeCountLabel} class="absolute -top-1.5 left-3" />
		</span>
		<span class="max-w-full truncate">{item.label}</span>
	</a>
{/snippet}

<nav
	data-app-chrome
	class="internkim-app-mobile-navigation grid grid-cols-5 border-t border-sidebar-border bg-background/80 backdrop-blur-md sm:hidden"
	aria-label={text.apps}
>
	{#each primaryItems as item (item.href)}
		{@render mobileNavigationLink(item, isActive(item.href))}
	{/each}
	{@render mobileNavigationLink(moreItem, isMoreActive)}
</nav>
