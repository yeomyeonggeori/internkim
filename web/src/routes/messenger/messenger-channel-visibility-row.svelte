<script lang="ts">
	import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';
	import GlobeIcon from '@lucide/svelte/icons/globe';
	import LockIcon from '@lucide/svelte/icons/lock';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import * as Item from '$lib/components/ui/item';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { changeChannel, type ChannelChange } from '$lib/messenger/messenger-api';
	import { mergeProps } from 'bits-ui';
	import { toast } from 'svelte-sonner';
	import { channelChangeRefusalText } from './channel-change';

	type Visibility = NonNullable<ChannelChange['visibility']>;

	let {
		channelID,
		isPrivate,
		canChange,
		onChanged
	}: {
		channelID: string;
		isPrivate: boolean;
		canChange: boolean;
		onChanged: () => void;
	} = $props();

	const text = createPageText(channelText);
	const valueRowClass = 'text-muted-foreground h-7 min-w-0 justify-end text-sm';
	const visibility = $derived<Visibility>(isPrivate ? 'private' : 'open');

	let isSaving = $state(false);

	async function choose(chosen: string) {
		if (chosen !== 'open' && chosen !== 'private') return;
		if (chosen === visibility) return;
		isSaving = true;
		try {
			await changeChannel(channelID, { visibility: chosen });
			onChanged();
		} catch (failure) {
			console.error('a channel visibility was not changed', { channelID, failure });
			toast.error(channelChangeRefusalText(failure, text.notChannelManager, text.changeChannelVisibilityFailed));
		} finally {
			isSaving = false;
		}
	}
</script>

{#if canChange}
	<DropdownMenu.Root>
		<DropdownMenu.Trigger disabled={isSaving}>
			{#snippet child({ props })}
				<Item.Root>
					{#snippet child({ props: itemProps })}
						<button {...mergeProps(itemProps, props)} type="button" aria-label={`${text.changeChannelVisibility}: ${isPrivate ? text.channelPrivate : text.channelPublic}`}>
							<Item.Content class="text-left">
								<Item.Title>{text.channelVisibility}</Item.Title>
							</Item.Content>
							<Item.Actions class={valueRowClass}>
								{isPrivate ? text.channelPrivate : text.channelPublic}
								<ChevronsUpDownIcon class="size-4 shrink-0" />
							</Item.Actions>
						</button>
					{/snippet}
				</Item.Root>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" class="w-64">
			<DropdownMenu.RadioGroup value={visibility} onValueChange={choose}>
				<DropdownMenu.RadioItem value="open">
					<GlobeIcon />
					<div class="grid gap-0.5">
						<span>{text.channelPublic}</span>
						<span class="text-muted-foreground text-xs">{text.channelPublicHint}</span>
					</div>
				</DropdownMenu.RadioItem>
				<DropdownMenu.RadioItem value="private">
					<LockIcon />
					<div class="grid gap-0.5">
						<span>{text.channelPrivate}</span>
						<span class="text-muted-foreground text-xs">{text.channelPrivateHint}</span>
					</div>
				</DropdownMenu.RadioItem>
			</DropdownMenu.RadioGroup>
		</DropdownMenu.Content>
	</DropdownMenu.Root>
{:else}
	<Item.Root>
		<Item.Content>
			<Item.Title>{text.channelVisibility}</Item.Title>
		</Item.Content>
		<Item.Actions class={valueRowClass}>
			{isPrivate ? text.channelPrivate : text.channelPublic}
		</Item.Actions>
	</Item.Root>
{/if}
