<script lang="ts" module>
	export const mobileBottomSheetClass =
		'max-h-[min(88dvh,calc(var(--app-viewport-height,100dvh)-var(--app-safe-top)-1.5rem))] gap-0 rounded-t-2xl border-t border-border/60 bg-popover p-0';
</script>

<script lang="ts">
	import XIcon from '@lucide/svelte/icons/x';
	import type { Snippet } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Sheet from '$lib/components/ui/sheet';
	import { Spinner } from '$lib/components/ui/spinner';
	import { cn } from '$lib/utils';

	type Props = {
		title: string;
		titleId?: string;
		description?: string;
		descriptionId?: string;
		useSheetTitle?: boolean;
		showHandle?: boolean;
		closeLabel: string;
		onClose: () => void;
		submitLabel?: string;
		submitDisabled?: boolean;
		submitBusy?: boolean;
		submitRef?: HTMLElement | null;
		onSubmit?: () => void;
		leadingFooter?: Snippet;
		bodyClass?: string;
		children: Snippet;
	};

	let {
		title,
		titleId,
		description,
		descriptionId,
		useSheetTitle = false,
		showHandle = false,
		closeLabel,
		onClose,
		submitLabel = '',
		submitDisabled = false,
		submitBusy = false,
		submitRef = $bindable(null),
		onSubmit,
		leadingFooter,
		bodyClass = '',
		children
	}: Props = $props();
</script>

{#if showHandle}
	<div class="flex shrink-0 justify-center pt-2 pb-1 sm:hidden" aria-hidden="true">
		<span class="bg-muted-foreground/25 h-1 w-9 rounded-full"></span>
	</div>
{/if}

<header
	class={cn(
		'flex shrink-0 items-start justify-between gap-3 border-b border-border/60 px-5 pb-3 sm:px-5 sm:py-3.5',
		showHandle ? 'pt-1.5 sm:pt-3.5' : 'pt-3.5'
	)}
>
	<div class="min-w-0 space-y-0.5">
		{#if useSheetTitle}
			<Sheet.Title id={titleId} class="text-[15px] font-semibold tracking-tight sm:text-base">{title}</Sheet.Title>
			{#if description}
				<Sheet.Description id={descriptionId} class="text-xs text-muted-foreground">{description}</Sheet.Description>
			{/if}
		{:else}
			<h2 id={titleId} class="text-[15px] font-semibold tracking-tight sm:text-base">{title}</h2>
			{#if description}
				<p id={descriptionId} class="text-xs text-muted-foreground">{description}</p>
			{/if}
		{/if}
	</div>
	<Button
		type="button"
		variant="ghost"
		size="icon-sm"
		class="-mt-1 -mr-1.5 shrink-0 text-muted-foreground hover:text-foreground"
		aria-label={closeLabel}
		onclick={onClose}
	>
		<XIcon class="size-4" />
	</Button>
</header>

<div class={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4', bodyClass)}>
	{@render children()}
</div>

{#if onSubmit || leadingFooter}
	<footer class="flex shrink-0 items-center gap-2 border-t border-border/60 bg-popover px-5 py-3 pb-[calc(0.875rem+var(--app-viewport-safe-bottom,var(--app-safe-bottom)))] sm:justify-between sm:py-3 sm:pb-3">
		{@render leadingFooter?.()}
		{#if onSubmit}
			<Button
				bind:ref={submitRef}
				type="button"
				class="h-11 min-w-0 flex-1 rounded-xl text-[15px] font-medium sm:ml-auto sm:h-9 sm:w-auto sm:flex-none sm:rounded-lg sm:px-4 sm:text-sm"
				disabled={submitDisabled}
				aria-busy={submitBusy || undefined}
				onclick={onSubmit}
			>
				{#if submitBusy}<Spinner aria-hidden="true" />{/if}
				{submitLabel}
			</Button>
		{/if}
	</footer>
{/if}
