<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { CopyButton } from '$lib/components/ui/copy-button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import { Spinner } from '$lib/components/ui/spinner';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { makeChannelWebhook } from '$lib/messenger/channel-webhooks';
	import { channelWebhookRefusalText } from './channel-webhook-refusal';

	export type GivenAddress = { name: string; address: string };

	let {
		open = $bindable(false),
		given = $bindable(null),
		channelID,
		onMade
	}: {
		open?: boolean;
		given?: GivenAddress | null;
		channelID: string;
		onMade: () => void;
	} = $props();

	const text = createPageText(channelText);
	const fieldID = $props.id();

	let name = $state('');
	let refusal = $state('');
	let isMaking = $state(false);

	const example = $derived(
		given ? `curl -H 'Content-Type: application/json' -d '{"text":"${text.webhookExampleMessage}"}' ${given.address}` : ''
	);

	function forgetWhenClosed(isOpen: boolean) {
		if (isOpen) return;
		given = null;
		name = '';
		refusal = '';
	}

	async function make(event: SubmitEvent) {
		event.preventDefault();
		const wantedName = name.trim();
		if (!wantedName) return;
		isMaking = true;
		refusal = '';
		try {
			given = { name: wantedName, address: await makeChannelWebhook(channelID, wantedName) };
			onMade();
		} catch (failure) {
			refusal = channelWebhookRefusalText(failure, text, text.makeWebhookFailed);
		} finally {
			isMaking = false;
		}
	}
</script>

<Dialog.Root bind:open onOpenChangeComplete={forgetWhenClosed}>
	<Dialog.Content class="break-keep sm:max-w-md">
		{#if given}
			<Dialog.Header>
				<Dialog.Title>{text.webhookAddressTitle.replace('{name}', () => given?.name ?? '')}</Dialog.Title>
				<Dialog.Description>{text.webhookAddressShownOnce}</Dialog.Description>
			</Dialog.Header>
			<div class="flex min-w-0 items-center gap-2">
				<code class="bg-muted min-w-0 flex-1 rounded-md px-3 py-2 font-mono text-xs break-all">{given.address}</code>
				<CopyButton text={given.address}><span class="sr-only">{text.copyWebhookAddress}</span></CopyButton>
			</div>
			<div class="grid min-w-0 gap-2">
				<p class="text-muted-foreground text-sm">{text.webhookAddressExample}</p>
				<code class="bg-muted rounded-md px-3 py-2 font-mono text-xs break-all">{example}</code>
			</div>
			<Dialog.Footer class="flex-row justify-end">
				<Button onclick={() => (open = false)}>{text.done}</Button>
			</Dialog.Footer>
		{:else}
			<form class="grid gap-4" onsubmit={make}>
				<Dialog.Header>
					<Dialog.Title>{text.makeWebhook}</Dialog.Title>
					<Dialog.Description>{text.makeWebhookDescription}</Dialog.Description>
				</Dialog.Header>
				<Field.Field data-invalid={refusal !== ''}>
					<Field.Label for="name-{fieldID}">{text.webhookName}</Field.Label>
					<Input
						id="name-{fieldID}"
						bind:value={name}
						placeholder={text.webhookNamePlaceholder}
						maxlength={64}
						disabled={isMaking}
						aria-invalid={refusal !== ''}
					/>
					{#if refusal}<Field.Error>{refusal}</Field.Error>{/if}
				</Field.Field>
				<Dialog.Footer class="flex-row justify-end">
					<Button type="button" variant="outline" onclick={() => (open = false)}>{text.cancel}</Button>
					<Button type="submit" disabled={isMaking || name.trim() === ''}>
						{#if isMaking}<Spinner />{/if}
						{text.makeWebhook}
					</Button>
				</Dialog.Footer>
			</form>
		{/if}
	</Dialog.Content>
</Dialog.Root>
