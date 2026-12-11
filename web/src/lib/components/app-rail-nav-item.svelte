<script lang="ts">
	import { untrack } from 'svelte';
	import SidebarUnreadMark from '$lib/components/sidebar-unread-mark.svelte';
	import * as Sidebar from '$lib/components/ui/sidebar/index.js';
	import { appRailMode } from '$lib/components/app-rail-mode.svelte';
	import type { AppRailItem } from '$lib/components/app-rail-types';
	import { unreadBadgeLabel } from '$lib/messenger/unread-badge';

	let {
		item,
		isActive = false,
		isExternal = false
	}: {
		item: AppRailItem;
		isActive?: boolean;
		isExternal?: boolean;
	} = $props();

	const Icon = $derived(item.icon);
	const badgeLabel = $derived(unreadBadgeLabel({ status: 'exact', value: item.badgeCount ?? 0 }));
	const isCollapsed = $derived(!appRailMode.isOpen);
	const badgeArrivals = $derived(item.badgeArrivals ?? 0);
	let settledArrivals = $state(untrack(() => item.badgeArrivals ?? 0));
	const hasArrived = $derived(badgeArrivals > settledArrivals);

	function settleArrival() {
		settledArrivals = badgeArrivals;
	}
</script>

<Sidebar.MenuItem>
	<Sidebar.MenuButton isActive={!isExternal && isActive} tooltipContent={appRailMode.mode === 'collapsed' ? item.label : undefined}>
		{#snippet child({ props })}
			{#if isExternal}
				<a href={item.href} aria-label={item.label} target="_blank" rel="noopener noreferrer" {...props}>
					<Icon />
					<span>{item.label}</span>
				</a>
			{:else}
				<a
					href={item.href}
					aria-label={item.label}
					data-sveltekit-preload-data="hover"
					{...props}
					class={[props.class, hasArrived && 'has-arrived']}
				>
					{#key badgeArrivals}
						<Icon />
					{/key}
					<span>{item.label}</span>
				</a>
			{/if}
		{/snippet}
	</Sidebar.MenuButton>
	<SidebarUnreadMark
		label={badgeLabel}
		srLabel={item.badgeCountLabel}
		{isCollapsed}
		arrivals={badgeArrivals}
		{hasArrived}
		{settleArrival}
		testID="app-rail-nav"
	/>
</Sidebar.MenuItem>

<style>
	@media (prefers-reduced-motion: no-preference) {
		:global([data-collapsible='icon']) a.has-arrived > :global(svg) {
			animation: sidebar-unread-hop 420ms var(--ease-out-strong);
		}
	}
</style>
