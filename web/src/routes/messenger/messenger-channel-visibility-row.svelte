<script lang="ts">
	import ChevronsUpDownIcon from '@lucide/svelte/icons/chevrons-up-down';
	import GlobeIcon from '@lucide/svelte/icons/globe';
	import LockIcon from '@lucide/svelte/icons/lock';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import * as Item from '$lib/components/ui/item';
	import { Spinner } from '$lib/components/ui/spinner';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { channelVisibilityChanges, type ChannelVisibility } from '$lib/messenger/channel-visibility-changes.svelte';
	import { mergeProps } from 'bits-ui';
	import { toast } from 'svelte-sonner';
	import { channelChangeRefusalText } from './channel-change';

	let {
		channelID,
		isPrivate,
		canChange,
		onStarted,
		onChanged
	}: {
		channelID: string;
		isPrivate: boolean;
		canChange: boolean;
		onStarted: () => void;
		onChanged: () => void;
	} = $props();

	const text = createPageText(channelText);
	const valueRowClass = 'text-muted-foreground h-7 min-w-0 justify-end text-sm';
	const visibility = $derived<ChannelVisibility>(isPrivate ? 'private' : 'open');
	const changeInFlight = $derived(channelVisibilityChanges.isChanging(channelID));
	const shownVisibility = $derived(isPrivate ? text.channelPrivate : text.channelPublic);

	async function choose(chosen: string) {
		if (chosen !== 'open' && chosen !== 'private') return;
		if (chosen === visibility) return;
		const chosenText = chosen === 'private' ? text.channelPrivate : text.channelPublic;
		const changing = channelVisibilityChanges.change(channelID, chosen);
		onStarted();
		try {
			await changing;
			toast.success(text.channelVisibilityChanged.replace('{visibility}', chosenText));
			onChanged();
		} catch (failure) {
			console.error('a channel visibility was not changed', { channelID, failure });
			toast.error(channelChangeRefusalText(failure, text.notChannelManager, text.changeChannelVisibilityFailed));
		}
	}
</script>

{#if canChange}
	<DropdownMenu.Root>
		<DropdownMenu.Trigger disabled={changeInFlight}>
			{#snippet child({ props })}
				<Item.Root>
					{#snippet child({ props: itemProps })}
						<button {...mergeProps(itemProps, props)} type="button" aria-label={`${text.changeChannelVisibility}: ${changeInFlight ? text.changingChannelVisibility : shownVisibility}`}>
							<Item.Content class="text-left">
								<Item.Title>{text.channelVisibility}</Item.Title>
							</Item.Content>
							<Item.Actions class={valueRowClass}>
								{#if changeInFlight}
									<Spinner aria-hidden="true" />
									{text.changingChannelVisibility}
								{:else}
									{shownVisibility}
									<ChevronsUpDownIcon class="size-4 shrink-0" />
								{/if}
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
			{shownVisibility}
		</Item.Actions>
	</Item.Root>
{/if}
