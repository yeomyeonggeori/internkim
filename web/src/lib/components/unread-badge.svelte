<script lang="ts">
	import { Badge } from '$lib/components/ui/badge/index.js';
	import { cn } from '$lib/utils.js';
	import type { Snippet } from 'svelte';

	export type UnreadBadgeTone = 'brand' | 'muted' | 'destructive' | 'outline';

	let {
		label = '',
		srLabel = '',
		dot = false,
		tone = 'brand',
		icon,
		class: className = '',
		...restProps
	}: {
		label?: string;
		srLabel?: string;
		dot?: boolean;
		tone?: UnreadBadgeTone;
		icon?: Snippet;
		class?: string;
		[key: string]: unknown;
	} = $props();

	const hasPlus = $derived(label.endsWith('+'));
	const digits = $derived(hasPlus ? label.slice(0, -1) : label);
	const toneClass = $derived(
		tone === 'muted'
			? 'bg-muted text-muted-foreground border-0'
			: tone === 'destructive'
				? 'bg-destructive-solid text-destructive-foreground border-0'
				: tone === 'outline'
					? 'bg-transparent text-foreground border border-border'
					: 'bg-brand text-brand-foreground border-0'
	);
	const dotToneClass = $derived(
		tone === 'muted'
			? 'bg-muted-foreground'
			: tone === 'destructive'
				? 'bg-destructive'
				: 'bg-brand'
	);
</script>

{#if label}
	<Badge
		data-slot="unread-badge"
		data-variant={dot ? 'dot' : 'count'}
		class={cn(
			'unread-badge-pill h-[18px] min-w-[18px] shrink-0 rounded-[6px] px-1.5 text-[11px] leading-none font-semibold tabular-nums transition-none',
			toneClass,
			className
		)}
		{...restProps}
	>
		{#if srLabel}<span class="sr-only">{srLabel}</span>{/if}
		<span class={cn('unread-badge-label', icon && 'gap-1')}>
			{@render icon?.()}
			{digits}{#if hasPlus}<span class="unread-badge-plus">+</span>{/if}
		</span>
	</Badge>
{:else if dot}
	<span
		data-slot="unread-badge"
		data-variant="dot"
		class={cn('flex size-2 shrink-0 rounded-full', dotToneClass, className)}
		{...restProps}
	>
		{#if srLabel}
			<span class="sr-only">{srLabel}</span>
		{/if}
	</span>
{/if}

<style>
	:global([data-slot='unread-badge'].unread-badge-pill) {
		clip-path: inset(0px 0px 0px 0px round 6px);
		transition: clip-path 200ms var(--ease-in-out);
		will-change: clip-path;
	}

	:global([data-slot='unread-badge'].unread-badge-pill[data-variant='dot']) {
		clip-path: inset(5px 0px 5px calc(100% - 8px) round 4px);
	}

	.unread-badge-label {
		display: inline-flex;
		align-items: center;
		text-box: trim-both cap alphabetic;
		opacity: 1;
		transform: scale(1);
		transform-origin: right center;
		transition:
			opacity 140ms var(--ease-out-strong) 60ms,
			transform 140ms var(--ease-out-strong) 60ms;
	}

	.unread-badge-plus {
		margin-left: -0.08em;
		margin-right: -0.09em;
	}

	:global([data-slot='unread-badge'].unread-badge-pill[data-variant='dot']) .unread-badge-label {
		opacity: 0;
		transform: scale(0.9);
		transition:
			opacity 90ms var(--ease-out-strong) 0ms,
			transform 90ms var(--ease-out-strong) 0ms;
	}

	@media (prefers-reduced-motion: reduce) {
		:global([data-slot='unread-badge'].unread-badge-pill) {
			transition: none;
			will-change: auto;
		}

		.unread-badge-label,
		:global([data-slot='unread-badge'].unread-badge-pill[data-variant='dot']) .unread-badge-label {
			transform: none;
			transition: opacity 120ms ease;
		}
	}
</style>
