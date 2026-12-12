<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button';
	import { fileVisual, formatFileSize } from '$lib/files/view';
	import { downloadMailAttachment } from './mail-attachment-transfer';
	import type { MailAttachment, MailMessage } from './mail-types';
	import type { mailText } from './text';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	type Props = {
		message: MailMessage;
		attachments: MailAttachment[];
		text: PageText<typeof mailText>;
	};

	let { message, attachments, text }: Props = $props();
	let copiedFractionByPartID = $state<ReadonlyMap<string, number | null>>(new Map());

	function showCopied(partID: string, fraction: number | null) {
		copiedFractionByPartID = new Map(copiedFractionByPartID).set(partID, fraction);
	}

	function stopShowingCopied(partID: string) {
		copiedFractionByPartID = new Map([...copiedFractionByPartID].filter(([shown]) => shown !== partID));
	}

	async function download(attachment: MailAttachment) {
		showCopied(attachment.partID, null);
		try {
			await downloadMailAttachment(message, attachment, (copiedBytes, totalBytes) =>
				showCopied(attachment.partID, totalBytes > 0 ? copiedBytes / totalBytes : null)
			);
		} catch (failure) {
			toast.error(failure instanceof Error && failure.message ? failure.message : text.errors.loadAttachment);
		} finally {
			stopShowingCopied(attachment.partID);
		}
	}
</script>

<ul class="flex flex-wrap gap-2 px-1" aria-label={text.attachments}>
	{#each attachments as attachment (attachment.partID)}
		{@const name = attachment.filename || text.untitledAttachment}
		{@const visual = fileVisual(attachment.filename)}
		{@const copiedFraction = copiedFractionByPartID.get(attachment.partID)}
		<li class="min-w-0">
			<Button
				variant="outline"
				size="sm"
				class="max-w-64"
				title={text.downloadAttachment.replace('{filename}', name)}
				disabled={copiedFractionByPartID.has(attachment.partID)}
				onclick={() => download(attachment)}
			>
				<visual.icon class={visual.colorClass} />
				<span class="truncate">{name}</span>
				{#if typeof copiedFraction === 'number'}
					<span class="shrink-0 text-muted-foreground tabular-nums">{Math.floor(copiedFraction * 100)}%</span>
				{:else if attachment.size > 0}
					<span class="shrink-0 text-muted-foreground tabular-nums">{formatFileSize(attachment.size)}</span>
				{/if}
			</Button>
		</li>
	{/each}
</ul>
