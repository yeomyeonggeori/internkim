<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { confirmDelete } from '$lib/components/ui/confirm-delete-dialog';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import * as Item from '$lib/components/ui/item';
	import { Separator } from '$lib/components/ui/separator';
	import { Spinner } from '$lib/components/ui/spinner';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { channelWebhooks, deleteChannelWebhook, replaceWebhookAddress, type ChannelWebhook } from '$lib/messenger/channel-webhooks';
	import { displayPersonName } from '$lib/person-name.svelte';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';
	import EllipsisIcon from '@lucide/svelte/icons/ellipsis';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { toast } from 'svelte-sonner';
	import { channelWebhookRefusalText } from './channel-webhook-refusal';
	import MessengerChannelWebhookDialog, { type GivenAddress } from './messenger-channel-webhook-dialog.svelte';

	let { channelID }: { channelID: string } = $props();

	const text = createPageText(channelText);

	let isExpanded = $state(false);
	let webhooks = $state<ChannelWebhook[] | undefined>();
	let loadFailure = $state('');
	let isDialogOpen = $state(false);
	let given = $state<GivenAddress | null>(null);

	function named(template: string, name: string): string {
		return template.replace('{name}', () => name);
	}

	function usageOf(webhook: ChannelWebhook): string {
		const holderName = displayPersonName(webhook.holder?.name ?? '') || text.unnamedMember;
		if (webhook.hasHolderLeft) return named(text.webhookHolderLeft, holderName);
		const usage = webhook.lastUsedAt
			? text.webhookUsedOn.replace('{date}', new Date(webhook.lastUsedAt).toLocaleDateString())
			: text.webhookNeverUsed;
		return `${holderName} · ${usage}`;
	}

	async function load() {
		loadFailure = '';
		try {
			webhooks = await channelWebhooks(channelID);
		} catch (failure) {
			loadFailure = channelWebhookRefusalText(failure, text, text.loadWebhooksFailed);
		}
	}

	function toggle() {
		isExpanded = !isExpanded;
		if (isExpanded) void load();
	}

	function askToReplace(webhook: ChannelWebhook) {
		confirmDelete({
			title: named(text.replaceWebhookAddressTitle, webhook.name),
			description: text.replaceWebhookAddressDescription,
			confirm: { text: text.replaceWebhookAddress },
			cancel: { text: text.cancel },
			onConfirm: () => replace(webhook)
		});
	}

	async function replace(webhook: ChannelWebhook) {
		try {
			given = { name: webhook.name, address: await replaceWebhookAddress(webhook) };
			isDialogOpen = true;
			await load();
		} catch (failure) {
			toast.error(channelWebhookRefusalText(failure, text, text.replaceWebhookAddressFailed));
		}
	}

	function askToDelete(webhook: ChannelWebhook) {
		confirmDelete({
			title: named(text.deleteWebhookTitle, webhook.name),
			description: text.deleteWebhookDescription,
			confirm: { text: text.deleteWebhook },
			cancel: { text: text.cancel },
			onConfirm: () => remove(webhook)
		});
	}

	async function remove(webhook: ChannelWebhook) {
		try {
			await deleteChannelWebhook(webhook);
			await load();
		} catch (failure) {
			toast.error(channelWebhookRefusalText(failure, text, text.deleteWebhookFailed));
		}
	}
</script>

<Item.Root>
	{#snippet child({ props })}
		<button {...props} type="button" aria-expanded={isExpanded} onclick={toggle}>
			<Item.Content class="text-left">
				<Item.Title>{text.webhooks}</Item.Title>
			</Item.Content>
			<Item.Actions class="text-muted-foreground h-7">
				<ChevronDownIcon class={['size-4 shrink-0 transition-transform', isExpanded && 'rotate-180']} />
			</Item.Actions>
		</button>
	{/snippet}
</Item.Root>
{#if isExpanded}
	<div class="grid gap-2 px-4 pb-3">
		<p class="text-muted-foreground text-xs break-keep">{text.webhooksDescription}</p>
		{#if loadFailure}
			<p class="text-destructive text-sm">{loadFailure}</p>
		{:else if webhooks === undefined}
			<Spinner class="text-muted-foreground" />
		{:else if webhooks.length > 0}
			<ul class="grid" aria-label={text.webhooks}>
				{#each webhooks as webhook (webhook.webhookID)}
					<li class="flex min-w-0 items-center gap-2 py-1.5">
						<div class="grid min-w-0 flex-1 gap-0.5">
							<span class="truncate text-sm font-medium">{webhook.name}</span>
							<span class="text-muted-foreground text-xs break-keep">{usageOf(webhook)}</span>
						</div>
						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<Button {...props} variant="ghost" size="icon-sm" aria-label={named(text.webhookActions, webhook.name)}>
										<EllipsisIcon />
									</Button>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content align="end">
								<DropdownMenu.Item onclick={() => askToReplace(webhook)}>{text.replaceWebhookAddress}</DropdownMenu.Item>
								<DropdownMenu.Item variant="destructive" onclick={() => askToDelete(webhook)}>{text.deleteWebhook}</DropdownMenu.Item>
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					</li>
				{/each}
			</ul>
		{/if}
		<Button variant="outline" size="sm" class="justify-self-start" onclick={() => (isDialogOpen = true)}>
			<PlusIcon />{text.makeWebhook}
		</Button>
	</div>
{/if}
<Separator />

<MessengerChannelWebhookDialog bind:open={isDialogOpen} bind:given {channelID} onMade={load} />
