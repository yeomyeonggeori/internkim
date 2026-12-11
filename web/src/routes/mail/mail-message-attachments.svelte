<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button';
	import { fileVisual, formatFileSize } from '$lib/files/view';
	import { downloadMailAttachment } from './mail-attachment-transfer';
	import type { MailErrorMessages } from './mail-api';
	import type { MailAttachment, MailMessage } from './mail-types';
	import type { mailText } from './text';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	type Props = {
		message: MailMessage;
		attachments: MailAttachment[];
		errors: MailErrorMessages;
		text: PageText<typeof mailText>;
	};

	let { message, attachments, errors, text }: Props = $props();
	let downloadingPartIDs = $state<ReadonlySet<string>>(new Set());

	async function download(attachment: MailAttachment) {
		downloadingPartIDs = new Set([...downloadingPartIDs, attachment.partID]);
		try {
			await downloadMailAttachment(message, attachment, errors);
		} catch (failure) {
			toast.error(failure instanceof Error ? failure.message : text.errors.loadAttachment);
		} finally {
			downloadingPartIDs = new Set([...downloadingPartIDs].filter((partID) => partID !== attachment.partID));
		}
	}
</script>

<ul class="flex flex-wrap gap-2 px-1" aria-label={text.attachments}>
	{#each attachments as attachment (attachment.partID)}
		{@const name = attachment.filename || text.untitledAttachment}
		{@const visual = fileVisual(attachment.filename)}
		<li class="min-w-0">
			<Button
				variant="outline"
				size="sm"
				class="max-w-64"
				title={text.downloadAttachment.replace('{filename}', name)}
				disabled={downloadingPartIDs.has(attachment.partID)}
				onclick={() => download(attachment)}
			>
				<visual.icon class={visual.colorClass} />
				<span class="truncate">{name}</span>
				{#if attachment.size > 0}<span class="shrink-0 text-muted-foreground tabular-nums">{formatFileSize(attachment.size)}</span>{/if}
			</Button>
		</li>
	{/each}
</ul>
