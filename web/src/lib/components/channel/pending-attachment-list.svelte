<script lang="ts">
	import FileAttachment from '$lib/components/file-attachment.svelte';
	import * as Attachment from '$lib/components/ui/attachment/index.js';
	import { channelText } from '$lib/i18n/channel-text';
	import { createPageText } from '$lib/i18n/page-text.svelte';
	import { formatAttachmentSize } from './channel-attachments';
	import type { PendingAttachment, PendingAttachments } from './composer-pending-attachments.svelte';

	let { pendingAttachments }: { pendingAttachments: PendingAttachments } = $props();

	const text = createPageText(channelText);

	function pendingDescription(pending: PendingAttachment): string {
		if (pending.state === 'processing') return text.attachmentPreparing;
		if (pending.state === 'error') return text.attachmentCannotBeSent;
		return formatAttachmentSize(pending.sizeBytes);
	}
</script>

<Attachment.Group class="w-full">
	{#each pendingAttachments.items as pending (pending.id)}
		<FileAttachment
			name={pending.filename}
			state={pending.state}
			size="sm"
			imageAddress={pending.isImage ? pending.previewURL : undefined}
			description={pendingDescription(pending)}
			onRemove={() => pendingAttachments.remove(pending.id)}
		/>
	{/each}
</Attachment.Group>
