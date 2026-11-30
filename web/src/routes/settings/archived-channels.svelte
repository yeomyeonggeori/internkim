<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import * as Empty from '$lib/components/ui/empty';
	import * as Table from '$lib/components/ui/table';
	import { currentLocale } from '$lib/i18n/locale.svelte';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import HashIcon from '@lucide/svelte/icons/hash';
	import LockIcon from '@lucide/svelte/icons/lock';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { toast } from 'svelte-sonner';
	import {
		deleteArchivedChannel,
		fetchArchivedChannels,
		restoreArchivedChannel,
		type ArchivedChannel
	} from '$lib/messenger/messenger-api';
	import { onMount } from 'svelte';
	import SettingsListLoading from './settings-list-loading.svelte';
	import { settingsRole } from './settings-role.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);

	const role = settingsRole();

	let channels = $state<ArchivedChannel[]>([]);
	let isLoading = $state(true);
	let hasLoadError = $state(false);
	let workingChannelID = $state<string | null>(null);
	let channelToDelete = $state<ArchivedChannel | null>(null);

	const dayFormat = $derived(new Intl.DateTimeFormat(currentLocale.value, { dateStyle: 'medium' }));

	async function load(): Promise<void> {
		try {
			channels = await fetchArchivedChannels();
			hasLoadError = false;
		} catch (failure) {
			console.error('the archived channels were not read', { failure });
			hasLoadError = true;
		} finally {
			isLoading = false;
		}
	}

	async function takeOffTheList(
		channel: ArchivedChannel,
		change: (channelID: string) => Promise<void>,
		notices: { done: string; failed: string }
	): Promise<void> {
		workingChannelID = channel.id;
		try {
			await change(channel.id);
			channels = channels.filter((listed) => listed.id !== channel.id);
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

<section class="grid gap-4">
	<header class="grid gap-1">
		<h2 class="text-xl font-semibold">{text.archivedChannels}</h2>
		<p class="text-sm text-muted-foreground">{role.isAdmin ? text.allArchivedChannelsDescription : text.archivedChannelsDescription}</p>
	</header>
	<Card.Root>
		<Card.Content>
			{#if isLoading}
				<SettingsListLoading label={text.archivedChannels} actionLabel={text.restoreArchivedChannel} />
			{:else if hasLoadError}
				<p role="alert" class="text-sm text-destructive">{text.archivedChannelsLoadFailed}</p>
			{:else if channels.length === 0}
				<Empty.Root>
					<Empty.Header>
						<Empty.Title>{text.noArchivedChannels}</Empty.Title>
						<Empty.Description>{text.noArchivedChannelsDescription}</Empty.Description>
					</Empty.Header>
				</Empty.Root>
			{:else}
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head>{text.archivedChannelName}</Table.Head>
							<Table.Head class="max-sm:hidden">{text.archivedChannelBy}</Table.Head>
							<Table.Head class="max-sm:hidden">{text.archivedChannelAt}</Table.Head>
							<Table.Head><span class="sr-only">{text.restoreArchivedChannel}</span></Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each channels as channel (channel.id)}
							<Table.Row>
								<Table.Cell>
									<span class="flex min-w-0 items-center gap-1.5 font-medium">
										{#if channel.isPrivate}
											<LockIcon class="size-3.5 shrink-0 text-muted-foreground" />
										{:else}
											<HashIcon class="size-3.5 shrink-0 text-muted-foreground" />
										{/if}
										<span class="truncate">{channel.name}</span>
									</span>
								</Table.Cell>
								<Table.Cell class="text-muted-foreground max-sm:hidden">{channel.archivedByName}</Table.Cell>
								<Table.Cell class="text-muted-foreground max-sm:hidden">{dayFormat.format(new Date(channel.archivedAt))}</Table.Cell>
								<Table.Cell>
									<div class="flex items-center justify-end gap-1">
										<Button variant="outline" size="sm" disabled={workingChannelID === channel.id} onclick={() => restore(channel)}>{text.restoreArchivedChannel}</Button>
										<DropdownMenu.Root>
											<DropdownMenu.Trigger>
												{#snippet child({ props })}
													<Button {...props} variant="ghost" size="icon-sm" disabled={workingChannelID === channel.id} aria-label={text.archivedChannelMore}>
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
									</div>
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			{/if}
		</Card.Content>
	</Card.Root>
</section>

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
