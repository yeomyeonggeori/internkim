<script lang="ts">
	import type { Component } from 'svelte';
	import { toast } from 'svelte-sonner';
	import CheckIcon from '@lucide/svelte/icons/check';
	import CopyIcon from '@lucide/svelte/icons/copy';
	import * as Item from '$lib/components/ui/item';
	import { UseClipboard } from '$lib/hooks/use-clipboard.svelte';
	import type { PageText } from '$lib/i18n/page-text.svelte';
	import type { organizationDirectoryText } from './text';

	let {
		icon: Icon,
		label,
		value,
		copiedMessage,
		text
	}: {
		icon: Component;
		label: string;
		value: string | undefined;
		copiedMessage: string;
		text: PageText<typeof organizationDirectoryText>;
	} = $props();

	const copiedMarkMilliseconds = 1500;
	const clipboard = new UseClipboard({ delay: copiedMarkMilliseconds });

	async function copy(contact: string): Promise<void> {
		if ((await clipboard.copy(contact)) === 'success') toast.success(copiedMessage);
		else toast.error(text.copyFailed);
	}
</script>

{#snippet details(shownValue: string)}
	<Item.Media variant="icon"><Icon /></Item.Media>
	<Item.Content>
		<Item.Description>{label}</Item.Description>
		<Item.Title class="w-full truncate">{shownValue}</Item.Title>
	</Item.Content>
{/snippet}

{#if value}
	<Item.Root variant="muted" size="sm" class="hover:bg-muted text-left">
		{#snippet child({ props })}
			<button {...props} type="button" onclick={() => copy(value)}>
				{@render details(value)}
				<Item.Actions class="text-muted-foreground">
					{#if clipboard.copied}
						<CheckIcon class="size-4" />
					{:else}
						<CopyIcon class="size-4" />
					{/if}
					<span class="sr-only">{text.copy}</span>
				</Item.Actions>
			</button>
		{/snippet}
	</Item.Root>
{:else}
	<Item.Root variant="muted" size="sm">
		{@render details(text.notProvided)}
	</Item.Root>
{/if}
