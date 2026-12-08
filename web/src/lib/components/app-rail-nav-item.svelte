<script lang="ts">
	import { untrack } from 'svelte';
	import UnreadBadge from '$lib/components/unread-badge.svelte';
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
	const isDot = $derived(isCollapsed || !badgeLabel);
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
	{#if badgeLabel || item.badgeDotLabel}
		<span
			class="mark-anchor pointer-events-none absolute top-1/2 right-2 flex -translate-y-1/2"
		>
			<span
				class="mark-position flex"
				data-collapsed={isCollapsed ? 'true' : 'false'}
				data-dot-only={!badgeLabel ? 'true' : undefined}
			>
				{#key badgeArrivals}
					<span
						class={['mark flex', hasArrived && 'has-arrived']}
						onanimationend={settleArrival}
					>
						{#if badgeLabel}
							<UnreadBadge
								data-testid={isDot ? 'app-rail-nav-dot' : 'app-rail-nav-badge'}
								dot={isCollapsed}
								label={badgeLabel}
								srLabel={item.badgeCountLabel}
							/>
						{:else}
							<UnreadBadge
								data-testid="app-rail-nav-dot"
								dot
								srLabel={item.badgeDotLabel ?? ''}
							/>
						{/if}
					</span>
				{/key}
			</span>
		</span>
	{/if}
</Sidebar.MenuItem>

<style>
	.mark-position {
		transform: translate3d(0, 0, 0);
		transition: transform 200ms var(--ease-in-out);
		will-change: transform;
	}

	.mark-position[data-dot-only='true'] {
		transform: translate3d(-4px, 0, 0);
	}

	.mark-position[data-collapsed='true'] {
		transform: translate3d(4px, -8px, 0);
	}

	@media (prefers-reduced-motion: reduce) {
		.mark-position {
			transition: none;
			will-change: auto;
		}
	}

	@media (prefers-reduced-motion: no-preference) {
		.mark.has-arrived {
			animation: pop 320ms var(--ease-out-strong);
		}

		:global([data-collapsible='icon']) .mark.has-arrived,
		:global([data-collapsible='icon']) a.has-arrived > :global(svg) {
			animation: hop 420ms var(--ease-out-strong);
		}
	}

	@keyframes pop {
		40% {
			transform: scale(1.35);
		}
	}

	@keyframes hop {
		35% {
			transform: translateY(-5px);
		}
		70% {
			transform: translateY(1px);
		}
	}
</style>
