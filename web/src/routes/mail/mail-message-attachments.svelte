<script lang="ts">
	import { userFacingFailure } from '$lib/user-facing-failure';
	import FileAttachment from '$lib/components/file-attachment.svelte';
	import { downloadProgress, receivingProgress } from '$lib/files/download-progress.svelte';
	import { formatFileSize } from '$lib/files/view';
	import { downloadMailAttachment, mailAttachmentIdentity } from './mail-attachment-transfer';
	import type { MailAttachment, MailMessage } from './mail-types';
	import type { mailText } from './text';
	import type { PageText } from '$lib/i18n/page-text.svelte';

	type Props = {
		message: MailMessage;
		attachments: MailAttachment[];
		text: PageText<typeof mailText>;
	};

	let { message, attachments, text }: Props = $props();
	let failureByPartID = $state<ReadonlyMap<string, string>>(new Map());

	function forgetFailure(partID: string) {
		failureByPartID = new Map([...failureByPartID].filter(([failed]) => failed !== partID));
	}

	function rememberFailure(partID: string, failure: unknown) {
		const reason = userFacingFailure('Downloading a mail attachment failed', failure, { failed: text.errors.loadAttachment });
		failureByPartID = new Map(failureByPartID).set(partID, reason);
	}

	async function download(attachment: MailAttachment) {
		forgetFailure(attachment.partID);
		try {
			await downloadProgress.run(mailAttachmentIdentity(message, attachment), (report) =>
				downloadMailAttachment(message, attachment, (copiedBytes, totalBytes) => report(receivingProgress(copiedBytes, totalBytes)))
			);
		} catch (failure) {
			rememberFailure(attachment.partID, failure);
		}
	}
</script>

<ul class="flex flex-wrap gap-2 px-1" aria-label={text.attachments}>
	{#each attachments as attachment (attachment.partID)}
		{@const failure = failureByPartID.get(attachment.partID)}
		<li class="max-w-64 min-w-0">
			<FileAttachment
				name={attachment.filename || text.untitledAttachment}
				state={failure === undefined ? 'done' : 'error'}
				description={failure === undefined ? (attachment.size > 0 ? formatFileSize(attachment.size) : '') : text.errors.loadAttachment}
				{failure}
				sizeBytes={attachment.size}
				downloadIdentity={mailAttachmentIdentity(message, attachment)}
				onDownload={() => download(attachment)}
				onRetry={() => download(attachment)}
			/>
		</li>
	{/each}
</ul>
