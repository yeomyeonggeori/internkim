<script lang="ts" module>
	import type { AppRailItem } from '$lib/components/app-rail-types';

	export type AppMobileNavigationItem = AppRailItem;
</script>

<script lang="ts">
	import UnreadBadge from '$lib/components/unread-badge.svelte';
	import { unreadBadgeLabel } from '$lib/messenger/unread-badge';
	import { feelHaptic } from '$lib/native-shell/haptics';
	import LayoutGridIcon from '@lucide/svelte/icons/layout-grid';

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

	const moreItem: AppMobileNavigationItem = $derived({ href: moreHref, label: text.more, icon: LayoutGridIcon });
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
		class="group/tab flex min-h-11 min-w-0 flex-col items-center justify-center text-[11px] font-medium leading-none text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground data-[active=true]:font-semibold data-[active=true]:text-foreground"
	>
		<span data-tab-face class="-my-1 flex max-w-full min-w-15 shrink-0 flex-col items-center rounded-xl px-1 pt-0.5 pb-1.5 transition-[background-color,transform] duration-150 ease-(--ease-out-strong) group-hover/tab:bg-foreground/5 group-focus-visible/tab:ring-2 group-focus-visible/tab:ring-ring group-active/tab:scale-95 motion-reduce:transition-[background-color] motion-reduce:group-active/tab:scale-100">
			<span class="grid h-6 place-items-center">
				<span class="relative">
					<Icon class="size-5 shrink-0" strokeWidth={isCurrent ? 2.5 : 2} />
					<UnreadBadge label={unreadBadgeLabel({ status: 'exact', value: item.badgeCount ?? 0 })} srLabel={item.badgeCountLabel} class="absolute -top-1.5 left-3" />
				</span>
			</span>
			<span class="max-w-full truncate">{item.label}</span>
		</span>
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
