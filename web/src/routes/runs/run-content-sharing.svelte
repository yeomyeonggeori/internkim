<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import * as Item from '$lib/components/ui/item';
	import { displayPersonName } from '$lib/person-name.svelte';
	import { userFacingFailure } from '$lib/user-facing-failure';
	import { toast } from 'svelte-sonner';
	import { askForRunContent, decideOnRunContent, type ContentReader, type TaskDetail } from './runs-api';
	import type { TasksText } from './text';

	let { detail, text, onChanged }: { detail: TaskDetail; text: TasksText; onChanged: () => void } = $props();

	let isSending = $state(false);

	const taskRunID = $derived(detail.taskRun.taskRunID);
	const requesterName = $derived(nameOf(detail.taskRun.requesterDisplayName, detail.taskRun.requesterPersonID));
	const ownRequest = $derived(detail.isViewersOwn ? undefined : detail.contentReaders[0]);
	const readersToAnswer = $derived(detail.isViewersOwn ? detail.contentReaders.filter((reader) => reader.state !== 'declined') : []);

	function nameOf(displayName: string | undefined, personID: string | undefined): string {
		return displayPersonName(displayName || personID || '');
	}

	function withName(template: string, name: string): string {
		return template.replace('{name}', name);
	}

	function standingText(): string {
		if (ownRequest?.state === 'requested') return text.contentRequested;
		if (ownRequest?.state === 'declined') return text.contentDeclined;
		return detail.canAskForContent ? text.contentWithheldHint : text.contentCannotBeAsked;
	}

	async function send(change: () => Promise<void>) {
		isSending = true;
		try {
			await change();
			onChanged();
		} catch (error) {
			toast.error(userFacingFailure('Changing who may read the run failed', error, { failed: text.contentChangeError }));
		} finally {
			isSending = false;
		}
	}

	function decide(reader: ContentReader, isShared: boolean) {
		void send(() => decideOnRunContent(taskRunID, reader.personID, isShared));
	}
</script>

{#if detail.taskRun.isContentWithheld}
	<Item.Root variant="outline">
		<Item.Content>
			<Item.Title>{withName(text.contentWithheld, requesterName)}</Item.Title>
			<Item.Description>{withName(standingText(), requesterName)}</Item.Description>
		</Item.Content>
		{#if detail.canAskForContent}
			<Item.Actions class="max-sm:w-full">
				<Button variant="outline" size="sm" disabled={isSending} onclick={() => void send(() => askForRunContent(taskRunID))}>
					{ownRequest ? text.askForContentAgain : text.askForContent}
				</Button>
			</Item.Actions>
		{/if}
	</Item.Root>
{/if}
{#each readersToAnswer as reader (reader.personID)}
	{@const readerName = nameOf(reader.displayName, reader.personID)}
	<Item.Root variant="outline">
		<Item.Content>
			<Item.Title>{withName(reader.state === 'shared' ? text.contentSharedWith : text.contentAskedBy, readerName)}</Item.Title>
			<Item.Description>{text.contentIncludes}</Item.Description>
		</Item.Content>
		<Item.Actions class="max-sm:w-full">
			{#if reader.state === 'shared'}
				<Button variant="outline" size="sm" disabled={isSending} onclick={() => decide(reader, false)}>{text.stopSharingContent}</Button>
			{:else}
				<Button size="sm" disabled={isSending} onclick={() => decide(reader, true)}>{text.shareContent}</Button>
				<Button variant="outline" size="sm" disabled={isSending} onclick={() => decide(reader, false)}>{text.declineContent}</Button>
			{/if}
		</Item.Actions>
	</Item.Root>
{/each}
