<script lang="ts">
	import UnreadBadge from '$lib/components/unread-badge.svelte';

	let {
		label,
		srLabel = '',
		isCollapsed,
		arrivals = 0,
		hasArrived = false,
		settleArrival,
		testID
	}: {
		label: string;
		srLabel?: string;
		isCollapsed: boolean;
		arrivals?: number;
		hasArrived?: boolean;
		settleArrival?: () => void;
		testID?: string;
	} = $props();
</script>

{#if label}
	<span class="pointer-events-none absolute top-1/2 right-2 flex -translate-y-1/2">
		<span class="mark-position flex" data-collapsed={isCollapsed ? 'true' : 'false'}>
			{#key arrivals}
				<span class={['mark flex', hasArrived && 'has-arrived']} onanimationend={settleArrival}>
					<UnreadBadge data-testid={testID && `${testID}-${isCollapsed ? 'dot' : 'badge'}`} dot={isCollapsed} {label} {srLabel} />
				</span>
			{/key}
		</span>
	</span>
{/if}

<style>
	.mark-position {
		transform: translate3d(0, 0, 0);
		transition: transform 200ms var(--ease-in-out);
		will-change: transform;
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

		:global([data-collapsible='icon']) .mark.has-arrived {
			animation: sidebar-unread-hop 420ms var(--ease-out-strong);
		}
	}

	@keyframes pop {
		40% {
			transform: scale(1.35);
		}
	}

	@keyframes -global-sidebar-unread-hop {
		35% {
			transform: translateY(-5px);
		}
		70% {
			transform: translateY(1px);
		}
	}
</style>
