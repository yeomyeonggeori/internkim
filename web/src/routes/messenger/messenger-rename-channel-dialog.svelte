<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import * as Field from '$lib/components/ui/field';
	import { Input } from '$lib/components/ui/input';
	import { Spinner } from '$lib/components/ui/spinner';
	import type { ChannelSummary } from '$lib/components/channel/channel-api';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { changeChannel } from '$lib/messenger/messenger-api';
	import { toast } from 'svelte-sonner';
	import { channelChangeRefusalText } from './channel-change';

	let {
		open = $bindable(false),
		channel,
		onRenamed
	}: {
		open?: boolean;
		channel: ChannelSummary | null;
		onRenamed: () => void;
	} = $props();

	const text = createPageText(channelText);

	let draft = $state('');
	let errorMessage = $state('');
	let isSaving = $state(false);

	$effect(() => {
		if (!open) return;
		draft = channel?.name ?? '';
		errorMessage = '';
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!channel) return;
		const newName = draft.trim();
		if (!newName) {
			errorMessage = text.channelNameRequired;
			return;
		}
		if (newName === channel.name) {
			open = false;
			return;
		}
		isSaving = true;
		try {
			const changed = await changeChannel(channel.id, { name: newName });
			open = false;
			toast.success(text.channelRenamed.replace('{name}', changed.name ?? newName));
			onRenamed();
		} catch (failure) {
			console.error('a channel was not renamed', { channelID: channel.id, failure });
			errorMessage = channelChangeRefusalText(failure, text.notChannelManager, text.renameChannelFailed);
		} finally {
			isSaving = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-sm">
		<form class="grid gap-4" onsubmit={submit}>
			<Dialog.Header>
				<Dialog.Title>{text.renameChannelTitle}</Dialog.Title>
			</Dialog.Header>
			<Field.Field data-invalid={errorMessage ? true : undefined}>
				<Field.Label for="rename-channel-name">{text.channelName}</Field.Label>
				<Input
					id="rename-channel-name"
					bind:value={draft}
					disabled={isSaving}
					aria-invalid={errorMessage ? true : undefined}
					oninput={() => (errorMessage = '')}
				/>
				{#if errorMessage}
					<Field.Error>{errorMessage}</Field.Error>
				{/if}
			</Field.Field>
			<Dialog.Footer>
				<Button type="button" variant="outline" disabled={isSaving} onclick={() => (open = false)}>{text.cancel}</Button>
				<Button type="submit" disabled={isSaving}>
					{#if isSaving}<Spinner />{/if}
					{text.saveChannelName}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
