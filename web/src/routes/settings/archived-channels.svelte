<script lang="ts">
	import * as AlertDialog from '$lib/components/ui/alert-dialog';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import * as Empty from '$lib/components/ui/empty';
	import { Skeleton } from '$lib/components/ui/skeleton';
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
		restoreArchivedChannel,
		type ArchivedChannel
	} from '$lib/messenger/messenger-api';
	import { onMount } from 'svelte';
	import PageNotice from '$lib/components/page-notice.svelte';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { archivedChannelsRead } from './settings-reads';
	import { settingsRole } from './settings-role.svelte';
	import { companySettingsText } from './text';

	const text = createPageText(companySettingsText);

	const role = settingsRole();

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

<section class="grid gap-4">
	<header class="grid gap-1">
		<h2 class="text-xl font-semibold">{text.archivedChannels}</h2>
		{#if role.isLoading}
			<div aria-hidden="true">
				<div class="flex h-5 items-center"><Skeleton class="h-3.5 w-full" /></div>
				<div class="flex h-5 items-center"><Skeleton class="h-3.5 w-1/4" /></div>
			</div>
		{:else}
			<p class="text-sm text-muted-foreground">{role.isAdmin ? text.allArchivedChannelsDescription : text.archivedChannelsDescription}</p>
		{/if}
	</header>
	{#if hasLoadError}<PageNotice icon={TriangleAlertIcon} title={text.archivedChannelsLoadFailed} />{/if}
	<Card.Root>
		<Card.Content>
			{#if channels || !hasLoadError}
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head class="sm:w-[40%]">{text.archivedChannelName}</Table.Head>
							<Table.Head class="w-[20%] max-sm:hidden">{text.archivedChannelBy}</Table.Head>
							<Table.Head class="w-[20%] max-sm:hidden">{text.archivedChannelAt}</Table.Head>
							<Table.Head><span class="sr-only">{text.restoreArchivedChannel}</span></Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#if !channels}
							<Table.Row class="hover:bg-transparent">
								<Table.Cell class="h-11">
									<p role="status" aria-busy="true" aria-label={text.archivedChannels} class="sr-only"></p>
									<div aria-hidden="true" class="flex items-center gap-1.5"><Skeleton class="size-3.5 shrink-0" /><Skeleton class="h-3.5 w-28" /></div>
								</Table.Cell>
								<Table.Cell class="max-sm:hidden"><Skeleton aria-hidden="true" class="h-3.5 w-14" /></Table.Cell>
								<Table.Cell class="max-sm:hidden"><Skeleton aria-hidden="true" class="h-3.5 w-20" /></Table.Cell>
								<Table.Cell></Table.Cell>
							</Table.Row>
						{:else if channels.length === 0}
							<Table.Row class="hover:bg-transparent">
								<Table.Cell colspan={4} class="p-0 whitespace-normal">
									<Empty.Root>
										<Empty.Header>
											<Empty.Title>{text.noArchivedChannels}</Empty.Title>
											<Empty.Description>{text.noArchivedChannelsDescription}</Empty.Description>
										</Empty.Header>
									</Empty.Root>
								</Table.Cell>
							</Table.Row>
						{/if}
						{#each channels ?? [] as channel (channel.id)}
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
