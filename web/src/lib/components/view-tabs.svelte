<script lang="ts" module>
	import type InboxIcon from '@lucide/svelte/icons/inbox';

	export type ViewTabIcon = typeof InboxIcon;

	export type ViewTab = {
		value: string;
		label: string;
		icon?: ViewTabIcon;
		badge?: string;
		badgeDescription?: string;
		count?: string;
		disabled?: boolean;
		startsGroup?: boolean;
		testID?: string;
		prefetch?: () => void;
	};

	export type ViewTabsMenu = {
		label: string;
		icon: ViewTabIcon;
		tabs: ViewTab[];
	};
</script>

<script lang="ts">
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import * as Tabs from '$lib/components/ui/tabs';
	import UnreadBadge from '$lib/components/unread-badge.svelte';
	import { cn } from '$lib/utils';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';

	type Props = {
		tabs: ViewTab[];
		value: string;
		menu?: ViewTabsMenu;
		isFilled?: boolean;
		label?: string;
		select: (value: string) => void;
		class?: string;
	};

	let { tabs, value, menu, isFilled = false, label, select, class: className = '' }: Props = $props();

	const selectedMenuTab = $derived(menu?.tabs.find((tab) => tab.value === value));
	const menuBadge = $derived(menu?.tabs.find((tab) => tab.badge));
	const triggerClass = $derived(isFilled ? 'flex-auto' : '');
</script>

{#snippet tabContent(tab: ViewTab)}
	{#if tab.icon}<tab.icon />{/if}
	<span class="truncate">{tab.label}</span>
	{#if tab.count}<span class="text-xs tabular-nums text-muted-foreground">{tab.count}</span>{/if}
	{#if tab.badge}<UnreadBadge label={tab.badge} srLabel={tab.badgeDescription ?? ''} />{/if}
{/snippet}

<Tabs.List
	aria-label={label}
	class={cn('max-w-full max-[379px]:[&_svg]:hidden', isFilled ? 'flex w-full' : 'w-fit', className)}
>
	{#each tabs as tab (tab.value)}
		{#if tab.startsGroup}<span aria-hidden="true" class="mx-1 h-4 w-px shrink-0 bg-border"></span>{/if}
		<Tabs.Trigger
			value={tab.value}
			disabled={tab.disabled}
			class={triggerClass}
			data-testid={tab.testID}
			onpointerenter={tab.prefetch}
			onfocus={tab.prefetch}
			ontouchstart={tab.prefetch}
		>
			{@render tabContent(tab)}
		</Tabs.Trigger>
	{/each}
	{#if menu}
		<DropdownMenu.Root>
			<DropdownMenu.Trigger
				data-active={selectedMenuTab ? '' : undefined}
				class={cn(
					'inline-flex h-[calc(100%-1px)] items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-transparent px-1.5 text-sm font-medium text-foreground/60 transition-all hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground [&_svg]:size-4 [&_svg]:shrink-0',
					'data-active:bg-background data-active:text-foreground data-active:shadow-sm dark:data-active:border-input dark:data-active:bg-input/30 dark:data-active:text-foreground',
					isFilled && 'flex-auto'
				)}
			>
				{#if selectedMenuTab}
					{#if selectedMenuTab.icon}<selectedMenuTab.icon />{/if}
					<span class="truncate">{selectedMenuTab.label}</span>
				{:else}
					<menu.icon />
					<span class="truncate">{menu.label}</span>
				{/if}
				{#if menuBadge?.badge}<UnreadBadge label={menuBadge.badge} srLabel={menuBadge.badgeDescription ?? ''} />{/if}
				<ChevronDownIcon class="size-3.5! opacity-70" />
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="end" class="min-w-44">
				{#each menu.tabs as tab (tab.value)}
					<DropdownMenu.Item
						disabled={tab.disabled}
						data-testid={tab.testID}
						onpointerenter={tab.prefetch}
						onSelect={() => select(tab.value)}
					>
						{@render tabContent(tab)}
					</DropdownMenu.Item>
				{/each}
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	{/if}
</Tabs.List>
