<script lang="ts">
	import HashIcon from '@lucide/svelte/icons/hash';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import NoticeStrip from '$lib/components/notice-strip.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Empty from '$lib/components/ui/empty';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Spinner } from '$lib/components/ui/spinner';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { joinChannel, type OpenChannel } from '$lib/messenger/messenger-api';
	import { openChannelsRead } from '$lib/messenger/open-channels';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { toast } from 'svelte-sonner';

	let {
		open = $bindable(false),
		onJoined
	}: {
		open?: boolean;
		onJoined: (channelID: string) => void;
	} = $props();

	const text = createPageText(channelText);

	const channels = $derived(openChannelsRead.value);
	let loadError = $state('');
	let retryRevision = $state(0);
	let joiningID = $state<string | null>(null);
	const pendingNameWidths = ['w-28', 'w-20', 'w-36'];

	$effect(() => {
		if (!open) return;
		retryRevision;
		let active = true;
		loadError = '';
		openChannelsRead.refresh().catch((failure: unknown) => {
			if (active) loadError = userFacingFailure('the open channels did not load', failure, { failed: text.loadOpenChannelsFailed });
		});
		return () => { active = false; };
	});

	function forgetJoinedChannel(joined: OpenChannel) {
		if (!channels) return;
		openChannelsRead.remember(channels.filter((channel) => channel.id !== joined.id));
	}

	async function join(channel: OpenChannel) {
		joiningID = channel.id;
		try {
			await joinChannel(channel.id);
			forgetJoinedChannel(channel);
			open = false;
			onJoined(channel.id);
		} catch (failure) {
			toast.error(userFacingFailure('the channel was not joined', failure, { failed: text.joinChannelFailed }));
		} finally {
			joiningID = null;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>{text.browseChannels}</Dialog.Title>
		</Dialog.Header>
		<div class="flex min-h-40 flex-col gap-4">
			{#if loadError}
				<div class="-mx-4">
					<NoticeStrip icon={TriangleAlertIcon} title={loadError} action={{ run: () => (retryRevision += 1) }} />
				</div>
			{:else if !channels}
				<div role="status" aria-busy="true" class="-mx-2">
					<span class="sr-only">{text.loadingChannels}</span>
					{#each pendingNameWidths as nameWidth (nameWidth)}
						<div aria-hidden="true" class="flex h-11 items-center gap-3 px-2">
							<HashIcon class="text-muted-foreground size-4 shrink-0" />
							<Skeleton class="h-3.5 {nameWidth}" />
						</div>
					{/each}
				</div>
			{:else if channels.length === 0}
				<Empty.Root>
					<Empty.Header>
						<Empty.Title>{text.noOpenChannels}</Empty.Title>
					</Empty.Header>
				</Empty.Root>
			{:else}
				<ul class="-mx-2 max-h-80 overflow-y-auto">
					{#each channels as channel (channel.id)}
						<li class="flex items-center gap-3 rounded-md px-2 py-2">
							<HashIcon class="text-muted-foreground size-4 shrink-0" />
							<div class="min-w-0 flex-1">
								<p class="truncate text-sm font-medium">{channel.name}</p>
								{#if channel.description}
									<p class="text-muted-foreground truncate text-xs">{channel.description}</p>
								{/if}
							</div>
							<Button size="sm" variant="outline" disabled={joiningID !== null} onclick={() => join(channel)}>
								{#if joiningID === channel.id}<Spinner />{/if}
								{text.joinChannel}
							</Button>
						</li>
					{/each}
				</ul>
			{/if}
		</div>
	</Dialog.Content>
</Dialog.Root>
