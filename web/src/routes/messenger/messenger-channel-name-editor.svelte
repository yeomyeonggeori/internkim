<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/check';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import XIcon from '@lucide/svelte/icons/x';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { changeChannel } from '$lib/messenger/messenger-api';
	import { toast } from 'svelte-sonner';
	import { channelChangeRefusalText } from './channel-change';

	let {
		channelID,
		name,
		canEdit,
		onChanged
	}: {
		channelID: string;
		name: string;
		canEdit: boolean;
		onChanged: () => void;
	} = $props();

	const text = createPageText(channelText);

	let isEditing = $state(false);
	let draft = $state('');
	let errorMessage = $state('');
	let isSaving = $state(false);

	function startEditing() {
		draft = name;
		errorMessage = '';
		isEditing = true;
	}

	function stopEditing() {
		isEditing = false;
		errorMessage = '';
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		const newName = draft.trim();
		if (!newName) {
			errorMessage = text.channelNameRequired;
			return;
		}
		if (newName === name) {
			stopEditing();
			return;
		}
		isSaving = true;
		try {
			const changed = await changeChannel(channelID, { name: newName });
			stopEditing();
			toast.success(text.channelRenamed.replace('{name}', changed.name ?? newName));
			onChanged();
		} catch (failure) {
			console.error('a channel was not renamed', { channelID, failure });
			errorMessage = channelChangeRefusalText(failure, text.notChannelManager, text.renameChannelFailed);
		} finally {
			isSaving = false;
		}
	}

	function focusOnMount(input: HTMLInputElement) {
		input.focus();
		input.select();
	}
</script>

{#if isEditing}
	<form class="grid w-full gap-1.5" onsubmit={save}>
		<div class="flex items-center gap-1">
			<Input
				class="text-center"
				bind:value={draft}
				aria-label={text.channelName}
				aria-invalid={errorMessage ? true : undefined}
				disabled={isSaving}
				oninput={() => (errorMessage = '')}
				onkeydown={(event) => event.key === 'Escape' && stopEditing()}
				{@attach focusOnMount}
			/>
			<Button type="submit" variant="ghost" size="icon-sm" disabled={isSaving} aria-label={text.saveChannelName}>
				<CheckIcon />
			</Button>
			<Button type="button" variant="ghost" size="icon-sm" disabled={isSaving} aria-label={text.cancel} onclick={stopEditing}>
				<XIcon />
			</Button>
		</div>
		{#if errorMessage}
			<p role="alert" class="text-destructive text-sm">{errorMessage}</p>
		{/if}
	</form>
{:else}
	<div class="relative max-w-[calc(100%-4rem)]">
		{#if canEdit}
			<Button
				variant="ghost"
				size="icon-sm"
				class="absolute top-1/2 right-full mr-1 -translate-y-1/2"
				aria-label={text.editChannelName}
				onclick={startEditing}
			>
				<PencilIcon />
			</Button>
		{/if}
		<p class="text-lg font-semibold break-all">{name}</p>
	</div>
{/if}
