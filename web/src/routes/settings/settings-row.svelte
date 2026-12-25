<script lang="ts">
	import * as Item from '$lib/components/ui/item';
	import { Label } from '$lib/components/ui/label';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import type { Component, Snippet } from 'svelte';

	let {
		title,
		labelFor,
		description,
		details,
		icon: Icon,
		lead,
		tags,
		control,
		below,
		isField = false,
		isListItem = false,
		isPending = false
	}: {
		title: string;
		labelFor?: string;
		description?: string;
		details?: Snippet;
		icon?: Component;
		lead?: Snippet;
		tags?: Snippet;
		control?: Snippet;
		below?: Snippet;
		isField?: boolean;
		isListItem?: boolean;
		isPending?: boolean;
	} = $props();

	const mediaPlace =
		'-mr-3 group-has-data-[slot=item-description]/item:translate-y-0 group-has-data-[slot=item-description]/item:self-center';
</script>

<Item.Root role={isListItem ? 'listitem' : undefined} class="min-h-15 gap-x-6 gap-y-2.5 rounded-none border-x-0 border-t-0 border-border px-4 py-3 break-keep last:border-b-0">
	{#if Icon}
		<Item.Media aria-hidden="true" class={[mediaPlace, 'size-9 rounded-lg bg-muted text-muted-foreground']}><Icon class="size-4.5" /></Item.Media>
	{:else if lead}
		<Item.Media class={mediaPlace}>{@render lead()}</Item.Media>
	{/if}
	<Item.Content class={['min-w-0 gap-0.5', isField ? 'flex-[999_1_220px]' : 'flex-[999_1_150px]']}>
		{#if isPending}
			<p role="status" aria-busy="true" aria-label={title} class="sr-only"></p>
			<div aria-hidden="true" class="flex h-5 items-center"><Skeleton class="h-3.5 w-28" /></div>
			<div aria-hidden="true" class="flex h-4.5 items-center"><Skeleton class="h-3 w-48 max-w-full" /></div>
		{:else}
			<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
				<Item.Title class="line-clamp-none leading-5 wrap-anywhere">
					{#if labelFor}<Label for={labelFor} class="leading-5">{title}</Label>{:else}{title}{/if}
				</Item.Title>
				{@render tags?.()}
			</div>
			{#if description}<Item.Description class="line-clamp-none text-[13px] leading-4.5 text-pretty wrap-anywhere">{description}</Item.Description>{/if}
			{@render details?.()}
		{/if}
	</Item.Content>
	{#if control}
		<Item.Actions class={['ml-auto max-w-full justify-end', isField ? 'flex-[1_1_280px]' : 'flex-none']}>{@render control()}</Item.Actions>
	{/if}
	{#if below}<div class="min-w-0 basis-full">{@render below()}</div>{/if}
</Item.Root>
