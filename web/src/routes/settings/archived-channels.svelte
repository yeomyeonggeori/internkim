<script lang="ts">
	import PageNotice from '$lib/components/page-notice.svelte';
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { Button } from '$lib/components/ui/button';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import {
		deleteArchivedChannel,
		restoreArchivedChannel,
		type ArchivedChannel
	} from '$lib/messenger/messenger-api';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import HashIcon from '@lucide/svelte/icons/hash';
	import LockIcon from '@lucide/svelte/icons/lock';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import SettingsBlock from './settings-block.svelte';
	import SettingsNote from './settings-note.svelte';
	import { archivedChannelsRead } from './settings-reads';
	import SettingsRow from './settings-row.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);

	const channels = $derived(archivedChannelsRead.value);
	let hasLoadError = $state(false);
	let workingChannelID = $state<string | null>(null);
	let channelToDelete = $state<ArchivedChannel | null>(null);

	const dayFormat = $derived(new Intl.DateTimeFormat(currentLocale.value, { dateStyle: 'medium' }));

	async function load(): Promise<void> {
		try {
			await archivedChannelsRead.read();
			hasLoadError = false;
		} catch (failure) {
			console.error('the archived channels were not read', { failure });
			hasLoadError = true;
		}
	}

	function archivalOf(channel: ArchivedChannel): string {
		const archivedOn = text.archivedOn.replace('{date}', dayFormat.format(new Date(channel.archivedAt)));
		return [channel.archivedByName, archivedOn].filter(Boolean).join(' · ');
	}

	async function takeOffTheList(
		channel: ArchivedChannel,
		change: (channelID: string) => Promise<void>,
		notices: { done: string; failed: string }
	): Promise<void> {
		workingChannelID = channel.id;
		try {
			await change(channel.id);
			archivedChannelsRead.remember((channels ?? []).filter((listed) => listed.id !== channel.id));
			toast.success(notices.done.replace('{name}', channel.name));
		} catch (failure) {
			console.error('an archived channel was not changed', { channelID: channel.id, failure });
			toast.error(notices.failed);
		} finally {
			workingChannelID = null;
		}
	}

	function restore(channel: ArchivedChannel): Promise<void> {
		return takeOffTheList(channel, restoreArchivedChannel, {
			done: text.archivedChannelRestored,
			failed: text.restoreArchivedChannelFailed
		});
	}

	async function deleteForGood(): Promise<void> {
		if (!channelToDelete) return;
		const deleted = channelToDelete;
		channelToDelete = null;
		await takeOffTheList(deleted, deleteArchivedChannel, {
			done: text.archivedChannelDeleted,
			failed: text.deleteArchivedChannelFailed
		});
	}

	onMount(load);
</script>

{#if hasLoadError}<PageNotice icon={TriangleAlertIcon} title={text.archivedChannelsLoadFailed} />{/if}

<SettingsBlock title={text.archivedChannels} description={text.archivedChannelsDescription} isList={Boolean(channels?.length)}>
	{#if !channels}
		{#if hasLoadError}<SettingsNote>{text.archivedChannelsLoadFailed}</SettingsNote>
		{:else}<SettingsRow icon={HashIcon} title={text.archivedChannels} isPending />{/if}
	{:else if channels.length === 0}
		<SettingsNote>{text.noArchivedChannels} {text.noArchivedChannelsDescription}</SettingsNote>
	{/if}
	{#each channels ?? [] as channel (channel.id)}
		<SettingsRow icon={channel.isPrivate ? LockIcon : HashIcon} title={channel.name} description={archivalOf(channel)} isListItem>
			{#snippet control()}
				<Button
					variant="outline"
					disabled={workingChannelID === channel.id}
					aria-label={text.restoreNamedChannel.replace('{name}', channel.name)}
					onclick={() => restore(channel)}
				>
					{text.restoreArchivedChannel}
				</Button>
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button
								{...props}
								variant="ghost"
								size="icon"
								disabled={workingChannelID === channel.id}
								aria-label={text.archivedChannelMore.replace('{name}', channel.name)}
							>
								<EllipsisIcon />
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end">
						<DropdownMenu.Item variant="destructive" onclick={() => (channelToDelete = channel)}>
							<Trash2Icon />
							{text.deleteArchivedChannel}
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			{/snippet}
		</SettingsRow>
	{/each}
</SettingsBlock>

<AlertDialog.Root
	open={channelToDelete !== null}
	onOpenChange={(open) => {
		if (!open) channelToDelete = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{text.deleteArchivedChannelTitle.replace('{name}', channelToDelete?.name ?? '')}</AlertDialog.Title>
			<AlertDialog.Description>{text.deleteArchivedChannelDescription}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{text.cancel}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={deleteForGood}>{text.deleteArchivedChannel}</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
